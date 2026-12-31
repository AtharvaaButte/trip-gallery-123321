import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { isValidDayKey } from '../../../shared/itinerary.js';
import {
  VALID_SORTS,
  applyPhotoMovesTransaction,
  deletePhotosTransaction,
  getPhotoById,
  getPhotoFacets,
  insertPhotoRecord,
  queryPhotos,
  updatePhotoLikes,
} from '../services/db.js';
import { requireAdmin } from '../services/adminAuth.js';
import {
  MAX_UPLOAD_FILES,
  buildUploadTarget,
  cleanupFiles,
  ensurePhotoDir,
  ensureStagingDir,
  getDiskSpaceStats,
  getLowStorageMb,
  getMaxUploadBytes,
  getMaxUploadMb,
  getUniqueFilename,
  isSupportedUpload,
  moveFileSafely,
  resolveSafeRelativePhotoPath,
  toPosixRelative,
} from '../services/storage.js';
import { getOrCreateThumbnail, invalidateThumbnail } from '../services/thumbs.js';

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
    const sort = typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : 'recent';
    const limit = req.query.limit ?? 24;
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';

    if (day && !isValidDayKey(day)) {
      return res.status(400).json({ error: `Invalid day filter "${day}".` });
    }
    if (bucket && bucket !== 'tagged' && bucket !== 'unsorted') {
      return res.status(400).json({ error: `Invalid bucket filter "${bucket}".` });
    }
    if (sort && !VALID_SORTS.has(sort)) {
      return res.status(400).json({ error: `Invalid sort option "${sort}". Use recent, popular, or oldest.` });
    }

    const result = queryPhotos({ day, spot, bucket, uploader, sort: sort || 'recent', limit, cursor });
    res.set('Cache-Control', 'no-store');
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/photos', async (req, res, next) => {
  try {
    const disk = await getDiskSpaceStats();
    if (disk.supported && disk.lowStorage) {
      return res.status(507).json({
        error: `Hotspot phone storage is low (below ${getLowStorageMb()} MB free). Free space before uploading.`,
        code: 'INSUFFICIENT_STORAGE',
        freeBytes: disk.freeBytes,
        thresholdBytes: disk.thresholdBytes,
      });
    }
  } catch {
    // Do not block uploads if statfs probing unexpectedly fails.
  }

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

router.patch('/photos/bulk-spot', requireAdmin, async (req, res, next) => {
  const rawIds = req.body?.photoIds;
  const rawSpot = typeof req.body?.spot === 'string' ? req.body.spot : '';

  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ error: 'photoIds must be a non-empty array of photo IDs.' });
  }

  const seenIds = new Set();
  const photoIds = [];
  const errors = [];

  for (const rawId of rawIds) {
    const parsed = Number(rawId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      errors.push({ photoId: rawId, error: 'Invalid photo ID.' });
      continue;
    }
    if (!seenIds.has(parsed)) {
      seenIds.add(parsed);
      photoIds.push(parsed);
    }
  }

  if (photoIds.length === 0) {
    return res.status(400).json({
      error: 'No valid photo IDs provided.',
      updatedCount: 0,
      items: [],
      errors,
    });
  }

  const photoDir = await ensurePhotoDir();
  const reservedByDir = new Map();
  const movedDiskOps = [];
  const dbUpdates = [];

  for (const id of photoIds) {
    const photo = getPhotoById(id);
    if (!photo) {
      errors.push({ photoId: id, error: 'Photo not found.' });
      continue;
    }

    const resolved = await resolveSafeRelativePhotoPath(photo.relativePath);
    if (resolved.error) {
      errors.push({ photoId: id, error: resolved.error });
      continue;
    }

    const { spot, bucket, relativeDir } = buildUploadTarget(photo.dayKey, rawSpot);
    const currentDir = path.posix.dirname(photo.relativePath);
    const sameDirectory = currentDir === relativeDir;

    if (!reservedByDir.has(relativeDir)) {
      reservedByDir.set(relativeDir, new Set());
    }
    const reservedNames = reservedByDir.get(relativeDir);

    if (sameDirectory) {
      reservedNames.add(photo.filename.toLowerCase());
      dbUpdates.push({
        id: photo.id,
        dayKey: photo.dayKey,
        spot,
        bucket,
        filename: photo.filename,
        relativePath: photo.relativePath,
        sizeBytes: resolved.size,
        mtimeMs: resolved.mtimeMs,
      });
      continue;
    }

    try {
      const destDir = path.join(photoDir, ...relativeDir.split('/'));
      await fs.mkdir(destDir, { recursive: true });

      const finalName = await getUniqueFilename(destDir, photo.filename, reservedNames);
      const destPath = path.join(destDir, finalName);

      await moveFileSafely(resolved.filePath, destPath);
      movedDiskOps.push({
        photoId: photo.id,
        sourcePath: resolved.filePath,
        destPath,
      });

      const destStats = await fs.stat(destPath);
      const newRelativePath = toPosixRelative(photoDir, destPath);

      dbUpdates.push({
        id: photo.id,
        dayKey: photo.dayKey,
        spot,
        bucket,
        filename: finalName,
        relativePath: newRelativePath,
        sizeBytes: destStats.size,
        mtimeMs: destStats.mtimeMs,
      });
    } catch (moveErr) {
      errors.push({
        photoId: id,
        error: moveErr?.message || 'Failed to rename spot folder for photo.',
      });
    }
  }

  if (dbUpdates.length === 0) {
    return res.status(errors.length > 0 ? 404 : 200).json({
      updatedCount: 0,
      items: [],
      errors,
    });
  }

  try {
    const items = applyPhotoMovesTransaction(dbUpdates);
    await Promise.all(movedDiskOps.map((op) => invalidateThumbnail(op.photoId)));

    return res.status(200).json({
      updatedCount: items.length,
      items,
      errors,
    });
  } catch (dbErr) {
    for (let i = movedDiskOps.length - 1; i >= 0; i -= 1) {
      const op = movedDiskOps[i];
      try {
        await moveFileSafely(op.destPath, op.sourcePath);
      } catch (rollbackErr) {
        console.error(
          `Failed to roll back moved file ${op.destPath} -> ${op.sourcePath}:`,
          rollbackErr,
        );
      }
    }
    return next(dbErr);
  }
});

