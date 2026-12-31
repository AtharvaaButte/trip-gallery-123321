-- Reset all rows in gallery.db (preserving schema) and seed one fresh D0 record.
-- Usage: sqlite3 backend/data/gallery.db < backend/scripts/reset-and-seed.sql

BEGIN TRANSACTION;

DELETE FROM photos;
DELETE FROM sqlite_sequence WHERE name = 'photos';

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
  uploaded_at,
  likes_count
) VALUES (
  'sample-d0-diu-drive.jpg',
  'Diu Drive — Comfy Travel Set',
  'Trip Host',
  'day_0',
  'Diu Drive',
  'tagged',
  'day_0/diu-drive/sample-d0-diu-drive.jpg',
  0,
  strftime('%s', '2026-12-31T08:00:00Z') * 1000,
  '2026-12-31T08:00:00.000Z',
  0
);

COMMIT;
