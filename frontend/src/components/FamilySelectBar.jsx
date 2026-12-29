import { useState } from 'react';
import { downloadPhotosBatch, sharePhotos } from '../utils/mediaActions.js';
import { IconDownload, IconShare } from './Icons.jsx';

export default function FamilySelectBar({
  selectedPhotos,
  onCancel,
  onNotify,
}) {
  const [busyMode, setBusyMode] = useState(null); // 'download' | 'share' | null
  const [progress, setProgress] = useState({ current: 0, total: 0 });

  const count = selectedPhotos.length;
  const isBusy = busyMode !== null;

  async function handleDownload() {
    if (count === 0 || isBusy) return;
    setBusyMode('download');
    setProgress({ current: 0, total: count });

    try {
      const { succeeded, failed } = await downloadPhotosBatch(
        selectedPhotos,
        ({ current, total }) => {
          setProgress({ current, total });
          onNotify?.({
            type: 'progress',
            message: `Downloading ${current} of ${total}...`,
            progress: Math.round((current / Math.max(1, total)) * 100),
            dismissible: false,
          });
        },
      );

      if (failed > 0) {
        onNotify?.({
          type: 'warning',
          message: `Downloaded ${succeeded} ${succeeded === 1 ? 'photo' : 'photos'} (${failed} failed).`,
        });
      } else {
        onNotify?.({
          type: 'success',
          message: `Saved ${succeeded} ${succeeded === 1 ? 'photo' : 'photos'} to device.`,
        });
      }
    } finally {
      setBusyMode(null);
      setProgress({ current: 0, total: 0 });
    }
  }

  async function handleShare() {
    if (count === 0 || isBusy) return;
    setBusyMode('share');
    try {
      const result = await sharePhotos(selectedPhotos);
      if (result.mode === 'copied') {
        onNotify?.({
          type: 'success',
          message: `Copied ${count === 1 ? 'link' : `${count} photo links`} to clipboard.`,
        });
      } else if (result.mode === 'native-files' || result.mode === 'native-link') {
        onNotify?.({
          type: 'success',
          message: `Shared ${count} ${count === 1 ? 'photo' : 'photos'}.`,
        });
      } else if (result.mode === 'open' && result.url) {
        window.open(result.url, '_blank', 'noopener');
      }
    } catch {
      onNotify?.({
        type: 'error',
        message: 'Could not share selected photos.',
      });
    } finally {
      setBusyMode(null);
    }
  }

  const pct =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="floating-bar family-select-bar" role="region" aria-label="Selected photo actions">
      <div className="floating-bar-inner">
        {busyMode === 'download' && (
          <div className="bar-progress-row" aria-live="polite">
            <div className="bar-progress-track">
              <div className="bar-progress-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="bar-progress-text">
              {progress.current} / {progress.total}
            </span>
          </div>
        )}

        <div className="family-bar-row">
          <div className="family-bar-actions">
            <button
              type="button"
              className="btn-primary bar-btn"
              onClick={handleDownload}
              disabled={count === 0 || isBusy}
            >
              <IconDownload size={16} />
              <span>
                {busyMode === 'download'
                  ? `Saving ${progress.current}/${progress.total}`
                  : `Download (${count})`}
              </span>
            </button>

            <button
              type="button"
              className="btn-secondary bar-btn"
              onClick={handleShare}
              disabled={count === 0 || isBusy}
            >
              <IconShare size={16} />
              <span>{busyMode === 'share' ? 'Sharing...' : 'Share'}</span>
            </button>
          </div>

          <button
            type="button"
            className="btn-ghost bar-btn-cancel"
            onClick={onCancel}
            disabled={isBusy}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
