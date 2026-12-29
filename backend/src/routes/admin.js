import { Router } from 'express';
import { getAdminSummary, getPhotoCount } from '../services/db.js';
import {
  createAdminToken,
  isAdminConfigured,
  requireAdmin,
  verifyPin,
} from '../services/adminAuth.js';
import { getDiskSpaceStats } from '../services/storage.js';

const router = Router();

router.post('/auth', (req, res) => {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      error: 'Admin mode is disabled. Set ADMIN_PIN on the backend server to enable it.',
      code: 'ADMIN_DISABLED',
    });
  }

  const pin = typeof req.body?.pin === 'string' ? req.body.pin : String(req.body?.pin ?? '');
  if (!pin.trim()) {
    return res.status(400).json({ error: 'PIN is required.' });
  }

  if (!verifyPin(pin)) {
    return res.status(401).json({ error: 'Incorrect admin PIN.', code: 'INVALID_ADMIN_PIN' });
  }

  const { token, expiresAt } = createAdminToken();
  return res.json({
    ok: true,
    token,
    expiresAt,
  });
});

router.get('/summary', requireAdmin, (_req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json(getAdminSummary());
  } catch (err) {
    next(err);
  }
});

router.get('/health', requireAdmin, async (_req, res, next) => {
  try {
    const photoCount = getPhotoCount();
    const disk = await getDiskSpaceStats();
    res.set('Cache-Control', 'no-store');
    res.json({
      photoCount,
      freeBytes: disk.freeBytes,
      totalBytes: disk.totalBytes,
      lowStorage: disk.lowStorage,
      thresholdBytes: disk.thresholdBytes,
      supported: disk.supported,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
