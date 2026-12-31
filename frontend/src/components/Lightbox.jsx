import { useEffect, useRef, useState } from 'react';
import { formatDayShort, getDayByKey } from '../../../shared/itinerary.js';
import { getPhotoFileUrl } from '../config/api.js';
import { downloadSinglePhoto } from '../utils/mediaActions.js';
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconHeart,
  IconX,
} from './Icons.jsx';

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

export default function Lightbox({
  photos,
  index,
  likedIds,
  onToggleLike,
  onClose,
  onNavigate,
  onNotify,
}) {
  const touchStartX = useRef(null);
  const movedRef = useRef(false);

  const [showCaption, setShowCaption] = useState(true);
  const [downloadState, setDownloadState] = useState('idle'); // 'idle' | 'saving' | 'saved'

  const photo = photos[index];
  const hasMultiple = photos.length > 1;

  useEffect(() => {
    setDownloadState('idle');
  }, [photo?.id]);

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
  const day = getDayByKey(photo.dayKey);
  const dayLabel = formatDayShort(photo.dayKey);
  const displayName = photo.originalName || photo.filename || photo.name;
  const isLiked = likedIds?.has(photo.id) || false;
  const likesCount = Number(photo.likes_count ?? photo.likesCount ?? 0);

  function goPrev() {
    onNavigate((index - 1 + photos.length) % photos.length);
  }

  function goNext() {
    onNavigate((index + 1) % photos.length);
  }

  function handleTouchStart(event) {
    movedRef.current = false;
    touchStartX.current = event.changedTouches[0]?.clientX ?? null;
  }

  function handleTouchMove(event) {
    if (touchStartX.current === null) return;
    const x = event.changedTouches[0]?.clientX ?? touchStartX.current;
    if (Math.abs(x - touchStartX.current) > 10) {
      movedRef.current = true;
    }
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

  function handleStageClick() {
    if (movedRef.current) {
      movedRef.current = false;
      return;
    }
    setShowCaption((prev) => !prev);
  }

  async function handleDownload() {
    if (downloadState === 'saving') return;
    setDownloadState('saving');
    try {
      await downloadSinglePhoto(photo);
      setDownloadState('saved');
      onNotify?.({
        type: 'success',
        message: 'Photo saved to device.',
      });
      setTimeout(() => {
        setDownloadState((curr) => (curr === 'saved' ? 'idle' : curr));
      }, 2200);
    } catch {
      setDownloadState('idle');
      onNotify?.({
        type: 'error',
        message: 'Could not download photo.',
      });
    }
  }

  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={`Photo viewer: ${displayName}`}
    >
      <div className="lightbox-topbar">
        <span className="lightbox-counter">
          {index + 1} / {photos.length}
        </span>

        <div className="lightbox-topbar-actions">
          <button
            type="button"
            className={`lightbox-like-btn ${isLiked ? 'is-liked' : ''}`}
            onClick={() => onToggleLike?.(photo)}
            aria-label={isLiked ? 'Unlike photo' : 'Like photo'}
            aria-pressed={isLiked}
          >
            <IconHeart size={16} filled={isLiked} />
            {likesCount > 0 && (
              <span className="lightbox-like-count">{likesCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`lightbox-icon-btn lightbox-download-btn ${
              downloadState === 'saved' ? 'is-saved' : ''
            }`}
            onClick={handleDownload}
            disabled={downloadState === 'saving'}
            aria-label={downloadState === 'saved' ? 'Saved' : 'Download photo'}
          >
            {downloadState === 'saved' ? (
              <span className="check-pop">
                <IconCheck size={18} />
              </span>
            ) : (
              <IconDownload size={18} />
            )}
          </button>

          <button
            type="button"
            className="lightbox-icon-btn"
            onClick={onClose}
            aria-label="Close viewer"
          >
            <IconX size={19} />
          </button>
        </div>
      </div>

      <div
        className="lightbox-stage"
        onClick={handleStageClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {hasMultiple && (
          <button
            type="button"
            className="lightbox-nav lightbox-prev"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="Previous photo"
          >
            <IconChevronLeft size={26} />
          </button>
        )}

        <img className="lightbox-image" src={src} alt={displayName} />

        {hasMultiple && (
          <button
            type="button"
            className="lightbox-nav lightbox-next"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="Next photo"
          >
            <IconChevronRight size={26} />
          </button>
        )}
      </div>

      <div className={`lightbox-footer ${showCaption ? 'caption-visible' : 'caption-hidden'}`}>
        <div className="lightbox-tags">
          <span className="lightbox-tag">{dayLabel}</span>
          <span className={`lightbox-tag ${photo.bucket === 'unsorted' ? 'lightbox-tag-amber' : ''}`}>
            {photo.spot}
          </span>
          {day?.dressCode && (
            <span className="lightbox-tag lightbox-tag-soft">{day.dressCode}</span>
          )}
          {photo.uploaderName && (
            <span className="lightbox-tag">by {photo.uploaderName}</span>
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
