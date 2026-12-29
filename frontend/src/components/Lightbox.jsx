import { useEffect, useRef } from 'react';
import { getDayByKey } from '../../../shared/itinerary.js';
import { getPhotoFileUrl } from '../config/api.js';

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(mtimeMs) {
  if (!Number.isFinite(mtimeMs)) return '';
  return new Date(mtimeMs).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function Lightbox({ photos, index, onClose, onNavigate }) {
  const touchStartX = useRef(null);
  const photo = photos[index];
  const hasMultiple = photos.length > 1;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowRight' && hasMultiple) {
        onNavigate((index + 1) % photos.length);
      } else if (event.key === 'ArrowLeft' && hasMultiple) {
        onNavigate((index - 1 + photos.length) % photos.length);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [hasMultiple, index, onClose, onNavigate, photos.length]);

  if (!photo) return null;

  const src = getPhotoFileUrl(photo);
  const dayLabel = getDayByKey(photo.dayKey)?.label || photo.dayKey;
  const displayName = photo.originalName || photo.filename || photo.name;

  function goPrev() {
    onNavigate((index - 1 + photos.length) % photos.length);
  }

  function goNext() {
    onNavigate((index + 1) % photos.length);
  }

  function handleTouchStart(event) {
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchEnd(event) {
    if (touchStartX.current === null || !hasMultiple) return;
    const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
    const deltaX = endX - touchStartX.current;
    touchStartX.current = null;

    if (Math.abs(deltaX) > 45) {
      if (deltaX < 0) goNext();
      else goPrev();
    }
  }

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo viewer: ${displayName}`}
      onClick={onClose}
    >
      <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox-counter">
          {index + 1} / {photos.length}
        </span>
        <div className="lightbox-topbar-actions">
          <a
            href={src}
            download={displayName}
            className="lightbox-btn"
            aria-label={`Download ${displayName}`}
          >
            Save
          </a>
          <button
            type="button"
            className="lightbox-btn lightbox-close"
            onClick={onClose}
            aria-label="Close viewer"
          >
            ✕
          </button>
        </div>
      </div>

      <div
        className="lightbox-stage"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {hasMultiple && (
          <button
            type="button"
            className="lightbox-nav lightbox-prev"
            onClick={goPrev}
            aria-label="Previous photo"
          >
            ‹
          </button>
        )}

        <img className="lightbox-image" src={src} alt={displayName} />

        {hasMultiple && (
          <button
            type="button"
            className="lightbox-nav lightbox-next"
            onClick={goNext}
            aria-label="Next photo"
          >
            ›
          </button>
        )}
      </div>

      <div className="lightbox-footer" onClick={(e) => e.stopPropagation()}>
        <div className="lightbox-tags">
          <span className="lightbox-tag">{dayLabel}</span>
          <span className={`lightbox-tag ${photo.bucket === 'unsorted' ? 'lightbox-tag-muted' : ''}`}>
            {photo.spot}
          </span>
          {photo.uploaderName && (
            <span className="lightbox-tag lightbox-tag-uploader">by {photo.uploaderName}</span>
          )}
        </div>
        <p className="lightbox-name">{displayName}</p>
        <p className="lightbox-meta">
          {[formatBytes(photo.sizeBytes ?? photo.size), formatDate(photo.mtimeMs)]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
    </div>
  );
}
