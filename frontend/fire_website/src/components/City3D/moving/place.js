import { FIRST, SAMPLE, SECOND, SIDE, THIRD, X, Y, Z } from './tracks';

export const LANE_M = 3.1;
/** The first and last seconds of a line, over which a mover fades. */
const FADE_S = 3;
const MARGIN_M = 20;
const STRIDES_A_SECOND = 1;
/** The points of a flow, from the end of its tail to its head. */
export const TAIL = 6;

export const smooth = (from, to, value) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** Where a track is after `t` seconds: writes x, y, z, how far left, and the three rates into `out`. */
export function along({ samples, count, step }, t, out) {
  const place = Math.min(count - 1.001, Math.max(0, t / step));
  const index = Math.floor(place);
  const share = place - index;
  const at = index * SAMPLE;
  for (let i = 0; i < SAMPLE; i += 1) {
    const value = samples[at + i];
    out[i] = value + (samples[at + SAMPLE + i] - value) * share;
  }
  return out;
}

const here = new Float64Array(SAMPLE);
const before = new Float64Array(SAMPLE);
const after = new Float64Array(SAMPLE);
const turns = [before, here, after];
const points = new Float64Array(TAIL * 3);
/** Nothing in a leaning view is drawn at more than this many times the size it has in the middle. */
const NEAREST = 3;

/**
 * One picture of a fleet. `view` is { matrix, centre: [x, y], near, hills, pixels, boost, close } with the matrix from
 * metres around `centre` to the screen, `near` the box that is in view and `pixels` the size of a metre in the middle.
 * `draw.model(sort, x, y, z, scale, east, north, slope, tint, stride)` is called for what is close enough to have a
 * shape, and `draw.flow(points, alpha, size, tint)` for the rest, whose points run from the tail to the head.
 * `share` thins the flow. Returns about how many of the flow would be in view without that.
 */
export function place(fleet, { time, rates, view, share, tail }, draw) {
  const { matrix: m, centre, hills, pixels, near, close, boost } = view;
  const { tracks, kind, phase, rank, side, sort, tint } = fleet;
  const cars = kind === 'cars';
  const metresPerSecond = cars ? 11 : 1.33;
  const [middleX, middleY] = centre;
  const [left, bottom, right, top] = near;
  const middleW = m[15];
  const flat = pixels * NEAREST < close[0];
  let inView = 0;

  const leftOf = (offset, lane) => (cars ? offset + lane * LANE_M : offset * Math.abs(lane) + (1 - offset) * (Math.abs(lane) - 5.75) * 1.6);

  function flow(track, i, gone, way, alpha, size) {
    const gap = (way * tail) / Math.max(size, 0.02) / metresPerSecond / (TAIL - 1);
    let [last, now, next] = turns;
    along(track, gone - gap * TAIL, last);
    along(track, gone - gap * (TAIL - 1), now);
    for (let k = 0; k < TAIL; k += 1) {
      along(track, gone - gap * (TAIL - 2 - k), next);
      const east = next[X] - last[X];
      const north = next[Y] - last[Y];
      const off = leftOf(now[SIDE], side[i]) / (Math.sqrt(east * east + north * north) || 1);
      points[k * 3] = now[X] - north * off - middleX;
      points[k * 3 + 1] = now[Y] + east * off - middleY;
      points[k * 3 + 2] = hills ? now[Z] : 0;
      const spent = last;
      last = now;
      now = next;
      next = spent;
    }
    draw.flow(points, alpha, size, tint[i]);
  }

  function shape(track, i, gone, way, grown, size) {
    along(track, gone, here);
    along(track, gone - track.step * 0.6, before);
    along(track, gone + track.step * 0.6, after);
    const length = (Math.hypot(after[X] - before[X], after[Y] - before[Y]) || 1) * way;
    const east = (after[X] - before[X]) / length;
    const north = (after[Y] - before[Y]) / length;
    const off = leftOf(here[SIDE], side[i]);
    const scale = Math.min(boost.most, Math.max(1, boost.pixels / size)) * grown;
    draw.model(
      sort[i], here[X] - north * off - middleX, here[Y] + east * off - middleY, hills ? here[Z] : 0, scale,
      east, north, hills ? (after[Z] - before[Z]) / length : 0, tint[i], time * STRIDES_A_SECOND + i,
    );
  }

  for (const track of tracks) {
    const { box, seconds, full, from, movers } = track;
    if (box[0] - MARGIN_M > right || box[2] + MARGIN_M < left || box[1] - MARGIN_M > top || box[3] + MARGIN_M < bottom) continue;
    const [a, b, c] = rates(track.motorway);
    const busiest = (track.first * a + track.second * b + track.third * c) / full;
    for (let i = from; i < from + movers; i += 1) {
      if (rank[i] >= busiest || (flat && tint[i] >= share)) continue;
      const way = cars || side[i] > 0 ? 1 : -1;
      const gone = (((phase[i] + time * way) % seconds) + seconds) % seconds;
      along(track, gone, here);
      const x = here[X] - middleX;
      const y = here[Y] - middleY;
      const z = hills ? here[Z] : 0;
      const w = m[3] * x + m[7] * y + m[11] * z + middleW;
      if (w <= 0 || Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) > w * 1.08 || Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) > w * 1.12) continue;
      const spare = (here[FIRST] * a + here[SECOND] * b + here[THIRD] * c) / full - rank[i];
      const shown = Math.min(1, spare / 0.02, gone / FADE_S, (seconds - gone) / FADE_S);
      if (shown <= 0.02) continue;
      const size = (pixels * middleW) / w;
      const shaped = smooth(close[0], close[1], size);
      if (shaped < 1) {
        inView += 1;
        if (tint[i] < share) flow(track, i, gone, way, shown * (1 - shaped), size);
      }
      if (shaped > 0) shape(track, i, gone, way, Math.min(smooth(0, 0.25, shown), shaped), size);
    }
  }
  return flat ? inView / Math.max(share, 0.01) : inView;
}
