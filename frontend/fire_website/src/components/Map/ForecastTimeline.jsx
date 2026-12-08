import { useId } from 'react';

function stopLabel(period) {
  if (!period) return 'Baseline';
  const year = period.years?.length === 1 && /^(\d{4})\/(\d{2})(\d{2})$/.exec(period.years[0]);
  return year ? `FY ${year[1]}/${year[3]}` : period.label;
}

export default function ForecastTimeline({ dataSource, periods, activeLead, onSelectLead }) {
  const id = useId();
  const stops = [null, ...periods];
  const index = Math.max(0, stops.findIndex((period) => period?.lead === activeLead));
  const label = dataSource === 'mock' ? 'Sample period' : 'Forecast timeline';
  const selectedLabel = stopLabel(stops[index]);

  return (
    <div className="forecast-timeline">
      <div className="forecast-timeline-title">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{selectedLabel}</output>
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
        aria-valuetext={selectedLabel}
        aria-describedby={dataSource === 'mock' ? id + '-sample' : undefined}
        onChange={(event) => onSelectLead(stops[Number(event.target.value)]?.lead ?? 0)}
      />
      <datalist id={id + '-ticks'}>
        {stops.map((period, tick) => <option key={tick} value={tick} label={stopLabel(period)} />)}
      </datalist>
      <div className="forecast-timeline-labels" aria-hidden="true">
        {stops.map((period, tick) => <span key={tick}>{stopLabel(period)}</span>)}
      </div>
      {dataSource === 'mock' && (
        <p id={id + '-sample'} className="explorer-note">Sample periods change details and event windows. Map colours show sample baseline scores.</p>
      )}
    </div>
  );
}
