import { IconCheck, IconX } from './Icons.jsx';

export default function ToastBanner({ toast, onDismiss }) {
  if (!toast) return null;

  const { type = 'info', message, progress = null, dismissible = true } = toast;

  return (
    <div className="toast-container" aria-live="polite">
      <div className={`toast toast-${type}`} role={type === 'error' ? 'alert' : 'status'}>
        <div className="toast-content">
          {type === 'reconnecting' && <span className="toast-pulse" aria-hidden="true" />}
          {type === 'success' && (
            <span className="toast-icon" aria-hidden="true">
              <IconCheck size={14} />
            </span>
          )}
          <span className="toast-message">{message}</span>
          {dismissible && onDismiss && (
            <button
              type="button"
              className="toast-close"
              onClick={onDismiss}
              aria-label="Dismiss notification"
            >
              <IconX size={14} />
            </button>
          )}
        </div>
        {typeof progress === 'number' && (
          <div className="toast-progress-track">
            <div
              className="toast-progress-fill"
              style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
