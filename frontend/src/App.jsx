import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatDayShort,
  getDayByKey,
  getSpotsForDay,
  inferDayKeyFromDate,
} from '../../shared/itinerary.js';
import AdminPinModal from './components/AdminPinModal.jsx';
import AdminSelectionBar from './components/AdminSelectionBar.jsx';
import FamilySelectBar from './components/FamilySelectBar.jsx';
import FilterDrawer from './components/FilterDrawer.jsx';
import {
  IconCheck,
  IconDownload,
  IconExpand,
  IconFilter,
  IconHeart,
  IconImage,
  IconLock,
  IconRefresh,
  IconUpload,
  IconX,
} from './components/Icons.jsx';
import Lightbox from './components/Lightbox.jsx';
import ToastBanner from './components/ToastBanner.jsx';
import UploadSheet from './components/UploadSheet.jsx';
import { apiUrl, getPhotoThumbUrl } from './config/api.js';
import { useTapUnlock } from './hooks/useTapUnlock.js';
import { downloadSinglePhoto } from './utils/mediaActions.js';

const UPLOADER_STORAGE_KEY = 'trip-gallery:uploader-name';
const ADMIN_SESSION_KEY = 'trip-gallery:admin-session';
const LIKED_IDS_KEY = 'trip-gallery:liked-ids';
const PAGE_LIMIT = 24;
const LONG_PRESS_MS = 500;
const LONG_PRESS_MOVE_TOLERANCE_PX = 10;
const SKELETON_HEIGHTS = [180, 230, 210, 165, 245, 195, 220, 175];

function formatFileSize(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function readLikedIds() {
  try {
    const raw = window.localStorage.getItem(LIKED_IDS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id) => Number.isInteger(id) && id > 0));
  } catch {
    return new Set();
  }
}

function saveLikedIds(idSet) {
  try {
    window.localStorage.setItem(LIKED_IDS_KEY, JSON.stringify(Array.from(idSet)));
  } catch {
    // Ignore storage access errors.
  }
}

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

function readSavedAdminToken() {
  try {
    const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (!parsed?.token) return '';
    if (parsed.expiresAt && Date.parse(parsed.expiresAt) <= Date.now()) {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
      return '';
    }
    return parsed.token;
  } catch {
    return '';
  }
}

