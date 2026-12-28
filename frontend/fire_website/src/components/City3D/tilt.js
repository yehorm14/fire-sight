// One map (ADR-008): from high up it lies flat, like a paper map, and it leans back as the reader zooms in.
const FLAT_ZOOM = 12;
const TILTED_ZOOM = 14.5;
export const TILT = 60;
export const MAX_TILT = 70;

/** The map's own tilt at a zoom, in degrees: none up to FLAT_ZOOM, all of it from TILTED_ZOOM. */
export function tiltAt(zoom) {
  const way = Math.min(1, Math.max(0, (zoom - FLAT_ZOOM) / (TILTED_ZOOM - FLAT_ZOOM)));
  return TILT * way * way * (3 - 2 * way);
}

/**
 * The tilt after a zoom, from the tilt before it. A map that the reader has tilted further, or laid flatter,
 * keeps its share of that: it never jumps, and it always comes back to flat from high up.
 */
export function tiltAfterZoom(tilt, from, to) {
  const [before, after] = [tiltAt(from), tiltAt(to)];
  if (before === after) return tilt;
  if (tilt < before) return after * (tilt / before);
  const further = tilt - before;
  return after + further * (after < before ? after / before : (MAX_TILT - after) / (MAX_TILT - before));
}

/**
 * Follows the zoom while the map moves, as MapLibre's `transformCameraUpdate`. MapLibre proposes each frame from
 * what the hand or the keys asked for, without the tilt given here, so the reader's own tilting is the change
 * between two proposals.
 */
export function tiltFollower() {
  let last = null;
  return {
    /** The map is still at this camera, so the next movement starts from it. */
    rest({ zoom, pitch }) {
      last = { zoom, tilt: pitch, proposed: pitch };
    },
    /** Until the next rest the camera is left as it is: a flight knows its own tilt. */
    pause() {
      last = null;
    },
    move({ zoom, pitch }) {
      if (!last) return {};
      const tilted = Math.min(MAX_TILT, Math.max(0, last.tilt + pitch - last.proposed));
      last = { zoom, tilt: tiltAfterZoom(tilted, last.zoom, zoom), proposed: pitch };
      return { pitch: last.tilt };
    },
  };
}
