import { Fragment, useContext, useRef, useState } from 'react';
import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import { Icon } from './icons';
import { canBend, useLiquidGlass } from './liquidGlass';
import { useGlide } from './useGlide';

const byName = (a, b) => a.ward_name.localeCompare(b.ward_name);
const short = (year) => yearLabel(year).replace('FY ', '');

/** The name breaks after its slashes, which a select cannot do: the real select lies unseen over the text. */
function Ward({ fires, onSelectWard }) {
  const { wards, wardId, ward } = fires;
  return (
    <div className="dp-ward">
      <label className="city-visually-hidden" htmlFor="city-ward">Ward</label>
      <p aria-hidden="true">
        {ward.ward_name.split('/').map((part, at) => <Fragment key={part}>{at > 0 && <>/<wbr /></>}{part}</Fragment>)}
      </p>
      <select id="city-ward" value={wardId} onChange={(event) => onSelectWard(event.target.value)}>
        {[...wards].sort(byName).map((item) => <option key={item.ward_id} value={item.ward_id}>{item.ward_name}</option>)}
      </select>
    </div>
  );
}

/** What the map's colours mean, highest on top, with the chosen ward's step marked. */
function Key({ year, band, nightMode }) {
  return (
    <div className="dp-key">
      <ul aria-label={`Colours: fires per ward${year.forecast ? ', forecast' : ''}`}>
        {wardBands(true).filter(({ dashed }) => !dashed).reverse().map((step) => (
          <li
            key={step.id} className={`dp-step-${step.id}${year.forecast ? ' dp-striped' : ''}${step.id === band.id ? ' dp-key-on' : ''}`}
            style={{ '--step': wardFill(step, nightMode) }}
          >
            <span>{step.label.replace(' or more', '')}{step.id === 'more' && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}</span>
            {step.id === band.id && <span className="city-visually-hidden"> (the chosen ward)</span>}
          </li>
        ))}
      </ul>
      <p className="dp-small" aria-hidden="true">per ward</p>
    </div>
  );
}

/** Ward, number and colour key: what stands in the tall drop. */
export function Facts({ fires, nightMode, onSelectWard }) {
  const { ward, year, index, counts } = fires;
  if (!ward || !year) return <p className="dp-wait" role="status">Loading the city…</p>;
  return (
    <div className="dp-facts">
      <Ward fires={fires} onSelectWard={onSelectWard} />
      <p className="dp-now" data-testid="ward-figure">
        <strong>{counts[index]}</strong>{' '}
        <span>dwelling fires <br />{year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year)}</span>
      </p>
      <Key year={year} band={getForecastBand(counts[index])} nightMode={nightMode} />
    </div>
  );
}

function Bars({ fires }) {
  const { years, counts, index, scale } = fires;
  return (
    <div className="dp-bars" aria-hidden="true">
      {years.map((item, at) => (
        <span key={item.year} className={`dp-year${item.forecast ? ' dp-striped' : ''}${at === index ? ' dp-year-on' : ''}`}>
          <span style={{ height: `${(counts[at] / scale) * 100}%` }} />
        </span>
      ))}
    </div>
  );
}

/** The long low piece: the years as bars, and over them a small lens that is dragged to a year. */
export function Years({ fires }) {
  const { ward, years, year, index, counts, playing, reducedMotion } = fires;
  const [bends] = useState(canBend);
  const strip = useRef(null);
  const lens = useRef(null);
  const track = useRef(null);
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  useLiquidGlass(strip, { id: 'dp-strip-glass', rim: 17, strength: 22, blur: 6 });
  useLiquidGlass(lens, { id: 'dp-lens-glass', rim: 9, strength: 12, blur: 0, zoom: 1.6, lift: 1.2, base: 1 });
  const drag = useGlide(track, { index, count: years.length, still: reducedMotion, onPick: fires.select });
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <div className="dp-low" hidden={!ward || !year}>
      <div ref={strip} className="dp-glass dp-strip" />
      <button type="button" className="dp-play" aria-label={play} title={play} onClick={fires.togglePlay}>
        <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
      </button>
      <div ref={track} className="dp-years" style={{ '--years': years.length }} {...drag}>
        <Bars fires={fires} />
        {year && (
          <input
            type="range"
            aria-label="Financial year"
            min={0}
            max={years.length - 1}
            value={index}
            aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${year.forecast ? 'forecast' : 'observed'}`}
            onChange={(event) => fires.select(Number(event.target.value))}
          />
        )}
        {/* Not inside the strip: the lens bends only what is painted behind it, the bars with it. */}
        <div className="dp-rail" aria-hidden="true">
          <div ref={lens} data-pane="" className="dp-glass dp-lens">
            {/* Where the browser cannot bend what is behind the pane, it holds its own larger bars. */}
            {!bends && <div className="dp-larger"><Bars fires={fires} /></div>}
            <span>{year && short(year)}</span>
          </div>
        </div>
      </div>
      {year && (
        <p className="dp-axis dp-small" data-forecast={year.forecast || undefined}>
          <span aria-hidden="true">{short(years[0])}</span>
          <span aria-hidden={!year.forecast}>
            <span>Forecast{year.forecast && issued && ' '}</span>
            {year.forecast && <span>{issued && `issued ${issued}, `}no uncertainty range<span> published</span></span>}
          </span>
        </p>
      )}
    </div>
  );
}
