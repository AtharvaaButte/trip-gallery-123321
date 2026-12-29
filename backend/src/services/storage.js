import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const IMAGE_MIME_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const ALLOWED_MIME_SET = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const MAX_UPLOAD_FILES = 30;
export const DEFAULT_MAX_UPLOAD_MB = 25;

export function getPhotoDir() {
  const configured = process.env.PHOTO_DIR?.trim();
  return configured || path.join(os.homedir(), 'storage/shared/temp');
}

export function getMaxUploadMb() {
  const raw = Number(process.env.MAX_UPLOAD_MB);
  if (Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return DEFAULT_MAX_UPLOAD_MB;
}

export function getMaxUploadBytes() {
  return Math.floor(getMaxUploadMb() * 1024 * 1024);
}

export async function ensurePhotoDir() {
  const photoDir = path.resolve(getPhotoDir());
  await fs.mkdir(photoDir, { recursive: true });
  return photoDir;
}

export function isSupportedImage(filename) {
  if (!filename || filename.startsWith('.')) return false;
  const ext = path.extname(filename).toLowerCase();
  return Object.hasOwn(IMAGE_MIME_TYPES, ext);
}

export function isSupportedUpload(originalName, mimeType) {
  if (typeof originalName !== 'string' || !originalName) return false;
  const base = path.basename(originalName);
  const ext = path.extname(base).toLowerCase();
  if (!Object.hasOwn(IMAGE_MIME_TYPES, ext)) return false;

  const normalizedMime = typeof mimeType === 'string' ? mimeType.toLowerCase().split(';')[0].trim() : '';
  return ALLOWED_MIME_SET.has(normalizedMime);
}

export function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return IMAGE_MIME_TYPES[ext] || 'application/octet-stream';
}

export function sanitizeUploadFilename(originalName) {
  const base = path.basename(typeof originalName === 'string' ? originalName : '');
  const ext = path.extname(base).toLowerCase();
  const rawStem = base.slice(0, base.length - ext.length);

  let stem = rawStem
    .replace(/^\.+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');

  if (!stem) {
    stem = 'photo';
  }

  // Keep filenames concise and safe across Android/Linux/Windows filesystems.
  stem = stem.slice(0, 80);

  return `${stem}${ext}`;
}

async function fileExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function getUniqueFilename(photoDir, originalName, reservedNames = new Set()) {
  const sanitized = sanitizeUploadFilename(originalName);
  const ext = path.extname(sanitized);
  const stem = sanitized.slice(0, sanitized.length - ext.length);

  const candidateExists = async (name) =>
    reservedNames.has(name.toLowerCase()) || (await fileExists(path.join(photoDir, name)));

  if (!(await candidateExists(sanitized))) {
    reservedNames.add(sanitized.toLowerCase());
    return sanitized;
  }

  const stamp = `${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  let attempt = `${stem}-${stamp}${ext}`;
  let counter = 2;

  while (await candidateExists(attempt)) {
    attempt = `${stem}-${stamp}-${counter}${ext}`;
    counter += 1;
  }

  reservedNames.add(attempt.toLowerCase());
  return attempt;
}

function isPathInside(rootDir, targetPath) {
  const relative = path.relative(rootDir, targetPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function cleanupFiles(filePaths) {
  await Promise.all(
    filePaths.map(async (filePath) => {
      try {
        await fs.unlink(filePath);
      } catch {
        // Ignore cleanup errors for missing/already-removed files.
      }
    }),
  );
}

export async function listPhotos() {
  const photoDir = path.resolve(getPhotoDir());
  const entries = await fs.readdir(photoDir, { withFileTypes: true });

  const photos = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isSupportedImage(entry.name)) {
      continue;
    }

    const filePath = path.join(photoDir, entry.name);
    try {
      const stats = await fs.stat(filePath);
      if (!stats.isFile()) continue;

      photos.push({
        name: entry.name,
        url: `/api/photos/${encodeURIComponent(entry.name)}`,
        size: stats.size,
        mtimeMs: stats.mtimeMs,
      });
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        continue;
      }
      throw err;
    }
  }

  // Show newest photos first; break ties deterministically by filename.
  photos.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name));

  return {
    photoDir,
    count: photos.length,
    photos,
  };
}

export async function resolveSafePhotoPath(rawFilename) {
  if (typeof rawFilename !== 'string' || !rawFilename) {
    return { error: 'Invalid filename', status: 400 };
  }

  const sanitized = path.basename(rawFilename);
  if (sanitized !== rawFilename || !isSupportedImage(sanitized)) {
    return { error: 'Invalid or unsupported image filename', status: 400 };
  }

  const resolvedRoot = path.resolve(getPhotoDir());
  const candidatePath = path.resolve(resolvedRoot, sanitized);

  if (!isPathInside(resolvedRoot, candidatePath)) {
    return { error: 'Forbidden path', status: 403 };
  }

  let realRoot;
  let realTarget;
  try {
    realRoot = await fs.realpath(resolvedRoot);
    realTarget = await fs.realpath(candidatePath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return { error: 'Photo not found', status: 404 };
    }
    throw err;
  }

  if (!isPathInside(realRoot, realTarget)) {
    return { error: 'Forbidden path', status: 403 };
  }

  const stats = await fs.stat(realTarget);
  if (!stats.isFile()) {
    return { error: 'Photo not found', status: 404 };
  }

  return {
    filePath: realTarget,
    filename: sanitized,
    contentType: getMimeType(sanitized),
    size: stats.size,
    mtimeMs: stats.mtimeMs,
  };
}
