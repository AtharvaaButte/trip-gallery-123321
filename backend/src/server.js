import os from 'node:os';
import app from './app.js';
import { getMaxUploadMb, getPhotoDir } from './services/storage.js';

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
  console.log(`  Max Upload: ${getMaxUploadMb()} MB per file`);
});
