import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { isValidDayKey } from '../../../shared/itinerary.js';
import {
  getPhotoById,
  getPhotoFacets,
  insertPhotoRecord,
  queryPhotos,
} from '../services/db.js';
import {
  MAX_UPLOAD_FILES,
  buildUploadTarget,
  cleanupFiles,
  ensureStagingDir,
  getMaxUploadBytes,
  getMaxUploadMb,
  getUniqueFilename,
  isSupportedUpload,
  moveFileSafely,
  resolveSafeRelativePhotoPath,
  toPosixRelative,
} from '../services/storage.js';
import { getOrCreateThumbnail } from '../services/thumbs.js';

const router = Router();

const stagingStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    ensureStagingDir()
      .then(({ photoDir, stagingDir }) => {
        req._photoDir = photoDir;
        req._stagingDir = stagingDir;
        cb(null, stagingDir);
      })
      .catch((err) => cb(err));
  },
  filename: (req, file, cb) => {
    if (!req._stagedPaths) {
      req._stagedPaths = [];
    }
    const ext = path.extname(path.basename(file.originalname || '')).toLowerCase() || '.bin';
    const tempName = `upload-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    const fullTempPath = path.join(req._stagingDir, tempName);
    req._stagedPaths.push(fullTempPath);
    cb(null, tempName);
  },
});

function createUploadMiddleware() {
  return multer({
    storage: stagingStorage,
    limits: {
      files: MAX_UPLOAD_FILES,
      fileSize: getMaxUploadBytes(),
    },
    fileFilter: (_req, file, cb) => {
      if (!isSupportedUpload(file.originalname, file.mimetype)) {
        const err = new Error(
          `Unsupported file "${file.originalname}". Only .jpg, .jpeg, .png, .webp, and .gif images are allowed.`,
        );
        err.status = 415;
        err.code = 'UNSUPPORTED_MEDIA_TYPE';
        return cb(err, false);
      }
      return cb(null, true);
    },
  }).array('photos', MAX_UPLOAD_FILES);
}

function parsePhotoId(rawId) {
  if (!/^\d+$/.test(rawId || '')) return null;
  const parsed = Number(rawId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function sendSafeFile(res, next, fileInfo, headers) {
  res.sendFile(
    fileInfo.filename,
    {
      root: path.dirname(fileInfo.filePath),
      dotfiles: 'deny',
      headers: {
        'Content-Type': fileInfo.contentType,
        'X-Content-Type-Options': 'nosniff',
        ...headers,
      },
    },
    (err) => {
      if (err && !res.headersSent) {
        next(err);
      }
    },
  );
}

router.get('/photos/facets', (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(getPhotoFacets());
  } catch (err) {
    next(err);
  }
});

router.get('/photos', (req, res, next) => {
  try {
    const day = typeof req.query.day === 'string' ? req.query.day.trim() : '';
    const spot = typeof req.query.spot === 'string' ? req.query.spot.trim() : '';
    const bucket = typeof req.query.bucket === 'string' ? req.query.bucket.trim() : '';
    const uploader = typeof req.query.uploader === 'string' ? req.query.uploader.trim() : '';
    const limit = req.query.limit ?? 24;
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';

    if (day && !isValidDayKey(day)) {
      return res.status(400).json({ error: `Invalid day filter "${day}".` });
    }
    if (bucket && bucket !== 'tagged' && bucket !== 'unsorted') {
      return res.status(400).json({ error: `Invalid bucket filter "${bucket}".` });
    }

    const result = queryPhotos({ day, spot, bucket, uploader, limit, cursor });
    res.set('Cache-Control', 'no-store');
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/photos', (req, res, next) => {
  const upload = createUploadMiddleware();

  upload(req, res, async (err) => {
    const stagedPaths = Array.isArray(req._stagedPaths) ? req._stagedPaths : [];

    if (err) {
      if (stagedPaths.length > 0) {
        await cleanupFiles(stagedPaths);
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({
            error: `File exceeds the ${getMaxUploadMb()} MB per-file upload limit.`,
            code: err.code,
            maxUploadMb: getMaxUploadMb(),
          });
        }
        if (err.code === 'LIMIT_FILE_COUNT') {
          return res.status(400).json({
            error: `Too many files in one upload. Maximum is ${MAX_UPLOAD_FILES} photos per batch.`,
            code: err.code,
          });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          return res.status(400).json({
            error: 'Unexpected upload field. Use the "photos" field.',
            code: err.code,
          });
        }
        return res.status(400).json({
          error: err.message || 'Invalid multipart upload.',
          code: err.code,
        });
      }

      if (err.code === 'UNSUPPORTED_MEDIA_TYPE' || err.status === 415) {
        return res.status(415).json({
          error: err.message,
          code: err.code || 'UNSUPPORTED_MEDIA_TYPE',
        });
      }

      if (err.code === 'EACCES') {
        return res.status(500).json({
          error: 'Permission denied writing to photo directory.',
          code: err.code,
        });
      }

      return next(err);
    }

    const uploadedFiles = Array.isArray(req.files) ? req.files : [];
    const uploaderName =
      typeof req.body?.uploaderName === 'string'
        ? req.body.uploaderName.trim().slice(0, 50)
        : '';
    const dayKey = typeof req.body?.dayKey === 'string' ? req.body.dayKey.trim() : '';
    const rawSpot = typeof req.body?.spot === 'string' ? req.body.spot : '';

    if (uploadedFiles.length === 0) {
      await cleanupFiles(stagedPaths);
      return res.status(400).json({
        error: 'No photos received. Attach one or more images using the "photos" field.',
      });
    }

    if (!uploaderName) {
      await cleanupFiles(stagedPaths);
      return res.status(400).json({
        error: 'uploaderName is required.',
      });
    }

    if (!isValidDayKey(dayKey)) {
      await cleanupFiles(stagedPaths);
      return res.status(400).json({
        error: 'dayKey must be one of day_0..day_10 or extras.',
      });
    }

    const photoDir = req._photoDir;
    const { spot, bucket, relativeDir } = buildUploadTarget(dayKey, rawSpot);
    const targetDir = path.join(photoDir, ...relativeDir.split('/'));
    const reservedNames = new Set();
    const movedPaths = [];

    try {
      await fs.mkdir(targetDir, { recursive: true });
      const items = [];
      const uploadedAt = new Date().toISOString();

      for (const file of uploadedFiles) {
        const finalName = await getUniqueFilename(targetDir, file.originalname, reservedNames);
        const finalPath = path.join(targetDir, finalName);

        await moveFileSafely(file.path, finalPath);
        movedPaths.push(finalPath);

        const stats = await fs.stat(finalPath);
        const relativePath = toPosixRelative(photoDir, finalPath);

        const record = insertPhotoRecord({
          filename: finalName,
          originalName: path.basename(file.originalname || finalName),
          uploaderName,
          dayKey,
          spot,
          bucket,
          relativePath,
          sizeBytes: stats.size,
          mtimeMs: stats.mtimeMs,
          uploadedAt,
        });

        items.push(record);
      }

      return res.status(201).json({
        uploadedCount: items.length,
        items,
        files: items,
      });
    } catch (moveErr) {
      await cleanupFiles([...stagedPaths, ...movedPaths]);
      if (moveErr && moveErr.code === 'EACCES') {
        return res.status(500).json({
          error: 'Permission denied writing to photo directory.',
          code: moveErr.code,
        });
      }
      return next(moveErr);
    }
  });
});

router.get('/photos/:id/file', async (req, res, next) => {
  try {
    const id = parsePhotoId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid photo ID.' });
    }

    const photo = getPhotoById(id);
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found.' });
    }

    const resolved = await resolveSafeRelativePhotoPath(photo.relativePath);
    if (resolved.error) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    return sendSafeFile(res, next, resolved, {
      'Cache-Control': 'public, max-age=3600',
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/photos/:id/thumb', async (req, res, next) => {
  try {
    const id = parsePhotoId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid photo ID.' });
    }

    const photo = getPhotoById(id);
    if (!photo) {
      return res.status(404).json({ error: 'Photo not found.' });
    }

    const resolved = await resolveSafeRelativePhotoPath(photo.relativePath);
    if (resolved.error) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    const thumb = await getOrCreateThumbnail(photo, resolved.filePath);
    if (thumb) {
      return sendSafeFile(res, next, thumb, {
        'Cache-Control': 'public, max-age=86400',
      });
    }

    return sendSafeFile(res, next, resolved, {
      'Cache-Control': 'public, max-age=86400',
      'X-Thumb-Fallback': 'original',
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
