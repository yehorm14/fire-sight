import { boxesMeet } from '../uk/ukRisk';
import { createCrossing } from './crossing';
import { createDriving } from './drive';
import { createPainter } from './painter';
import { NARROW_PX, NEAREST, WALKERS_CLOSER, place, showsFrom, smooth } from './place';

export const LAYER = 'moving';
const KINDS = ['people', 'cars'];
const SHOWS_FULLY_AFTER = 0.8;
const TILE_PX = 512;
const LOOK = {
  cars: { close: [0.75, 1.15], boost: { pixels: 2.7, most: 2.2 }, tail: 34, apart: 42, most: [5000, 2200] },
  people: { close: [1.7, 2.4], boost: { pixels: 7.6, most: 3.5 }, tail: 12, most: [4500, 1800] },
};
/** Pixels a second that a street's car, and a walker, move at least by from high up, and how much faster than real they may go. */
const HURRY = { cars: { pixels: 40, metres: 13, most: 40 }, people: { pixels: 9, metres: 1.33, most: 90 } };
const HOUR_S = 1.2;
const APPEAR_S = 0.7;
const SLOW_FRAME_MS = 24;
const SHORTEST_FRAME_MS = 14;
const LONGEST_STEP_S = 0.1;
const COUNT_ONLY = { flow: () => {}, model: () => {} };

/** How much faster than real time a fleet runs, at this many pixels to the metre. */
export const hurry = (kind, pixels) => {
  const { pixels: target, metres, most } = HURRY[kind];
  return Math.min(most, Math.max(1, target / (metres * pixels)));
};

/**
 * The share of `fleets` to draw, when `inView` of each would be in view at its `rates` of this hour. It is the share
 * that fits the busiest hour, at every hour: with one of its own, the night would look as full as the day.
 */
export const shareThatFits = (most, fleets) => Math.min(1, most / Math.max(1, fleets.reduce(
  (sum, { inView, crowd, rates }) => sum + (inView * crowd.most) / Math.max(1e-9, crowd.now(rates)), 0,
)));

const towards = (from, to, share) => from + (to - from) * share;

/** `main` times a move to `centre` and a scale from metres to the map's own units. Metres run north, the map runs south. */
export function matrixFrom(main, [x, y], metre) {
  const out = new Float64Array(16);
  for (let row = 0; row < 4; row += 1) {
    out[row] = main[row] * metre;
    out[4 + row] = -main[4 + row] * metre;
    out[8 + row] = main[8 + row] * metre;
    out[12 + row] = main[row] * x + main[4 + row] * y + main[12 + row];
  }
  return out;
}

const mercator = (lng, lat) => {
  const sine = Math.sin((lat * Math.PI) / 180);
  return [(lng + 180) / 360, 0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)];
};

/**
 * All of one kind on the map: their clock, their hour and how many of them are drawn. They come in fleets, one for each
 * file, with a frame of its own.
 */