router.post('/photos/move', requireAdmin, async (req, res, next) => {
  const rawIds = req.body?.photoIds;
  const targetDay = typeof req.body?.targetDay === 'string' ? req.body.targetDay.trim() : '';
  const targetSpot = typeof req.body?.targetSpot === 'string' ? req.body.targetSpot : '';

  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ error: 'photoIds must be a non-empty array of photo IDs.' });
  }

  if (!isValidDayKey(targetDay)) {
    return res.status(400).json({ error: 'targetDay must be one of day_0..day_10 or extras.' });
  }

  const seenIds = new Set();
  const photoIds = [];
  const errors = [];

  for (const rawId of rawIds) {
    const parsed = Number(rawId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      errors.push({ photoId: rawId, error: 'Invalid photo ID.' });
      continue;
    }
    if (!seenIds.has(parsed)) {
      seenIds.add(parsed);
      photoIds.push(parsed);
    }
  }

  if (photoIds.length === 0) {
    return res.status(400).json({
      error: 'No valid photo IDs provided.',
      movedCount: 0,
      items: [],
      errors,
    });
  }

  const { spot, bucket, relativeDir } = buildUploadTarget(targetDay, targetSpot);
  const photoDir = await ensurePhotoDir();
  const destDir = path.join(photoDir, ...relativeDir.split('/'));
  await fs.mkdir(destDir, { recursive: true });

  const reservedNames = new Set();
  const movedDiskOps = [];
  const dbUpdates = [];

  for (const id of photoIds) {
    const photo = getPhotoById(id);
    if (!photo) {
      errors.push({ photoId: id, error: 'Photo not found.' });
      continue;
    }

    const resolved = await resolveSafeRelativePhotoPath(photo.relativePath);
    if (resolved.error) {
      errors.push({ photoId: id, error: resolved.error });
      continue;
    }

    const currentDir = path.posix.dirname(photo.relativePath);
    const sameDirectory = currentDir === relativeDir;

    if (sameDirectory) {
      reservedNames.add(photo.filename.toLowerCase());
      dbUpdates.push({
        id: photo.id,
        dayKey: targetDay,
        spot,
        bucket,
        filename: photo.filename,
        relativePath: photo.relativePath,
        sizeBytes: resolved.size,
        mtimeMs: resolved.mtimeMs,
      });
      continue;
    }

    try {
      const finalName = await getUniqueFilename(destDir, photo.filename, reservedNames);
      const destPath = path.join(destDir, finalName);

      await moveFileSafely(resolved.filePath, destPath);
      movedDiskOps.push({
        photoId: photo.id,
        sourcePath: resolved.filePath,
        destPath,
      });

      const destStats = await fs.stat(destPath);
      const newRelativePath = toPosixRelative(photoDir, destPath);

      dbUpdates.push({
        id: photo.id,
        dayKey: targetDay,
        spot,
        bucket,
        filename: finalName,
        relativePath: newRelativePath,
        sizeBytes: destStats.size,
        mtimeMs: destStats.mtimeMs,
      });
    } catch (moveErr) {
      errors.push({
        photoId: id,
        error: moveErr?.message || 'Failed to move photo file on disk.',
      });
    }
  }

  if (dbUpdates.length === 0) {
    return res.status(errors.length > 0 ? 404 : 200).json({
      movedCount: 0,
      items: [],
      errors,
    });
  }

  try {
    const items = applyPhotoMovesTransaction(dbUpdates);

    // Best-effort cache invalidation after commit.
    await Promise.all(movedDiskOps.map((op) => invalidateThumbnail(op.photoId)));

    return res.status(200).json({
      movedCount: items.length,
      items,
      errors,
    });
  } catch (dbErr) {
    // Roll back every file moved on disk if the SQLite transaction fails.
    for (let i = movedDiskOps.length - 1; i >= 0; i -= 1) {
      const op = movedDiskOps[i];
      try {
        await moveFileSafely(op.destPath, op.sourcePath);
      } catch (rollbackErr) {
        console.error(
          `Failed to roll back moved file ${op.destPath} -> ${op.sourcePath}:`,
          rollbackErr,
        );
      }
    }
    return next(dbErr);
  }
});

