import { useState } from 'react';
import { ITINERARY, formatDayShort, getSpotsForDay } from '../../../shared/itinerary.js';
import { apiUrl } from '../config/api.js';
import { IconLock, IconTrash } from './Icons.jsx';

const CUSTOM_SPOT_OPTION = '__custom__';

export default function AdminSelectionBar({
  selectedIds,
  adminToken,
  onClearSelection,
  onLock,
  onMoved,
  onSpotRenamed,
  onDeleted,
  onUnauthorized,
}) {
  const [targetDay, setTargetDay] = useState('day_0');
  const [selectedSpot, setSelectedSpot] = useState('');
  const [customSpot, setCustomSpot] = useState('');
  const [busyAction, setBusyAction] = useState(null); // 'move' | 'rename' | 'delete' | null
  const [actionError, setActionError] = useState(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  const presetSpots = getSpotsForDay(targetDay);
  const isCustomSpotActive =
    targetDay === 'extras' || selectedSpot === CUSTOM_SPOT_OPTION;
  const resolvedSpot = isCustomSpotActive ? customSpot.trim() : selectedSpot.trim();
  const isBusy = busyAction !== null;

  function handleDayChange(event) {
    setTargetDay(event.target.value);
    setSelectedSpot('');
    setCustomSpot('');
    setActionError(null);
  }

  async function handleMove() {
    if (selectedIds.length === 0 || isBusy) return;

    setBusyAction('move');
    setActionError(null);

    try {
      const response = await fetch(apiUrl('/api/photos/move'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          photoIds: selectedIds,
          targetDay,
          targetSpot: resolvedSpot,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (response.status === 401 || response.status === 503) {
        onUnauthorized?.(payload?.error || 'Session expired. Please unlock again.');
        return;
      }

      if (!response.ok) {
        throw new Error(payload?.error || `Move failed (${response.status})`);
      }

      onMoved?.({
        movedCount: typeof payload?.movedCount === 'number' ? payload.movedCount : 0,
        errors: Array.isArray(payload?.errors) ? payload.errors : [],
        targetDay,
        targetSpot: resolvedSpot || 'Unsorted',
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to move selected photos.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmRename(event) {
    event?.preventDefault();
    if (selectedIds.length === 0 || isBusy) return;

    const nextSpot = renameValue.trim();
    setBusyAction('rename');
    setActionError(null);

    try {
      const response = await fetch(apiUrl('/api/photos/bulk-spot'), {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          photoIds: selectedIds,
          spot: nextSpot,
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (response.status === 401 || response.status === 503) {
        setRenameModalOpen(false);
        onUnauthorized?.(payload?.error || 'Session expired. Please unlock again.');
        return;
      }

      if (!response.ok) {
        throw new Error(payload?.error || `Rename failed (${response.status})`);
      }

      setRenameModalOpen(false);
      setRenameValue('');
      onSpotRenamed?.({
        updatedCount: typeof payload?.updatedCount === 'number' ? payload.updatedCount : 0,
        errors: Array.isArray(payload?.errors) ? payload.errors : [],
        spot: nextSpot || 'Unsorted',
      });
    } catch (err) {
      setRenameModalOpen(false);
      setActionError(err instanceof Error ? err.message : 'Unable to rename spot.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmDelete() {
    if (selectedIds.length === 0 || isBusy) return;

    setBusyAction('delete');
    setActionError(null);

    try {
      const response = await fetch(apiUrl('/api/photos/delete'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ photoIds: selectedIds }),
      });

      const contentType = response.headers.get('content-type') || '';
      const payload = contentType.includes('application/json')
        ? await response.json()
        : null;

      if (response.status === 401 || response.status === 503) {
        setConfirmDeleteOpen(false);
        onUnauthorized?.(payload?.error || 'Session expired. Please unlock again.');
        return;
      }

      if (!response.ok) {
        throw new Error(payload?.error || `Delete failed (${response.status})`);
      }

      setConfirmDeleteOpen(false);
      onDeleted?.({
        deletedCount: typeof payload?.deletedCount === 'number' ? payload.deletedCount : 0,
        deletedIds: Array.isArray(payload?.deletedIds) ? payload.deletedIds : [],
        errors: Array.isArray(payload?.errors) ? payload.errors : [],
      });
    } catch (err) {
      setConfirmDeleteOpen(false);
      setActionError(err instanceof Error ? err.message : 'Unable to delete selected photos.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <>
      <div className="floating-bar admin-select-bar" role="region" aria-label="Manage selected photos">
        <div className="floating-bar-inner">
          <div className="admin-bar-top">
            <strong className="admin-bar-count">
              {selectedIds.length} selected · Move to Day / Spot
            </strong>
            <div className="admin-bar-top-links">
              <button
                type="button"
                className="text-link"
                onClick={onClearSelection}
                disabled={isBusy}
              >
                Clear
              </button>
              <button
                type="button"
                className="text-link text-link-lock"
                onClick={onLock}
                disabled={isBusy}
              >
                <IconLock size={13} />
                Lock
              </button>
            </div>
          </div>

          <div className="admin-bar-controls">
            <select
              aria-label="Target day"
              className="field-control admin-control"
              value={targetDay}
              onChange={handleDayChange}
              disabled={isBusy}
            >
              {ITINERARY.map((day) => (
                <option key={day.key} value={day.key}>
                  {formatDayShort(day.key)}
                  {day.key === 'extras' ? ' (custom)' : ''}
                </option>
              ))}
            </select>

            {targetDay !== 'extras' && (
              <select
                aria-label="Target spot"
                className="field-control admin-control"
                value={selectedSpot}
                onChange={(e) => setSelectedSpot(e.target.value)}
                disabled={isBusy}
              >
                <option value="">Unsorted</option>
                {presetSpots.map((spot) => (
                  <option key={spot} value={spot}>
                    {spot}
                  </option>
                ))}
                <option value={CUSTOM_SPOT_OPTION}>+ Custom spot…</option>
              </select>
            )}

            {isCustomSpotActive && (
              <input
                type="text"
                aria-label="Custom target spot"
                className="field-control admin-control"
                value={customSpot}
                onChange={(e) => setCustomSpot(e.target.value)}
                placeholder="Custom spot (blank → Unsorted)"
                maxLength={60}
                disabled={isBusy}
              />
            )}

            <div className="admin-action-buttons-3">
              <button
                type="button"
                className="btn-primary bar-btn"
                onClick={handleMove}
                disabled={isBusy || selectedIds.length === 0}
              >
                {busyAction === 'move' ? 'Moving...' : 'Move'}
              </button>
              <button
                type="button"
                className="btn-secondary bar-btn"
                onClick={() => {
                  setRenameValue('');
                  setRenameModalOpen(true);
                }}
                disabled={isBusy || selectedIds.length === 0}
              >
                {busyAction === 'rename' ? 'Renaming...' : 'Rename spot'}
              </button>
              <button
                type="button"
                className="btn-danger bar-btn"
                onClick={() => setConfirmDeleteOpen(true)}
                disabled={isBusy || selectedIds.length === 0}
              >
                <IconTrash size={15} />
                <span>{busyAction === 'delete' ? 'Deleting...' : 'Delete selected'}</span>
              </button>
            </div>
          </div>

          {actionError && (
            <p className="bar-error" role="alert">
              {actionError}
            </p>
          )}
        </div>
      </div>

      {renameModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-spot-title"
          onClick={() => !isBusy && setRenameModalOpen(false)}
        >
          <form
            className="modal-card"
            onSubmit={handleConfirmRename}
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="rename-spot-title">
              Bulk Rename Spot ({selectedIds.length})
            </h2>
            <p className="modal-hint">
              Keeps each photo in its existing day folder and updates its spot label and
              subfolder. Leave blank to move to <strong>Unsorted</strong>.
            </p>
            <input
              type="text"
              className="field-control"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="e.g., Somnath Sunset (blank → Unsorted)"
              maxLength={60}
              autoFocus
              disabled={isBusy}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setRenameModalOpen(false)}
                disabled={isBusy}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={isBusy}>
                {busyAction === 'rename' ? 'Updating...' : 'Update spot'}
              </button>
            </div>
          </form>
        </div>
      )}

      {confirmDeleteOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
          onClick={() => !isBusy && setConfirmDeleteOpen(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2 id="delete-confirm-title">
              Delete {selectedIds.length} {selectedIds.length === 1 ? 'photo' : 'photos'}?
            </h2>
            <p className="modal-hint">
              This permanently removes the selected{' '}
              {selectedIds.length === 1 ? 'photo' : 'photos'} from storage and the album
              database.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setConfirmDeleteOpen(false)}
                disabled={isBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-danger"
                onClick={handleConfirmDelete}
                disabled={isBusy}
              >
                {busyAction === 'delete'
                  ? 'Deleting...'
                  : `Delete ${selectedIds.length} ${selectedIds.length === 1 ? 'Photo' : 'Photos'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
