import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import {
  MAX_UPLOAD_FILES,
  cleanupFiles,
  ensurePhotoDir,
  getMaxUploadBytes,
  getMaxUploadMb,
  getUniqueFilename,
  isSupportedUpload,
  listPhotos,
  resolveSafePhotoPath,
} from '../services/storage.js';

const router = Router();

const diskStorage = multer.diskStorage({
  destination: (req, _file, cb) => {
    ensurePhotoDir()
      .then((photoDir) => {
        req._uploadDir = photoDir;
        cb(null, photoDir);
      })
      .catch((err) => cb(err));
  },
  filename: (req, file, cb) => {
    if (!req._reservedUploadNames) {
      req._reservedUploadNames = new Set();
    }
    if (!req._writtenUploadPaths) {
      req._writtenUploadPaths = [];
    }

    const targetDir = req._uploadDir;
    getUniqueFilename(targetDir, file.originalname, req._reservedUploadNames)
      .then((finalName) => {
        req._writtenUploadPaths.push(path.join(targetDir, finalName));
        cb(null, finalName);
      })
      .catch((err) => cb(err));
  },
});

function createUploadMiddleware() {
  return multer({
    storage: diskStorage,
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

router.get('/photos', async (req, res, next) => {
  try {
    const result = await listPhotos();
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return res.status(404).json({
        error: 'Photo directory not found',
        code: err.code,
      });
    }
    if (err && err.code === 'EACCES') {
      return res.status(403).json({
        error: 'Permission denied reading photo directory',
        code: err.code,
      });
    }
    return next(err);
  }
});

router.post('/photos', (req, res, next) => {
  const upload = createUploadMiddleware();

  upload(req, res, async (err) => {
    if (err) {
      if (Array.isArray(req._writtenUploadPaths) && req._writtenUploadPaths.length > 0) {
        await cleanupFiles(req._writtenUploadPaths);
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
    if (uploadedFiles.length === 0) {
      return res.status(400).json({
        error: 'No photos received. Attach one or more images using the "photos" field.',
      });
    }

    try {
      const files = await Promise.all(
        uploadedFiles.map(async (file) => {
          const stats = await fs.stat(file.path);
          return {
            name: file.filename,
            url: `/api/photos/${encodeURIComponent(file.filename)}`,
            size: stats.size,
            mtimeMs: stats.mtimeMs,
          };
        }),
      );

      return res.status(201).json({
        uploadedCount: files.length,
        files,
      });
    } catch (statErr) {
      return next(statErr);
    }
  });
});

router.get('/photos/:filename', async (req, res, next) => {
  try {
    const resolved = await resolveSafePhotoPath(req.params.filename);
    if (resolved.error) {
      return res.status(resolved.status).json({ error: resolved.error });
    }

    res.sendFile(
      resolved.filename,
      {
        root: path.dirname(resolved.filePath),
        dotfiles: 'deny',
        headers: {
          'Content-Type': resolved.contentType,
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      },
      (err) => {
        if (err && !res.headersSent) {
          next(err);
        }
      },
    );
  } catch (err) {
    return next(err);
  }
});

export default router;
