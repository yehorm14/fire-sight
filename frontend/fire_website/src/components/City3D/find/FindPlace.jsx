import { useRef, useState } from 'react';
import { Icon } from '../../glass/icons';
import { LETTERS } from '../arrivals/arrivals';
import { findPlaces, looksLikePostcode } from './find';
import { plain } from './plain';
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
  const places = (asked ? findPlaces(typed, { cities, councils, wards }) : [])
    .map((place) => ({ key: `${place.kind} ${place.name}`, name: place.name, note: place.note, show: onShowPlace, chosen: place }));
  const found = (asked && streets.where ? streets.find(typed) : []).map(({ name, at, metres }) => ({
    key: at.join(), name, note: ['street', areaNameAt(at), metres !== undefined && kilometres(metres)].filter(Boolean).join(', '), show: onShowStreet, chosen: { name, at },
  }));
  /** A place whose name only holds what was typed, as Kirklees holds "lee", comes after the streets. */
  const begins = ({ name }) => plain(name).startsWith(plain(typed));
  const rows = [...places.filter(begins), ...found, ...places.filter((place) => !begins(place))];

  function change(value) {
    setTyped(value);
    setOpen(true);
    if (value.trim().length >= LETTERS) onWanted?.();
  }

  /** The button that was pressed goes with the list. The keyboard stays in the field unless showing the place has moved it. */
  function choose({ show, chosen }) {
    show(chosen);
    setTyped('');
    if (document.activeElement === document.body || root.current.contains(document.activeElement)) field.current.focus();
  }

  function onKeyDown({ key, nativeEvent }) {
    if (key === 'Escape') setTyped('');
    if (key === 'Enter' && !nativeEvent.isComposing && rows[0]?.show) choose(rows[0]);
  }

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
          onKeyDown={onKeyDown}
        />
      </label>
      {asked && open && (
        <div className="city-find-found">
          <p role="status" className="city-muted">
            {rows.length === 0 && looksLikePostcode(typed)
              ? 'Postcodes are not searched yet. Type the name of a street or place.'
              : `${rows.length === 0 ? 'Nothing of that name.' : `${rows.length} found.`} ${streetsText(streets)}`}
            {streets.status === 'error' && <>{' '}<button type="button" className="city-button" aria-label="Retry the streets" onClick={streets.retry}>Retry</button></>}
          </p>
          {rows.length > 0 && (
            <ul className="city-nearest">
              {rows.map((row) => (
                <li key={row.key}>
                  <button type="button" className="city-link" disabled={!row.show} onClick={() => choose(row)}>{row.name}</button>
                  <span>{row.note}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
