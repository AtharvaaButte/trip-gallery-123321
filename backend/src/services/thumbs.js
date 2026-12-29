import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_THUMBS_DIR = path.resolve(__dirname, '../../cache/thumbs');

let sharpLoader = undefined;

async function loadSharp() {
  if (sharpLoader !== undefined) return sharpLoader;
  try {
    const mod = await import('sharp');
    sharpLoader = mod.default || mod;
  } catch {
    sharpLoader = null;
  }
  return sharpLoader;
}

export function getThumbsDir() {
  const configured = process.env.THUMBS_DIR?.trim();
  return configured ? path.resolve(configured) : DEFAULT_THUMBS_DIR;
}

export async function getOrCreateThumbnail(photo, sourceFilePath) {
  // Keep animated GIFs as original to preserve animation.
  if (path.extname(photo.filename).toLowerCase() === '.gif') {
    return null;
  }

  const thumbsDir = getThumbsDir();
  const cacheFilename = `${photo.id}-${Math.floor(photo.mtimeMs)}.jpg`;
  const cachePath = path.join(thumbsDir, cacheFilename);

  try {
    const stats = await fs.stat(cachePath);
    if (stats.isFile() && stats.size > 0) {
      return {
        filePath: cachePath,
        filename: cacheFilename,
        contentType: 'image/jpeg',
      };
    }
  } catch {
    // Cache miss — try generating below.
  }

  const sharp = await loadSharp();
  if (!sharp) {
    return null;
  }

  try {
    await fs.mkdir(thumbsDir, { recursive: true });
    await sharp(sourceFilePath)
      .rotate()
      .resize({ width: 480, withoutEnlargement: true })
      .jpeg({ quality: 75, mozjpeg: false })
      .toFile(cachePath);

    return {
      filePath: cachePath,
      filename: cacheFilename,
      contentType: 'image/jpeg',
    };
  } catch {
    return null;
  }
}

export async function invalidateThumbnail(photoId) {
  const thumbsDir = getThumbsDir();
  const prefix = `${photoId}-`;
  try {
    const entries = await fs.readdir(thumbsDir);
    await Promise.all(
      entries
        .filter((name) => name.startsWith(prefix))
        .map(async (name) => {
          try {
            await fs.unlink(path.join(thumbsDir, name));
          } catch {
            // Ignore missing/locked cache files.
          }
        }),
    );
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return;
    }
    // Best-effort cache invalidation only.
  }
}
