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

export function getPhotoDir() {
  const configured = process.env.PHOTO_DIR?.trim();
  return configured || path.join(os.homedir(), 'storage/shared/temp');
}

export function isSupportedImage(filename) {
  if (!filename || filename.startsWith('.')) return false;
  const ext = path.extname(filename).toLowerCase();
  return Object.hasOwn(IMAGE_MIME_TYPES, ext);
}

export function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return IMAGE_MIME_TYPES[ext] || 'application/octet-stream';
}

function isPathInside(rootDir, targetPath) {
  const relative = path.relative(rootDir, targetPath);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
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
