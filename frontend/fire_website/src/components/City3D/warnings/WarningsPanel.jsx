import LayerStatus from '../LayerStatus';
import { LEVELS } from './warnings';
import '../sites/sites.css';
import './warnings.css';

const clock = (time) => time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function WarningsToggle({ warnings }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={warnings.on} onChange={(event) => warnings.setOn(event.target.checked)} />
      Live flood warnings (England)
    </label>
  );
}

function Checked({ warnings }) {
  return (
    <p className="city-muted">
      Checked at {clock(warnings.checked)}.{warnings.stale && ' It could not be refreshed since, so newer warnings may be missing.'}
    </p>
  );
}

/** What the circles mean, beside the map, or that there are none. */
export function WarningsKey({ warnings }) {
  const { list, status } = warnings;
  return (
    <div className="warnings-key" role="group" aria-label="Flood warnings key">
      {status === 'loading' && <p>Loading the flood warnings…</p>}
      {status === 'error' && <p role="status">The live flood warnings could not load. Try again from the menu.</p>}
      {list?.length === 0 && <p>No flood warnings or alerts are in force in England.</p>}
      {list?.length > 0 && LEVELS.map(({ level, name, many, color }) => {
        const count = list.filter((item) => item.level === level).length;
        return count > 0 && <p key={level}><span className="warnings-dot" style={{ background: color }} aria-hidden="true" />{count} {(count === 1 ? name : many).toLowerCase()} in England</p>;
      })}
      {list && <Checked warnings={warnings} />}
    </div>
  );
}

/** Every warning in force, for those who don't use the map. */
export function WarningsList({ warnings, onShow }) {
  const { list, status, retry } = warnings;
  return (
    <details>
      <summary>Flood warnings in England{list && ` (${list.length})`}</summary>
      <LayerStatus status={status} loading="Loading the flood warnings…" error="The live flood warnings could not load." onRetry={retry}>
        {list && (
          <>
            {list.length === 0 && <p>No flood warnings or alerts are in force in England.</p>}
            {LEVELS.map(({ level, many, means }) => {
              const some = list.filter((item) => item.level === level);
              return some.length > 0 && (
                <section key={level} aria-label={many}>
                  <h3>{many}: {means}</h3>
                  <ul className="city-nearest">
                    {some.map((item) => (
                      <li key={item.code}>
                        {item.at ? <button type="button" className="city-link" disabled={!onShow} onClick={() => onShow(item)}>{item.name}</button> : item.name}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            <Checked warnings={warnings} />
          </>
        )}
      </LayerStatus>
      <p className="city-muted">Wales, Scotland and Northern Ireland have services of their own, which are not shown here.</p>
    </details>
  );
}
