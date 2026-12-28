/**
 * Turning the map with two fingers on a trackpad. A touch screen's two fingers turn it already: that is MapLibre's.
 * Safari tells a page how far two fingers have twisted. Chrome, Edge and Firefox on a computer do not: there a twist
 * never reaches the page, so two fingers sliding sideways turn the map, which until now did nothing.
 */
const DEGREES_PER_PIXEL = 0.3;
/** Which way a slide goes is decided once, after this many pixels, and holds until the fingers have rested this long. */
const DECIDED_PX = 6;
const RESTED_MS = 180;
/** Sideways has to be clear, or a slightly crooked zoom would turn the map. */
const SIDEWAYS = 1.6;
const LINE_PX = 16;
/** Long enough to join one report to the next, too short to feel behind the hand. */
const FOLLOW_MS = 110;

/** Sorts wheel events into slides that turn the map and slides that zoom it. */
export function slideSorter() {
  let [across, along, last, turns] = [0, 0, -Infinity, null];
  /** The pixels to turn by, or null when the event is the zoom's. */
  return ({ deltaX, deltaY, deltaMode, ctrlKey, timeStamp }) => {
    if (timeStamp - last > RESTED_MS) [across, along, turns] = [0, 0, null];
    last = timeStamp;
    const isPinch = ctrlKey;
    if (isPinch) return null;
    const size = deltaMode ? LINE_PX : 1;
    across += Math.abs(deltaX) * size;
    along += Math.abs(deltaY) * size;
    if (turns === null && across + along >= DECIDED_PX) turns = across > along * SIDEWAYS;
    return turns ? deltaX * size : null;
  };
}

/**
 * Lets a trackpad turn the map. The wheel is heard on its way down, before MapLibre would zoom with it and the browser
 * would go back a page. The listeners go with the map's own elements.
 */
export function turnWithTrackpad(map) {
  const canvas = map.getCanvasContainer();
  let aim = null;
  map.on('moveend', () => { aim = null; });
  const follow = (camera) => map.easeTo({ ...camera, duration: FOLLOW_MS, easing: (t) => t * (2 - t), easeId: 'turn', noMoveStart: aim !== null, essential: true });
  const turnTo = (bearing, rest) => {
    follow({ bearing, ...rest });
    aim = bearing;
  };

  const sort = slideSorter();
  function onWheel(event) {
    const pageScrollsInstead = map.cooperativeGestures.isEnabled();
    if (pageScrollsInstead) return;
    const pixels = sort(event);
    if (pixels === null) return;
    event.preventDefault();
    event.stopPropagation();
    turnTo((aim ?? map.getBearing()) + pixels * DEGREES_PER_PIXEL);
  }

  let from = null;
  function onGesture(event) {
    event.preventDefault();
    if (event.type === 'gesturestart') from = { bearing: map.getBearing(), zoom: map.getZoom() };
    else if (from) turnTo(from.bearing - event.rotation, { zoom: from.zoom + Math.log2(event.scale) });
    if (event.type === 'gestureend') from = null;
  }
  /** An iPhone sends these too, beside the touches that MapLibre follows. */
  const gestures = window.navigator.maxTouchPoints ? [] : ['gesturestart', 'gesturechange', 'gestureend'];

  canvas.addEventListener('wheel', onWheel, { capture: true, passive: false });
  for (const type of gestures) canvas.addEventListener(type, onGesture, { passive: false });
}