function runner(kind) {
  const parts = new Map();
  let painter = null;
  let time = 0;
  let amount = 0;
  let share = null;
  let drawn = { flow: 0, shapes: 0 };
  let wanted = { fleets: null, hour: 0, day: 'weekday' };
  const target = (fleet) => Object.fromEntries(fleet.roads.map((road) => [road, fleet.rates(wanted.day, wanted.hour, road)]));
  function partOf(fleet) {
    const part = { fleet, driving: kind === 'cars' ? createDriving(fleet) : null, crossing: kind === 'people' ? createCrossing(fleet) : null, near: null, now: target(fleet), amount: 0 };
    part.rates = (road) => part.now[road];
    return part;
  }
  return {
    within: (view) => [...parts.keys()].some((fleet) => boxesMeet(fleet.within, view)),
    get busy() { return parts.size > 0 && (Boolean(wanted.fleets) || amount > 0); },
    set(next) {
      wanted = next;
      if (next.fleets) {
        for (const fleet of parts.keys()) if (!next.fleets.includes(fleet)) parts.delete(fleet);
        for (const fleet of next.fleets) if (!parts.has(fleet)) parts.set(fleet, partOf(fleet));
      }
      if (!next.still) return;
      amount = next.fleets ? 1 : 0;
      for (const part of parts.values()) {
        part.now = target(part.fleet);
        part.amount = 1;
      }
    },
    /** The cars that are driven one by one just now. */
    drivings: () => (amount > 0 ? [...parts.values()].filter(({ near }) => near).map(({ driving }) => driving) : []),
    step(seconds, pixels, drivings) {
      const passed = seconds * hurry(kind, pixels);
      time += passed;
      amount = Math.min(1, Math.max(0, amount + (wanted.fleets ? seconds : -seconds) / APPEAR_S));
      const near = 1 - Math.exp((-3 * seconds) / HOUR_S);
      for (const part of parts.values()) {
        part.amount = Math.min(1, part.amount + seconds / APPEAR_S);
        part.now = Object.fromEntries(Object.entries(target(part.fleet)).map(([road, values]) => [road, values.map((value, i) => towards(part.now[road][i], value, near))]));
        part.driving?.run(time, passed, part.rates);
        if (part.crossing && part.near && amount > 0) part.crossing.run({ time, seconds: passed, near: part.near, rates: part.rates, drivings, haste: hurry(kind, pixels) / hurry('cars', pixels) });
        else part.crossing?.forget();
      }
    },
    draw(gl, { main, centre, corners, box, zoom, hills, screen, nightMode, apart, slow }) {
      drawn = { flow: 0, shapes: 0 };
      for (const part of parts.values()) part.near = null;
      if (!parts.size || amount <= 0) return;
      painter ??= createPainter(gl, kind);
      const look = LOOK[kind];
      const from = showsFrom(screen[0]);
      const inView = [...parts.values()].filter(({ fleet }) => boxesMeet(fleet.within, box)).map((part) => {
        const { x, y, metre } = part.fleet.frame;
        const metres = ([east, south]) => [(east - x) / metre, (y - south) / metre];
        const spots = corners.map(metres);
        const near = [0, 1].map((axis) => Math.min(...spots.map((spot) => spot[axis])))
          .concat([0, 1].map((axis) => Math.max(...spots.map((spot) => spot[axis]))));
        const view = { matrix: matrixFrom(main, centre, metre), centre: metres(centre), hills, near, pixels: TILE_PX * 2 ** zoom * metre, close: look.close, boost: look.boost };
        return { part, picture: { time, tail: look.tail, apart: look.apart, rates: part.rates, view, lag: part.crossing?.lag } };
      });
      const most = look.most[screen[0] < NARROW_PX ? 1 : 0] * (slow ? 0.5 : 1);
      const fitting = (count) => shareThatFits(most, inView.map(({ part, picture }) => ({ inView: count(part, picture), crowd: part.fleet.crowd, rates: part.rates })));
      if (share === null || wanted.still) share = fitting(({ fleet }, picture) => place(fleet, { ...picture, share: 1 }, COUNT_ONLY));
      const goal = fitting((part, picture) => {
        const { fleet, driving, amount: own } = part;
        const { view } = picture;
        part.near = view.pixels * NEAREST >= look.close[0] ? view.near : null;
        painter.clear();
        const count = place(fleet, { ...picture, share }, driving ? { flow: painter.draw.flow } : painter.draw);
        if (driving && part.near) {
          driving.look(view.near, time, picture.rates, wanted.still);
          driving.draw(view, painter.draw.model);
        } else driving?.forget();
        const starts = from + (fleet.closer ? WALKERS_CLOSER : 0);
        const seen = smooth(starts, starts + SHOWS_FULLY_AFTER, zoom) * amount * (nightMode ? 0.95 : 0.9);
        painter.paint({ matrix: view.matrix, screen, nightMode, apart, amount: seen * own });
        const { flow, shapes } = painter.counts();
        drawn = { flow: drawn.flow + flow, shapes: drawn.shapes + shapes };
        return count;
      });
      share = towards(share, goal, 0.15);
    },
    counts: () => drawn,
    forget() { painter = null; },
    remove() {
      painter?.remove();
      painter = null;
    },
  };
}

