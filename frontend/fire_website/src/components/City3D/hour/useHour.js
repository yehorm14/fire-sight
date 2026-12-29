import { useEffect, useState } from 'react';
import { useMedia } from '../../glass/useMedia';

export const PLAY_MS = 2_000;
const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });

/** The hour and the kind of day in the UK, wherever the reader is. */
export function hourNow(date = new Date()) {
  const { hour, weekday } = Object.fromEntries(CLOCK.formatToParts(date).map(({ type, value }) => [type, value]));
  return { hour: Number(hour), day: ['Sat', 'Sun'].includes(weekday) ? 'weekend' : 'weekday' };
}

export const hourLabel = (hour) => `${String(hour).padStart(2, '0')}:00`;

/**
 * The hour of a typical day, shared by everything on the map that changes with it (?hour=17&day=weekend).
 * Without an address key it is the hour the page was opened at, UK time. `mapState` is { hour, day }.
 */
export function useHour({ entry, update, hidden = false }) {
  const [opened] = useState(() => hourNow());
  const [started, setPlaying] = useState(false);
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)');
  const playing = started && !reducedMotion && !hidden;
  if (started && !playing) setPlaying(false);
  const hour = entry.hour === null || entry.hour === undefined ? opened.hour : Number(entry.hour);
  const day = entry.day ?? opened.day;

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => update({ hour: String((hour + 1) % 24) }), PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, hour, update]);

  return {
    hour,
    day,
    playing,
    reducedMotion,
    select: (next) => {
      setPlaying(false);
      update({ hour: String(next) });
    },
    selectDay: (next) => update({ day: next }),
    /** With reduced motion nothing advances by itself: the button steps one hour instead. */
    togglePlay: () => {
      if (reducedMotion) update({ hour: String((hour + 1) % 24) });
      else setPlaying(!playing);
    },
  };
}
