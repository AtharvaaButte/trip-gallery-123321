import { useEffect, useRef, useState } from 'react';
import { ITINERARY, getSpotsForDay } from '../../../shared/itinerary.js';
import { apiUrl } from '../config/api.js';
import { IconUpload, IconX } from './Icons.jsx';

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

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(uploaderName || '');
  const [dayKey, setDayKey] = useState(defaultDayKey);
  const [selectedSpot, setSelectedSpot] = useState('');
  const [customSpot, setCustomSpot] = useState('');
  const [items, setItems] = useState([]);
  const [skippedNotes, setSkippedNotes] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [feedback, setFeedback] = useState(null);

  const presetSpots = getSpotsForDay(dayKey);
  const isCustomSpotActive =
    dayKey === 'extras' || selectedSpot === CUSTOM_SPOT_OPTION;
  const resolvedSpot = isCustomSpotActive ? customSpot.trim() : selectedSpot.trim();

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setNameDraft(uploaderName || '');
    setEditingName(!uploaderName);
    setFeedback(null);
    if (defaultDayKey) {
      setDayKey(defaultDayKey);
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
            ? `${accepted.length} valid ${accepted.length === 1 ? 'photo is' : 'photos are'} ready.`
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
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((item) => item.id !== id);
    });
  }

  function handleUpload() {
    if (items.length === 0 || uploading) return;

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
    const formData = new FormData();
    formData.append('uploaderName', cleanName);
    formData.append('dayKey', dayKey);
    if (resolvedSpot) {
      formData.append('spot', resolvedSpot);
    }
    for (const item of items) {
      formData.append('photos', item.file);
    }

    const batchSkipped = [...skippedNotes];
    setUploading(true);
    setProgress(0);
    setFeedback(null);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl);
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.round((event.loaded / event.total) * 100);
        setProgress(pct);
        onNotify?.({
          type: 'progress',
          message: `Uploading ${items.length} ${items.length === 1 ? 'photo' : 'photos'} (${pct}%)`,
          progress: pct,
          dismissible: false,
        });
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      setProgress(0);
      setFeedback({
        type: 'error',
        title: 'Upload failed',
        message: 'Could not reach the hotspot server. Please check your connection and retry.',
      });
      onNotify?.({
        type: 'reconnecting',
        message: 'Reconnecting to hotspot...',
      });
    };

    xhr.onload = () => {
      setUploading(false);

      let payload = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        const uploadedCount =
          typeof payload?.uploadedCount === 'number' ? payload.uploadedCount : items.length;

        for (const item of items) {
          URL.revokeObjectURL(item.previewUrl);
        }
        setItems([]);
        setSkippedNotes([]);
        setProgress(0);

        const dest = resolvedSpot || 'Unsorted';
        onNotify?.({
          type: batchSkipped.length > 0 ? 'warning' : 'success',
          message:
            batchSkipped.length > 0
              ? `Uploaded ${uploadedCount} to ${dest} (${batchSkipped.length} skipped).`
              : `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'photo' : 'photos'} to ${dest}.`,
        });

        onUploaded?.();
        onClose();
        return;
      }

      setProgress(0);
      setFeedback({
        type: 'error',
        title:
          xhr.status === 413
            ? 'File too large'
            : xhr.status === 415
              ? 'Unsupported format'
              : 'Upload failed',
        message:
          payload?.error || `Upload failed with status ${xhr.status} ${xhr.statusText}`.trim(),
      });
    };

    xhr.send(formData);
  }

  const totalBytes = items.reduce((sum, item) => sum + (item.file.size || 0), 0);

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
              Add memories to the shared family album
            </p>
          </div>
          <button
            type="button"
            className="icon-btn-subtle"
            onClick={onClose}
            disabled={uploading}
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

          {/* Day & Spot */}
          <div className="sheet-fields">
            <div className="field-group">
              <label htmlFor="sheet-day" className="field-label">
                Day <span className="field-req">*</span>
              </label>
              <select
                id="sheet-day"
                className="field-control"
                value={dayKey}
                onChange={handleDayChange}
                disabled={uploading}
              >
                {ITINERARY.map((day) => (
                  <option key={day.key} value={day.key}>
                    {day.label}
                    {day.spots.length > 0 ? ` — ${day.spots.join(', ')}` : ' — Optional custom spot'}
                  </option>
                ))}
              </select>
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
                  {items.length} selected · {formatBytes(totalBytes)}
                </span>
                <span>
                  {dayKey} / {resolvedSpot || 'Unsorted'}
                </span>
              </div>
              <div className="sheet-preview-grid" aria-label="Selected photos">
                {items.map((item) => (
                  <div key={item.id} className="preview-tile">
                    <img src={item.previewUrl} alt={item.file.name} />
                    <button
                      type="button"
                      className="preview-remove"
                      onClick={() => handleRemoveItem(item.id)}
                      disabled={uploading}
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <IconX size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {uploading && (
            <div className="sheet-progress" aria-live="polite">
              <div className="bar-progress-track">
                <div className="bar-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <span className="bar-progress-text">{progress}%</span>
            </div>
          )}
        </div>

        {/* Sticky footer */}
        <div className="sheet-footer">
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={uploading}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary sheet-submit-btn"
            onClick={handleUpload}
            disabled={uploading || items.length === 0}
          >
            {uploading
              ? `Uploading (${progress}%)`
              : items.length > 0
                ? `Upload ${items.length} ${items.length === 1 ? 'Photo' : 'Photos'}`
                : 'Upload'}
          </button>
        </div>
      </div>
    </div>
  );
}
