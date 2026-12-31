import { useEffect, useRef, useState } from 'react';
import {
  ITINERARY,
  formatDayShort,
  getDayByKey,
  getSpotsForDay,
  inferDayKeyFromDate,
} from '../../../shared/itinerary.js';
import { apiUrl } from '../config/api.js';
import { IconCheck, IconUpload, IconX } from './Icons.jsx';

const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_BATCH_FILES = 30;
const CUSTOM_SPOT_OPTION = '__custom__';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExt(name) {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function isAllowedImageFile(file) {
  const ext = getFileExt(file.name);
  if (!ALLOWED_EXTENSIONS.includes(ext)) return false;
  if (!file.type) return true;
  return ALLOWED_MIME_TYPES.has(file.type.toLowerCase());
}

function makeItemId(file) {
  return `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
}

function uploadSingleFile({ url, file, uploaderName, dayKey, spot, onProgress, onXhr }) {
  return new Promise((resolve) => {
    const formData = new FormData();
    formData.append('uploaderName', uploaderName);
    formData.append('dayKey', dayKey);
    if (spot) {
      formData.append('spot', spot);
    }
    formData.append('photos', file);

    const xhr = new XMLHttpRequest();
    onXhr?.(xhr);
    xhr.open('POST', url);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onabort = () => {
      resolve({ ok: false, aborted: true, error: 'Paused' });
    };

    xhr.onerror = () => {
      resolve({
        ok: false,
        networkError: true,
        status: 0,
        error: 'Connection dropped',
      });
    };

    xhr.onload = () => {
      let payload = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true, status: xhr.status, payload });
        return;
      }

      resolve({
        ok: false,
        status: xhr.status,
        lowStorage: xhr.status === 507,
        error:
          payload?.error || `Upload failed (${xhr.status})`,
      });
    };

    xhr.send(formData);
  });
}

export default function UploadSheet({
  open,
  uploaderName,
  onSaveUploaderName,
  defaultDayKey = 'day_0',
  onClose,
  onUploaded,
  onNotify,
}) {
  const fileInputRef = useRef(null);
  const itemsRef = useRef([]);
  const activeXhrRef = useRef(null);
  const cancelRequestedRef = useRef(false);

  const inferredDayKey = inferDayKeyFromDate();
  const [editingName, setEditingName] = useState(false);
  const [editingDay, setEditingDay] = useState(false);
  const [nameDraft, setNameDraft] = useState(uploaderName || '');
  const [dayKey, setDayKey] = useState(defaultDayKey || inferredDayKey);
  const [selectedSpot, setSelectedSpot] = useState('');
  const [customSpot, setCustomSpot] = useState('');
  // Each item: { id, file, previewUrl, status: 'queued'|'uploading'|'done'|'failed', progress, error }
  const [items, setItems] = useState([]);
  const [skippedNotes, setSkippedNotes] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const activeDay = getDayByKey(dayKey);
  const presetSpots = getSpotsForDay(dayKey);
  const isCustomSpotActive =
    dayKey === 'extras' || selectedSpot === CUSTOM_SPOT_OPTION;
  const resolvedSpot = isCustomSpotActive ? customSpot.trim() : selectedSpot.trim();

  const doneCount = items.filter((item) => item.status === 'done').length;
  const failedCount = items.filter((item) => item.status === 'failed').length;
  const pendingItems = items.filter((item) => item.status !== 'done');
  const pendingCount = pendingItems.length;
  const totalBytes = items.reduce((sum, item) => sum + (item.file.size || 0), 0);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      if (activeXhrRef.current) {
        activeXhrRef.current.abort();
      }
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setNameDraft(uploaderName || '');
    setEditingName(!uploaderName);
    setEditingDay(false);
    setFeedback(null);
    if (itemsRef.current.length === 0) {
      setDayKey(defaultDayKey || inferDayKeyFromDate());
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !uploading) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [defaultDayKey, onClose, open, uploaderName, uploading]);

  if (!open) return null;

  function patchItem(id, patch) {
    setItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function handleDayChange(event) {
    setDayKey(event.target.value);
    setSelectedSpot('');
    setCustomSpot('');
  }

  function handleCommitName() {
    const cleaned = nameDraft.trim().slice(0, 50);
    if (!cleaned) return;
    onSaveUploaderName?.(cleaned);
    setEditingName(false);
    setFeedback(null);
  }

  function handleFileChange(event) {
    const picked = Array.from(event.target.files || []);
    event.target.value = '';
    if (picked.length === 0) return;

    setFeedback(null);

    const accepted = [];
    const rejected = [];
    const remainingSlots = Math.max(0, MAX_BATCH_FILES - items.length);

    for (const file of picked) {
      if (!isAllowedImageFile(file)) {
        rejected.push(`${file.name} (unsupported format)`);
        continue;
      }
      if (accepted.length >= remainingSlots) {
        rejected.push(`${file.name} (batch limit of ${MAX_BATCH_FILES})`);
        continue;
      }
      accepted.push({
        id: makeItemId(file),
        file,
        previewUrl: URL.createObjectURL(file),
        status: 'queued',
        progress: 0,
        error: null,
      });
    }

    if (accepted.length > 0) {
      setItems((prev) => [...prev, ...accepted]);
    }

    if (rejected.length > 0) {
      setSkippedNotes(rejected);
      setFeedback({
        type: accepted.length > 0 ? 'partial' : 'error',
        title:
          accepted.length > 0
            ? `Skipped ${rejected.length} ${rejected.length === 1 ? 'file' : 'files'}`
            : 'No valid photos selected',
        message:
          accepted.length > 0
            ? `${accepted.length} valid ${accepted.length === 1 ? 'photo is' : 'photos are'} queued.`
            : 'Choose JPG, PNG, WebP, or GIF images.',
        details: rejected,
      });
    } else {
      setSkippedNotes([]);
    }
  }

  function handleRemoveItem(id) {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target && target.status !== 'uploading') {
        URL.revokeObjectURL(target.previewUrl);
        return prev.filter((item) => item.id !== id);
      }
      return prev;
    });
  }

  function clearFinishedAndClose() {
    for (const item of itemsRef.current) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems([]);
    setSkippedNotes([]);
    setFeedback(null);
    onClose();
  }

  function handleCancelOrPause() {
    if (uploading) {
      cancelRequestedRef.current = true;
      activeXhrRef.current?.abort();
      return;
    }
    onClose();
  }

  async function runQueue() {
    if (uploading) return;

    const queue = itemsRef.current.filter((item) => item.status !== 'done');
    if (queue.length === 0) return;

    const cleanName = (editingName ? nameDraft : uploaderName).trim().slice(0, 50);
    if (!cleanName) {
      setEditingName(true);
      setFeedback({
        type: 'error',
        title: 'Your name is required',
        message: 'Add your name so family members know who shared these photos.',
      });
      return;
    }
    if (editingName) {
      onSaveUploaderName?.(cleanName);
      setEditingName(false);
    }

    const uploadUrl = apiUrl('/api/photos');
    const batchSkipped = [...skippedNotes];
    const totalToRun = queue.length;
    const alreadyDone = itemsRef.current.length - totalToRun;

    cancelRequestedRef.current = false;
    setUploading(true);
    setFeedback(null);

    let runSucceeded = 0;
    let runFailed = 0;
    let pausedByNetwork = false;
    let pausedByStorage = false;
    let pausedByUser = false;

    for (let i = 0; i < queue.length; i += 1) {
      if (cancelRequestedRef.current) {
        pausedByUser = true;
        break;
      }

      const current = queue[i];
      const overallIndex = alreadyDone + i + 1;
      const overallTotal = itemsRef.current.length;

      patchItem(current.id, { status: 'uploading', progress: 0, error: null });
      onNotify?.({
        type: 'progress',
        message: `Uploading ${overallIndex} of ${overallTotal}...`,
        progress: Math.round(((overallIndex - 1) / Math.max(1, overallTotal)) * 100),
        dismissible: false,
      });

      const result = await uploadSingleFile({
        url: uploadUrl,
        file: current.file,
        uploaderName: cleanName,
        dayKey,
        spot: resolvedSpot,
        onXhr: (xhr) => {
          activeXhrRef.current = xhr;
        },
        onProgress: (pct) => {
          patchItem(current.id, { progress: pct });
          const combined = Math.round(
            (((overallIndex - 1) + pct / 100) / Math.max(1, overallTotal)) * 100,
          );
          onNotify?.({
            type: 'progress',
            message: `Uploading ${overallIndex} of ${overallTotal} (${pct}%)`,
            progress: combined,
            dismissible: false,
          });
        },
      });

      activeXhrRef.current = null;

      if (result.ok) {
        runSucceeded += 1;
        patchItem(current.id, { status: 'done', progress: 100, error: null });
        continue;
      }

      if (result.aborted) {
        pausedByUser = true;
        patchItem(current.id, { status: 'queued', progress: 0, error: null });
        break;
      }

      runFailed += 1;
      patchItem(current.id, {
        status: 'failed',
        progress: 0,
        error: result.error || 'Failed',
      });

      if (result.lowStorage) {
        pausedByStorage = true;
        onNotify?.({
          type: 'error',
          message: 'Hotspot phone storage is nearly full — ask Admin to clear space',
        });
        break;
      }

      if (result.networkError) {
        pausedByNetwork = true;
        onNotify?.({
          type: 'reconnecting',
          message: 'Reconnecting to hotspot...',
        });
        break;
      }
    }

    setUploading(false);

    if (runSucceeded > 0) {
      onUploaded?.();
    }

    const totalDoneNow = alreadyDone + runSucceeded;
    const totalItemsNow = itemsRef.current.length;
    const remainingNow = totalItemsNow - totalDoneNow;
    const dest = resolvedSpot || 'Unsorted';

    if (remainingNow === 0) {
      setFeedback(null);
      onNotify?.({
        type: batchSkipped.length > 0 ? 'warning' : 'success',
        message:
          batchSkipped.length > 0
            ? `Uploaded ${totalDoneNow} to ${dest} (${batchSkipped.length} skipped).`
            : `Uploaded ${totalDoneNow} ${totalDoneNow === 1 ? 'photo' : 'photos'} to ${dest}.`,
      });
      clearFinishedAndClose();
      return;
    }

    if (pausedByStorage) {
      setFeedback({
        type: 'error',
        title: 'Hotspot storage nearly full',
        message: `${totalDoneNow} uploaded, ${remainingNow} paused. Ask Admin to clear space, then tap Retry remaining.`,
      });
      return;
    }

    if (pausedByNetwork) {
      setFeedback({
        type: 'partial',
        title: 'Upload paused — hotspot disconnected',
        message: `${totalDoneNow} saved, ${remainingNow} waiting. Reconnect and tap Retry remaining.`,
      });
      return;
    }

    if (pausedByUser) {
      setFeedback({
        type: 'partial',
        title: 'Upload paused',
        message: `${totalDoneNow} saved, ${remainingNow} remaining. Tap Retry remaining whenever you're ready.`,
      });
      return;
    }

    setFeedback({
      type: 'partial',
      title: `${totalDoneNow} uploaded, ${runFailed} failed`,
      message: 'Already-uploaded photos are saved. Tap Retry remaining for unfinished files.',
    });
  }

  const isRetryState = !uploading && pendingCount > 0 && (doneCount > 0 || failedCount > 0);
  const overallProgress =
    items.length > 0
      ? Math.round(
          (items.reduce(
            (acc, item) => acc + (item.status === 'done' ? 100 : item.progress),
            0,
          ) /
            (items.length * 100)) *
            100,
        )
      : 0;

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-sheet-title"
      onClick={() => !uploading && onClose()}
    >
      <div className="upload-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-header">
          <div>
            <h2 id="upload-sheet-title" className="sheet-title">
              Upload Photos
            </h2>
            <p className="sheet-subtitle">
              One photo at a time to stay gentle on the hotspot
            </p>
          </div>
          <button
            type="button"
            className="icon-btn-subtle"
            onClick={handleCancelOrPause}
            aria-label="Close upload sheet"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {/* Remembered uploader name */}
          <div className="uploader-card">
            {editingName ? (
              <div className="uploader-edit-row">
                <input
                  type="text"
                  className="field-control"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Your name (e.g., Atharva, Mom, Dad)"
                  maxLength={50}
                  disabled={uploading}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCommitName();
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={handleCommitName}
                  disabled={!nameDraft.trim() || uploading}
                >
                  Save
                </button>
              </div>
            ) : (
              <div className="uploader-display-row">
                <div className="uploader-meta">
                  <span className="uploader-label">Uploading as</span>
                  <strong className="uploader-value">{uploaderName}</strong>
                </div>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => {
                    setNameDraft(uploaderName);
                    setEditingName(true);
                  }}
                  disabled={uploading}
                >
                  Edit
                </button>
              </div>
            )}
          </div>

          {/* Pre-fixed Day (inferred from current date) & Spot */}
          <div className="sheet-fields">
            <div className="uploader-card upload-day-card">
              <div className="uploader-display-row">
                <div className="uploader-meta">
                  <span className="uploader-label">
                    Trip day {dayKey === inferredDayKey ? '(today)' : '(override)'}
                  </span>
                  <strong className="uploader-value">{formatDayShort(dayKey)}</strong>
                  {activeDay?.dressCode && (
                    <span className="day-dress-code">
                      Dress Code: {activeDay.dressCode}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => setEditingDay((prev) => !prev)}
                  disabled={uploading}
                >
                  {editingDay ? 'Done' : 'Change'}
                </button>
              </div>

              {editingDay && (
                <select
                  id="sheet-day"
                  aria-label="Override trip day"
                  className="field-control upload-day-select"
                  value={dayKey}
                  onChange={handleDayChange}
                  disabled={uploading}
                >
                  {ITINERARY.map((day) => (
                    <option key={day.key} value={day.key}>
                      {formatDayShort(day.key)}
                      {day.dressCode ? ` — ${day.dressCode}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {dayKey !== 'extras' && (
              <div className="field-group">
                <label htmlFor="sheet-spot" className="field-label">
                  Spot <span className="field-opt">(optional)</span>
                </label>
                <select
                  id="sheet-spot"
                  className="field-control"
                  value={selectedSpot}
                  onChange={(e) => setSelectedSpot(e.target.value)}
                  disabled={uploading}
                >
                  <option value="">Unsorted (skip spot)</option>
                  {presetSpots.map((spot) => (
                    <option key={spot} value={spot}>
                      {spot}
                    </option>
                  ))}
                  <option value={CUSTOM_SPOT_OPTION}>+ Custom spot…</option>
                </select>
              </div>
            )}

            {isCustomSpotActive && (
              <div className="field-group">
                <label htmlFor="sheet-custom-spot" className="field-label">
                  Custom spot <span className="field-opt">(blank → Unsorted)</span>
                </label>
                <input
                  id="sheet-custom-spot"
                  type="text"
                  className="field-control"
                  value={customSpot}
                  onChange={(e) => setCustomSpot(e.target.value)}
                  placeholder="e.g., Sunset Point, Beach Café"
                  maxLength={60}
                  disabled={uploading}
                />
              </div>
            )}
          </div>

          {/* Picker dropzone */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="file-input-hidden"
            onChange={handleFileChange}
            disabled={uploading}
          />
          <button
            type="button"
            className="dropzone-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || items.length >= MAX_BATCH_FILES}
          >
            <IconUpload size={20} />
            <span className="dropzone-title">
              {items.length > 0 ? 'Add more photos' : 'Choose photos from phone'}
            </span>
            <span className="dropzone-hint">
              JPG, PNG, WebP, or GIF · up to {MAX_BATCH_FILES} per batch
            </span>
          </button>

          {feedback && (
            <div
              className={`inline-banner inline-banner-${feedback.type}`}
              role={feedback.type === 'error' ? 'alert' : 'status'}
            >
              <div>
                <strong>{feedback.title}</strong>
                <p>{feedback.message}</p>
                {feedback.details && feedback.details.length > 0 && (
                  <ul>
                    {feedback.details.map((entry, idx) => (
                      <li key={`${entry}-${idx}`}>{entry}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {items.length > 0 && (
            <div className="sheet-preview-section">
              <div className="sheet-preview-meta">
                <span>
                  {doneCount > 0
                    ? `${doneCount} done · ${pendingCount} remaining`
                    : `${items.length} queued · ${formatBytes(totalBytes)}`}
                </span>
                <span>
                  {dayKey} / {resolvedSpot || 'Unsorted'}
                </span>
              </div>

              {(uploading || doneCount > 0) && (
                <div className="sheet-progress" aria-live="polite">
                  <div className="bar-progress-track">
                    <div
                      className="bar-progress-fill"
                      style={{ width: `${overallProgress}%` }}
                    />
                  </div>
                  <span className="bar-progress-text">{overallProgress}%</span>
                </div>
              )}

              <div className="sheet-preview-grid" aria-label="Upload queue">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className={`preview-tile preview-status-${item.status}`}
                  >
                    <img src={item.previewUrl} alt={item.file.name} />

                    {item.status === 'uploading' && (
                      <span className="preview-status-badge is-uploading">
                        {item.progress}%
                      </span>
                    )}
                    {item.status === 'done' && (
                      <span className="preview-status-badge is-done" aria-label="Uploaded">
                        <IconCheck size={11} />
                      </span>
                    )}
                    {item.status === 'failed' && (
                      <span className="preview-status-badge is-failed">
                        Failed
                      </span>
                    )}
                    {item.status === 'queued' && (uploading || doneCount > 0 || failedCount > 0) && (
                      <span className="preview-status-badge is-queued">
                        Queued
                      </span>
                    )}

                    {item.status !== 'uploading' && item.status !== 'done' && (
                      <button
                        type="button"
                        className="preview-remove"
                        onClick={() => handleRemoveItem(item.id)}
                        aria-label={`Remove ${item.file.name}`}
                      >
                        <IconX size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky footer */}
        <div className="sheet-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={handleCancelOrPause}
          >
            {uploading ? 'Pause' : 'Cancel'}
          </button>
          <button
            type="button"
            className="btn-primary sheet-submit-btn"
            onClick={runQueue}
            disabled={uploading || pendingCount === 0}
          >
            {uploading
              ? `Uploading (${overallProgress}%)`
              : isRetryState
                ? `Retry remaining (${pendingCount})`
                : pendingCount > 0
                  ? `Upload ${pendingCount} ${pendingCount === 1 ? 'Photo' : 'Photos'}`
                  : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  );
}
