import { useState } from 'react';
import { ITINERARY, getSpotsForDay } from '../../../shared/itinerary.js';
import { apiUrl } from '../config/api.js';

const CUSTOM_SPOT_OPTION = '__custom__';

export default function MoveBar({
  selectedIds,
  adminToken,
  onClearSelection,
  onMoved,
  onUnauthorized,
}) {
  const [targetDay, setTargetDay] = useState('day_0');
  const [selectedSpot, setSelectedSpot] = useState('');
  const [customSpot, setCustomSpot] = useState('');
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState(null);

  const presetSpots = getSpotsForDay(targetDay);
  const isCustomSpotActive =
    targetDay === 'extras' || selectedSpot === CUSTOM_SPOT_OPTION;
  const resolvedSpot = isCustomSpotActive ? customSpot.trim() : selectedSpot.trim();

  function handleDayChange(event) {
    setTargetDay(event.target.value);
    setSelectedSpot('');
    setCustomSpot('');
    setMoveError(null);
  }

  async function handleMove() {
    if (selectedIds.length === 0 || moving) return;

    setMoving(true);
    setMoveError(null);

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
        onUnauthorized?.(payload?.error || 'Admin session expired. Please unlock again.');
        return;
      }

      if (!response.ok) {
        throw new Error(payload?.error || `Move failed (${response.status})`);
      }

      const movedCount = typeof payload?.movedCount === 'number' ? payload.movedCount : 0;
      const errors = Array.isArray(payload?.errors) ? payload.errors : [];

      onMoved?.({
        movedCount,
        errors,
        targetDay,
        targetSpot: resolvedSpot || 'Unsorted',
      });
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : 'Unable to move selected photos.');
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="move-bar" role="region" aria-label="Move selected photos">
      <div className="move-bar-inner">
        <div className="move-bar-top">
          <strong className="move-bar-count">
            {selectedIds.length} selected — Move to:
          </strong>
          <button
            type="button"
            className="move-bar-clear"
            onClick={onClearSelection}
            disabled={moving}
          >
            Clear
          </button>
        </div>

        <div className="move-bar-controls">
          <select
            aria-label="Target day"
            className="field-control move-control"
            value={targetDay}
            onChange={handleDayChange}
            disabled={moving}
          >
            {ITINERARY.map((day) => (
              <option key={day.key} value={day.key}>
                {day.label}
                {day.key === 'extras' ? ' (custom)' : ''}
              </option>
            ))}
          </select>

          {targetDay !== 'extras' && (
            <select
              aria-label="Target spot"
              className="field-control move-control"
              value={selectedSpot}
              onChange={(e) => setSelectedSpot(e.target.value)}
              disabled={moving}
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
              className="field-control move-control"
              value={customSpot}
              onChange={(e) => setCustomSpot(e.target.value)}
              placeholder="Custom spot (blank → Unsorted)"
              maxLength={60}
              disabled={moving}
            />
          )}

          <button
            type="button"
            className="btn-primary move-submit-btn"
            onClick={handleMove}
            disabled={moving || selectedIds.length === 0}
          >
            {moving ? 'Moving...' : 'Move selected'}
          </button>
        </div>

        {moveError && (
          <p className="move-bar-error" role="alert">
            {moveError}
          </p>
        )}
      </div>
    </div>
  );
}
