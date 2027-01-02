const PICKS = ['Enter', ' '];

/**
 * For those who move the map with the keyboard: Enter and Space pick what lies at `middle()`, in pixels, as a press there
 * does, and a ring shows where that is while the keyboard is on the map.
 */
export function pickByKeyboard(map, { middle, onPick }) {
  const canvas = map.getCanvas();
  const aim = Object.assign(document.createElement('div'), { className: 'city-aim', hidden: true });
  aim.setAttribute('aria-hidden', 'true');
  map.getCanvasContainer().append(aim);
  const show = () => {
    const [left, top] = middle();
    Object.assign(aim.style, { left: `${left}px`, top: `${top}px` });
    aim.hidden = false;
  };
  const hide = () => { aim.hidden = true; };
  /** Tab arrives with this alone. The end of another key can come from a list elsewhere that has just sent the keyboard here. */
  canvas.addEventListener('keyup', ({ key }) => {
    if (key === 'Tab' || !aim.hidden) show();
  });
  canvas.addEventListener('blur', hide);
  canvas.addEventListener('pointerdown', hide);
  canvas.addEventListener('keydown', (event) => {
    show();
    if (!PICKS.includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    const lngLat = map.unproject(middle());
    onPick({ point: map.project(lngLat), lngLat });
  });
}
