import app from './app.js';

const PORT = Number(process.env.PORT) || 4000;
const HOST = '0.0.0.0';

app.listen(PORT, HOST, () => {
  console.log(`trip-gallery backend listening on http://${HOST}:${PORT}`);
});
