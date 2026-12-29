import crypto from 'node:crypto';

const DEFAULT_TOKEN_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const RUNTIME_SECRET = crypto.randomBytes(32);

function getSigningSecret() {
  const configured = process.env.ADMIN_TOKEN_SECRET?.trim();
  return configured ? Buffer.from(configured, 'utf8') : RUNTIME_SECRET;
}

export function getAdminPin() {
  return process.env.ADMIN_PIN?.trim() || '';
}

export function isAdminConfigured() {
  return getAdminPin().length > 0;
}

function timingSafeStringEqual(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a), 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(String(b), 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyPin(candidatePin) {
  const configuredPin = getAdminPin();
  if (!configuredPin || typeof candidatePin !== 'string') {
    return false;
  }
  const normalized = candidatePin.trim();
  if (!normalized) return false;
  return timingSafeStringEqual(normalized, configuredPin);
}

export function createAdminToken(ttlSeconds = DEFAULT_TOKEN_TTL_SECONDS) {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + ttlSeconds;
  const payload = {
    role: 'admin',
    iat: nowSec,
    exp: expSec,
    jti: crypto.randomBytes(8).toString('hex'),
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

export function verifyAdminToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  if (!timingSafeStringEqual(sigB64, expectedSigB64)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      payload.role !== 'admin' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowSec
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function requireAdmin(req, res, next) {
  if (!isAdminConfigured()) {
    return res.status(503).json({
      error: 'Admin mode is disabled. Set ADMIN_PIN on the backend server to enable it.',
      code: 'ADMIN_DISABLED',
    });
  }

  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    const verified = verifyAdminToken(token);
    if (verified) {
      req.admin = verified;
      return next();
    }
    return res.status(401).json({
      error: 'Invalid or expired admin session token.',
      code: 'INVALID_ADMIN_TOKEN',
    });
  }

  const headerPin = req.get('x-admin-pin');
  if (typeof headerPin === 'string' && headerPin.trim()) {
    if (verifyPin(headerPin)) {
      req.admin = { role: 'admin', authMethod: 'pin' };
      return next();
    }
    return res.status(401).json({
      error: 'Invalid admin PIN.',
      code: 'INVALID_ADMIN_PIN',
    });
  }

  return res.status(401).json({
    error: 'Admin authentication required.',
    code: 'ADMIN_AUTH_REQUIRED',
  });
}
