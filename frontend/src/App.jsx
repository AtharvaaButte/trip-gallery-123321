import { useState } from 'react';

function resolveHealthUrl() {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();

  if (configured) {
    const normalized = configured.replace(/\/+$/, '');
    if (normalized === '/api' || normalized.endsWith('/api')) {
      return `${normalized}/health`;
    }
    return `${normalized}/api/health`;
  }

  // In production builds, default to same-origin /api.
  // In local/LAN dev, default to port 4000 on the current hostname.
  if (import.meta.env.DEV) {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:4000/api/health`;
  }

  return '/api/health';
}

const STATUS_META = {
  idle: { label: 'Not Checked', className: 'badge-idle' },
  loading: { label: 'Checking...', className: 'badge-loading' },
  ok: { label: 'Healthy', className: 'badge-ok' },
  error: { label: 'Error', className: 'badge-error' },
};

export default function App() {
  const [status, setStatus] = useState('idle');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [checkedAt, setCheckedAt] = useState(null);

  const healthUrl = resolveHealthUrl();
  const badge = STATUS_META[status];

  async function handleCheckHealth() {
    setStatus('loading');
    setError(null);

    try {
      const response = await fetch(healthUrl, {
        headers: { Accept: 'application/json' },
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : await response.text();

      if (!response.ok) {
        const message =
          typeof payload === 'object' && payload !== null && payload.error
            ? `${response.status} ${response.statusText}: ${payload.error}`
            : `Request failed with status ${response.status} ${response.statusText}`;
        throw new Error(message);
      }

      setData(payload);
      setStatus('ok');
      setCheckedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setData(null);
      setStatus('error');
      setError(err instanceof Error ? err.message : 'Unable to reach backend API.');
      setCheckedAt(new Date().toLocaleTimeString());
    }
  }

  return (
    <main className="page">
      <section className="card" aria-labelledby="app-title">
        <header className="card-header">
          <div>
            <p className="eyebrow">Trip Gallery</p>
            <h1 id="app-title">API Health Demo</h1>
          </div>
          <span className={`badge ${badge.className}`} role="status" aria-live="polite">
            <span className="dot" aria-hidden="true" />
            {badge.label}
          </span>
        </header>

        <div className="endpoint-row">
          <span className="endpoint-label">Endpoint</span>
          <code className="endpoint-url">{healthUrl}</code>
        </div>

        <div className="actions">
          <button
            type="button"
            className="btn-primary"
            onClick={handleCheckHealth}
            disabled={status === 'loading'}
          >
            {status === 'loading' ? 'Checking...' : 'Check Health'}
          </button>
          {checkedAt && <span className="meta">Last checked at {checkedAt}</span>}
        </div>

        {error && (
          <div className="panel panel-error" role="alert">
            <h2>Request Failed</h2>
            <p>{error}</p>
            <p className="hint">
              Make sure the backend is running on port 4000 and accessible from this device.
            </p>
          </div>
        )}

        <div className="panel panel-json">
          <h2>Response JSON</h2>
          <pre>
            <code>{data ? JSON.stringify(data, null, 2) : '// Click "Check Health" to fetch /api/health'}</code>
          </pre>
        </div>
      </section>
    </main>
  );
}
