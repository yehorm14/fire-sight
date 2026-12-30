import { useState } from 'react';
import LayerStatus from '../LayerStatus';
import { findStreets, placeOf, stretchesOf } from './arrivals';
import './arrivals.css';

/** `shown` says whether the map is somewhere that has times. */
export function ReachToggle({ arrivals, shown }) {
  return (
    <>
      <label className="city-toggle">
        <input type="checkbox" checked={arrivals.on} onChange={(event) => arrivals.setOn(event.target.checked)} />
        How soon fire engines arrive
      </label>
      {arrivals.on && !shown && arrivals.status !== 'loading' && <p role="status" className="city-muted">Shown in Glasgow, Edinburgh, Aberdeen, Dundee, London, Birmingham, Bristol, Liverpool, Manchester, Newcastle, Nottingham and Sheffield, from close enough to see one city.</p>}
    </>
  );
}

/** Finds a street by name, for those who do not know where it is or do not use the map. */
export function StreetSearch({ arrivals, wardNameAt, onOpen, onShow }) {
  const [typed, setTyped] = useState('');
  const found = arrivals.data ? findStreets(arrivals.data, typed) : [];
  const places = found.flatMap((name) => stretchesOf(arrivals.data, name).map((stretch) => ({ name, at: placeOf(stretch) })));
  return (
    <details className="city-more" onToggle={(event) => event.currentTarget.open && onOpen()}>
      <summary>Who comes to my street?</summary>
      <LayerStatus status={arrivals.status} loading="Loading the streets…" error="The streets could not load." onRetry={arrivals.retry}>
        <label className="reach-search">
          Street name in Glasgow
          <input type="search" value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
        </label>
        <p role="status" className="city-muted">
          {typed.trim().length < 3 ? 'Type three letters or more.' : places.length === 0 ? 'No street of that name in Glasgow.' : 'Choose a street:'}
        </p>
        <ul className="city-nearest">
          {places.map(({ name, at }) => (
            <li key={at.join()}>
              <button type="button" className="city-link" disabled={!onShow} onClick={() => onShow({ name, at })}>{name}</button>
              <span>{wardNameAt(at)}</span>
            </li>
          ))}
        </ul>
      </LayerStatus>
    </details>
  );
}
