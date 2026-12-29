# trip-gallery

Offline hotspot photo gallery for sharing trip photos with 6–8 family members over a local Wi-Fi hotspot — no internet required.

> **Note:** Code, configuration, and documentation are prepared for offline hotspot use. Live hotspot testing should be performed after switching back to your mobile hotspot.

## Project Structure

```text
trip-gallery/
├── backend/                     # Node.js + Express API (plain JS, ESM)
│   ├── src/
│   │   ├── app.js               # Express app, CORS middleware, route mounting
│   │   ├── server.js            # Entry point (HOST/PORT/PHOTO_DIR logging)
│   │   ├── routes/
│   │   │   ├── health.js        # GET /api/health
│   │   │   └── photos.js        # GET/POST /api/photos, GET /api/photos/:filename
│   │   └── services/
│   │       └── storage.js       # Safe directory reading, upload sanitization & traversal checks
│   ├── .env.example
│   └── package.json
├── frontend/                    # Vite + React mobile-first gallery
│   ├── src/
│   │   ├── config/
│   │   │   └── api.js           # Single API_BASE_URL helper (VITE_API_BASE_URL)
│   │   ├── components/
│   │   │   ├── Lightbox.jsx     # Full-screen viewer (next/prev, swipe, download)
│   │   │   └── UploadPanel.jsx  # Multi-photo upload picker, preview queue & progress
│   │   ├── App.jsx              # Gallery grid, count badge, refresh & states
│   │   ├── App.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js           # server.host = true, server.port = 5173
│   ├── .env.example
│   └── package.json
└── README.md
```

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns `{ status: "ok", timestamp, uptime }` |
| `GET` | `/api/photos` | Lists `.jpg`, `.jpeg`, `.png`, `.webp`, `.gif` files (case-insensitive, skips hidden files) in `PHOTO_DIR`, sorted newest first. Returns `{ photoDir, count, photos: [{ name, url, size, mtimeMs }] }`. |
| `GET` | `/api/photos/:filename` | Sanitizes with `path.basename()`, enforces path stays inside `PHOTO_DIR`, sets `Content-Type` and `Cache-Control`, and sends the image file. |
| `POST` | `/api/photos` | Accepts `multipart/form-data` with field `photos` (up to 30 files per batch). Validates `.jpg`/`.jpeg`/`.png`/`.webp`/`.gif` extensions and MIME types, enforces `MAX_UPLOAD_MB` per file, sanitizes names, avoids overwrites, creates `PHOTO_DIR` if missing, and returns `201 Created` with `{ uploadedCount, files: [{ name, url, size, mtimeMs }] }`. |

Example upload request:

```bash
curl -X POST http://<host>:4000/api/photos \
  -F "photos=@photo1.jpg" \
  -F "photos=@photo2.png"
```

Upload error status codes:

- `400` — missing `photos` field, unexpected field, or batch over 30 files
- `413` — file exceeds `MAX_UPLOAD_MB` per-file limit
- `415` — unsupported file extension or MIME type
- `500` — storage/permission or unexpected server error

## Running Backend on Android (Termux)

1. Grant Termux access to shared storage (one-time setup):

   ```bash
   termux-setup-storage
   ```

2. Install dependencies inside `backend/`:

   ```bash
   cd backend
   npm install
   ```

3. Start the backend pointing at your shared photo folder:

   ```bash
   PHOTO_DIR="$HOME/storage/shared/temp" HOST=0.0.0.0 PORT=4000 node src/server.js
   ```

   *(If `PHOTO_DIR` is omitted, it defaults to `path.join(os.homedir(), 'storage/shared/temp')`.)*

### Backend Environment Variables (`backend/.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port to listen on |
| `HOST` | `0.0.0.0` | Interface to bind (`0.0.0.0` allows hotspot clients) |
| `PHOTO_DIR` | `$HOME/storage/shared/temp` | External folder containing trip photos (e.g. `/storage/emulated/0/temp`) |
| `MAX_UPLOAD_MB` | `25` | Maximum upload size per file in MB for `POST /api/photos` |
| `CORS_ORIGIN` | *(empty)* | Optional comma-separated allowed origins; when empty, request origins are reflected for local/LAN/hotspot use |

## Running Frontend (Dev Mode)

1. Copy `frontend/.env.example` to `frontend/.env.local` and update `VITE_API_BASE_URL` to your mobile hotspot host IP after switching back to the hotspot:

   ```bash
   cd frontend
   cp .env.example .env.local
   ```

   Example `frontend/.env.local`:

   ```env
   VITE_API_BASE_URL=http://10.219.100.104:4000
   ```

   *(All `fetch()` calls and `<img src>` URLs read from `frontend/src/config/api.js`. Leave `VITE_API_BASE_URL` empty when serving the built frontend from the same origin as the API.)*

2. Install dependencies and start Vite:

   ```bash
   npm install
   npm run dev
   ```

   Vite runs with `server.host: true` and `server.port: 5173`, so devices on the hotspot can open `http://<host-ip>:5173`.

## Running Backend & Frontend on Two Terminals (Desktop Dev)

**Terminal 1 — Backend:**

```bash
cd backend
npm install
PHOTO_DIR="/path/to/your/photos" HOST=0.0.0.0 PORT=4000 node src/server.js
```

**Terminal 2 — Frontend:**

```bash
cd frontend
npm install
npm run dev
```

## Serving the Built Frontend Alongside the API (Single Process)

When you want family members to open a single URL (port `4000`):

1. Build the frontend with an empty `VITE_API_BASE_URL` so it uses same-origin `/api/...`:

   ```bash
   cd frontend
   VITE_API_BASE_URL= npm run build
   ```

2. Mount `frontend/dist` in `backend/src/app.js` after `/api` routes (before the JSON 404 handler):

   ```js
   import path from 'node:path';
   import { fileURLToPath } from 'node:url';

   const __dirname = path.dirname(fileURLToPath(import.meta.url));
   const frontendDist = path.resolve(__dirname, '../../frontend/dist');

   app.use('/api', healthRouter);
   app.use('/api', photosRouter);

   app.use('/api', (req, res) => {
     res.status(404).json({ error: 'Not found', path: req.originalUrl });
   });

   app.use(express.static(frontendDist));
   app.get('/{*splat}', (req, res) => {
     res.sendFile(path.join(frontendDist, 'index.html'));
   });
   ```

3. Run only the backend on port `4000`:

   ```bash
   cd backend
   PHOTO_DIR="$HOME/storage/shared/temp" HOST=0.0.0.0 PORT=4000 node src/server.js
   ```

## Live Hotspot Verification Checklist (Run After Switching Back)

1. Turn on the mobile hotspot and connect family devices.
2. Start the backend in Termux with `PHOTO_DIR="$HOME/storage/shared/temp" HOST=0.0.0.0 PORT=4000 node src/server.js`.
3. Update `VITE_API_BASE_URL` to the hotspot host IP shown in the startup log.
4. Check `GET http://<hotspot-ip>:4000/api/health` and `GET http://<hotspot-ip>:4000/api/photos`.
5. Open the gallery on a phone, upload a few photos, tap **Refresh**, open a photo in the lightbox, and test next/prev navigation.
