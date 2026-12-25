// The time limit is counted in steps, each started by the one before. While the page stands still, as in one
// long frame of the 3D map on a slow machine, no answer can be read, and that time then uses up one step.
// A single timer would be due when the page goes on, and throw away an answer that has already come.
const STEPS = 5;

/** Calls `expire` after `ms`, unless the returned function is called first. */
export function startTimeLimit(ms, expire) {
  let steps = STEPS;
  let timer;
  const step = () => {
    if (steps > 0) {
      steps -= 1;
      timer = setTimeout(step, ms / STEPS);
      return;
    }
    expire();
  };
  step();
  return () => clearTimeout(timer);
}
