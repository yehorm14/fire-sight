import { useContext, useRef, useState } from 'react';
import { SourcesContext } from '../credits/useSources';
import { canBend, useLiquidGlass } from '../../glass/liquidGlass';
import { useGlide } from '../../glass/useGlide';
import { Icon } from '../../glass/icons';
import { keepFocus } from '../keepFocus';
import { yearLabel } from './firesLayer';

const short = (year) => yearLabel(year).replace('FY ', '');

function Bars({ fires }) {
  const { years, counts, index, scale } = fires;
  return (
    <div className="city-bars" aria-hidden="true">
      {years.map((item, at) => (
        <span key={item.year} className={`city-bar${item.forecast ? ' city-striped' : ''}${at === index ? ' city-bar-on' : ''}`}>
          <span style={{ height: `${(counts[at] / scale) * 100}%` }} />
        </span>
      ))}
    </div>
  );
}

/** The long low piece: the years as bars, and over them a small lens that is dragged to a year. `onFurther` opens the years after them. */
export default function YearStrip({ fires, onFurther = null }) {
  const { ward, years, year, index, counts, playing, reducedMotion } = fires;
  const [bends] = useState(canBend);
  const strip = useRef(null);
  const lens = useRef(null);
  const track = useRef(null);
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  useLiquidGlass(strip, { id: 'city-strip-glass', rim: 24, strength: 12, blur: 7, edge: 1.6 });
  useLiquidGlass(lens, { id: 'city-lens-glass', rim: 12, strength: 6, blur: 0, zoom: 1.6, lift: 1.2, base: 1 });
  const drag = useGlide(track, { index, count: years.length, still: reducedMotion, onPick: fires.select });
  const play = reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years';
  return (
    <div className="city-years" hidden={!ward || !year}>
      <div ref={strip} className="city-glass city-years-glass" />
      <button type="button" className="city-play" aria-label={play} title={play} onClick={fires.togglePlay}>
        <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
      </button>
      <div ref={track} className="city-track" style={{ '--years': years.length }} {...drag}>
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
        <div className="city-rail" aria-hidden="true">
          <div ref={lens} data-pane="" className="city-glass city-lens">
            {/* Where the browser cannot bend what is behind the pane, it holds its own larger bars. */}
            {!bends && <div className="city-lens-bars"><Bars fires={fires} /></div>}
            <span>{year && short(year)}</span>
          </div>
        </div>
      </div>
      {year && (
        <p className="city-axis city-small" data-forecast={year.forecast || undefined}>
          <span aria-hidden="true">{short(years[0])}</span>
          <span aria-hidden={!year.forecast}>
            <span>Forecast{year.forecast && issued && ' '}</span>
            {year.forecast && <span>{issued && `issued ${issued}, `}no uncertainty range<span> published</span></span>}
          </span>
        </p>
      )}
      {onFurther && (
        <button
          type="button" className="city-button city-further" aria-label="5 to 20 years ahead" title="5 to 20 years ahead"
          onClick={(event) => {
            keepFocus(event.currentTarget, 'main', '#city-controls');
            onFurther();
          }}
        >
          +20<span> years</span>
        </button>
      )}
    </div>
  );
}
