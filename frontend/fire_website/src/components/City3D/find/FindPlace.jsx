import { useRef, useState } from 'react';
import { Icon } from '../../glass/icons';
import { LETTERS } from '../arrivals/arrivals';
import { findPlaces, looksLikePostcode } from './find';
import '../sites/sites.css';
import './find.css';

const LABEL = 'Find a city, council or street';
const kilometres = (metres) => `${(metres / 1000).toFixed(1)} km away`;

/** What the search can say about the streets: they are known city by city, and only where the map is. */
function streetsText({ status, where, far, unpublished }) {
  if (status === 'loading') return 'Loading the streets…';
  if (status === 'error') return 'The streets could not load.';
  if (where) return `Streets are searched in ${where}.`;
  if (far) return 'Zoom in to a city to search its streets.';
  return unpublished ? `No streets are known in ${unpublished}.` : 'No streets are known here yet.';
}

/**
 * The way in for someone who knows a name and not where it is: on the first screen, over the map (ADR-017).
 * `cities`, `councils` and `wards` are of find.js and `streets` of useStreetNames, asked for with `onWanted` once there is something to find.
 * `onShowPlace` and `onShowStreet` are null until there is a map to show a place on. On a `compact` screen the field is short until it is used.
 */
export default function FindPlace({ cities, councils, wards, streets, areaNameAt, compact = false, onWanted, onShowPlace, onShowStreet }) {
  const [typed, setTyped] = useState('');
  /** While the keyboard or the pointer is in the search. */
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const field = useRef(null);
  const asked = typed.trim().length >= LETTERS;
  const places = asked ? findPlaces(typed, { cities, councils, wards }) : [];
  const found = asked && streets.where ? streets.find(typed) : [];
  const count = places.length + found.length;

  function change(value) {
    setTyped(value);
    setOpen(true);
    if (value.trim().length >= LETTERS) onWanted?.();
  }

  /** The button that was pressed goes with the list. The keyboard stays in the field unless showing the place has moved it. */
  function choose(show, chosen) {
    show(chosen);
    setTyped('');
    if (document.activeElement === document.body || root.current.contains(document.activeElement)) field.current.focus();
  }

  /** A place whose name only holds what was typed, as Kirklees holds "lee", comes after the streets. */
  const begins = ({ name }) => name.toLowerCase().startsWith(typed.trim().toLowerCase());
  const placeRow = (place) => (
    <li key={`${place.kind} ${place.name}`}>
      <button type="button" className="city-link" disabled={!onShowPlace} onClick={() => choose(onShowPlace, place)}>{place.name}</button>
      <span>{place.note}</span>
    </li>
  );

  return (
    <div
      ref={root} role="search" className="city-find"
      onFocus={() => setOpen(true)}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <label className="city-find-field">
        <Icon name="search" />
        <span className="city-visually-hidden">{LABEL}</span>
        <input
          ref={field} type="search" value={typed} placeholder={compact && !open ? 'Search' : LABEL} autoComplete="off" spellCheck="false"
          onChange={(event) => change(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setTyped('')}
        />
      </label>
      {asked && open && (
        <div className="city-find-found">
          <p role="status" className="city-muted">
            {count === 0 && looksLikePostcode(typed)
              ? 'Postcodes are not searched yet. Type the name of a street or place.'
              : `${count === 0 ? 'Nothing of that name.' : `${count} found.`} ${streetsText(streets)}`}
            {streets.status === 'error' && <>{' '}<button type="button" className="city-button" aria-label="Retry the streets" onClick={streets.retry}>Retry</button></>}
          </p>
          {count > 0 && (
            <ul className="city-nearest">
              {places.filter(begins).map(placeRow)}
              {found.map(({ name, at, metres }) => (
                <li key={at.join()}>
                  <button type="button" className="city-link" disabled={!onShowStreet} onClick={() => choose(onShowStreet, { name, at })}>{name}</button>
                  <span>{['street', areaNameAt(at), metres !== undefined && kilometres(metres)].filter(Boolean).join(', ')}</span>
                </li>
              ))}
              {places.filter((place) => !begins(place)).map(placeRow)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
