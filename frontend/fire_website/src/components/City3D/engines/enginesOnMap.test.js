import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClock } from './clock';
import { addEngines } from './enginesOnMap';

vi.mock('maplibre-gl', () => ({
  Marker: class {
    constructor({ element }) { this.element = element; }
    setLngLat() { return this; }
    setOffset() { return this; }
    addTo() { return this; }
    getElement() { return this.element; }
    remove() {}
  },
}));

let frames;
const LAMPS_MS = 260;
/** Runs pictures 20 ms apart, and gives how often the map was asked to draw in them. */
const run = (map, count) => {
  map.triggerRepaint.mockClear();
  for (let i = 0; i < count; i += 1) {
    frames.at += 20;
    frames.waiting.splice(0).forEach((callback) => callback(frames.at));
  }
  return map.triggerRepaint.mock.calls.length;
};
beforeEach(() => {
  frames = { at: 1000, waiting: [] };
  vi.stubGlobal('requestAnimationFrame', (callback) => frames.waiting.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => vi.unstubAllGlobals());

const drive = { at: (time) => ({ place: [-4.2 - time / 1e5, 55.86], heading: [1, 0] }) };
function start(still) {
  const map = {
    triggerRepaint: vi.fn(), on: () => {}, getZoom: () => 15, getCenter: () => ({ lat: 55.86 }), getContainer: () => document.body,
    getLayersOrder: () => [], getLayer: () => null, addLayer: () => {},
  };
  const clock = createClock(60, { playing: !still });
  const result = { at: [-4.25, 55.86], sent: 1, engines: [{ leaves: 2, arrives: 50, drive }] };
  addEngines(map, { onFollowEnd: () => {} }).sync({ nightMode: false, engines: { fire: [-4.25, 55.86], result, clock, still } });
  return { map, clock };
}

it('draws every picture while the engines drive, and once they are there only when their lamps change', () => {
  const { map, clock } = start(false);
  expect(run(map, 50)).toBeGreaterThan(45);
  clock.seek(60);
  clock.pause();
  run(map, 2);
  expect(run(map, 100)).toBeLessThanOrEqual(Math.ceil((100 * 20) / LAMPS_MS) + 1);
});

it('draws the engines where a step of the clock has put them for readers who want less motion, and then rests', () => {
  const { map, clock } = start(true);
  run(map, 5);
  expect(run(map, 20)).toBe(0);
  clock.seek(30);
  expect(run(map, 20)).toBe(1);
});
