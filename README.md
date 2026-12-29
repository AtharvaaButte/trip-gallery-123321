# trip-gallery

Offline hotspot photo gallery for sharing trip photos with 6–8 family members over a local Wi-Fi hotspot — powered by Node.js/Express, built-in SQLite (`node:sqlite`), and a mobile-first React (Vite) frontend.

> **Note:** No live mobile hotspot testing is assumed during setup. Pull the latest changes and run/verify once connected back to your mobile hotspot.

## Project Structure

```text
trip-gallery/
├── shared/
│   ├── itinerary.js             # Trip days (day_0..day_10 + extras) and exact spots
│   └── package.json             # ESM marker
├── backend/                     # Node.js + Express API (requires Node 22.13+ / 24+)
│   ├── src/
│   │   ├── app.js               # Express app, CORS middleware, route mounting
│   │   ├── server.js            # Initializes SQLite, reconciles loose files, binds HOST:PORT
│   │   ├── routes/
│   │   │   ├── health.js        # GET /api/health
│   │   │   ├── admin.js         # POST /api/admin/auth, GET /api/admin/summary
│   │   │   └── photos.js        # GET/POST /api/photos, /move, /delete, /:id, /facets, /file, /thumb
│   │   └── services/
│   │       ├── adminAuth.js     # ADMIN_PIN verification & HMAC-signed Bearer token middleware
│   │       ├── db.js            # SQLite schema, filters, pagination, summary & move transaction
│   │       ├── storage.js       # Safe upload staging, folder routing, reconcile & traversal guards
│   │       └── thumbs.js        # Cached thumbnails & invalidation on move
│   ├── .env.example
│   └── package.json
├── frontend/                    # Vite + React mobile-first gallery
│   ├── src/
│   │   ├── config/
│   │   │   └── api.js           # Single API_BASE_URL helper (VITE_API_BASE_URL)
│   │   ├── components/
│   │   │   ├── AdminPinModal.jsx # PIN unlock modal for Admin mode
│   │   │   ├── Lightbox.jsx     # Full-screen viewer (tags, swipe, next/prev, Save)
│   │   │   ├── MoveBar.jsx      # Sticky bottom Move-to & Delete action bar in Admin mode
│   │   │   └── UploadPanel.jsx  # Day/Spot form, uploader chip, previews & progress
│   │   ├── hooks/
│   │   │   └── useTapUnlock.js  # Reusable multi-tap unlock handler
│   │   ├── App.jsx              # Gallery, filters, Admin mode & uploader modal
│   │   ├── App.css
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js           # server.host = true, server.port = 5173, fs.allow: ['..']
│   ├── .env.example
│   └── package.json
└── README.md
```

## Trip Itinerary (`shared/itinerary.js`)

| Key | Spots |
| --- | --- |
| `day_0` | Kopar Khairane |
| `day_1` | Gangeshwar Temple, Somnath, Junagadh / Girnar |
| `day_2` | Girnar Trek |
| `day_3` | Dwarka, Bet Dwarka |
| `day_4` | Bhuj, Dholavira, White Rann |
| `day_5` | Rani Ki Vav, Modhera, Adalaj, Akshardham |
| `day_6` | Pavagadh, Vadodara, Kuber Bhandari, Nilkanthdham |
| `day_7` | Statue of Unity |
| `day_8` | Ujjain, Sarafa Bazar, Omkareshwar |
| `day_9` | Omkareshwar, Ghrishneshwar |
| `day_10` | Ellora Caves, Kopar Khairane |
| `extras` | *(custom optional spot)* |

## Storage Layout & SQLite

- **Root folder (`PHOTO_DIR`):** defaults to `~/storage/shared/TripGallery/temp`.
- **Tagged upload (`spot` provided):** saved under `<PHOTO_DIR>/<dayKey>/<spot-slug>/` with `bucket = 'tagged'`.
- **Unsorted upload (`spot` blank/omitted):** saved under `<PHOTO_DIR>/unsorted/<dayKey>/` with `spot = 'Unsorted'`, `bucket = 'unsorted'`.
- **Startup reconcile:** recursively scans `PHOTO_DIR` (skipping dotfiles and `.tmp-uploads/`) and imports any loose image files not already indexed with `day_key = 'extras'`, `spot = 'Unsorted'`, `bucket = 'unsorted'`, `uploader_name = 'Imported'`.
- **Database (`DB_PATH`):** defaults to `backend/data/gallery.db` (`photos` table using built-in `node:sqlite`, so no native C++ build is needed on Termux).
- **Thumbnails:** cached in `backend/cache/thumbs/`. If optional `sharp` is installed, generates resized 480px JPEG thumbnails; otherwise safely falls back to serving the original image with `X-Thumb-Fallback: original` and long cache headers.

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns `{ status: "ok", timestamp, uptime }` |
| `GET` | `/api/photos` | Filterable, cursor-paginated listing. Query params: `day`, `spot`, `bucket` (`tagged` \| `unsorted`), `uploader`, `limit` (default `24`, max `100`), `cursor`. Returns `{ items, nextCursor, total }`. |
| `GET` | `/api/photos/facets` | Returns `{ uploaders, days, spots }` counts for filter pills. |
| `POST` | `/api/photos` | `multipart/form-data` upload. Requires `uploaderName`, `dayKey` (`day_0`..`day_10` or `extras`), and `photos` files (up to 30/batch). Optional `spot`. Returns `201 Created` with `{ uploadedCount, items, files }`. |
| `GET` | `/api/photos/:id/file` | Serves original image by SQLite `id` (path-traversal guarded). |
| `GET` | `/api/photos/:id/thumb` | Serves cached thumbnail from `backend/cache/thumbs/` (or original fallback). |
| `POST` | `/api/admin/auth` | Verifies `{ pin }` against `ADMIN_PIN` (constant-time compare) and returns a short-lived HMAC-signed `{ token, expiresAt }`. Returns `503` if `ADMIN_PIN` is unset. |
| `GET` | `/api/admin/summary` | *(Admin auth required)* Returns `{ total, byBucket, byDay, bySpot }` counts from SQLite. |
| `GET` | `/api/admin/health` | *(Admin auth required)* Returns `{ photoCount, freeBytes, totalBytes, lowStorage, thresholdBytes, supported }` via `fs.statfs` on `PHOTO_DIR` (graceful fallback if unsupported). |
| `PATCH` | `/api/photos/bulk-spot` | *(Admin auth required)* Updates `{ photoIds, spot }` keeping each photo in its existing `day_key` folder, moving files safely into `<dayKey>/<spot-slug>/` (or `unsorted/<dayKey>/` when blank), updating SQLite in a transaction, and invalidating cached thumbnails. |
| `POST` | `/api/photos/move` | *(Admin auth required)* Moves `{ photoIds, targetDay, targetSpot? }` safely between `<PHOTO_DIR>/<dayKey>/<spot-slug>/` and `<PHOTO_DIR>/unsorted/<dayKey>/`, deduplicates filenames, updates SQLite inside a transaction (rolling back moved files on DB error), invalidates cached thumbnails, and returns `{ movedCount, items, errors }`. |
| `DELETE` | `/api/photos/:id` | *(Admin auth required)* Deletes a single photo row from SQLite, removes its file from `PHOTO_DIR` (path-traversal guarded; missing files ignored gracefully), and clears its cached thumbnail. |
| `POST` | `/api/photos/delete` | *(Admin auth required)* Bulk-deletes `{ photoIds: number[] }` inside a SQLite transaction, removes files safely from `PHOTO_DIR`, clears cached thumbnails, and returns `{ deletedCount, deletedIds, errors }`. |

