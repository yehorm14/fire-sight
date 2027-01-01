import { Fragment, useRef, useState } from 'react';
import { Icon } from '../../glass/icons';
import { LETTERS } from '../arrivals/arrivals';
import { findPlaces } from './find';
import { plain } from './plain';
import { usePlaces, usePostcode } from './useFindFiles';
import '../sites/sites.css';
import './find.css';

const LABEL = 'Find a postcode, town or street';
const kilometres = (metres) => `${(metres / 1000).toFixed(1)} km away`;

/** What the search can say about the streets: they are known city by city, and only where the map is. */
function streetsText({ status, where, far, unpublished }) {
  if (status === 'loading') return 'Loading the streets…';
  if (status === 'error') return 'The streets could not load.';
  if (where) return `Streets are searched in ${where}.`;
  if (far) return 'For its streets, go to a city first or type a postcode.';
  return unpublished ? `No streets are known in ${unpublished}.` : 'No streets are known here yet.';
}

/**
 * The way in for someone who knows a name and not where it is: on the first screen, over the map (ADR-017).
 * `cities`, `councils` and `wards` are of find.js and `streets` of useStreetNames, asked for with `onWanted` once there is something to find.
 * `onShowPlace`, `onShowStreet` and `onShowPostcode` are null until there is a map to show a place on. On a `compact` screen the field is short until it is used.
 */
export default function FindPlace({ cities, councils, wards, streets, areaNameAt, compact = false, onWanted, onShowPlace, onShowStreet, onShowPostcode }) {
  const [typed, setTyped] = useState('');
  /** While the keyboard or the pointer is in the search. */
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const field = useRef(null);
  const asked = typed.trim().length >= LETTERS;
  const [begun, setBegun] = useState(false);
  const towns = usePlaces(begun);
  const postcode = usePostcode(typed);
  const places = (asked ? findPlaces(typed, { cities, councils, wards, places: towns.places }) : [])
    .map((place) => ({ key: `${place.kind} ${place.name}, ${place.note}, ${place.place?.camera?.bounds}`, name: place.name, note: place.note, show: onShowPlace, chosen: place }));
  const found = (asked && streets.where ? streets.find(typed) : []).map(({ name, at, metres }) => ({
    key: at.join(), name, note: ['street', areaNameAt(at), metres !== undefined && kilometres(metres)].filter(Boolean).join(', '), show: onShowStreet, chosen: { name, at },
  }));
  /** A place whose name only holds what was typed, as Kirklees holds "lee", comes after the streets. */
  const begins = ({ name }) => plain(name).startsWith(plain(typed));
  const own = postcode?.found;
  const rows = [
    ...(own ? [{ key: own.text, name: own.text, note: ['postcode', councils?.get(own.council)?.name].filter(Boolean).join(' in '), show: onShowPostcode, chosen: own }] : []),
    ...places.filter(begins), ...found, ...places.filter((place) => !begins(place)),
  ];
  /** What could not load, with a way to ask again. */
  const lost = [
    postcode?.retry && { name: 'postcodes', retry: postcode.retry },
    towns.status === 'error' && !postcode && { name: 'towns', text: 'The towns and villages could not load.', retry: towns.retry },
    streets.status === 'error' && !postcode && { name: 'streets', retry: streets.retry },
  ].filter(Boolean);

  function statusText() {
    if (postcode && !own && rows.length === 0) return postcode.text;
    const count = rows.length === 0 ? 'Nothing of that name.' : `${rows.length} found.`;
    return [count, !postcode && streetsText(streets), ...lost.map(({ text }) => text)].filter(Boolean).join(' ');
  }

  function change(value) {
    setTyped(value);
    setOpen(true);
    if (value) setBegun(true);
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
            {statusText()}
            {lost.map(({ name, retry }) => <Fragment key={name}>{' '}<button type="button" className="city-button" aria-label={`Retry the ${name}`} onClick={retry}>Retry</button></Fragment>)}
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
