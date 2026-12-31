import './arrivals.css';

/** `shown` says whether the map is somewhere that has times. */
export function ReachToggle({ arrivals, shown }) {
  return (
    <>
      <label className="city-toggle">
        <input type="checkbox" checked={arrivals.on} onChange={(event) => arrivals.setOn(event.target.checked)} />
        How soon fire engines arrive
      </label>
      {arrivals.on && !shown && arrivals.status !== 'loading' && <p role="status" className="city-muted">Shown in all cities of the list above but Belfast, from close enough to see one city.</p>}
    </>
  );
}
