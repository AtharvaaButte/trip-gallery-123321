import cors from 'cors';
import express from 'express';
import adminRouter from './routes/admin.js';
import healthRouter from './routes/health.js';
import photosRouter from './routes/photos.js';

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
