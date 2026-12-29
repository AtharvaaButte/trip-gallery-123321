# trip-gallery

A monorepo containing two independent packages:

```text
trip-gallery/
├── backend/                  # Node.js + Express API (plain JS, ESM)
│   ├── src/
│   │   ├── app.js            # Express app, CORS middleware, route mounting
│   │   ├── server.js         # Entry point (binds to 0.0.0.0:PORT)
│   │   ├── routes/
│   │   │   ├── health.js     # GET /api/health
│   │   │   └── photos.js     # Placeholder (no upload logic yet)
│   │   └── services/
│   │       └── storage.js    # Placeholder (no storage logic yet)
│   ├── .env.example
│   └── package.json
├── frontend/                 # Vite + React app
│   ├── src/
│   │   ├── App.jsx           # Health Demo UI
│   │   ├── App.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js        # host: "0.0.0.0" + optional /api proxy
│   ├── .env.example
│   └── package.json
└── README.md
```

## Running in Development (Two Terminals)

Install dependencies once in each package, then start them in separate terminals.

### Terminal 1 — Backend

```bash
cd backend
npm install
npm run dev
```

The API binds to `0.0.0.0` on `process.env.PORT || 4000` and exposes:

- `GET /api/health` → `{ "status": "ok", "timestamp": "...", "uptime": 12.34 }`

Verify locally:

```bash
curl http://localhost:4000/api/health
```

Optional environment variables (see `backend/.env.example`):

- `PORT` — defaults to `4000`.
- `CORS_ORIGIN` — comma-separated list of allowed origins. When unset, request origins are reflected so local and LAN dev clients work out of the box.

### Terminal 2 — Frontend

```bash
cd frontend
npm install
npm run dev
```

Vite binds to `0.0.0.0:5173`, printing both your local and LAN URLs:

- Local: `http://localhost:5173`
- LAN: `http://<your-lan-ip>:5173`

Open the page and click **Check Health** to call the backend API.

## Configuring `VITE_API_BASE_URL`

See `frontend/.env.example`. You can override the target API base URL in `frontend/.env.local` (or inline when running Vite):

```bash
# Direct URL to a backend on localhost or a specific LAN IP
VITE_API_BASE_URL=http://192.168.1.50:4000

# Or route through Vite's built-in /api dev proxy (or same-origin in production)
VITE_API_BASE_URL=/api
```

When `VITE_API_BASE_URL` is **unset**:

- In **development** (`npm run dev`), the app calls `http://<current-hostname>:4000/api/health` (or `https://` if served over HTTPS), which works on both `localhost` and LAN devices without extra config.
- In **production builds** (`npm run build`), the app calls same-origin `/api/health`.

## Serving a Built Frontend Alongside the API (Later)

When you are ready to deploy or run everything as a single process, build the frontend and let Express serve the static bundle from `frontend/dist` alongside `/api`.

1. Build the frontend:

   ```bash
   cd frontend
   npm run build
   ```

   This generates `frontend/dist/` and defaults API calls to same-origin `/api`.

2. Update `backend/src/app.js` to serve `frontend/dist` after your `/api` routes (and before the JSON 404 handler):

   ```js
   import path from 'node:path';
   import { fileURLToPath } from 'node:url';
   import express from 'express';

   const __dirname = path.dirname(fileURLToPath(import.meta.url));
   const frontendDist = path.resolve(__dirname, '../../frontend/dist');

   // Keep API routes mounted first:
   app.use('/api', healthRouter);

   // Return JSON 404 for unknown /api routes:
   app.use('/api', (req, res) => {
     res.status(404).json({ error: 'Not found', path: req.originalUrl });
   });

   // Serve built frontend static assets and SPA fallback (Express 5 syntax):
   app.use(express.static(frontendDist));
   app.get('/{*splat}', (req, res) => {
     res.sendFile(path.join(frontendDist, 'index.html'));
   });
   ```

3. Start only the backend:

   ```bash
   cd backend
   npm start
   ```

   Both the UI and `/api/health` will then be served from `http://<host>:4000`.