function saveAdminSession(session) {
  try {
    if (session?.token) {
      window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
  } catch {
    // Ignore storage access errors.
  }
}

export default function App() {
  const toastTimerRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressStartRef = useRef(null);
  const longPressTriggeredRef = useRef(false);
  const savedCardTimerRef = useRef(null);

  const [uploaderName, setUploaderName] = useState(readSavedUploaderName);

  // Navigation & overlay state
  const [activeTab, setActiveTab] = useState('recent'); // 'recent' | 'unsorted'
  const [filterOpen, setFilterOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [familySelectMode, setFamilySelectMode] = useState(false);

  // Filters & sort
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedSpot, setSelectedSpot] = useState('');
  const [selectedUploader, setSelectedUploader] = useState('');
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'popular' | 'oldest'
  const [likedIds, setLikedIds] = useState(readLikedIds);
  const [savingCardId, setSavingCardId] = useState(null);
  const [savedCardId, setSavedCardId] = useState(null);

  // Data
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState(null);
  const [facets, setFacets] = useState({ uploaders: [], days: [], spots: [] });

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [selectedIndex, setSelectedIndex] = useState(null);

  // Shared selection set (used by whichever mode is active: Family Select OR Admin)
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  // Admin state (activated silently via 5 rapid taps on Recent)
  const [adminToken, setAdminToken] = useState(readSavedAdminToken);
  const [adminHealth, setAdminHealth] = useState(null);
  const [showPinModal, setShowPinModal] = useState(false);

  // Non-blocking toast feedback
  const [toast, setToast] = useState(null);

  const isAdmin = Boolean(adminToken);
  const isSelecting = isAdmin || familySelectMode;
  const selectedIdList = useMemo(() => Array.from(selectedIds), [selectedIds]);
  const selectedPhotos = useMemo(
    () => items.filter((photo) => selectedIds.has(photo.id)),
    [items, selectedIds],
  );

  const showToast = useCallback((nextToast) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }

    setToast(nextToast);

    if (
      nextToast &&
      nextToast.type !== 'progress' &&
      nextToast.type !== 'reconnecting'
    ) {
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 3600);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
      }
      if (savedCardTimerRef.current) {
        clearTimeout(savedCardTimerRef.current);
      }
    };
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const enterSelectWithPhoto = useCallback(
    (photoId) => {
      if (!isAdmin) {
        setFamilySelectMode(true);
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.add(photoId);
        return next;
      });
    },
    [isAdmin],
  );

  const handleCardPointerDown = useCallback(
    (event, photoId) => {
      if (isSelecting) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;

      cancelLongPress();
      longPressTriggeredRef.current = false;
      longPressStartRef.current = { x: event.clientX, y: event.clientY };

      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        longPressStartRef.current = null;
        longPressTriggeredRef.current = true;
        enterSelectWithPhoto(photoId);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(25);
        }
      }, LONG_PRESS_MS);
    },
    [cancelLongPress, enterSelectWithPhoto, isSelecting],
  );

  const handleCardPointerMove = useCallback(
    (event) => {
      const start = longPressStartRef.current;
      if (!start || !longPressTimerRef.current) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE_PX) {
        cancelLongPress();
      }
    },
    [cancelLongPress],
  );

  const handleCardDownload = useCallback(
    async (photo) => {
      if (!photo?.id || savingCardId === photo.id) return;
      setSavingCardId(photo.id);
      try {
        await downloadSinglePhoto(photo);
        setSavedCardId(photo.id);
        if (savedCardTimerRef.current) {
          clearTimeout(savedCardTimerRef.current);
        }
        savedCardTimerRef.current = setTimeout(() => {
          setSavedCardId((curr) => (curr === photo.id ? null : curr));
        }, 1800);
        showToast({ type: 'success', message: 'Photo saved to device.' });
      } catch {
        showToast({ type: 'error', message: 'Could not download photo.' });
      } finally {
        setSavingCardId((curr) => (curr === photo.id ? null : curr));
      }
    },
    [savingCardId, showToast],
  );

  const handleSaveUploader = useCallback((cleanName) => {
    setUploaderName(cleanName);
    saveUploaderName(cleanName);
  }, []);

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
      // Facets are best-effort; main fetch reports connection errors.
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
      params.set('sort', sortBy);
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
            payload?.error || `Request failed (${response.status})`,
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

        setToast((curr) => (curr?.type === 'reconnecting' ? null : curr));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reach hotspot server.';
        setError(message);
        showToast({
          type: 'reconnecting',
          message: 'Reconnecting to hotspot...',
        });
      } finally {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    },
    [activeTab, selectedDay, selectedSpot, selectedUploader, sortBy, showToast],
  );

  useEffect(() => {
    fetchPhotos();
  }, [fetchPhotos]);

  useEffect(() => {
    fetchFacets();
  }, [fetchFacets]);

  const fetchAdminHealth = useCallback(
    async (tokenOverride) => {
      const token = tokenOverride ?? adminToken;
      if (!token) {
        setAdminHealth(null);
        return;
      }
      try {
        const res = await fetch(apiUrl('/api/admin/health'), {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const payload = await res.json();
        setAdminHealth({
          photoCount: typeof payload?.photoCount === 'number' ? payload.photoCount : 0,
          freeBytes: typeof payload?.freeBytes === 'number' ? payload.freeBytes : null,
          totalBytes: typeof payload?.totalBytes === 'number' ? payload.totalBytes : null,
          lowStorage: Boolean(payload?.lowStorage),
        });
      } catch {
        // Silent failure — main feed handles reconnect toast.
      }
    },
    [adminToken],
  );

  const handleRefresh = useCallback(() => {
    fetchPhotos({ isRefresh: true });
    fetchFacets();
    if (adminToken) {
      fetchAdminHealth(adminToken);
    }
  }, [adminToken, fetchAdminHealth, fetchFacets, fetchPhotos]);

  useEffect(() => {
    if (adminToken) {
      fetchAdminHealth(adminToken);
    } else {
      setAdminHealth(null);
    }
  }, [adminToken, fetchAdminHealth]);

  // Listen to browser offline / online transitions.
  useEffect(() => {
    function onOffline() {
      showToast({
        type: 'reconnecting',
        message: 'Reconnecting to hotspot...',
      });
    }
    function onOnline() {
      handleRefresh();
    }
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [handleRefresh, showToast]);

  const handleRecentUnlock = useCallback(() => {
    if (!isAdmin) {
      setFamilySelectMode(false);
      setSelectedIds(new Set());
      setShowPinModal(true);
    }
  }, [isAdmin]);

  const { registerTap: registerRecentTap } = useTapUnlock(handleRecentUnlock);

  function handleTabChange(nextTab) {
    if (nextTab === 'recent') {
      registerRecentTap();
    }
    setActiveTab(nextTab);
    setSelectedSpot('');
  }

  function handleCancelFamilySelect() {
    setFamilySelectMode(false);
    setSelectedIds(new Set());
  }

  function handleAdminAuthenticated(session) {
    setAdminToken(session.token);
    saveAdminSession(session);
    setFamilySelectMode(false);
    setSelectedIds(new Set());
    setShowPinModal(false);
    fetchAdminHealth(session.token);
    showToast({ type: 'success', message: 'Organizer tools unlocked.' });
  }

  function handleAdminLock() {
    setAdminToken('');
    setAdminHealth(null);
    saveAdminSession(null);
    setSelectedIds(new Set());
  }

  function handleAdminUnauthorized(message) {
    setAdminToken('');
    setAdminHealth(null);
    saveAdminSession(null);
    setSelectedIds(new Set());
    showToast({
      type: 'error',
      message: message || 'Session expired. Enter PIN again.',
    });
    setShowPinModal(true);
  }

  function toggleSelectPhoto(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (!isAdmin && next.size === 0) {
        setFamilySelectMode(false);
      }
      return next;
    });
  }

  function handleSelectVisible() {
    setSelectedIds(new Set(items.map((photo) => photo.id)));
  }

  function handleClearSelection() {
    setSelectedIds(new Set());
  }

  function handleMoved({ movedCount, errors, targetDay, targetSpot }) {
    const dayLabel = getDayByKey(targetDay)?.label || targetDay;
    setSelectedIds(new Set());

    if (errors && errors.length > 0) {
      showToast({
        type: 'warning',
        message: `Moved ${movedCount} to ${dayLabel} · ${targetSpot} (${errors.length} failed).`,
      });
    } else {
      showToast({
        type: 'success',
        message: `Moved ${movedCount} ${movedCount === 1 ? 'photo' : 'photos'} to ${dayLabel} · ${targetSpot}.`,
      });
    }

    handleRefresh();
  }

  function handleSpotRenamed({ updatedCount, errors, spot }) {
    setSelectedIds(new Set());

    if (errors && errors.length > 0) {
      showToast({
        type: 'warning',
        message: `Renamed ${updatedCount} to ${spot} (${errors.length} failed).`,
      });
    } else {
      showToast({
        type: 'success',
        message: `Updated spot to ${spot} for ${updatedCount} ${updatedCount === 1 ? 'photo' : 'photos'}.`,
      });
    }

    handleRefresh();
  }

  function handleDeleted({ deletedCount, errors }) {
    setSelectedIds(new Set());
    setSelectedIndex(null);

    if (errors && errors.length > 0) {
      showToast({
        type: 'warning',
        message: `Deleted ${deletedCount} (${errors.length} failed).`,
      });
    } else {
      showToast({
        type: 'success',
        message: `Deleted ${deletedCount} ${deletedCount === 1 ? 'photo' : 'photos'}.`,
      });
    }

    handleRefresh();
  }

  function handleClearFilters() {
    setSelectedDay('');
    setSelectedSpot('');
    setSelectedUploader('');
  }

  const spotOptions = useMemo(() => {
    if (!selectedDay || activeTab === 'unsorted') return [];
    const seen = new Set();
    const list = [];

    for (const preset of getSpotsForDay(selectedDay)) {
      const k = preset.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        list.push(preset);
      }
    }

    for (const facet of facets.spots) {
      if (facet.dayKey === selectedDay && facet.spot) {
        const k = facet.spot.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          list.push(facet.spot);
        }
      }
    }

    return list;
  }, [activeTab, facets.spots, selectedDay]);

  const dayCounts = useMemo(() => {
    const map = {};
    for (const entry of facets.days) {
      if (activeTab === 'unsorted' && entry.bucket !== 'unsorted') continue;
      map[entry.dayKey] = (map[entry.dayKey] || 0) + entry.count;
    }
    return map;
  }, [activeTab, facets.days]);

  const unsortedCount = useMemo(() => {
    return facets.days
      .filter((entry) => entry.bucket === 'unsorted')
      .reduce((sum, entry) => sum + entry.count, 0);
  }, [facets.days]);

  const storageReadout = useMemo(() => {
    if (!adminHealth) return '';
    const photoLabel = `${adminHealth.photoCount} ${adminHealth.photoCount === 1 ? 'photo' : 'photos'}`;
    if (typeof adminHealth.freeBytes === 'number') {
      const gb = adminHealth.freeBytes / (1024 * 1024 * 1024);
      const formattedFree =
        gb >= 1
          ? `${gb.toFixed(1)} GB free`
          : `${Math.max(0, Math.round(adminHealth.freeBytes / (1024 * 1024)))} MB free`;
      return `${photoLabel} · ${formattedFree}`;
    }
    return photoLabel;
  }, [adminHealth]);

  const activeFilterCount =
    (selectedDay ? 1 : 0) + (selectedSpot ? 1 : 0) + (selectedUploader ? 1 : 0);

  const defaultUploadDay = selectedDay || (activeTab === 'unsorted' ? 'extras' : inferDayKeyFromDate());
  const hasBottomBar = isAdmin || familySelectMode;

  const handleToggleLike = useCallback(
    async (photo) => {
      if (!photo?.id) return;
      const photoId = photo.id;
      const wasLiked = likedIds.has(photoId);
      const nextLiked = !wasLiked;
      const action = nextLiked ? 'like' : 'unlike';
      const delta = nextLiked ? 1 : -1;
      const previousCount = Number(photo.likes_count ?? photo.likesCount ?? 0);
      const optimisticCount = Math.max(0, previousCount + delta);

      // Optimistic update
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (nextLiked) next.add(photoId);
        else next.delete(photoId);
        saveLikedIds(next);
        return next;
      });
      setItems((prev) =>
        prev.map((item) =>
          item.id === photoId
            ? { ...item, likes_count: optimisticCount, likesCount: optimisticCount }
            : item,
        ),
      );

      try {
        const res = await fetch(apiUrl(`/api/photos/${photoId}/like`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ action }),
        });

        const contentType = res.headers.get('content-type') || '';
        const payload = contentType.includes('application/json') ? await res.json() : null;

        if (!res.ok) {
          throw new Error(payload?.error || `Like failed (${res.status})`);
        }

        const serverCount = Number(payload?.likes_count ?? payload?.likesCount ?? optimisticCount);
        setItems((prev) =>
          prev.map((item) =>
            item.id === photoId
              ? { ...item, likes_count: serverCount, likesCount: serverCount }
              : item,
          ),
        );
      } catch {
        // Roll back on failure
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (wasLiked) next.add(photoId);
          else next.delete(photoId);
          saveLikedIds(next);
          return next;
        });
        setItems((prev) =>
          prev.map((item) =>
            item.id === photoId
              ? { ...item, likes_count: previousCount, likesCount: previousCount }
              : item,
          ),
        );
        showToast({
          type: 'error',
          message: 'Could not update like right now.',
        });
      }
    },
    [likedIds, showToast],
  );

  return (
    <div className={`app-shell ${hasBottomBar ? 'has-bottom-bar' : ''}`}>
      {/* Compact single-row header */}
      <header className="topbar">
        <nav className="topbar-inner" aria-label="Album controls">
          <div className="nav-tabs">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'recent' ? 'is-active' : ''}`}
              onClick={() => handleTabChange('recent')}
            >
              Recent
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'unsorted' ? 'is-active' : ''}`}
              onClick={() => handleTabChange('unsorted')}
            >
              Extras
            </button>
          </div>

          <div className="nav-actions">
            <button
              type="button"
              className={`nav-btn ${filterOpen ? 'is-active' : ''}`}
              onClick={() => setFilterOpen((prev) => !prev)}
              aria-expanded={filterOpen}
            >
              <IconFilter size={15} />
              <span className="nav-btn-label">Filter</span>
              {activeFilterCount > 0 && (
                <span className="nav-dot-badge">{activeFilterCount}</span>
              )}
            </button>

            <button
              type="button"
              className="nav-btn nav-btn-upload"
              onClick={() => setUploadOpen(true)}
            >
              <IconUpload size={15} />
              <span className="nav-btn-label">Upload</span>
            </button>
          </div>
        </nav>
      </header>

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <main className="main-content">
        {/* Collapsed filter drawer */}
        <FilterDrawer
          open={filterOpen}
          activeTab={activeTab}
          selectedDay={selectedDay}
          selectedSpot={selectedSpot}
          selectedUploader={selectedUploader}
          dayCounts={dayCounts}
          spotOptions={spotOptions}
          uploaders={facets.uploaders}
          matchingTotal={total}
          onSelectDay={(day) => {
            setSelectedDay(day);
            setSelectedSpot('');
          }}
          onSelectSpot={setSelectedSpot}
          onSelectUploader={setSelectedUploader}
          onClearAll={handleClearFilters}
          onClose={() => setFilterOpen(false)}
        />

        {/* Selection strip (Family Select OR Admin Mode) */}
        {isSelecting && (
          <div className={`selection-strip ${isAdmin ? 'is-admin' : ''}`}>
            <div className="selection-strip-left">
              {isAdmin && <span className="mode-pill">Organizer</span>}
              <span className="selection-strip-count">
                {selectedIdList.length} selected
              </span>
              {isAdmin && storageReadout && (
                <span
                  className={`storage-readout ${adminHealth?.lowStorage ? 'is-low' : ''}`}
                >
                  {storageReadout}
                </span>
              )}
            </div>
            <div className="selection-strip-actions">
              {isAdmin && (
                <button
                  type="button"
                  className={`chip-action ${activeTab === 'unsorted' ? 'chip-action-amber' : ''}`}
                  onClick={() => {
                    setSelectedSpot('');
                    setActiveTab((prev) => (prev === 'unsorted' ? 'recent' : 'unsorted'));
                  }}
                >
                  Needs Spot
                  {unsortedCount > 0 && (
                    <span className="chip-count">{unsortedCount}</span>
                  )}
                </button>
              )}
              <button
                type="button"
                className="chip-action"
                onClick={handleSelectVisible}
                disabled={items.length === 0}
              >
                Select visible
              </button>
              <button
                type="button"
                className="chip-action"
                onClick={handleClearSelection}
                disabled={selectedIdList.length === 0}
              >
                Clear
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className="chip-action chip-action-lock"
                  onClick={handleAdminLock}
                >
                  <IconLock size={13} />
                  <span>Lock</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Active removable filter pills + feed count */}
        <div className="feed-meta-row">
          <div className="active-chips">
            <span className="feed-count">
              {loading ? 'Loading…' : `${total} ${total === 1 ? 'photo' : 'photos'}`}
            </span>
            {selectedDay && (
              <button
                type="button"
                className="active-chip"
                onClick={() => {
                  setSelectedDay('');
                  setSelectedSpot('');
                }}
              >
                <span>{formatDayShort(selectedDay)}</span>
                <IconX size={12} />
              </button>
            )}
            {selectedSpot && (
              <button
                type="button"
                className="active-chip"
                onClick={() => setSelectedSpot('')}
              >
                <span>{selectedSpot}</span>
                <IconX size={12} />
              </button>
            )}
            {selectedUploader && (
              <button
                type="button"
                className="active-chip"
                onClick={() => setSelectedUploader('')}
              >
                <span>{selectedUploader}</span>
                <IconX size={12} />
              </button>
            )}
            {activeFilterCount > 1 && (
              <button type="button" className="text-link" onClick={handleClearFilters}>
                Clear all
              </button>
            )}
          </div>

          <div className="feed-meta-right">
            <div className="sort-select-wrap">
              <select
                aria-label="Sort photos"
                className="sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="recent">Recent</option>
                <option value="popular">Popular</option>
                <option value="oldest">Oldest</option>
              </select>
              <svg
                className="sort-select-chevron"
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
            <button
              type="button"
              className="refresh-icon-btn"
              onClick={handleRefresh}
              disabled={loading || refreshing}
              aria-label="Refresh gallery"
            >
              <span className={refreshing ? 'spin-inline' : ''}>
                <IconRefresh size={14} />
              </span>
            </button>
          </div>
        </div>

        {/* Error card */}
        {error && !loading && items.length === 0 && (
          <div className="state-card state-error" role="alert">
            <h2>Can&apos;t reach the album right now</h2>
            <p className="state-message">{error}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              Retry
            </button>
          </div>
        )}

        {/* Masonry skeleton loading state */}
        {loading && items.length === 0 && (
          <div className="masonry-grid" aria-label="Loading photos" aria-busy="true">
            {SKELETON_HEIGHTS.map((height, idx) => (
              <div
                key={idx}
                className="skeleton-tile"
                style={{ height: `${height}px` }}
              />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!loading && !error && items.length === 0 && (
          <div className="state-card">
            <div className="empty-icon-wrap" aria-hidden="true">
              <IconImage size={30} />
            </div>
            <h2>{activeFilterCount > 0 ? 'No matching photos' : 'No trip photos yet'}</h2>
            <p className="state-message">
              {activeFilterCount > 0
                ? 'Try removing a filter to see more memories.'
                : 'Tap Upload to share the first photos with everyone on the hotspot.'}
            </p>
            {activeFilterCount > 0 ? (
              <button type="button" className="btn-primary" onClick={handleClearFilters}>
                Clear filters
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={() => setUploadOpen(true)}
              >
                Upload photos
              </button>
            )}
          </div>
        )}

        {/* Masonry photo grid */}
        {items.length > 0 && (
          <>
            <section className="masonry-grid" aria-label="Trip photos">
              {items.map((photo, index) => {
                const dayLabel = getDayByKey(photo.dayKey)?.label || photo.dayKey;
                const displayName = photo.originalName || photo.filename || photo.name;
                const isSelected = selectedIds.has(photo.id);
                const isLiked = likedIds.has(photo.id);
                const likesCount = Number(photo.likes_count ?? photo.likesCount ?? 0);
                const sizeLabel = formatFileSize(photo.sizeBytes ?? photo.size);
                const metaText = photo.spot ? `${dayLabel} · ${photo.spot}` : dayLabel;
                const isSavedCard = savedCardId === photo.id;
                const isSavingCard = savingCardId === photo.id;

                return (
                  <article
                    key={photo.id}
                    className={`photo-card ${isSelected ? 'is-selected' : ''}`}
                    onPointerDown={(e) => {
                      if (e.target.closest('button')) return;
                      handleCardPointerDown(e, photo.id);
                    }}
                    onPointerMove={handleCardPointerMove}
                    onPointerUp={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onContextMenu={(e) => {
                      if (e.target.closest('button')) return;
                      e.preventDefault();
                      cancelLongPress();
                      enterSelectWithPhoto(photo.id);
                    }}
                    onClick={() => {
                      if (longPressTriggeredRef.current) {
                        longPressTriggeredRef.current = false;
                        return;
                      }
                      if (isSelecting) {
                        toggleSelectPhoto(photo.id);
                      } else {
                        setSelectedIndex(index);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isSelecting) toggleSelectPhoto(photo.id);
                        else setSelectedIndex(index);
                      }
                    }}
                    aria-label={
                      isSelecting
                        ? `${isSelected ? 'Deselect' : 'Select'} ${displayName}`
                        : `Open ${displayName}`
                    }
                    aria-pressed={isSelecting ? isSelected : undefined}
                  >
                    <div className="photo-card-header">
                      <span
                        className={`photo-meta-label ${
                          photo.bucket === 'unsorted' ? 'is-amber' : ''
                        }`}
                      >
                        {metaText}
                      </span>
                      {sizeLabel && (
                        <span className="photo-size-label">{sizeLabel}</span>
                      )}
                    </div>

                    <div className="photo-media">
                      {isSelecting && (
                        <>
                          <span
                            className={`select-indicator ${isSelected ? 'is-checked' : ''}`}
                            aria-hidden="true"
                          >
                            {isSelected && <IconCheck size={13} />}
                          </span>
                          <button
                            type="button"
                            className="card-expand-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedIndex(index);
                            }}
                            aria-label={`View ${displayName}`}
                          >
                            <IconExpand size={13} />
                          </button>
                        </>
                      )}

                      <img
                        src={getPhotoThumbUrl(photo)}
                        alt={displayName}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                      />
                    </div>

                    <div className="photo-footer">
                      <button
                        type="button"
                        className={`card-like-btn ${isLiked ? 'is-liked' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleLike(photo);
                        }}
                        aria-label={isLiked ? `Unlike ${displayName}` : `Like ${displayName}`}
                        aria-pressed={isLiked}
                      >
                        <IconHeart size={14} filled={isLiked} />
                        {likesCount > 0 && (
                          <span className="card-like-count">{likesCount}</span>
                        )}
                      </button>

                      <button
                        type="button"
                        className={`card-download-btn ${isSavedCard ? 'is-saved' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCardDownload(photo);
                        }}
                        disabled={isSavingCard}
                        aria-label={isSavedCard ? `Saved ${displayName}` : `Download ${displayName}`}
                      >
                        {isSavedCard ? (
                          <IconCheck size={14} />
                        ) : (
                          <IconDownload size={14} />
                        )}
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>

            {nextCursor && (
              <div className="load-more-wrap">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fetchPhotos({ cursor: nextCursor, append: true })}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? 'Loading more…'
                    : `Load more (${items.length} of ${total})`}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {/* Full-screen lightbox */}
      {selectedIndex !== null && (
        <Lightbox
          photos={items}
          index={selectedIndex}
          likedIds={likedIds}
          onToggleLike={handleToggleLike}
          onClose={() => setSelectedIndex(null)}
          onNavigate={setSelectedIndex}
          onNotify={showToast}
        />
      )}

      {/* Upload bottom sheet */}
      <UploadSheet
        open={uploadOpen}
        uploaderName={uploaderName}
        onSaveUploaderName={handleSaveUploader}
        defaultDayKey={defaultUploadDay}
        onClose={() => setUploadOpen(false)}
        onUploaded={handleRefresh}
        onNotify={showToast}
      />

      {/* Family Select floating bottom bar */}
      {!isAdmin && familySelectMode && (
        <FamilySelectBar
          selectedPhotos={selectedPhotos}
          onCancel={handleCancelFamilySelect}
          onNotify={showToast}
        />
      )}

      {/* Organizer Selection bottom bar (only after silent unlock + PIN) */}
      {isAdmin && (
        <AdminSelectionBar
          selectedIds={selectedIdList}
          adminToken={adminToken}
          onClearSelection={handleClearSelection}
          onLock={handleAdminLock}
          onMoved={handleMoved}
          onSpotRenamed={handleSpotRenamed}
          onDeleted={handleDeleted}
          onUnauthorized={handleAdminUnauthorized}
        />
      )}

      {showPinModal && (
        <AdminPinModal
          onAuthenticated={handleAdminAuthenticated}
          onClose={() => setShowPinModal(false)}
        />
      )}
    </div>
  );
}
