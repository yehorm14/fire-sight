import { useContext, useEffect, useRef } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import { Icon } from './icons';
import { useLiquidGlass } from './liquidGlass';

const FOOT = { id: 'il-foot-bend', radius: 0, rim: 26, strength: 90, blur: 7 };
const MARKER = { id: 'il-marker-bend', radius: 36, rim: 20, strength: 46, blur: 0 };

const short = (year) => yearLabel(year).replace('FY ', '');

/** The clear glass on the chosen year. It slides, and stretches the way it goes. */
function Marker({ index, label, still }) {
  const glass = useRef(null);
  const last = useRef(index);
  useLiquidGlass(glass, MARKER);
  useEffect(() => {
    const far = Math.min(Math.abs(index - last.current), 6);
    last.current = index;
    if (!far || still) return;
    glass.current.animate?.([{ scale: '1 1' }, { scale: `${1.08 + far * .06} .95`, offset: .35 }, { scale: '.97 1.02', offset: .75 }, { scale: '1 1' }], { duration: 380, easing: 'ease-out' });
  }, [index, still]);
  return (
    <div className="il-marker" aria-hidden="true">
      <div ref={glass} className="il-marker-glass" />
      <span>{label}</span>
    </div>
  );
}

/** The years stand on the bottom edge of the window. The range input lies over them, one step to a bar. */
export default function Years({ fires }) {
  const glass = useRef(null);
  useLiquidGlass(glass, FOOT);
  const { years, counts, index, year, reducedMotion } = fires;
  // Each ward fills the height, so that its own rise and fall can be read. The number says how many.
  const most = Math.max(...counts, 1);
  return (
    <div className="il-foot" style={{ '--n': years.length, '--at': index }}>
      <div ref={glass} className="il-foot-glass" />
      {year && (
        <>
          <div className="il-bars" aria-hidden="true">
            {years.map((item, at) => (
              <span
                key={item.year} className={`${item.forecast ? 'il-striped' : ''}${at === index ? ' il-on' : ''}`}
                style={{ height: `${(counts[at] / most) * 100}%` }}
              />
            ))}
          </div>
          {/* Until the marker stands there. */}
          {index > 4 && <p className="il-first" aria-hidden="true">{short(years[0])}</p>}
          <Marker index={index} label={short(year)} still={reducedMotion} />
          <input
            type="range"
            aria-label="Financial year"
            min={0}
            max={years.length - 1}
            value={index}
            aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${year.forecast ? 'forecast' : 'observed'}`}
            onChange={(event) => fires.select(Number(event.target.value))}
          />
        </>
      )}
    </div>
  );
}

export function Play({ fires }) {
  const { playing, reducedMotion } = fires;
  const label = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <button type="button" className="il-play" aria-label={label} title={label} onClick={fires.togglePlay}>
      <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
    </button>
  );
}

/** What the map's colours mean, with the chosen ward's step marked. The numbers stand on the colours. */
export function Key({ fires, nightMode }) {
  const { year, counts, index } = fires;
  const chosen = getForecastBand(counts[index]).id;
  return (
    <div className="il-key">
      <p>Fires per ward</p>
      <ul>
        {wardBands(true).filter(({ dashed }) => !dashed).map((step) => (
          <li
            key={step.id} className={`il-step il-step-${step.id}${year.forecast ? ' il-striped' : ''}${step.id === chosen ? ' il-key-on' : ''}`}
            style={{ '--step': wardFill(step, nightMode) }}
          >
            <span>{step.label.replace(' or more', '')}{step.id === 'more' && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}</span>
            {step.id === chosen && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
      <p className="il-key-striped">Forecast</p>
    </div>
  );
}

export function ForecastNote({ year }) {
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  return year?.forecast
    ? <p>No uncertainty range is published for this forecast{issued && <> (issued <span>{issued}</span>)</>}.</p>
    : null;
}
