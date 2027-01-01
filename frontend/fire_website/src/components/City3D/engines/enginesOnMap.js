import { Marker } from 'maplibre-gl';
import { matrixFrom } from '../moving/movingLayer';
import { createPainter } from '../moving/painter';
import { mercator } from '../pickRay';
import { engineAt } from './simulation';

const LAYER = 'engines-driving';
const EARTH_M = 40_075_017;
const TILE_PX = 512;
/** From here on an engine has a shape. Its sign stays above it at every zoom. */
const SHAPES_FROM = 13;
/** An engine is drawn at least this long, but no more than so many times its own size. */
const [LEAST_PX, LARGEST, LENGTH_M, HEIGHT_M] = [52, 6, 8, 3.4];
/** British engines keep left. */
const LEFT_M = 1.6;
const BLINK_MS = 260;
/** While it follows, the map glides on to where the engine will be this much later. */
const FOLLOW_MS = 900;
const FOLLOW_ZOOM = 16.2;
const SLOPE_M = 5;
const DRAWN = {
  engine: 'M2 6.5h11V17H2zM13 9h4.5L21 12.6V17h-8zM6 19a1.9 1.9 0 1 0 0-3.8A1.9 1.9 0 0 0 6 19m11 0a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8M3 4h9',
  fire: 'M12.4 2.5c.7 3.6 5.3 5.5 5.3 10.9A5.7 5.7 0 0 1 12 19.4a5.7 5.7 0 0 1-5.7-6c0-2.4 1.3-3.8 2.3-5.4.4 1.5 1 2.2 1.9 2.7.2-2.9.4-5.7 1.9-8.2z',
};

function sign(kind, label) {
  const element = document.createElement('div');
  element.className = `engines-sign engines-sign-${kind}`;
  element.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', DRAWN[kind]);
  svg.append(path);
  element.append(svg);
  if (label) {
    const number = document.createElement('b');
    number.textContent = label;
    element.append(number);
  }
  return element;
}

/**
 * The fire and the engines of `state.engines` (useEngines.js) on the map: signs, and shapes close in. `sync(state)` is
 * called after each change of the style, which does not hold a layer of our own. `follow([x, y])` keeps the first engine
 * that many pixels from the middle of the map, and `follow(null)` lets go.
 */