/**
 * Cars and people that move along the streets, drawn by a layer of our own over the blocks and under the names.
 * MapLibre's styles do not hold such a layer, so `sync(state)` puts it back wherever it belongs after each of them.
 * It draws only while something moves: not when off, hidden, far out or where there are no streets of it. With `still`, for readers
 * who want less motion, everything stands where it is.
 */
export function addMoving(map) {
  const runners = Object.fromEntries(KINDS.map((kind) => [kind, runner(kind)]));
  let [nightMode, still, apart] = [false, false, false];
  let [frame, last, lateness, skipped] = [0, 0, 0, false];

  const visible = () => map.getZoom() >= showsFrom(map.getCanvas().clientWidth) && KINDS.some((kind) => runners[kind].within(map.getBounds().toArray().flat()));
  const busy = () => KINDS.some((kind) => runners[kind].busy);
  const pixelsNow = () => (TILE_PX * 2 ** map.getZoom()) / (40_075_017 * Math.cos((map.getCenter().lat * Math.PI) / 180));

  const layer = {
    id: LAYER, type: 'custom', renderingMode: '3d',
    onAdd: () => {},
    onRemove: () => KINDS.forEach((kind) => runners[kind].remove()),
    render(gl, { defaultProjectionData }) {
      if (!visible() || !busy()) return;
      const { lng, lat } = map.getCenter();
      const { clientWidth, clientHeight } = map.getCanvas();
      const bounds = map.getBounds();
      const seen = {
        main: defaultProjectionData.mainMatrix, centre: mercator(lng, lat), zoom: map.getZoom(), hills: Boolean(map.getTerrain()),
        box: bounds.toArray().flat(), corners: [bounds.getSouthWest(), bounds.getNorthEast()].map((corner) => mercator(corner.lng, corner.lat)),
        screen: [clientWidth, clientHeight], nightMode, apart, slow: lateness > SLOW_FRAME_MS,
      };
      for (const kind of KINDS) runners[kind].draw(gl, seen);
    },
  };

  function tick(at) {
    frame = 0;
    if (still || !busy() || !visible()) {
      last = 0;
      return;
    }
    frame = requestAnimationFrame(tick);
    const passed = last ? at - last : 0;
    if (last && passed < SHORTEST_FRAME_MS) return;
    if (lateness > SLOW_FRAME_MS && !skipped && passed < 2 * SLOW_FRAME_MS) {
      skipped = true;
      return;
    }
    if (passed && passed < 1000) lateness = towards(lateness, passed / (skipped ? 2 : 1), 0.05);
    skipped = false;
    last = at;
    const pixels = pixelsNow();
    const seconds = Math.min(LONGEST_STEP_S, passed / 1000);
    runners.cars.step(seconds, pixels);
    runners.people.step(seconds, pixels, runners.cars.drivings());
    map.triggerRepaint();
  }
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  map.on('move', wake);
  const lost = () => KINDS.forEach((kind) => runners[kind].forget());
  map.on('webglcontextlost', lost);

  function putInPlace() {
    const order = map.getLayersOrder().filter((id) => id !== LAYER);
    const lastBlock = order.findLastIndex((id) => map.getLayer(id).type === 'fill-extrusion');
    const above = lastBlock >= 0 ? order[lastBlock + 1] : order.find((id) => map.getLayer(id).type === 'symbol');
    if (!map.getLayer(LAYER)) map.addLayer(layer, above);
    else map.moveLayer(LAYER, above);
  }

  return {
    sync(state) {
      ({ nightMode } = state);
      apart = Boolean(state.reach);
      still = Boolean(state.moving?.still);
      for (const kind of KINDS) {
        runners[kind].set({ fleets: state.moving?.[kind] ?? null, still, hour: state.moving?.hour ?? 0, day: state.moving?.day ?? 'weekday' });
      }
      if (busy()) putInPlace();
      else if (map.getLayer(LAYER)) map.removeLayer(LAYER);
      if (!still) wake();
      map.triggerRepaint();
    },
    counts: () => Object.fromEntries(KINDS.map((kind) => [kind, runners[kind].counts()])),
    remove() {
      cancelAnimationFrame(frame);
      map.off('move', wake);
      map.off('webglcontextlost', lost);
    },
  };
}
