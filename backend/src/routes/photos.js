import path from 'node:path';
import { Router } from 'express';
import { listPhotos, resolveSafePhotoPath } from '../services/storage.js';

const router = Router();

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
