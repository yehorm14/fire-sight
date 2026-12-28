import { yearLabel } from '../../fires/firesLayer';
import { barStyle, striped } from './swatch';

const short = (year) => yearLabel(year).replace('FY ', '');

/** One bar a year. A slider lies over the bars unseen, so that a click, a drag and the arrow keys all choose a year. */
export default function YearChart({ fires, nightMode }) {
  const { years, counts, scale, index } = fires;
  return (
    <div className="sb-chart" style={{ '--years': years.length }}>
      <div className="sb-bars" aria-hidden="true">
        {years.map((year, at) => (
          <span key={year.year} className={at === index ? 'sb-chosen' : undefined}>
            <span className={`sb-bar${striped(year.forecast)}`} style={{ height: `${(counts[at] / scale) * 100}%`, ...barStyle(counts[at], nightMode) }} />
          </span>
        ))}
      </div>
      <input
        type="range"
        aria-label="Financial year"
        min={0}
        max={years.length - 1}
        value={index}
        aria-valuetext={`${yearLabel(years[index])}, ${counts[index]} dwelling fires, ${years[index].forecast ? 'forecast' : 'observed'}`}
        onChange={(event) => fires.select(Number(event.target.value))}
      />
      <p aria-hidden="true"><span>{short(years[0])}</span><span>Forecast</span></p>
    </div>
  );
}
