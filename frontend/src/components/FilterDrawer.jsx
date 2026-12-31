import { ITINERARY, formatDayShort } from '../../../shared/itinerary.js';
import { IconX } from './Icons.jsx';

export default function FilterDrawer({
  open,
  activeTab,
  selectedDay,
  selectedSpot,
  selectedUploader,
  dayCounts,
  spotOptions,
  uploaders,
  matchingTotal,
  onSelectDay,
  onSelectSpot,
  onSelectUploader,
  onClearAll,
  onClose,
}) {
  if (!open) return null;

  const hasFilters = Boolean(selectedDay || selectedSpot || selectedUploader);

  return (
    <section className="filter-drawer" aria-label="Filter photos">
      <div className="filter-drawer-header">
        <span className="filter-drawer-title">Filter Album</span>
        <button
          type="button"
          className="icon-btn-subtle"
          onClick={onClose}
          aria-label="Close filters"
        >
          <IconX size={16} />
        </button>
      </div>

      <div className="filter-section">
        <span className="filter-label">Day</span>
        <div className="pills-wrap">
          <button
            type="button"
            className={`pill ${selectedDay === '' ? 'pill-active' : ''}`}
            onClick={() => onSelectDay('')}
          >
            All Days
          </button>
          {ITINERARY.map((day) => {
            const count = dayCounts[day.key] || 0;
            return (
              <button
                key={day.key}
                type="button"
                className={`pill ${selectedDay === day.key ? 'pill-active' : ''}`}
                onClick={() => onSelectDay(selectedDay === day.key ? '' : day.key)}
              >
                {formatDayShort(day.key)}
                {count > 0 && <span className="pill-count">{count}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab !== 'unsorted' && spotOptions.length > 0 && (
        <div className="filter-section">
          <span className="filter-label">Spot</span>
          <div className="pills-wrap">
            <button
              type="button"
              className={`pill ${selectedSpot === '' ? 'pill-active' : ''}`}
              onClick={() => onSelectSpot('')}
            >
              All Spots
            </button>
            {spotOptions.map((spot) => (
              <button
                key={spot}
                type="button"
                className={`pill ${selectedSpot === spot ? 'pill-active' : ''}`}
                onClick={() => onSelectSpot(selectedSpot === spot ? '' : spot)}
              >
                {spot}
              </button>
            ))}
          </div>
        </div>
      )}

      {uploaders.length > 0 && (
        <div className="filter-section">
          <span className="filter-label">Uploaded by</span>
          <div className="pills-wrap">
            <button
              type="button"
              className={`pill ${selectedUploader === '' ? 'pill-active' : ''}`}
              onClick={() => onSelectUploader('')}
            >
              Everyone
            </button>
            {uploaders.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className={`pill ${selectedUploader === entry.name ? 'pill-active' : ''}`}
                onClick={() =>
                  onSelectUploader(selectedUploader === entry.name ? '' : entry.name)
                }
              >
                {entry.name}
                <span className="pill-count">{entry.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="filter-drawer-footer">
        <button
          type="button"
          className="btn-ghost btn-sm"
          onClick={onClearAll}
          disabled={!hasFilters}
        >
          Clear all
        </button>
        <button type="button" className="btn-primary btn-sm" onClick={onClose}>
          Show {matchingTotal} {matchingTotal === 1 ? 'photo' : 'photos'}
        </button>
      </div>
    </section>
  );
}
