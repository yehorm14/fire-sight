import { boxesMeet } from '../uk/ukRisk';
import { createDriving } from './drive';
import { createPainter } from './painter';
import { NEAREST, place, smooth } from './place';

export const LAYER = 'moving';
const KINDS = ['people', 'cars'];
/** From further out the streets of the city are too close together to tell apart. */
const [SHOWS_FROM, SHOWS_FULLY] = [10.2, 11];
const TILE_PX = 512;
const LOOK = {
  cars: { close: [0.75, 1.15], boost: { pixels: 2.7, most: 2.2 }, tail: 54, most: [5000, 2200] },
  people: { close: [1.7, 2.4], boost: { pixels: 7.6, most: 3.5 }, tail: 12, most: [4500, 1800] },
};
/** Pixels a second that a street's car, and a walker, move at least by from high up, and how much faster than real they may go. */
const HURRY = { cars: { pixels: 40, metres: 13, most: 40 }, people: { pixels: 9, metres: 1.33, most: 90 } };
const HOUR_S = 1.2;
const APPEAR_S = 0.7;
const SLOW_FRAME_MS = 24;
const SHORTEST_FRAME_MS = 14;
const LONGEST_STEP_S = 0.1;
const NARROW_PX = 700;
const COUNT_ONLY = { flow: () => {}, model: () => {} };

/** How much faster than real time a fleet runs, at this many pixels to the metre. */
export const hurry = (kind, pixels) => {
  const { pixels: target, metres, most } = HURRY[kind];
  return Math.min(most, Math.max(1, target / (metres * pixels)));
};

/**
 * The share of a fleet to draw when `inView` of it would be in view at the `rates` of this hour. It is the share that
 * fits the busiest hour, at every hour: with one of its own, the night would look as full as the day.
 */
export const shareThatFits = (most, inView, crowd, rates) => (
  Math.min(1, most / Math.max(1, (inView * crowd.most) / Math.max(1e-9, crowd.now(rates))))
);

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

/** One fleet on the map: its clock, its hour and how many of it are drawn. */
function runner(kind) {
  let [fleet, painter, driving] = [null, null, null];
  let time = 0;
  let amount = 0;
  let share = null;
  let wanted = { on: false, hour: 0, day: 'weekday' };
  let now = { street: [0, 0], motorway: [0, 0] };
  const rates = (motorway) => (motorway ? now.motorway : now.street);
  const target = () => ({
    street: fleet.rates(wanted.day, wanted.hour, false), motorway: fleet.rates(wanted.day, wanted.hour, true),
  });
  return {
    within: (view) => Boolean(fleet) && boxesMeet(fleet.within, view),
    get busy() { return Boolean(fleet) && (wanted.on || amount > 0); },
    set(next) {
      if (next.fleet && next.fleet !== fleet) {
        fleet = next.fleet;
        driving = kind === 'cars' ? createDriving(fleet) : null;
        wanted = next;
        now = target();
      }
      wanted = next;
      if (next.still && fleet) {
        now = target();
        amount = next.on ? 1 : 0;
      }
    },
    step(seconds, pixels) {
      if (!fleet) return;
      const passed = seconds * hurry(kind, pixels);
      time += passed;
      amount = Math.min(1, Math.max(0, amount + (wanted.on ? seconds : -seconds) / APPEAR_S));
      const goal = target();
      const part = 1 - Math.exp((-3 * seconds) / HOUR_S);
      now = Object.fromEntries(Object.entries(goal).map(([road, values]) => [road, values.map((value, i) => towards(now[road][i], value, part))]));
      driving?.run(time, passed, rates);
    },
    draw(gl, { main, centre, corners, zoom, hills, screen, nightMode, apart, slow }) {
      if (!fleet || amount <= 0) return;
      painter ??= createPainter(gl, kind);
      painter.clear();
      const { x, y, metre } = fleet.frame;
      const look = LOOK[kind];
      const metres = ([east, south]) => [(east - x) / metre, (y - south) / metre];
      const middle = metres(centre);
      const matrix = matrixFrom(main, centre, metre);
      const spots = corners.map(metres);
      const near = [0, 1].map((axis) => Math.min(...spots.map((spot) => spot[axis])))
        .concat([0, 1].map((axis) => Math.max(...spots.map((spot) => spot[axis]))));
      const seen = smooth(SHOWS_FROM, SHOWS_FULLY, zoom) * amount;
      const picture = {
        time, tail: look.tail,
        rates,
        view: { matrix, centre: middle, hills, near, pixels: TILE_PX * 2 ** zoom * metre, close: look.close, boost: look.boost },
      };
      const most = look.most[screen[0] < NARROW_PX ? 1 : 0] * (slow ? 0.5 : 1);
      const fitting = (inView) => shareThatFits(most, inView, fleet.crowd, rates);
      if (share === null || wanted.still) share = fitting(place(fleet, { ...picture, share: 1 }, COUNT_ONLY));
      const inView = place(fleet, { ...picture, share }, driving ? { flow: painter.draw.flow } : painter.draw);
      if (driving && picture.view.pixels * NEAREST >= look.close[0]) {
        driving.look(near, time, rates, wanted.still);
        driving.draw(picture.view, painter.draw.model);
      } else driving?.forget();
      share = towards(share, fitting(inView), 0.15);
      painter.paint({ matrix, screen, nightMode, apart, amount: seen * (nightMode ? 0.95 : 0.9) });
    },
    counts: () => painter?.counts() ?? { flow: 0, shapes: 0 },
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

  const visible = () => map.getZoom() >= SHOWS_FROM && KINDS.some((kind) => runners[kind].within(map.getBounds().toArray().flat()));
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
        corners: [bounds.getSouthWest(), bounds.getNorthEast()].map((corner) => mercator(corner.lng, corner.lat)),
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
    for (const kind of KINDS) runners[kind].step(Math.min(LONGEST_STEP_S, passed / 1000), pixels);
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
        const fleet = state.moving?.[kind] ?? null;
        runners[kind].set({ on: Boolean(fleet), fleet, still, hour: state.moving?.hour ?? 0, day: state.moving?.day ?? 'weekday' });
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
