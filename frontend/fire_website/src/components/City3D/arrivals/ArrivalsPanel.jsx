import { useState } from 'react';
import LayerStatus from '../LayerStatus';
import { LETTERS } from './arrivals';
import { ReachMissing } from './ReachFigure';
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

const kilometres = (metres) => `${(metres / 1000).toFixed(1)} km away`;

/** Finds a street by name, for those who do not know where it is or do not use the map. `streets` is of useStreetNames, and `areaNameAt` names the ward or council of a place. */
export function StreetSearch({ streets, areaNameAt, onOpen, onShow }) {
  const [typed, setTyped] = useState('');
  const { status, where, retry } = streets;
  const places = where ? streets.find(typed) : [];
  return (
    <details className="city-more" onToggle={(event) => event.currentTarget.open && onOpen()}>
      <summary>Who comes to my street?</summary>
      <LayerStatus status={status} loading="Loading the streets…" error="The streets could not load." onRetry={retry}>
        {!where && <ReachMissing arrivals={{ status: 'idle', ...streets }} />}
        {where && (
          <>
            <label className="reach-search">
              Street name in {where}
              <input type="search" value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
            </label>
            <p role="status" className="city-muted">
              {typed.trim().length < LETTERS ? 'Type three letters or more.' : places.length === 0 ? `No street of that name in ${where}.` : places[0].metres === undefined ? 'Choose a street:' : 'Choose a street, the nearest to the middle of the map first:'}
            </p>
            <ul className="city-nearest">
              {places.map(({ name, at, metres }) => (
                <li key={at.join()}>
                  <button type="button" className="city-link" disabled={!onShow} onClick={() => onShow({ name, at })}>{name}</button>
                  <span>{[areaNameAt(at), metres !== undefined && kilometres(metres)].filter(Boolean).join(', ')}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </LayerStatus>
    </details>
  );
}