export function addEngines(map, { onFollowEnd }) {
  let [state, nightMode, painter, frame, following, glided, shown] = [null, false, null, 0, null, 0, -1];
  /** What the last picture was asked for with: the time of the clock and which lamps are lit. */
  let drawn = '';
  let markers = [];

  const height = (place) => (map.getTerrain() ? map.queryTerrainElevation(place) ?? 0 : 0);
  /** The size of a metre in the middle of the map, and how many times its own size an engine is drawn there. */
  function sizes() {
    const pixels = (TILE_PX * 2 ** map.getZoom()) / (EARTH_M * Math.cos((map.getCenter().lat * Math.PI) / 180));
    return { pixels, scale: Math.min(LARGEST, Math.max(1, LEAST_PX / (LENGTH_M * pixels))) };
  }
  const now = () => (state?.result ? state.result.engines.map((engine) => engineAt(state.result, engine, state.clock.time())) : []);

  const layer = {
    id: LAYER, type: 'custom', renderingMode: '3d',
    onRemove: () => {
      painter?.remove();
      painter = null;
    },
    render(gl, { defaultProjectionData }) {
      if (!state?.result || map.getZoom() < SHAPES_FROM) return;
      painter ??= createPainter(gl, 'engines');
      painter.clear();
      const { lng, lat } = map.getCenter();
      const centre = mercator([lng, lat]);
      const metre = 1 / (EARTH_M * Math.cos((lat * Math.PI) / 180));
      const matrix = matrixFrom(defaultProjectionData.mainMatrix, centre, metre);
      const { scale } = sizes();
      const blink = Math.floor(performance.now() / BLINK_MS);
      now().forEach(({ place, heading: [east, north] }, i) => {
        const flat = ([lon, latitude]) => {
          const [x, y] = mercator([lon, latitude]);
          return [(x - centre[0]) / metre, (centre[1] - y) / metre];
        };
        const [x, y] = flat(place);
        const degrees = 360 * metre * SLOPE_M;
        const rise = height([place[0] + east * degrees, place[1] + north * degrees * Math.cos((lat * Math.PI) / 180)]) - height(place);
        const lamps = state.still || (blink + i) % 2 === 0 ? 0 : 0.04;
        painter.draw.model(0, x - north * LEFT_M, y + east * LEFT_M, height(place), scale, east, north, rise / SLOPE_M, lamps, 0);
      });
      painter.paint({ matrix, screen: [map.getCanvas().clientWidth, map.getCanvas().clientHeight], nightMode, apart: false, amount: 1 });
    },
  };

  function glide(at) {
    if (at - glided < FOLLOW_MS || !state?.result) return;
    const { clock, result } = state;
    if (!clock.playing() && clock.time() === shown) return;
    glided = at;
    shown = clock.time();
    const soon = clock.playing() ? (clock.snapshot().rate * FOLLOW_MS) / 1000 : 0;
    const view = { center: engineAt(result, result.engines[0], shown + soon).place, offset: following, ...(map.getZoom() < FOLLOW_ZOOM - 1 && { zoom: FOLLOW_ZOOM }) };
    map.easeTo({ ...view, duration: state.still ? 0 : FOLLOW_MS * 1.05, easing: (share) => share, essential: false });
  }

  function tick(at) {
    frame = 0;
    if (!state?.result) return;
    const { pixels, scale } = sizes();
    const above = map.getZoom() < SHAPES_FROM ? 0 : -HEIGHT_M * scale * pixels;
    now().forEach(({ place, state: doing }, i) => {
      const { marker } = markers[i + 1];
      marker.setLngLat(place).setOffset([0, above]);
      marker.getElement().dataset.doing = doing;
    });
    if (following) glide(at);
    const looks = `${state.clock.time()} ${state.still ? '' : Math.floor(at / BLINK_MS)}`;
    if (!document.hidden && looks !== drawn) {
      drawn = looks;
      map.triggerRepaint();
    }
    frame = requestAnimationFrame(tick);
  }

  function clear() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const { marker } of markers) marker.remove();
    markers = [];
  }

  function putInPlace() {
    const order = map.getLayersOrder().filter((id) => id !== LAYER);
    const last = order.findLastIndex((id) => ['fill-extrusion', 'custom'].includes(map.getLayer(id).type));
    const above = last >= 0 ? order[last + 1] : order.find((id) => map.getLayer(id).type === 'symbol');
    if (!map.getLayer(LAYER)) map.addLayer(layer, above);
    else map.moveLayer(LAYER, above);
  }

  const stopFollowing = () => {
    if (!following) return;
    following = null;
    onFollowEnd();
  };
  const lost = () => { painter = null; };
  map.on('dragstart', stopFollowing);
  map.on('webglcontextlost', lost);

  return {
    sync(next) {
      ({ nightMode } = next);
      const engines = next.engines ?? null;
      if (engines?.result !== state?.result || engines?.fire !== state?.fire) {
        clear();
        const add = (kind, at, label, anchor) => ({ marker: new Marker({ element: sign(kind, label), anchor, subpixelPositioning: true }).setLngLat(at).addTo(map) });
        if (engines?.fire) markers.push(add('fire', engines.result?.at ?? engines.fire, null, 'bottom'));
        if (engines?.result) markers.push(...engines.result.engines.map(({ drive }, i) => add('engine', drive.at(0).place, String(i + 1), 'bottom')));
      }
      state = engines;
      map.getContainer().classList.toggle('engines-placing', Boolean(engines?.placing));
      if (state?.result) {
        putInPlace();
        if (!frame) frame = requestAnimationFrame(tick);
      } else {
        following = null;
        if (map.getLayer(LAYER)) map.removeLayer(LAYER);
      }
    },
    follow(offset) {
      following = offset;
      [glided, shown] = [0, -1];
    },
    remove() {
      clear();
      map.off('dragstart', stopFollowing);
      map.off('webglcontextlost', lost);
    },
  };
}
