import { useState } from 'react';
import { apiUrl } from '../config/api.js';
import { IconLock } from './Icons.jsx';

export default function AdminPinModal({ onAuthenticated, onClose }) {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(event) {
    event.preventDefault();
    const trimmed = pin.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch(apiUrl('/api/admin/auth'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ pin: trimmed }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (!response.ok) {
        throw new Error(payload?.error || `Authentication failed (${response.status})`);
      }

      if (!payload?.token) {
        throw new Error('Server did not return an admin token.');
      }

      onAuthenticated({
        token: payload.token,
        expiresAt: payload.expiresAt || null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify PIN.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-pin-title"
      onClick={onClose}
    >
      <form
        className="modal-card"
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-title-row">
          <span className="modal-icon-badge" aria-hidden="true">
            <IconLock size={16} />
          </span>
          <h2 id="admin-pin-title">Enter PIN</h2>
        </div>
        <p className="modal-hint">
          Unlock organizer tools to move or delete photos.
        </p>

        <input
          type="password"
          inputMode="numeric"
          className="field-control pin-input"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="••••"
          autoComplete="current-password"
          autoFocus
          disabled={submitting}
        />

        {error && (
          <p className="modal-error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={!pin.trim() || submitting}
          >
            {submitting ? 'Checking...' : 'Unlock'}
          </button>
        </div>
      </form>
    </div>
  );
}
