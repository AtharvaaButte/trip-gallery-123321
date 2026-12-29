import { useCallback, useEffect, useState } from 'react';
import Lightbox from './components/Lightbox.jsx';
import UploadPanel from './components/UploadPanel.jsx';
import { API_BASE_URL, apiUrl, getPhotoUrl } from './config/api.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatShortDate(mtimeMs) {
  if (!Number.isFinite(mtimeMs)) return '';
  return new Date(mtimeMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export default function App() {
  const [photos, setPhotos] = useState([]);
  const [count, setCount] = useState(0);
  const [photoDir, setPhotoDir] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(null);

  const photosEndpoint = apiUrl('/api/photos');

  const fetchPhotos = useCallback(
    async ({ isRefresh = false } = {}) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const response = await fetch(photosEndpoint, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });

        const contentType = response.headers.get('content-type') || '';
        const payload = contentType.includes('application/json')
          ? await response.json()
          : null;

        if (!response.ok) {
          const message =
            payload?.error || `Request failed with status ${response.status} ${response.statusText}`;
          throw new Error(message);
        }

        const list = Array.isArray(payload?.photos) ? payload.photos : [];
        setPhotos(list);
        setCount(typeof payload?.count === 'number' ? payload.count : list.length);
        setPhotoDir(typeof payload?.photoDir === 'string' ? payload.photoDir : '');
        setSelectedIndex((current) =>
          current !== null && current >= list.length ? null : current,
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load photos from the hotspot server.',
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [photosEndpoint],
  );

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  const isBusy = loading || refreshing;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title">Trip Gallery</h1>
            <span className="count-badge" aria-live="polite">
              {loading ? 'Loading...' : `${count} ${count === 1 ? 'photo' : 'photos'}`}
            </span>
          </div>

          <button
            type="button"
            className="refresh-btn"
            onClick={() => fetchPhotos({ isRefresh: true })}
            disabled={isBusy}
          >
            <span className={`refresh-icon ${isBusy ? 'spin' : ''}`} aria-hidden="true">
              ↻
            </span>
            {refreshing ? 'Refreshing' : 'Refresh'}
          </button>
        </div>
      </header>

      <main className="main-content">
        <UploadPanel onUploaded={() => fetchPhotos({ isRefresh: true })} />

        {error && (
          <div className="state-card state-error" role="alert">
            <h2>Unable to load photos</h2>
            <p className="state-message">{error}</p>
            <p className="state-hint">
              Make sure you are connected to the hotspot and the backend is running at{' '}
              <code>{API_BASE_URL || window.location.origin}</code>.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => fetchPhotos({ isRefresh: photos.length > 0 })}
              disabled={isBusy}
            >
              Try Again
            </button>
          </div>
        )}

        {loading && photos.length === 0 && (
          <div className="gallery-grid" aria-label="Loading photos" aria-busy="true">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="skeleton-card" />
            ))}
          </div>
        )}

        {!loading && !error && photos.length === 0 && (
          <div className="state-card">
            <div className="empty-icon" aria-hidden="true">
              🖼️
            </div>
            <h2>No photos yet</h2>
            <p className="state-message">
              Add <code>.jpg</code>, <code>.png</code>, <code>.webp</code>, or <code>.gif</code>{' '}
              files to the shared folder and tap Refresh.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => fetchPhotos({ isRefresh: true })}
              disabled={isBusy}
            >
              Refresh Gallery
            </button>
          </div>
        )}

        {photos.length > 0 && (
          <section className="gallery-grid" aria-label="Trip photos">
            {photos.map((photo, index) => (
              <button
                key={photo.name}
                type="button"
                className="photo-card"
                onClick={() => setSelectedIndex(index)}
                aria-label={`Open ${photo.name}`}
              >
                <div className="photo-frame">
                  <img
                    src={getPhotoUrl(photo)}
                    alt={photo.name}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
                <div className="photo-caption">
                  <span className="photo-name">{photo.name}</span>
                  <span className="photo-meta">
                    {[formatShortDate(photo.mtimeMs), formatBytes(photo.size)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </button>
            ))}
          </section>
        )}
      </main>

      <footer className="footer">
        <p>
          Offline hotspot gallery
          {photoDir && (
            <>
              {' · '}
              <code title={photoDir}>{photoDir}</code>
            </>
          )}
        </p>
      </footer>

      {selectedIndex !== null && (
        <Lightbox
          photos={photos}
          index={selectedIndex}
          onClose={() => setSelectedIndex(null)}
          onNavigate={setSelectedIndex}
        />
      )}
    </div>
  );
}
