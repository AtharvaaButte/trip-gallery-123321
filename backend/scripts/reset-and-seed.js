import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, getDb, getDbPath } from '../src/services/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlPath = path.join(__dirname, 'reset-and-seed.sql');

function main() {
  const db = getDb();
  const sql = fs.readFileSync(sqlPath, 'utf8');
  db.exec(sql);

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM photos').get();
  const sample = db
    .prepare('SELECT id, day_key, spot, original_name, likes_count, relative_path FROM photos LIMIT 1')
    .get();

  console.log(`Reset & seeded SQLite database: ${getDbPath()}`);
  console.log(`Total rows: ${countRow.count}`);
  console.log('Sample row:', JSON.stringify(sample));

  closeDb();
}

main();
