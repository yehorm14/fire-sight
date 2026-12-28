/**
 * While the map zooms, MapLibre keeps the ground it has draped on the terrain as a picture, stretched, and draws it
 * again once the map rests: streets and outlines grow blurred and then snap back. A graphics card has time to draw
 * it afresh for every frame. One that has not gets MapLibre's own way for a while, since late frames look worse.
 */
const LATE_MS = 24;
const REST_MS = 1_500;

/** Follows the frames of a zoom. `fresh(now)` is asked once a frame and says whether to draw the ground again. */
export function groundPace() {
  let last = null;
  let drewAt = null;
  let restUntil = 0;
  return {
    fresh(now) {
      const late = drewAt !== null && drewAt === last && now - last > LATE_MS;
      last = now;
      if (late) restUntil = now + REST_MS;
      if (now < restUntil) return false;
      drewAt = now;
      return true;
    },
    /** The zoom has ended, and the time until the next one says nothing about this computer. */
    end() {
      last = null;
      drewAt = null;
    },
  };
}

/** `releaseAllRTT` is not in MapLibre's documented interface: scripts/check-city3d.mjs checks that it is still there. */
export function keepGroundFresh(map) {
  const pace = groundPace();
  map.on('zoom', () => {
    if (map.terrain && pace.fresh(performance.now())) map.terrain.tileManager.releaseAllRTT?.();
  });
  map.on('zoomend', pace.end);
}
