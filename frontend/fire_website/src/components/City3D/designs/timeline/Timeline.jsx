import { Fragment, useContext } from 'react';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import { countLook, shortYear } from './bands';
import Icon from './Icon';

// Lets a long name wrap after each slash.
const wrappable = (name) => name.split('/').map((part, i) => <Fragment key={part}>{i > 0 && <>/<wbr /></>}{part}</Fragment>);

/** The chosen ward and its number, then every year side by side: a bar each, and one slider that carries the year. */
export default function Timeline({ inert, compact, fires, nightMode, controlsRef }) {
  const { ward, year, years, index, counts, scale, playing, reducedMotion } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  const status = year?.forecast ? 'forecast' : 'observed';
  const play = reducedMotion ? ['next', 'Next year'] : playing ? ['pause', 'Pause'] : ['play', 'Play years'];
  const note = year?.forecast && (
    <p className="tl-note">
      No uncertainty range is published for this forecast{issued && <> (issued <span className="tl-date">{issued}</span>)</>}.
    </p>
  );
  return (
    <section id="city-controls" ref={controlsRef} tabIndex={-1} inert={inert} className="tl-time" aria-labelledby="tl-time-title">
      {!ward || !year ? (
        <>
          <h2 id="tl-time-title" className="city-visually-hidden">Dwelling fires by year</h2>
          <p role="status" className="tl-time-loading">Loading the city…</p>
        </>
      ) : (
        <>
          <strong className={`tl-count${year.forecast ? ' tl-striped' : ''}`} style={countLook(counts[index], nightMode)}>{counts[index]}</strong>
          <div className="tl-now">
            <h2 id="tl-time-title">{wrappable(ward.ward_name)}</h2>
            <p>dwelling fires <span>{status} {year.forecast ? 'for' : 'in'} {shortYear(year)}</span></p>
            {!compact && note}
          </div>
          <button type="button" className="tl-play" aria-label={play[1]} title={play[1]} onClick={fires.togglePlay}><Icon name={play[0]} /></button>
          <div className="tl-years" style={{ '--years': years.length, '--at': index }}>
            <div className="tl-bars" aria-hidden="true">
              {years.map((item, position) => (
                <button
                  key={item.year}
                  type="button"
                  tabIndex={-1}
                  className={`tl-year${item.forecast ? ' tl-year-forecast' : ''}${position === index ? ' tl-year-on' : ''}`}
                  title={`${yearLabel(item)}: ${counts[position]} ${item.forecast ? 'forecast' : 'observed'}`}
                  onClick={() => fires.select(position)}
                >
                  <span className="tl-year-count">{counts[position]}</span>
                  <span className="tl-year-fill" style={{ height: `${(counts[position] / scale) * 100}%`, ...countLook(counts[position], nightMode) }} />
                </button>
              ))}
              <span className="tl-forecast" style={{ '--from': years.findIndex(({ forecast }) => forecast) }}>Forecast</span>
            </div>
            <div className="tl-scrub">
              <div className="tl-axis" aria-hidden="true">
                {years.map((item, position) => (
                  <span key={item.year} data-away={Math.min(4, Math.abs(position - index))}>{shortYear(item)}</span>
                ))}
              </div>
              <span className="tl-thumb" aria-hidden="true">{shortYear(year)}</span>
              <input
                type="range"
                aria-label="Financial year"
                min={0}
                max={years.length - 1}
                value={index}
                aria-valuetext={`${yearLabel(year)}, ${counts[index]} dwelling fires, ${status}`}
                onChange={(event) => fires.select(Number(event.target.value))}
              />
            </div>
          </div>
          {/* Under the slider on a phone, which it would push down as the years play. */}
          {compact && note}
        </>
      )}
    </section>
  );
}
