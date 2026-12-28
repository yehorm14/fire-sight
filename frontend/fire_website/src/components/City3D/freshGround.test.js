import { expect, it, vi } from 'vitest';
import { groundPace, keepGroundFresh } from './freshGround';

it('draws the ground afresh for every frame while the frames keep coming', () => {
  const pace = groundPace();
  expect([0, 16, 33, 50].map((now) => pace.fresh(now))).toEqual([true, true, true, true]);
});

it('leaves it alone for a while after a frame that came late', () => {
  const pace = groundPace();
  expect([0, 60, 76, 1500, 1600].map((now) => pace.fresh(now))).toEqual([true, false, false, false, true]);
});

it('does not take the time between two zooms for a late frame', () => {
  const pace = groundPace();
  pace.fresh(0);
  pace.end();
  expect(pace.fresh(5000)).toBe(true);
});

it('asks for the ground again only when there is terrain to drape it on', () => {
  const handlers = {};
  const releaseAllRTT = vi.fn();
  const map = { on: (type, handler) => { handlers[type] = handler; }, terrain: null };
  keepGroundFresh(map);
  handlers.zoom();
  map.terrain = { tileManager: { releaseAllRTT } };
  handlers.zoomend();
  handlers.zoom();
  expect(releaseAllRTT).toHaveBeenCalledTimes(1);
});
