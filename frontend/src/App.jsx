import { useCallback, useEffect, useMemo, useState } from 'react';
import { ITINERARY, getDayByKey, getSpotsForDay } from '../../shared/itinerary.js';
import Lightbox from './components/Lightbox.jsx';
import UploadPanel from './components/UploadPanel.jsx';
import { API_BASE_URL, apiUrl, getPhotoThumbUrl } from './config/api.js';

const UPLOADER_STORAGE_KEY = 'trip-gallery:uploader-name';
const PAGE_LIMIT = 24;

function readSavedUploaderName() {
  try {
    return window.localStorage.getItem(UPLOADER_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

function saveUploaderName(name) {
  try {
    if (name) {
      window.localStorage.setItem(UPLOADER_STORAGE_KEY, name);
    } else {
      window.localStorage.removeItem(UPLOADER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors.
  }
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [uploaderName, setUploaderName] = useState(readSavedUploaderName);
  const [showNamePrompt, setShowNamePrompt] = useState(() => !readSavedUploaderName());
  const [nameDraft, setNameDraft] = useState(readSavedUploaderName);

  // View & filter state
  const [activeTab, setActiveTab] = useState('recent'); // 'recent' | 'unsorted'
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedSpot, setSelectedSpot] = useState('');
  const [selectedUploader, setSelectedUploader] = useState('');

  // Data state
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState(null);
  const [facets, setFacets] = useState({ uploaders: [], days: [], spots: [] });

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(null);

  const fetchFacets = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/photos/facets'), {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const payload = await res.json();
      setFacets({
        uploaders: Array.isArray(payload?.uploaders) ? payload.uploaders : [],
        days: Array.isArray(payload?.days) ? payload.days : [],
        spots: Array.isArray(payload?.spots) ? payload.spots : [],
      });
    } catch {
      // Facets are best-effort; main gallery request displays connection errors.
    }
  }, []);

  const fetchPhotos = useCallback(
    async ({ cursor = null, append = false, isRefresh = false } = {}) => {
      if (append) {
        setLoadingMore(true);
      } else if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const params = new URLSearchParams();
      params.set('limit', String(PAGE_LIMIT));
      if (activeTab === 'unsorted') {
        params.set('bucket', 'unsorted');
      }
      if (selectedDay) {
        params.set('day', selectedDay);
      }
      if (selectedSpot) {
        params.set('spot', selectedSpot);
      }
      if (selectedUploader) {
        params.set('uploader', selectedUploader);
      }
      if (cursor) {
        params.set('cursor', cursor);
      }

      try {
        const response = await fetch(apiUrl(`/api/photos?${params.toString()}`), {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
        });

        const contentType = response.headers.get('content-type') || '';
        const payload = contentType.includes('application/json')
          ? await response.json()
          : null;

        if (!response.ok) {
          throw new Error(
            payload?.error || `Request failed with status ${response.status} ${response.statusText}`,
          );
        }

        const pageItems = Array.isArray(payload?.items) ? payload.items : [];
        const totalCount = typeof payload?.total === 'number' ? payload.total : pageItems.length;
        const next = payload?.nextCursor || null;

        setItems((prev) => (append ? [...prev, ...pageItems] : pageItems));
        setTotal(totalCount);
        setNextCursor(next);

        if (!append) {
          setSelectedIndex((current) =>
            current !== null && current >= pageItems.length ? null : current,
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load photos from the hotspot server.',
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [activeTab, selectedDay, selectedSpot, selectedUploader],
  );

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  useEffect(() => {
    fetchFacets();
  }, [fetchFacets]);

  const handleRefresh = useCallback(() => {
    fetchPhotos({ isRefresh: true });
    fetchFacets();
  }, [fetchFacets, fetchPhotos]);

  function handleTabChange(nextTab) {
    setActiveTab(nextTab);
    setSelectedSpot('');
  }

  function handleDayFilter(dayKey) {
    setSelectedDay((prev) => (prev === dayKey ? '' : dayKey));
    setSelectedSpot('');
  }

  function handleSpotFilter(spotName) {
    setSelectedSpot((prev) => (prev === spotName ? '' : spotName));
  }

  function handleUploaderFilter(name) {
    setSelectedUploader((prev) => (prev === name ? '' : name));
  }

  function handleClearFilters() {
    setSelectedDay('');
    setSelectedSpot('');
    setSelectedUploader('');
  }

  function openNameEditor() {
    setNameDraft(uploaderName);
    setShowNamePrompt(true);
  }

  function handleSaveName(event) {
    event.preventDefault();
    const cleaned = nameDraft.trim().slice(0, 50);
    if (!cleaned) return;
    setUploaderName(cleaned);
    saveUploaderName(cleaned);
    setShowNamePrompt(false);
  }

  // Combine preset spots for selected day with any custom spots in DB.
  const spotFilterOptions = useMemo(() => {
    if (!selectedDay || activeTab === 'unsorted') return [];
    const seen = new Set();
    const options = [];

    for (const preset of getSpotsForDay(selectedDay)) {
      const key = preset.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        options.push(preset);
      }
    }

    for (const facet of facets.spots) {
      if (facet.dayKey === selectedDay && facet.spot) {
        const key = facet.spot.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          options.push(facet.spot);
        }
      }
    }

    return options;
  }, [activeTab, facets.spots, selectedDay]);

  const dayCounts = useMemo(() => {
    const map = {};
    for (const entry of facets.days) {
      if (activeTab === 'unsorted' && entry.bucket !== 'unsorted') continue;
      map[entry.dayKey] = (map[entry.dayKey] || 0) + entry.count;
    }
    return map;
  }, [activeTab, facets.days]);

  const unsortedTotal = useMemo(() => {
    return facets.days
      .filter((entry) => entry.bucket === 'unsorted')
      .reduce((sum, entry) => sum + entry.count, 0);
  }, [facets.days]);

  const hasActiveFilters = Boolean(selectedDay || selectedSpot || selectedUploader);
  const isBusy = loading || refreshing;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title">Trip Gallery</h1>
            <span className="count-badge" aria-live="polite">
              {loading ? 'Loading...' : `${total} ${total === 1 ? 'photo' : 'photos'}`}
            </span>
          </div>

          <button
            type="button"
            className="refresh-btn"
            onClick={handleRefresh}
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
        <UploadPanel
          uploaderName={uploaderName}
          onEditUploader={openNameEditor}
          onUploaded={handleRefresh}
        />

        {/* Tabs */}
        <nav className="tabs-row" aria-label="Gallery view">
          <button
            type="button"
            className={`tab-btn ${activeTab === 'recent' ? 'tab-btn-active' : ''}`}
            onClick={() => handleTabChange('recent')}
          >
            Recent
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'unsorted' ? 'tab-btn-active' : ''}`}
            onClick={() => handleTabChange('unsorted')}
          >
            Extras / Unsorted
            {unsortedTotal > 0 && <span className="tab-count">{unsortedTotal}</span>}
          </button>
        </nav>

        {/* Day filter pills */}
        <div className="pills-scroller" aria-label="Filter by day">
          <button
            type="button"
            className={`pill ${selectedDay === '' ? 'pill-active' : ''}`}
            onClick={() => {
              setSelectedDay('');
              setSelectedSpot('');
            }}
          >
            All Days
          </button>
          {ITINERARY.map((day) => {
            const c = dayCounts[day.key] || 0;
            return (
              <button
                key={day.key}
                type="button"
                className={`pill ${selectedDay === day.key ? 'pill-active' : ''}`}
                onClick={() => handleDayFilter(day.key)}
              >
                {day.label}
                {c > 0 && <span className="pill-count">{c}</span>}
              </button>
            );
          })}
        </div>

        {/* Spot filter pills for selected day */}
        {spotFilterOptions.length > 0 && (
          <div className="pills-scroller pills-sub" aria-label="Filter by spot">
            <button
              type="button"
              className={`pill pill-sm ${selectedSpot === '' ? 'pill-active' : ''}`}
              onClick={() => setSelectedSpot('')}
            >
              All Spots
            </button>
            {spotFilterOptions.map((spot) => (
              <button
                key={spot}
                type="button"
                className={`pill pill-sm ${selectedSpot === spot ? 'pill-active' : ''}`}
                onClick={() => handleSpotFilter(spot)}
              >
                {spot}
              </button>
            ))}
          </div>
        )}

        {/* Uploader filter pills */}
        {facets.uploaders.length > 1 && (
          <div className="pills-scroller pills-sub" aria-label="Filter by uploader">
            <button
              type="button"
              className={`pill pill-sm ${selectedUploader === '' ? 'pill-active' : ''}`}
              onClick={() => setSelectedUploader('')}
            >
              Everyone
            </button>
            {facets.uploaders.map((u) => (
              <button
                key={u.name}
                type="button"
                className={`pill pill-sm ${selectedUploader === u.name ? 'pill-active' : ''}`}
                onClick={() => handleUploaderFilter(u.name)}
              >
                {u.name}
                <span className="pill-count">{u.count}</span>
              </button>
            ))}
          </div>
        )}

        {hasActiveFilters && (
          <div className="active-filters-row">
            <span className="active-filters-label">
              Showing {items.length} of {total}
            </span>
            <button type="button" className="clear-filters-link" onClick={handleClearFilters}>
              Clear filters
            </button>
          </div>
        )}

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
              onClick={handleRefresh}
              disabled={isBusy}
            >
              Try Again
            </button>
          </div>
        )}

        {loading && items.length === 0 && (
          <div className="gallery-grid" aria-label="Loading photos" aria-busy="true">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="skeleton-card" />
            ))}
          </div>
        )}

        {!loading && !error && items.length === 0 && (
          <div className="state-card">
            <div className="empty-icon" aria-hidden="true">
              🖼️
            </div>
            <h2>{hasActiveFilters ? 'No matching photos' : 'No photos yet'}</h2>
            <p className="state-message">
              {hasActiveFilters
                ? 'Try clearing your day, spot, or uploader filters.'
                : 'Choose a day, pick a few photos above, and tap Upload.'}
            </p>
            {hasActiveFilters ? (
              <button type="button" className="btn-primary" onClick={handleClearFilters}>
                Clear Filters
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={handleRefresh}
                disabled={isBusy}
              >
                Refresh Gallery
              </button>
            )}
          </div>
        )}

        {items.length > 0 && (
          <>
            <section className="gallery-grid" aria-label="Trip photos">
              {items.map((photo, index) => {
                const dayLabel = getDayByKey(photo.dayKey)?.label || photo.dayKey;
                const displayName = photo.originalName || photo.filename || photo.name;

                return (
                  <button
                    key={photo.id}
                    type="button"
                    className="photo-card"
                    onClick={() => setSelectedIndex(index)}
                    aria-label={`Open ${displayName}`}
                  >
                    <div className="photo-frame">
                      <img
                        src={getPhotoThumbUrl(photo)}
                        alt={displayName}
                        loading="lazy"
                        decoding="async"
                      />
                    </div>
                    <div className="photo-caption">
                      <span className="photo-spot-line">
                        {dayLabel} · {photo.spot}
                      </span>
                      <span className="photo-meta">
                        {[photo.uploaderName, formatBytes(photo.sizeBytes ?? photo.size)]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                  </button>
                );
              })}
            </section>

            {nextCursor && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => fetchPhotos({ cursor: nextCursor, append: true })}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? 'Loading more...'
                    : `Load more (${items.length} of ${total})`}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <footer className="footer">
        <p>Offline hotspot trip gallery</p>
      </footer>

      {selectedIndex !== null && (
        <Lightbox
          photos={items}
          index={selectedIndex}
          onClose={() => setSelectedIndex(null)}
          onNavigate={setSelectedIndex}
        />
      )}

      {showNamePrompt && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="name-modal-title"
        >
          <form className="modal-card" onSubmit={handleSaveName}>
            <h2 id="name-modal-title">Who&apos;s sharing photos?</h2>
            <p className="modal-hint">
              Saved on this phone so you don&apos;t have to re-type it every time.
            </p>
            <input
              type="text"
              className="field-control"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              placeholder="e.g., Atharva, Mom, Dad"
              maxLength={50}
              autoFocus
            />
            <div className="modal-actions">
              {uploaderName && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setShowNamePrompt(false)}
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="btn-primary"
                disabled={!nameDraft.trim()}
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
