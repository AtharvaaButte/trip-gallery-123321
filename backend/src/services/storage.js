import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { slugifySpot } from '../../../shared/itinerary.js';
import { insertPhotoIfMissing } from './db.js';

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
export const DEFAULT_LOW_STORAGE_MB = 500;

export function getPhotoDir() {
  const configured = process.env.PHOTO_DIR?.trim();
  return configured || path.join(os.homedir(), 'storage/shared/TripGallery/temp');
}

export function getLowStorageMb() {
  const raw = Number(process.env.LOW_STORAGE_MB);
  if (Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return DEFAULT_LOW_STORAGE_MB;
}

export function getLowStorageBytes() {
  return Math.floor(getLowStorageMb() * 1024 * 1024);
}

async function findExistingAncestor(targetPath) {
  let current = path.resolve(targetPath);
  while (true) {
    try {
      await fs.access(current);
      return current;
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return null;
      }
      current = parent;
    }
  }
}

export async function getDiskSpaceStats() {
  const thresholdBytes = getLowStorageBytes();
  const photoDir = path.resolve(getPhotoDir());

  if (typeof fs.statfs !== 'function') {
    return {
      freeBytes: null,
      totalBytes: null,
      lowStorage: false,
      thresholdBytes,
      supported: false,
    };
  }

  try {
    const existingPath = await findExistingAncestor(photoDir);
    if (!existingPath) {
      return {
        freeBytes: null,
        totalBytes: null,
        lowStorage: false,
        thresholdBytes,
        supported: false,
      };
    }

    const stats = await fs.statfs(existingPath);
    const blockSize = Number(stats.bsize);
    const freeBlocks = Number(stats.bavail ?? stats.bfree);
    const totalBlocks = Number(stats.blocks);

    if (
      !Number.isFinite(blockSize) ||
      !Number.isFinite(freeBlocks) ||
      !Number.isFinite(totalBlocks) ||
      blockSize <= 0
    ) {
      return {
        freeBytes: null,
        totalBytes: null,
        lowStorage: false,
        thresholdBytes,
        supported: false,
      };
    }

    const freeBytes = Math.max(0, freeBlocks * blockSize);
    const totalBytes = Math.max(0, totalBlocks * blockSize);

    return {
      freeBytes,
      totalBytes,
      lowStorage: freeBytes < thresholdBytes,
      thresholdBytes,
      supported: true,
    };
  } catch {
    return {
      freeBytes: null,
      totalBytes: null,
      lowStorage: false,
      thresholdBytes,
      supported: false,
    };
  }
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

export async function ensureStagingDir() {
  const photoDir = await ensurePhotoDir();
  const stagingDir = path.join(photoDir, '.tmp-uploads');
  await fs.mkdir(stagingDir, { recursive: true });
  return { photoDir, stagingDir };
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

  const normalizedMime =
    typeof mimeType === 'string' ? mimeType.toLowerCase().split(';')[0].trim() : '';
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

  return `${stem.slice(0, 80)}${ext}`;
}

export function buildUploadTarget(dayKey, rawSpot) {
  const trimmedSpot = typeof rawSpot === 'string' ? rawSpot.trim().slice(0, 60) : '';
  const spotSlug = slugifySpot(trimmedSpot);

  if (!trimmedSpot || !spotSlug || trimmedSpot.toLowerCase() === 'unsorted') {
    return {
      spot: 'Unsorted',
      bucket: 'unsorted',
      relativeDir: path.posix.join('unsorted', dayKey),
    };
  }

  return {
    spot: trimmedSpot,
    bucket: 'tagged',
    relativeDir: path.posix.join(dayKey, spotSlug),
  };
}

export function toPosixRelative(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

async function fileExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function getUniqueFilename(targetDir, originalName, reservedNames = new Set()) {
  const sanitized = sanitizeUploadFilename(originalName);
  const ext = path.extname(sanitized);
  const stem = sanitized.slice(0, sanitized.length - ext.length);

  const candidateExists = async (name) =>
    reservedNames.has(name.toLowerCase()) || (await fileExists(path.join(targetDir, name)));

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

export function isPathInside(rootDir, targetPath) {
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

export async function moveFileSafely(sourcePath, destinationPath) {
  try {
    await fs.rename(sourcePath, destinationPath);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      await fs.copyFile(sourcePath, destinationPath);
      await fs.unlink(sourcePath);
      return;
    }
    throw err;
  }
}

export async function resolveSafeRelativePhotoPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) {
    return { error: 'Invalid photo path', status: 400 };
  }

  const resolvedRoot = path.resolve(getPhotoDir());
  const normalizedSegments = relativePath.split('/').filter(Boolean);
  if (normalizedSegments.length === 0 || normalizedSegments.some((seg) => seg === '..' || seg.startsWith('.'))) {
    return { error: 'Forbidden path', status: 403 };
  }

  const candidatePath = path.resolve(resolvedRoot, ...normalizedSegments);
  if (!isPathInside(resolvedRoot, candidatePath)) {
    return { error: 'Forbidden path', status: 403 };
  }

  const filename = path.basename(candidatePath);
  if (!isSupportedImage(filename)) {
    return { error: 'Unsupported file type', status: 400 };
  }

  let realRoot;
  let realTarget;
  try {
    realRoot = await fs.realpath(resolvedRoot);
    realTarget = await fs.realpath(candidatePath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return { error: 'Photo file not found', status: 404 };
    }
    throw err;
  }

  if (!isPathInside(realRoot, realTarget)) {
    return { error: 'Forbidden path', status: 403 };
  }

  const stats = await fs.stat(realTarget);
  if (!stats.isFile()) {
    return { error: 'Photo file not found', status: 404 };
  }

  return {
    filePath: realTarget,
    filename,
    contentType: getMimeType(filename),
    size: stats.size,
    mtimeMs: stats.mtimeMs,
  };
}

async function scanDirectoryRecursive(rootDir, currentDir, importedAcc) {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }

    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await scanDirectoryRecursive(rootDir, fullPath, importedAcc);
      continue;
    }

    if (!entry.isFile() || !isSupportedImage(entry.name)) {
      continue;
    }

    try {
      const stats = await fs.stat(fullPath);
      if (!stats.isFile()) continue;

      const relativePath = toPosixRelative(rootDir, fullPath);
      const inserted = insertPhotoIfMissing({
        filename: entry.name,
        originalName: entry.name,
        uploaderName: 'Imported',
        dayKey: 'extras',
        spot: 'Unsorted',
        bucket: 'unsorted',
        relativePath,
        sizeBytes: stats.size,
        mtimeMs: stats.mtimeMs,
        uploadedAt: new Date(stats.mtimeMs).toISOString(),
      });

      if (inserted) {
        importedAcc.imported += 1;
      } else {
        importedAcc.existing += 1;
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      throw err;
    }
  }
}

export async function reconcilePhotoDir() {
  const photoDir = path.resolve(getPhotoDir());
  const summary = { photoDir, imported: 0, existing: 0, missingRoot: false };

  try {
    const stats = await fs.stat(photoDir);
    if (!stats.isDirectory()) {
      summary.missingRoot = true;
      return summary;
    }
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      summary.missingRoot = true;
      return summary;
    }
    throw err;
  }

  await scanDirectoryRecursive(photoDir, photoDir, summary);
  return summary;
}
