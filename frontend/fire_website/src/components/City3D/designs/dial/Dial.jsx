import { useMemo, useRef, useState } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { yearLabel } from '../../fires/firesLayer';
import { useMedia } from '../../useMedia';
import { SWEEP, START, dialShape, pointAt, ringPiece, stepUnder } from './dialShape';
import { useLiquidGlass } from './liquidGlass';
import { Icon } from './icons';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);

// The bars run from `inner` to `outer`. Outside them the rim is bare glass, where the bead rides.
const LARGE = { size: 340, plate: 300, plateHeight: 98, pupil: 88, inner: 93, outer: 139 };
const MEDIUM = { size: 312, plate: 292, plateHeight: 98, pupil: 82, inner: 87, outer: 127 };
const SMALL = { size: 284, plate: 284, plateHeight: 92, pupil: 76, inner: 80, outer: 115 };

const BEAD = 36;

/** What the map's colours mean, with the chosen ward's step marked. The numbers stand on the colours. */
function Key({ year, band, nightMode }) {
  return (
    <div className="gb-key">
      <p>Fires per ward{year.forecast && <span className="city-visually-hidden">, forecast</span>}</p>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li
            key={step.id} className={`gb-step-${step.id}${year.forecast ? ' gb-striped' : ''}${step.id === band.id ? ' gb-key-on' : ''}`}
            style={{ '--step': wardFill(step, nightMode) }}
          >
            <span>{step.label.replace(' or more', '')}{step.id === 'more' && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}</span>
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The ring's drawing: a dark track, each year's count as a bar in it, and the glass's own light. */
function Face({ shape, fires }) {
  const { years, counts, index, scale } = fires;
  const { middle, radius, width, height, pupil, inner, outer, plate, plateTop, plateHeight, path } = shape;
  const step = SWEEP / years.length;
  return (
    <svg className="dl-face" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <pattern id="dl-stripes" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="2.6" height="5" />
        </pattern>
        <pattern id="dl-stripes-on" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="3" height="5" />
        </pattern>
        <linearGradient id="dl-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".38" stopColor="#fff" stopOpacity=".3" />
          <stop offset=".62" stopColor="#fff" stopOpacity=".22" />
          <stop offset="1" stopColor="#fff" stopOpacity=".9" />
        </linearGradient>
        <filter id="dl-soft" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <path className="dl-inner-shade" d={path} filter="url(#dl-soft)" />
      <rect
        className="dl-dense" x={middle - plate / 2 + 6} y={plateTop + 6} width={plate - 12} height={plateHeight - 12} rx="20"
      />
      <circle className="dl-track" cx={middle} cy={radius} r={(pupil + outer) / 2} strokeWidth={outer - pupil} />
      {years.map((item, at) => {
        const from = START + at * step;
        const bar = inner + Math.max(3, (counts[at] / scale) * (outer - inner));
        const on = at === index;
        return (
          <g key={item.year} className={`dl-year${on ? ' dl-year-on' : ''}${item.forecast ? ' dl-year-forecast' : ''}`}>
            {on && <path className="dl-lit" d={ringPiece(shape, from, from + step, pupil, outer)} />}
            <path className="dl-bar" d={ringPiece(shape, from, from + step, inner + 1, bar, 3)} />
          </g>
        );
      })}
      <circle className="dl-dense" cx={middle} cy={radius} r={pupil} />
      <path className="dl-edge" d={path} />
    </svg>
  );
}

/** Number, ward, years, play and colour key on one lens: all that the first screen says about fires. */
export default function Dial({ fires, nightMode, onSelectWard }) {
  const small = useMedia('(max-width: 359px), (max-width: 600px) and (max-height: 760px)');
  const medium = useMedia('(max-width: 600px)');
  const size = small ? SMALL : medium ? MEDIUM : LARGE;
  const shape = useMemo(() => dialShape(size), [size]);
  const glass = useRef(null);
  const bead = useRef(null);
  const slider = useRef(null);
  const [held, setHeld] = useState(false);
  const [byKeys, setByKeys] = useState(true);
  const { ward, wards, wardId, year, years, index, counts, playing, reducedMotion } = fires;
  const { width, height, middle, radius, pupil, inner, outer, plateTop, plateHeight, plate } = shape;
  const count = years.length;
  const ready = Boolean(ward && year);

  // The element is there from the start, so that the glass is made once and does not wait for the data.
  useLiquidGlass(glass, { id: 'dl-glass', depth: shape.depth, rim: radius - outer + 26, strength: 96, blur: 1 });
  useLiquidGlass(bead, { id: 'dl-bead', rim: BEAD / 2, strength: 26, blur: 0 });

  const choose = (event, first) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width / 2;
    const y = event.clientY - box.top - box.height / 2;
    const distance = Math.hypot(x, y);
    if (first && (distance < pupil || distance > radius)) return false;
    let next = stepUnder(x, y, count);
    if (next === null) {
      if (first) return false;
      next = index < count / 2 ? 0 : count - 1;
    }
    // A finger that slides across the gap, or over the middle, must not throw the year to the other end.
    if (!first && Math.abs(next - index) > count / 2) next = index < count / 2 ? 0 : count - 1;
    if (next !== index) fires.select(next);
    return true;
  };

  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  const angle = START + ((index + .5) * SWEEP) / (count || 1);
  const [beadX, beadY] = pointAt(shape, angle, (outer + radius) / 2 + 1);
  const [, playY] = pointAt(shape, 180, (inner + outer) / 2);
  return (
    <div className="dl-dial" style={{ width, height, '--middle': `${middle}px`, '--radius': `${radius}px`, '--pupil': `${pupil}px` }}>
      <div className="dl-shadow" style={{ clipPath: `path(evenodd, "${shape.around}")` }} aria-hidden="true">
        <svg width={width} height={height}><path d={shape.path} /></svg>
      </div>
      <div ref={glass} className="dl-glass" style={{ clipPath: `path("${shape.path}")` }}>
        {ready && <Face shape={shape} fires={fires} />}
      </div>
      <div
        className="dl-ring" data-held={held || undefined} data-by-keys={byKeys || undefined}
        onPointerDown={(event) => {
          if (event.button || !ready || !choose(event, true)) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
          // The arrow keys carry on from where the finger or mouse left off.
          slider.current.focus({ preventScroll: true });
          setHeld(true);
          setByKeys(false);
        }}
        onPointerMove={(event) => held && choose(event)}
        onPointerUp={() => setHeld(false)}
        onPointerCancel={() => setHeld(false)}
      >
        {ready && (
          <input
            ref={slider}
            type="range"
            aria-label="Financial year"
            min={0}
            max={count - 1}
            value={index}
            aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${year.forecast ? 'forecast' : 'observed'}`}
            onChange={(event) => fires.select(Number(event.target.value))}
            onKeyDown={() => setByKeys(true)}
            onBlur={() => setByKeys(true)}
          />
        )}
        <div
          ref={bead} className="dl-bead" hidden={!ready}
          style={{ width: BEAD, height: BEAD, translate: `${beadX - middle + radius - BEAD / 2}px ${beadY - BEAD / 2}px` }}
        />
      </div>
      {!ready ? <p className="dl-pupil" role="status">Loading the city…</p> : (
        <>
          <p className="dl-pupil" data-testid="ward-figure">
            <strong>{counts[index]}</strong>{' '}
            <span>dwelling fires</span>{' '}
            <span>{year.forecast ? <b>forecast for</b> : 'observed in'}</span>{' '}
            <span className="dl-when">{yearLabel(year)}</span>
          </p>
          <div className="dl-foot" style={{ top: playY - 22 }}>
            <span aria-hidden="true">{years[0].year.slice(0, 4)}</span>
            <button type="button" className="dl-play" aria-label={play} title={play} onClick={fires.togglePlay}>
              <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
            </button>
            <span aria-hidden="true">{years.at(-1).year.slice(-4)}</span>
          </div>
          <div className="dl-plate" style={{ top: plateTop, height: plateHeight, width: plate }}>
            <div className="gb-ward">
              <label className="city-visually-hidden" htmlFor="city-ward">Ward</label>
              <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
                {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
              </select>
            </div>
            <Key year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
          </div>
        </>
      )}
    </div>
  );
}
