import { useEffect, useRef, useState } from 'react';
import { ITINERARY, getSpotsForDay } from '../../../shared/itinerary.js';
import { apiUrl } from '../config/api.js';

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

export default function UploadPanel({
  uploaderName,
  onEditUploader,
  onUploaded,
  defaultDayKey = 'day_0',
}) {
  const fileInputRef = useRef(null);
  const itemsRef = useRef([]);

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

  function handleDayChange(event) {
    const nextDay = event.target.value;
    setDayKey(nextDay);
    setSelectedSpot('');
    setCustomSpot('');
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
        rejected.push(`${file.name} (batch limit of ${MAX_BATCH_FILES} photos)`);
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
            ? `Some files were skipped (${rejected.length})`
            : 'No valid photos selected',
        message:
          accepted.length > 0
            ? `${accepted.length} valid ${accepted.length === 1 ? 'photo is' : 'photos are'} ready to upload.`
            : 'Only .jpg, .jpeg, .png, .webp, and .gif images are supported.',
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

  function handleClearAll() {
    for (const item of items) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setItems([]);
    setSkippedNotes([]);
    setFeedback(null);
    setProgress(0);
  }

  function handleUpload() {
    if (items.length === 0 || uploading) return;

    const cleanName = uploaderName.trim();
    if (!cleanName) {
      setFeedback({
        type: 'error',
        title: 'Name required',
        message: 'Set your name before uploading so everyone knows who shared these photos.',
      });
      onEditUploader?.();
      return;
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
        setProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      setProgress(0);
      setFeedback({
        type: 'error',
        title: 'Upload failed',
        message: `Could not reach ${uploadUrl}. Check your hotspot connection and try again.`,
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
        setProgress(100);

        const destinationLabel = resolvedSpot || 'Unsorted';
        if (batchSkipped.length > 0) {
          setFeedback({
            type: 'partial',
            title: `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'photo' : 'photos'} (${batchSkipped.length} skipped)`,
            message: `Saved under ${dayKey} · ${destinationLabel}.`,
            details: batchSkipped,
          });
        } else {
          setFeedback({
            type: 'success',
            title: `Uploaded ${uploadedCount} ${uploadedCount === 1 ? 'photo' : 'photos'}`,
            message: `Saved under ${dayKey} · ${destinationLabel}.`,
          });
        }

        onUploaded?.();
        return;
      }

      setProgress(0);
      const serverMessage =
        payload?.error || `Upload failed with status ${xhr.status} ${xhr.statusText}`.trim();

      setFeedback({
        type: 'error',
        title:
          xhr.status === 413
            ? 'File too large'
            : xhr.status === 415
              ? 'Unsupported file'
              : 'Upload failed',
        message: serverMessage,
      });
    };

    xhr.send(formData);
  }

  const totalBytes = items.reduce((sum, item) => sum + (item.file.size || 0), 0);

  return (
    <section className="upload-panel" aria-labelledby="upload-heading">
      <div className="upload-header">
        <div>
          <h2 id="upload-heading" className="upload-title">
            Add Trip Photos
          </h2>
          <p className="upload-subtitle">
            JPG, PNG, WebP, or GIF · up to {MAX_BATCH_FILES} per batch
          </p>
        </div>

        <button
          type="button"
          className="uploader-chip"
          onClick={onEditUploader}
          disabled={uploading}
        >
          {uploaderName ? (
            <>
              <span className="uploader-chip-dot" aria-hidden="true" />
              {uploaderName} <span className="uploader-chip-edit">Edit</span>
            </>
          ) : (
            'Set your name'
          )}
        </button>
      </div>

      <div className="upload-fields">
        <div className="field-group">
          <label htmlFor="upload-day" className="field-label">
            Day <span className="field-req">*</span>
          </label>
          <select
            id="upload-day"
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
            <label htmlFor="upload-spot" className="field-label">
              Spot <span className="field-opt">(optional)</span>
            </label>
            <select
              id="upload-spot"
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
            <label htmlFor="upload-custom-spot" className="field-label">
              Custom spot <span className="field-opt">(blank → Unsorted)</span>
            </label>
            <input
              id="upload-custom-spot"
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

        <div className="field-group field-group-action">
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
            className="btn-outline choose-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || items.length >= MAX_BATCH_FILES}
          >
            + Choose Photos
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`upload-banner upload-banner-${feedback.type}`}
          role={feedback.type === 'error' ? 'alert' : 'status'}
        >
          <div className="upload-banner-body">
            <strong>{feedback.title}</strong>
            <p>{feedback.message}</p>
            {feedback.details && feedback.details.length > 0 && (
              <ul className="upload-banner-list">
                {feedback.details.map((entry, idx) => (
                  <li key={`${entry}-${idx}`}>{entry}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="banner-dismiss"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
          >
            ✕
          </button>
        </div>
      )}

      {items.length > 0 && (
        <>
          <div className="upload-preview-list" aria-label="Selected photos">
            {items.map((item) => (
              <div key={item.id} className="upload-preview-item">
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="upload-preview-thumb"
                />
                <div className="upload-preview-info">
                  <span className="upload-preview-name">{item.file.name}</span>
                  <span className="upload-preview-size">{formatBytes(item.file.size)}</span>
                </div>
                <button
                  type="button"
                  className="upload-remove-btn"
                  onClick={() => handleRemoveItem(item.id)}
                  disabled={uploading}
                  aria-label={`Remove ${item.file.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {uploading && (
            <div className="upload-progress-wrap" aria-live="polite">
              <div className="upload-progress-track">
                <div className="upload-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <span className="upload-progress-label">Uploading… {progress}%</span>
            </div>
          )}

          <div className="upload-footer">
            <span className="upload-summary">
              {items.length} selected · {formatBytes(totalBytes)} →{' '}
              <strong>
                {dayKey} / {resolvedSpot || 'Unsorted'}
              </strong>
            </span>
            <div className="upload-footer-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={handleClearAll}
                disabled={uploading}
              >
                Clear
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={handleUpload}
                disabled={uploading || items.length === 0}
              >
                {uploading
                  ? `Uploading (${progress}%)`
                  : `Upload ${items.length} ${items.length === 1 ? 'Photo' : 'Photos'}`}
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
