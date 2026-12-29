/** The clock of a simulation, in seconds from the 999 call. It is its own thing so that the map can ask it for every picture. */
export const RATES = [1, 5, 15, 60];
export const USUAL_RATE = 15;
const TELL_MS = 200;
/** After a hidden tab or a long pause between pictures the clock goes on from where it was. */
const LONGEST_STEP_MS = 250;

/** `length` is where it stops. `wait(callback)` asks for the next picture, as requestAnimationFrame does. */
export function createClock(length, { rate = USUAL_RATE, playing = false, wait = (callback) => requestAnimationFrame(callback) } = {}) {
  let now = { time: 0, rate, playing };
  let [last, told, waiting] = [null, 0, false];
  const listeners = new Set();
  let shown = now;
  const tell = () => {
    shown = now;
    for (const listener of listeners) listener();
  };
  function step(at) {
    waiting = false;
    if (!now.playing) {
      last = null;
      return;
    }
    const passed = last === null ? 0 : Math.min(LONGEST_STEP_MS, at - last);
    last = at;
    const time = Math.min(length, now.time + (passed / 1000) * now.rate);
    now = { ...now, time, playing: time < length };
    if (at - told > TELL_MS || !now.playing) {
      told = at;
      tell();
    }
    ask();
  }
  function ask() {
    if (waiting || !now.playing) return;
    waiting = true;
    wait(step);
  }
  const change = (next) => {
    now = { ...now, ...next };
    if (!now.playing) last = null;
    tell();
    ask();
  };
  ask();
  return {
    length,
    time: () => now.time,
    playing: () => now.playing,
    /** What was last told to those who listen: the same object until the next time. */
    snapshot: () => shown,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play: () => change({ playing: true, time: now.time >= length ? 0 : now.time }),
    pause: () => change({ playing: false }),
    setRate: (next) => change({ rate: next }),
    seek: (time) => change({ time: Math.min(length, Math.max(0, time)) }),
    stop() {
      now = { ...now, playing: false };
      listeners.clear();
    },
  };
}
