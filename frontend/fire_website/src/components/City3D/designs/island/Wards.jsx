import { useEffect, useRef } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardFill } from '../../../Map/wardAppearance';
import { yearLabel, yearProperty } from '../../fires/firesLayer';

/** Every ward with its count on its colour, highest first. Arrow keys and first letters move, as in a select. */
export default function Wards({ fires, nightMode, onSelect, open }) {
  const list = useRef(null);
  const { wards, wardId, year } = fires;
  const count = (ward) => ward[yearProperty(year)];

  // Opened, the list has the focus on the chosen ward. Without the browser's own scroll, which would also
  // move the glass that is still growing around it.
  useEffect(() => {
    const chosen = open && list.current.querySelector('[aria-current]');
    if (!chosen) return;
    chosen.focus({ preventScroll: true });
    const box = list.current.closest('.il-scroll');
    box.scrollTop = chosen.offsetTop - box.clientHeight / 2;
  }, [open]);

  function move(event) {
    const { key } = event;
    const items = [...list.current.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement);
    const letter = /^\p{L}$/u.test(key) && !event.ctrlKey && !event.metaKey && !event.altKey ? key.toLowerCase() : null;
    const next = {
      ArrowDown: items[at + 1], ArrowUp: items[at - 1], Home: items[0], End: items.at(-1),
    }[key] ?? (letter && [...items.slice(at + 1), ...items].find(({ dataset }) => dataset.name.startsWith(letter)));
    if (!next && !/^(Arrow(Up|Down)|Home|End)$/.test(key)) return;
    event.preventDefault();
    next?.focus();
  }

  return (
    <ol
      ref={list} className="il-wards" onKeyDown={move}
      aria-label={`${year.forecast ? 'Forecast' : 'Observed'} dwelling fires by ward, ${yearLabel(year)}, highest first`}
    >
      {[...wards].sort((a, b) => count(b) - count(a) || a.ward_name.localeCompare(b.ward_name)).map((ward) => {
        const band = getForecastBand(count(ward));
        return (
          <li key={ward.ward_id}>
            <button
              type="button" data-name={ward.ward_name.toLowerCase()} aria-current={ward.ward_id === wardId ? 'true' : undefined}
              onClick={() => onSelect(ward.ward_id)}
            >
              <span className={`il-step il-step-${band.id}${year.forecast ? ' il-striped' : ''}`} style={{ '--step': wardFill(band, nightMode) }}>
                <span>{count(ward)}</span>
              </span>
              {ward.ward_name}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
