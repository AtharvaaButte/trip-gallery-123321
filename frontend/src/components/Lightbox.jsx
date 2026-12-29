import { useEffect, useRef } from 'react';
import { getPhotoUrl } from '../config/api.js';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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

  const src = getPhotoUrl(photo);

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
      aria-label={`Photo viewer: ${photo.name}`}
      onClick={onClose}
    >
      <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
        <span className="lightbox-counter">
          {index + 1} / {photos.length}
        </span>
        <div className="lightbox-topbar-actions">
          <a
            href={src}
            download={photo.name}
            className="lightbox-btn"
            aria-label={`Download ${photo.name}`}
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

        <img className="lightbox-image" src={src} alt={photo.name} />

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
        <p className="lightbox-name">{photo.name}</p>
        <p className="lightbox-meta">
          {[formatBytes(photo.size), formatDate(photo.mtimeMs)].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>
  );
}
