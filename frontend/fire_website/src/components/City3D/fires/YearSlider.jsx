import { wardBands, wardFill } from '../../Map/wardAppearance';
import { yearLabel } from './firesLayer';

export default function YearSlider({ years, counts, scale, index, onChange, playing, reducedMotion, onPlay, nightMode }) {
  const forecastFrom = years.findIndex(({ forecast }) => forecast);
  const selected = years[index];
  const bands = wardBands(true).filter(({ dashed }) => !dashed);
  const barColor = (count) => wardFill(bands.findLast(({ min }) => count >= min), nightMode);

  return (
    <div className="city-fires-years" style={{ '--years': years.length }}>
      <div className="city-fires-bars" aria-hidden="true">
        {years.map((year, position) => (
          <button
            key={year.year}
            type="button"
            tabIndex={-1}
            className={`city-fires-bar${year.forecast ? ' city-fires-bar-forecast' : ''}${position === index ? ' city-fires-bar-selected' : ''}`}
            title={`${yearLabel(year)}: ${counts[position]} ${year.forecast ? 'forecast' : 'observed'}`}
            onClick={() => onChange(position)}
          >
            <span className="city-fires-bar-count">{position === index ? counts[position] : ''}</span>
            <span className="city-fires-bar-fill" style={{ height: `${(counts[position] / scale) * 100}%`, '--bar': barColor(counts[position]) }} />
          </button>
        ))}
      </div>
      <input
        type="range"
        aria-label="Financial year"
        min={0}
        max={years.length - 1}
        value={index}
        aria-valuetext={`${yearLabel(selected)}, ${counts[index]} dwelling fires, ${selected.forecast ? 'forecast' : 'observed'}`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <div className="city-fires-year-labels" aria-hidden="true">
        <span>Observed {yearLabel(years[0])} to {yearLabel(years[forecastFrom - 1])}</span>
        <span className="city-fires-forecast-label">Forecast</span>
      </div>
      <button type="button" className="city-button city-fires-play" onClick={onPlay}>{reducedMotion ? 'Next year' : playing ? 'Pause' : 'Play years'}</button>
    </div>
  );
}