Admin endpoints accept either `Authorization: Bearer <token>` (from `POST /api/admin/auth`) or `x-admin-pin: <pin>`. If `ADMIN_PIN` is unset on the server, all admin routes fail closed with `503 Service Unavailable`.

> **Admin access (UI):** No Admin button is shown in the header. Tap the **Recent** tab 5 times quickly to open the PIN prompt (`ADMIN_PIN`). Use **Exit Admin** in the Admin bar to lock back to normal mode.

Example upload:

```bash
curl -X POST http://<host>:4000/api/photos \
  -F "uploaderName=Atharva" \
  -F "dayKey=day_1" \
  -F "spot=Somnath" \
  -F "photos=@somnath1.jpg"
```

## Running Backend on Android (Termux)

1. Grant storage access once:

   ```bash
   termux-setup-storage
   ```

2. Install dependencies (Node.js 22.13+ or 24+ required for built-in `node:sqlite`):

   ```bash
   cd backend
   npm install
   ```

3. Start the backend:

   ```bash
   PHOTO_DIR="$HOME/storage/shared/TripGallery/temp" ADMIN_PIN="your-pin" HOST=0.0.0.0 PORT=4000 node src/server.js
   ```

### Backend Environment Variables (`backend/.env.example`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port to listen on |
| `HOST` | `0.0.0.0` | Bind address (`0.0.0.0` exposes to hotspot clients) |
| `PHOTO_DIR` | `$HOME/storage/shared/TripGallery/temp` | Root media directory |
| `DB_PATH` | `backend/data/gallery.db` | SQLite database file path |
| `MAX_UPLOAD_MB` | `25` | Per-file upload limit in MB |
| `LOW_STORAGE_MB` | `500` | Minimum free disk space threshold (MB); `POST /api/photos` returns HTTP `507` when free space drops below this |
| `ADMIN_PIN` | *(empty — disabled)* | PIN required for Admin mode (`POST /api/admin/auth`, `GET /api/admin/summary`, `POST /api/photos/move`). Fails closed with `503` when empty. |
| `CORS_ORIGIN` | *(empty)* | Comma-separated allowed origins (reflects request origin when empty) |

## Running Frontend (Vite + React)

1. Copy `frontend/.env.example` to `frontend/.env.local` and set `VITE_API_BASE_URL` to your hotspot host IP after switching back to the hotspot:

   ```bash
   cd frontend
   cp .env.example .env.local
   ```

2. Install dependencies and start dev mode:

   ```bash
   npm install
   npm run dev
   ```

   Vite runs with `server.host: true` and `server.port: 5173`. All requests and image URLs go through `frontend/src/config/api.js`.

## Frontend Features

- **Remembered uploader name:** saved once in `localStorage` with a quick Edit button.
- **Upload form:** required Day selector (`day_0`..`day_10` + `extras`), optional Spot dropdown (populated from `shared/itinerary.js`) plus optional custom spot input (blank saves as `Unsorted`), multi-file preview queue, progress bar, and inline status banners.
- **Gallery:** Recent view and Extras/Unsorted tab, Day/Spot/Uploader filter pills, cursor-based **Load more** pagination, cached thumbnail grid, and full-screen lightbox with swipe, keyboard navigation, metadata tags, and **Save**.

## Serving Built Frontend from Express (Single Process)

Build with an empty `VITE_API_BASE_URL` so the bundle uses same-origin `/api/...`:

```bash
cd frontend
VITE_API_BASE_URL= npm run build
```

Then mount `frontend/dist` in `backend/src/app.js` after `/api` routes with Express 5 SPA fallback (`app.get('/{*splat}', ...)`).
