import cors from 'cors';
import express from 'express';
import healthRouter from './routes/health.js';

const app = express();

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;

// Allow configured origins, or reflect the request origin for local/LAN development.
app.use(
  cors({
    origin: allowedOrigins ?? true,
  }),
);

app.use(express.json());

app.use('/api', healthRouter);

app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    path: req.originalUrl,
  });
});

export default app;
