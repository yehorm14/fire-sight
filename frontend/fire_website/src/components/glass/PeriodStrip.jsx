import { useId, useRef } from 'react';
import { shortPeriodLabel } from '../../wardProjection';
import { useLiquidGlass } from './liquidGlass';
import { useGlide } from './useGlide';
import { useMedia } from './useMedia';

const short = (period) => shortPeriodLabel(period).replace('FY ', '').replace('Sample months', 'Months');

/** The baseline and the forecast years as one glass piece, with a lens that is dragged or stepped along them. */
export default function PeriodStrip({ dataSource, periods, activeLead, onSelectLead, describedBy }) {
  const id = useId();
  const strip = useRef(null);
  const track = useRef(null);
  const stops = [null, ...periods];
  const index = Math.max(0, stops.findIndex((period) => period?.lead === activeLead));
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const name = shortPeriodLabel(stops[index]);
  const pick = (at) => onSelectLead(stops[at]?.lead ?? 0);
  useLiquidGlass(strip, { id: 'period-strip-glass', rim: 20, strength: 10, blur: 7, edge: 1.6 });
  const drag = useGlide(track, { index, count: stops.length, still, onPick: pick });

  return (
    <div className="city-periods" hidden={stops.length < 2}>
      <div ref={strip} className="city-glass city-years-glass" />
      <div ref={track} className="city-track" style={{ '--years': stops.length }} {...drag}>
        <label className="city-visually-hidden" htmlFor={id}>{dataSource === 'mock' ? 'Sample period' : 'Forecast timeline'}</label>
        <input
          id={id} type="range" min={0} max={stops.length - 1} value={index} disabled={stops.length < 2}
          aria-valuetext={dataSource === 'model' && stops[index] ? `${name}, annual estimate` : name}
          aria-describedby={describedBy}
          onChange={(event) => pick(Number(event.target.value))}
        />
        <div className="city-rail" aria-hidden="true"><div data-pane="" className="city-lens city-lens-pill" /></div>
        <p className="city-stops" aria-hidden="true">
          {stops.map((period, at) => <span key={at} className={at === index ? 'city-stop-on' : undefined}>{short(period)}</span>)}
        </p>
      </div>
    </div>
  );
}
