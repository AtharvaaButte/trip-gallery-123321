import os from 'node:os';
import app, { frontendServingStatus } from './app.js';
import { isAdminConfigured } from './services/adminAuth.js';
import { getDb, getDbPath } from './services/db.js';
import { getLowStorageMb, getMaxUploadMb, getPhotoDir, reconcilePhotoDir } from './services/storage.js';

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST?.trim() || '0.0.0.0';

function getLanUrls(port) {
  const interfaces = os.networkInterfaces();
  const urls = [];

  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${port}`);
      }
    }
  }

  return urls;
}

async function start() {
  getDb();

  try {
    const summary = await reconcilePhotoDir();
    if (summary.missingRoot) {
      console.log(`Reconcile skipped: PHOTO_DIR does not exist yet (${summary.photoDir})`);
    } else if (summary.imported > 0) {
      console.log(
        `Reconciled ${summary.imported} loose photo(s) into extras/Unsorted (${summary.existing} already indexed).`,
      );
    } else {
      console.log(`Reconcile complete: ${summary.existing} photo(s) indexed, 0 new.`);
    }
  } catch (err) {
    console.warn('Warning: failed to reconcile PHOTO_DIR on startup:', err.message);
  }

  app.listen(PORT, HOST, () => {
    console.log(`trip-gallery backend listening (bound to ${HOST}:${PORT}):`);
    console.log(`  Local:      http://localhost:${PORT}`);
    if (HOST === '0.0.0.0' || HOST === '::') {
      for (const url of getLanUrls(PORT)) {
        console.log(`  Network:    ${url}`);
      }
    } else if (HOST !== 'localhost' && HOST !== '127.0.0.1') {
      console.log(`  Network:    http://${HOST}:${PORT}`);
    }
    console.log(`  Photo Dir:  ${getPhotoDir()}`);
    console.log(`  DB Path:    ${getDbPath()}`);
    console.log(`  Max Upload: ${getMaxUploadMb()} MB per file`);
    console.log(`  Low Space:  ${getLowStorageMb()} MB guard threshold`);
    console.log(
      `  Admin Mode: ${isAdminConfigured() ? 'enabled (ADMIN_PIN set)' : 'disabled (ADMIN_PIN not set)'}`,
    );
    console.log(
      `  Frontend:   ${frontendServingStatus.enabled ? `enabled (${frontendServingStatus.distDir})` : `disabled (${frontendServingStatus.reason})`}`,
    );
  });
}

start().catch((err) => {
  console.error('Failed to start backend:', err);
  process.exit(1);
});
