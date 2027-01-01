import { Icon } from '../../glass/icons';
import ListPill from '../../glass/ListPill';
import { hourLabel } from './useHour';
import './hour.css';

const DAYS = [{ id: 'weekday', label: 'Weekday' }, { id: 'weekend', label: 'Weekend' }];

/** One small control for the hour of a typical day. Show it once, while anything on the map follows the hour. `dense` on a phone: the kind of day is a short list. */
export default function HourControl({ hours, dense = false }) {
  const { hour, day, playing, reducedMotion, select, selectDay, togglePlay } = hours;
  const play = reducedMotion ? 'Next hour' : playing ? 'Pause the day' : 'Play the day';
  return (
    <div className={`city-hour${dense ? ' city-hour-dense' : ''}`} role="group" aria-label="Time of day">
      <button type="button" className="city-play" aria-label={play} title={play} onClick={togglePlay}>
        <Icon name={reducedMotion ? 'next' : playing ? 'pause' : 'play'} />
      </button>
      <span className="city-hour-now" aria-hidden="true">{hourLabel(hour)}</span>
      {dense ? <ListPill label="Kind of day" value={day} options={DAYS} onChoose={selectDay} /> : (
        <div className="city-hour-days" role="group" aria-label="Kind of day">
          {DAYS.map(({ id, label }) => (
            <button key={id} type="button" className="city-button" aria-pressed={day === id} onClick={() => selectDay(id)}>{label}</button>
          ))}
        </div>
      )}
      <input
        type="range" min={0} max={23} value={hour} aria-label="Hour" aria-valuetext={`${hourLabel(hour)}, ${day}`}
        onChange={(event) => select(Number(event.target.value))}
      />
    </div>
  );
}