async function executePhotoDeletes(rawIds) {
  const seenIds = new Set();
  const photoIds = [];
  const errors = [];

  for (const rawId of rawIds) {
    const parsed = Number(rawId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      errors.push({ photoId: rawId, error: 'Invalid photo ID.' });
      continue;
    }
    if (!seenIds.has(parsed)) {
      seenIds.add(parsed);
      photoIds.push(parsed);
    }
  }

  const readyToDelete = [];

  for (const id of photoIds) {
    const photo = getPhotoById(id);
    if (!photo) {
      errors.push({ photoId: id, error: 'Photo not found.' });
      continue;
    }

    const resolved = await resolveSafeRelativePhotoPath(photo.relativePath);
    if (resolved.error) {
      // Allow deleting stale DB rows whose underlying file is already missing on disk.
      if (resolved.status === 404) {
        readyToDelete.push({ id: photo.id, filePath: null });
        continue;
      }
      errors.push({ photoId: id, error: resolved.error });
      continue;
    }

    readyToDelete.push({ id: photo.id, filePath: resolved.filePath });
  }

  if (readyToDelete.length === 0) {
    return {
      deletedCount: 0,
      deletedIds: [],
      errors,
    };
  }

  const deletedIds = deletePhotosTransaction(readyToDelete.map((entry) => entry.id));
  const deletedIdSet = new Set(deletedIds);

  for (const entry of readyToDelete) {
    if (!deletedIdSet.has(entry.id)) continue;

    if (entry.filePath) {
      try {
        await fs.unlink(entry.filePath);
      } catch (unlinkErr) {
        if (!unlinkErr || unlinkErr.code !== 'ENOENT') {
          errors.push({
            photoId: entry.id,
            error: unlinkErr?.message || 'Deleted from database, but failed to remove file.',
          });
        }
      }
    }

    await invalidateThumbnail(entry.id);
  }

  return {
    deletedCount: deletedIds.length,
    deletedIds,
    errors,
  };
}

router.post('/photos/delete', requireAdmin, async (req, res, next) => {
  const rawIds = req.body?.photoIds;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ error: 'photoIds must be a non-empty array of photo IDs.' });
  }

  try {
    const result = await executePhotoDeletes(rawIds);
    const status =
      result.deletedCount === 0 && result.errors.length > 0 ? 404 : 200;
    return res.status(status).json(result);
  } catch (err) {
    return next(err);
  }
});

router.delete('/photos/:id', requireAdmin, async (req, res, next) => {
  const id = parsePhotoId(req.params.id);
  if (!id) {
    return res.status(400).json({ error: 'Invalid photo ID.' });
  }

  try {
    const result = await executePhotoDeletes([id]);
    if (result.deletedCount === 0) {
      const firstError = result.errors[0]?.error || 'Photo not found.';
      const status = firstError === 'Forbidden path' ? 403 : 404;
      return res.status(status).json({ error: firstError, ...result });
    }
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/photos/:id/like', (req, res, next) => {
  try {
    const id = parsePhotoId(req.params.id);
    if (!id) {
      return res.status(400).json({ error: 'Invalid photo ID.' });
    }

    const rawAction = typeof req.body?.action === 'string' ? req.body.action.trim().toLowerCase() : 'like';
    if (rawAction !== 'like' && rawAction !== 'unlike') {
      return res.status(400).json({ error: 'Invalid action. Use "like" or "unlike".' });
    }

    const updated = updatePhotoLikes(id, rawAction);
    if (!updated) {
      return res.status(404).json({ error: 'Photo not found.' });
    }

    return res.status(200).json({
      id: updated.id,
      likes_count: updated.likes_count,
      likesCount: updated.likesCount,
      photo: updated,
    });
  } catch (err) {
    return next(err);
  }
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
