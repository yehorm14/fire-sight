import { useEffect, useLayoutEffect, useRef } from 'react';

const SETTLE = .4;
const FOLLOW = .1;
const clamp = (value, max) => Math.min(max, Math.max(0, value));

/**
 * Slides the pane along the years. It glides to a year that is chosen, and follows a finger or the mouse while held,
 * choosing the year it is over. The place, counted in years, goes to the element as --at and its stretch as --pull,
 * so a frame moves the pane and draws nothing again. Returns the handlers for the element.
 */
export function useGlide(ref, { index, count, still, onPick }) {
  const glide = useRef(null);
  const latest = useRef(null);

  useLayoutEffect(() => {
    latest.current = { index, still };
  });

  useEffect(() => () => {
    cancelAnimationFrame(glide.current?.frame);
    if (glide.current) glide.current.frame = 0;
  }, []);

  function write() {
    const { at, speed } = glide.current;
    ref.current?.style.setProperty('--at', at.toFixed(4));
    ref.current?.style.setProperty('--pull', Math.min(Math.abs(speed) / 90, .22).toFixed(3));
  }

  function step(now) {
    const pane = glide.current;
    const seconds = Math.min((now - (pane.last ?? now - 16)) / 1000, .034);
    pane.last = now;
    pane.frame = 0;
    if (latest.current.still) pane.at = pane.goal;
    // A spring with no bounce, in four small steps to stay steady when frames are slow.
    const pull = (2 * Math.PI) / (pane.held ? FOLLOW : SETTLE);
    for (let part = 0; part < 4; part += 1) {
      pane.speed += (pull * pull * (pane.goal - pane.at) - 2 * pull * pane.speed) * (seconds / 4);
      pane.at += pane.speed * (seconds / 4);
    }
    if (latest.current.still || (Math.abs(pane.goal - pane.at) < .002 && Math.abs(pane.speed) < .02)) {
      pane.at = pane.goal;
      pane.speed = 0;
      pane.last = undefined;
    } else pane.frame = requestAnimationFrame(step);
    write();
  }

  function go(goal) {
    glide.current.goal = goal;
    if (!glide.current.frame) glide.current.frame = requestAnimationFrame(step);
  }

  useLayoutEffect(() => {
    if (!count) return;
    if (!glide.current) {
      glide.current = { at: index, goal: index, speed: 0, held: null, frame: 0 };
      write();
    } else if (!glide.current.held) go(index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- write and go read only refs
  }, [index, count]);

  function yearUnder(event) {
    const box = ref.current.getBoundingClientRect();
    return ((event.clientX - box.left) / box.width) * count - .5;
  }

  function follow(event) {
    const goal = clamp(yearUnder(event) - glide.current.held.offset, count - 1);
    go(goal);
    if (Math.round(goal) !== latest.current.index) onPick(Math.round(goal));
  }

  const release = () => {
    if (!glide.current?.held) return;
    glide.current.held = null;
    ref.current?.removeAttribute('data-held');
    go(latest.current.index);
  };

  return {
    onPointerDown(event) {
      if (event.button !== 0 || !glide.current) return;
      // Held by the pane, it keeps the distance to the finger. Pressed elsewhere, the pane comes to the finger.
      const onPane = Boolean(event.target.closest('[data-pane]'));
      glide.current.held = { offset: onPane ? yearUnder(event) - glide.current.at : 0 };
      event.currentTarget.setPointerCapture?.(event.pointerId);
      event.currentTarget.setAttribute('data-held', '');
      if (!onPane) follow(event);
    },
    onPointerMove(event) {
      if (glide.current?.held) follow(event);
    },
    onPointerUp: release,
    onPointerCancel: release,
  };
}
