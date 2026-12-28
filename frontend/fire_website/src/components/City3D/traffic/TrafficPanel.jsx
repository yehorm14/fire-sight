import { useEffect, useState } from 'react';
import LayerStatus from '../LayerStatus';
import SourceLine from '../credits/SourceLine';
import { age, clock, timeRange } from './traffic';
import './traffic.css';

const number = (value) => value.toLocaleString('en-GB');

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function ageSentence(oldest, newest) {
  if (oldest === null) return 'Their age is unknown: the times are ahead of the clock on this device.';
  if (newest === null) return `The oldest is ${oldest} old. The newest is dated ahead of the clock on this device, so its age is unknown.`;
  if (oldest === newest) return `They are ${newest} old.`;
  return `The newest is ${newest} old and the oldest ${oldest} old.`;
}

/** The text form of the circles on the map. */
function ReadingList({ features }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="city-traffic-list" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Readings as a list ({number(features.length)})</summary>
      {open && (
        <div className="city-traffic-scroll" role="region" aria-label="Traffic readings" tabIndex={0}>
          <table>
            <thead>
              <tr><th scope="col">Detector</th><th scope="col">Flow</th><th scope="col">Time (read as UTC)</th></tr>
            </thead>
            <tbody>
              {[...features].sort((a, b) => a.properties.name.localeCompare(b.properties.name)).map(({ properties }) => (
                <tr key={properties.id}>
                  <th scope="row">{properties.name} <span className="city-muted">{properties.id}</span></th>
                  <td>{number(properties.flow)}</td>
                  <td>{clock(properties.time).slice(11)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}

function Readings({ data, onRefresh, refreshing, refreshFailed }) {
  const now = useNow();
  const [oldest, newest] = timeRange(data);
  const shown = data.features.length;
  const unplaced = data.total - shown;
  const zero = data.features.filter(({ properties }) => properties.flow === 0).length;
  return (
    <>
      <p role="status">{number(shown)} of {number(data.total)} council {data.total === 1 ? 'reading has' : 'readings have'} a usable value, time and position.</p>
      <p>On the map, bigger circles mean a higher number and rings read zero. The feed states no unit.</p>
      <p>
        {clock(oldest) === clock(newest) ? `Taken at ${clock(newest)}` : `Taken from ${clock(oldest)} to ${clock(newest)}`} UTC.
        {' '}{ageSentence(age(oldest, now), age(newest, now))}
      </p>
      {/* aria-disabled, not disabled: a disabled button drops keyboard focus while it loads. */}
      <p>
        <button type="button" className="city-button" aria-disabled={refreshing} onClick={() => !refreshing && onRefresh()}>
          {refreshing ? 'Loading new readings…' : 'Load new readings'}
        </button>
      </p>
      {refreshFailed && (
        <p role="alert">The council traffic feed did not answer, so these are the readings from the last time it did.</p>
      )}
      <ReadingList features={data.features} />
      <details className="city-traffic-list">
        <summary>About these readings</summary>
        <p>The feed gives no time zone, so its times are read as UTC. If it uses UK local time, they are an hour out in summer.</p>
        <p>
          {number(unplaced)} could not be placed: no position for the detector, or an unusable value or time.
          {' '}{number(zero)} of those placed read zero. Zero readings are common and can mean no traffic or a faulty detector.
        </p>
        <SourceLine id="traffic" />
      </details>
    </>
  );
}

export default function TrafficPanel({ traffic }) {
  return (
    <section className="city-panel city-traffic" aria-labelledby="city-traffic-title">
      <h2 id="city-traffic-title" className="city-visually-hidden">Traffic</h2>
      <label className="city-button city-toggle">
        <input type="checkbox" checked={traffic.on} onChange={(event) => traffic.setOn(event.target.checked)} />
        Live council readings
      </label>
      {!traffic.on && <p className="city-muted">Turning it on asks Glasgow City Council&apos;s server for its readings.</p>}
      <LayerStatus
        status={traffic.status}
        loading="Loading council traffic readings…"
        error="The council traffic feed is not available right now, so no traffic is shown."
        onRetry={traffic.retry}
      >
        {traffic.data && (
          <Readings
            data={traffic.data}
            onRefresh={traffic.retry}
            refreshing={traffic.refreshing}
            refreshFailed={traffic.refreshFailed}
          />
        )}
      </LayerStatus>
    </section>
  );
}
