import { useState } from 'react';
import { downloadPhotosBatch } from '../utils/mediaActions.js';
import { IconDownload } from './Icons.jsx';

export default function FamilySelectBar({
  selectedPhotos,
  onCancel,
  onNotify,
}) {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });

  const count = selectedPhotos.length;

  async function handleDownload() {
    if (count === 0 || downloading) return;
    setDownloading(true);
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
      setDownloading(false);
      setProgress({ current: 0, total: 0 });
    }
  }

  const pct =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="floating-bar family-select-bar" role="region" aria-label="Selected photo actions">
      <div className="floating-bar-inner">
        {downloading && (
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
          <button
            type="button"
            className="btn-primary bar-btn"
            onClick={handleDownload}
            disabled={count === 0 || downloading}
          >
            <IconDownload size={16} />
            <span>
              {downloading
                ? `Saving ${progress.current}/${progress.total}`
                : `Download (${count})`}
            </span>
          </button>

          <button
            type="button"
            className="btn-ghost bar-btn-cancel"
            onClick={onCancel}
            disabled={downloading}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
