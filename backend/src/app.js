import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import adminRouter from './routes/admin.js';
import healthRouter from './routes/health.js';
import photosRouter from './routes/photos.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const FRONTEND_DIST_DIR = path.resolve(__dirname, '../../frontend/dist');
const FRONTEND_INDEX_FILE = path.join(FRONTEND_DIST_DIR, 'index.html');

const serveFrontendFlag = process.env.SERVE_FRONTEND?.trim().toLowerCase();
const serveFrontendDisabled = serveFrontendFlag === 'false' || serveFrontendFlag === '0';
const frontendDistExists = fs.existsSync(FRONTEND_INDEX_FILE);

export const frontendServingStatus = {
  enabled: !serveFrontendDisabled && frontendDistExists,
  distDir: FRONTEND_DIST_DIR,
  reason: serveFrontendDisabled
    ? 'disabled via SERVE_FRONTEND=false'
    : frontendDistExists
      ? 'serving frontend/dist'
      : 'frontend/dist/index.html not found',
};

const app = express();

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;

// Allow configured origins, or reflect the request origin for local/LAN/hotspot use.
app.use(
  cors({
    origin: allowedOrigins ?? true,
  }),
);

app.use(express.json());

app.use('/api', healthRouter);
app.use('/api/admin', adminRouter);
app.use('/api', photosRouter);

// Keep unmatched /api/* paths returning JSON 404 even when serving the SPA.
app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'Not found',
    path: req.originalUrl,
  });
});

if (frontendServingStatus.enabled) {
  app.use(express.static(FRONTEND_DIST_DIR));

  // SPA fallback for non-API GET requests (Express 5 wildcard syntax).
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(FRONTEND_INDEX_FILE);
  });
}

app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    path: req.originalUrl,
  });
});

app.use((err, req, res, _next) => {
  console.error('Unhandled backend error:', err);
  if (res.headersSent) {
    return;
  }
  res.status(err.status || 500).json({
    error: 'Internal server error',
  });
});

export default app;
