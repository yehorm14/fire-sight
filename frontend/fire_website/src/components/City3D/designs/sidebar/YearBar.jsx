import { yearLabel } from '../../fires/firesLayer';

const status = ({ forecast }) => (forecast ? 'forecast' : 'observed');

export default function YearBar({ fires }) {
  const { years, index, playing, reducedMotion } = fires;
  return (
    <div className="sb-year">
      <select aria-label="Financial year" value={index} onChange={(event) => fires.select(Number(event.target.value))}>
        {years.map((year, at) => <option key={year.year} value={at}>{yearLabel(year)}, {status(year)}</option>).reverse()}
      </select>
      <button type="button" className="sb-quiet" onClick={fires.togglePlay}>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d={playing ? 'M2 1h3v10H2zM7 1h3v10H7z' : 'M2.5 .8l8 5.2-8 5.2z'} />
        </svg>
        {reducedMotion ? 'Next' : playing ? 'Pause' : 'Play'}
        {!playing && <span className="city-visually-hidden">{reducedMotion ? ' year' : ' years'}</span>}
      </button>
    </div>
  );
}
