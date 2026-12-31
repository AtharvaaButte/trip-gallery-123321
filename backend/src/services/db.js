import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, '../../data/gallery.db');

let dbInstance = null;
let dbPathInUse = null;

export function getDbPath() {
  const configured = process.env.DB_PATH?.trim();
  if (!configured) return DEFAULT_DB_PATH;
  return path.resolve(configured);
}

export function getDb() {
  const targetPath = getDbPath();
  if (dbInstance && dbPathInUse === targetPath) {
    return dbInstance;
  }

  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      uploader_name TEXT NOT NULL,
      day_key TEXT NOT NULL,
      spot TEXT NOT NULL,
      bucket TEXT NOT NULL CHECK (bucket IN ('tagged', 'unsorted')),
      relative_path TEXT NOT NULL UNIQUE,
      size_bytes INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      uploaded_at TEXT NOT NULL,
      likes_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_photos_mtime_id ON photos (mtime_ms DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_photos_day_spot ON photos (day_key, spot);
    CREATE INDEX IF NOT EXISTS idx_photos_bucket ON photos (bucket);
    CREATE INDEX IF NOT EXISTS idx_photos_uploader ON photos (uploader_name);
  `);

  // Safe migration for existing databases created before likes_count existed.
  const columns = db.prepare('PRAGMA table_info(photos)').all();
  if (!columns.some((col) => col.name === 'likes_count')) {
    db.exec('ALTER TABLE photos ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0;');
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_photos_likes_id ON photos (likes_count DESC, uploaded_at DESC, id DESC);',
  );

  dbInstance = db;
  dbPathInUse = targetPath;
  return db;
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    dbPathInUse = null;
  }
}

export function serializePhotoRow(row) {
  return {
    id: row.id,
    filename: row.filename,
    name: row.filename,
    originalName: row.original_name,
    uploaderName: row.uploader_name,
    dayKey: row.day_key,
    spot: row.spot,
    bucket: row.bucket,
    relativePath: row.relative_path,
    size: row.size_bytes,
    sizeBytes: row.size_bytes,
    mtimeMs: row.mtime_ms,
    uploadedAt: row.uploaded_at,
    likes_count: Number(row.likes_count || 0),
    likesCount: Number(row.likes_count || 0),
    url: `/api/photos/${row.id}/file`,
    thumbUrl: `/api/photos/${row.id}/thumb`,
  };
}

export function insertPhotoRecord({
  filename,
  originalName,
  uploaderName,
  dayKey,
  spot,
  bucket,
  relativePath,
  sizeBytes,
  mtimeMs,
  uploadedAt,
}) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO photos (
      filename,
      original_name,
      uploader_name,
      day_key,
      spot,
      bucket,
      relative_path,
      size_bytes,
      mtime_ms,
      uploaded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    filename,
    originalName,
    uploaderName,
    dayKey,
    spot,
    bucket,
    relativePath,
    sizeBytes,
    mtimeMs,
    uploadedAt,
  );

  const id = Number(result.lastInsertRowid);
  return getPhotoById(id);
}

export function insertPhotoIfMissing(record) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO photos (
      filename,
      original_name,
      uploader_name,
      day_key,
      spot,
      bucket,
      relative_path,
      size_bytes,
      mtime_ms,
      uploaded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const result = stmt.run(
    record.filename,
    record.originalName,
    record.uploaderName,
    record.dayKey,
    record.spot,
    record.bucket,
    record.relativePath,
    record.sizeBytes,
    record.mtimeMs,
    record.uploadedAt,
  );

  return Number(result.changes) > 0;
}

export function getPhotoById(id) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  return row ? serializePhotoRow(row) : null;
}

export function updatePhotoLikes(id, action = 'like') {
  const db = getDb();
  const sql =
    action === 'unlike'
      ? 'UPDATE photos SET likes_count = MAX(0, likes_count - 1) WHERE id = ?'
      : 'UPDATE photos SET likes_count = likes_count + 1 WHERE id = ?';

  const result = db.prepare(sql).run(id);
  if (Number(result.changes) === 0) {
    return null;
  }
  return getPhotoById(id);
}

function encodeCursor(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

function decodeCursor(cursor, expectedSort) {
  if (!cursor || typeof cursor !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || !Number.isInteger(parsed.id) || parsed.id <= 0) {
      return null;
    }

    if (expectedSort === 'popular') {
      if (Number.isFinite(parsed.likesCount) && typeof parsed.uploadedAt === 'string') {
        return { sort: 'popular', likesCount: parsed.likesCount, uploadedAt: parsed.uploadedAt, id: parsed.id };
      }
      return null;
    }

    if (Number.isFinite(parsed.mtimeMs)) {
      return { sort: expectedSort, mtimeMs: parsed.mtimeMs, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

export const VALID_SORTS = new Set(['recent', 'popular', 'oldest']);

export function queryPhotos({
  day,
  spot,
  bucket,
  uploader,
  sort = 'recent',
  limit = 24,
  cursor,
} = {}) {
  const db = getDb();
  const safeSort = VALID_SORTS.has(sort) ? sort : 'recent';

  const where = [];
  const params = [];

  if (day) {
    where.push('day_key = ?');
    params.push(day);
  }
  if (spot) {
    where.push('LOWER(spot) = LOWER(?)');
    params.push(spot);
  }
  if (bucket) {
    where.push('bucket = ?');
    params.push(bucket);
  }
  if (uploader) {
    where.push('LOWER(uploader_name) = LOWER(?)');
    params.push(uploader);
  }

  const baseWhereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = db
    .prepare(`SELECT COUNT(*) AS count FROM photos ${baseWhereSql}`)
    .get(...params);
  const total = Number(totalRow?.count || 0);

  const pageWhere = [...where];
  const pageParams = [...params];
  const decodedCursor = decodeCursor(cursor, safeSort);

  if (decodedCursor) {
    if (safeSort === 'popular') {
      pageWhere.push(
        '(likes_count < ? OR (likes_count = ? AND uploaded_at < ?) OR (likes_count = ? AND uploaded_at = ? AND id < ?))',
      );
      pageParams.push(
        decodedCursor.likesCount,
        decodedCursor.likesCount,
        decodedCursor.uploadedAt,
        decodedCursor.likesCount,
        decodedCursor.uploadedAt,
        decodedCursor.id,
      );
    } else if (safeSort === 'oldest') {
      pageWhere.push('(mtime_ms > ? OR (mtime_ms = ? AND id > ?))');
      pageParams.push(decodedCursor.mtimeMs, decodedCursor.mtimeMs, decodedCursor.id);
    } else {
      pageWhere.push('(mtime_ms < ? OR (mtime_ms = ? AND id < ?))');
      pageParams.push(decodedCursor.mtimeMs, decodedCursor.mtimeMs, decodedCursor.id);
    }
  }

  const parsedLimit = Number(limit);
  const safeLimit = Number.isInteger(parsedLimit)
    ? Math.min(100, Math.max(1, parsedLimit))
    : 24;

  const orderBySql =
    safeSort === 'popular'
      ? 'ORDER BY likes_count DESC, uploaded_at DESC, id DESC'
      : safeSort === 'oldest'
        ? 'ORDER BY mtime_ms ASC, id ASC'
        : 'ORDER BY mtime_ms DESC, id DESC';

  const pageWhereSql = pageWhere.length > 0 ? `WHERE ${pageWhere.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT * FROM photos ${pageWhereSql} ${orderBySql} LIMIT ?`,
    )
    .all(...pageParams, safeLimit + 1);

  const hasMore = rows.length > safeLimit;
  const pageRows = hasMore ? rows.slice(0, safeLimit) : rows;
  const items = pageRows.map(serializePhotoRow);

  let nextCursor = null;
  if (hasMore && pageRows.length > 0) {
    const last = pageRows[pageRows.length - 1];
    nextCursor =
      safeSort === 'popular'
        ? encodeCursor({
            likesCount: Number(last.likes_count || 0),
            uploadedAt: last.uploaded_at,
            id: last.id,
          })
        : encodeCursor({ mtimeMs: last.mtime_ms, id: last.id });
  }

  return {
    items,
    nextCursor,
    total,
  };
}

export function getPhotoFacets() {
  const db = getDb();

  const uploaders = db
    .prepare(
      `SELECT uploader_name AS name, COUNT(*) AS count
       FROM photos
       GROUP BY LOWER(uploader_name)
       ORDER BY count DESC, uploader_name ASC`,
    )
    .all()
    .map((row) => ({ name: row.name, count: Number(row.count) }));

  const days = db
    .prepare(
      `SELECT day_key AS dayKey, bucket, COUNT(*) AS count
       FROM photos
       GROUP BY day_key, bucket`,
    )
    .all()
    .map((row) => ({ dayKey: row.dayKey, bucket: row.bucket, count: Number(row.count) }));

  const spots = db
    .prepare(
      `SELECT day_key AS dayKey, spot, COUNT(*) AS count
       FROM photos
       GROUP BY day_key, LOWER(spot)
       ORDER BY day_key ASC, count DESC, spot ASC`,
    )
    .all()
    .map((row) => ({ dayKey: row.dayKey, spot: row.spot, count: Number(row.count) }));

  return { uploaders, days, spots };
}

export function getPhotoCount() {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS count FROM photos').get();
  return Number(row?.count || 0);
}

export function getAdminSummary() {
  const db = getDb();

  const totalRow = db.prepare('SELECT COUNT(*) AS count FROM photos').get();
  const total = Number(totalRow?.count || 0);

  const bucketRows = db
    .prepare('SELECT bucket, COUNT(*) AS count FROM photos GROUP BY bucket')
    .all();

  const byBucket = { tagged: 0, unsorted: 0 };
  for (const row of bucketRows) {
    if (row.bucket === 'tagged' || row.bucket === 'unsorted') {
      byBucket[row.bucket] = Number(row.count);
    }
  }

  const dayRows = db
    .prepare(
      `SELECT day_key AS dayKey,
              COUNT(*) AS total,
              SUM(CASE WHEN bucket = 'tagged' THEN 1 ELSE 0 END) AS tagged,
              SUM(CASE WHEN bucket = 'unsorted' THEN 1 ELSE 0 END) AS unsorted
       FROM photos
       GROUP BY day_key
       ORDER BY day_key ASC`,
    )
    .all();

  const byDay = dayRows.map((row) => ({
    dayKey: row.dayKey,
    total: Number(row.total),
    tagged: Number(row.tagged || 0),
    unsorted: Number(row.unsorted || 0),
  }));

  const spotRows = db
    .prepare(
      `SELECT day_key AS dayKey,
              spot,
              bucket,
              COUNT(*) AS count
       FROM photos
       GROUP BY day_key, LOWER(spot), bucket
       ORDER BY day_key ASC, count DESC, spot ASC`,
    )
    .all();

  const bySpot = spotRows.map((row) => ({
    dayKey: row.dayKey,
    spot: row.spot,
    bucket: row.bucket,
    count: Number(row.count),
  }));

  return {
    total,
    byBucket,
    byDay,
    bySpot,
  };
}

export function applyPhotoMovesTransaction(updates) {
  if (!Array.isArray(updates) || updates.length === 0) {
    return [];
  }

  const db = getDb();
  const updateStmt = db.prepare(`
    UPDATE photos
    SET day_key = ?,
        spot = ?,
        bucket = ?,
        filename = ?,
        relative_path = ?,
        size_bytes = ?,
        mtime_ms = ?
    WHERE id = ?
  `);

  const selectStmt = db.prepare('SELECT * FROM photos WHERE id = ?');

  db.exec('BEGIN IMMEDIATE;');
  try {
    const updatedItems = [];
    for (const u of updates) {
      updateStmt.run(
        u.dayKey,
        u.spot,
        u.bucket,
        u.filename,
        u.relativePath,
        u.sizeBytes,
        u.mtimeMs,
        u.id,
      );
      const row = selectStmt.get(u.id);
      if (row) {
        updatedItems.push(serializePhotoRow(row));
      }
    }
    db.exec('COMMIT;');
    return updatedItems;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction already closed.
    }
    throw err;
  }
}

export function deletePhotosTransaction(ids) {
  if (!Array.isArray(ids) || ids.length === 0) {
    return [];
  }

  const db = getDb();
  const deleteStmt = db.prepare('DELETE FROM photos WHERE id = ?');

  db.exec('BEGIN IMMEDIATE;');
  try {
    const deletedIds = [];
    for (const id of ids) {
      const result = deleteStmt.run(id);
      if (Number(result.changes) > 0) {
        deletedIds.push(id);
      }
    }
    db.exec('COMMIT;');
    return deletedIds;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction already closed.
    }
    throw err;
  }
}
