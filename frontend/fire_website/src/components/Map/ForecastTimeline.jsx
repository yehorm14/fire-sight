import { useId } from 'react';

import { shortPeriodLabel } from '../../wardProjection';

export default function ForecastTimeline({ dataSource, periods, activeLead, onSelectLead }) {
  const id = useId();
  const stops = [null, ...periods];
  const index = Math.max(0, stops.findIndex((period) => period?.lead === activeLead));
  const label = dataSource === 'mock' ? 'Sample period' : 'Forecast timeline';
  const selectedLabel = shortPeriodLabel(stops[index]);
  const valueText = dataSource === 'model' && stops[index] ? selectedLabel + ', annual estimate' : selectedLabel;

  return (
    <div className="forecast-timeline">
      <div className="forecast-timeline-title">
        <label htmlFor={id}>{label}</label>
        <span aria-hidden="true">{selectedLabel}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={stops.length - 1}
        step={1}
        value={index}
        list={id + '-ticks'}
        disabled={stops.length < 2}
        aria-valuetext={valueText}
        aria-describedby={dataSource === 'mock' ? id + '-sample' : undefined}
        onChange={(event) => onSelectLead(stops[Number(event.target.value)]?.lead ?? 0)}
      />
      <datalist id={id + '-ticks'}>
        {stops.map((period, tick) => <option key={tick} value={tick} label={shortPeriodLabel(period)} />)}
      </datalist>
      <div className="forecast-timeline-labels" aria-hidden="true">
        {stops.map((period, tick) => <span key={tick}>{shortPeriodLabel(period)}</span>)}
      </div>
      {dataSource === 'mock' && (
        <p id={id + '-sample'} className="explorer-note">Sample periods change details and event windows. Map colours show sample baseline scores.</p>
      )}
    </div>
  );
}
