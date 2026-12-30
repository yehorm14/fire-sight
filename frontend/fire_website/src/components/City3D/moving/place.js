import { FIRST, PAVEMENT, SAMPLE, SECOND, SIDE, THIRD, X, Y, Z } from './tracks';

/** From further out the streets are too close together to tell apart. A narrow screen holds less of them. */
export const showsFrom = (width) => (width < NARROW_PX ? 9.5 : 10.2);
export const NARROW_PX = 700;
/** Walkers fill every street of a city, so their files outside Glasgow are read, and shown, this much closer. */
export const WALKERS_CLOSER = 1.8;

export const LANE_M = 3.1;
/** The first and last seconds of a line, over which a mover fades. */
const FADE_S = 3;
const MARGIN_M = 20;
/** From this far out the kerb is one of a street. Walkers' own numbers count from a kerb of 4 m. */
const [NARROWEST_KERB_M, USUAL_KERB_M] = [2, 4];
/** How often a walker takes two steps, at a usual pace. */
const STRIDES_A_SECOND = 0.93;
/** The points of a flow, from the end of its tail to its head. */
export const TAIL = 6;

export const smooth = (from, to, value) => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** Where a track is after `t` seconds: writes x, y, z, how far left, and the other facts into `out`. */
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

/** How many times its size in the middle something has here, seen through matrix `m`, or 0 where it is out of view. */
export function onScreen(m, x, y, z) {
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0 || Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) > w * 1.08 || Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) > w * 1.12) return 0;
  return m[15] / w;
}

/** How far to its own left something is that goes `way`. A walker keeps to one pavement, and crosses where that one ends. */
export function leftOf({ kind, side, phase }, sample, i, way) {
  if (kind === 'cars') return sample[SIDE] + side[i] * LANE_M;
  const out = Math.abs(side[i]);
  const only = sample[PAVEMENT];
  const which = only + (Math.floor(phase[i] * 7) % 2 ? 1 : -1) * (1 - Math.abs(only));
  const street = Math.min(1, sample[SIDE] / NARROWEST_KERB_M);
  return street * way * which * (sample[SIDE] - USUAL_KERB_M + out) + (1 - street) * (out - 5.75) * 1.6;
}

const here = new Float64Array(SAMPLE);
const before = new Float64Array(SAMPLE);
const after = new Float64Array(SAMPLE);
const turns = [before, here, after];
const points = new Float64Array(TAIL * 3);
/** Nothing in a leaning view is drawn at more than this many times the size it has in the middle. */
export const NEAREST = 3;

/**
 * The share of a line's flow to draw so that its streaks stay `apart` pixels from each other in its busiest hour, and do
 * not close up to a line that seems to stand still. It is the same at every hour, so that the night stays emptier than the day.
 */
export const shareApart = (apart, metresPerSecond, full, size) => (apart ? Math.min(1, (metresPerSecond * size) / (full * apart)) : 1);

/**
 * One picture of a fleet. `view` is { matrix, centre: [x, y], near, hills, pixels, boost, close } with the matrix from
 * metres around `centre` to the screen, `near` the box that is in view and `pixels` the size of a metre in the middle.
 * `draw.model(sort, x, y, z, scale, east, north, slope, tint, stride)` is called for what is close enough to have a
 * shape, unless it is left out, and `draw.flow(points, alpha, size, tint)` for the rest, whose points run from the tail to the head.
 * `apart` is how many pixels lie at least between two of a flow on one line, `share` thins the flow of all lines, and `lag` says how far each is behind its timetable, in seconds of it. Returns about how many of the flow would be in view without that.
 */
export function place(fleet, { time, rates, view, share, tail, apart = 0, lag }, draw) {
  const { matrix: m, centre, hills, pixels, near, close, boost } = view;
  const { tracks, kind, phase, rank, side, sort, tint, pace } = fleet;
  const cars = kind === 'cars';
  const metresPerSecond = cars ? 11 : 1.33;
  const [middleX, middleY] = centre;
  const [left, bottom, right, top] = near;
  const flat = pixels * NEAREST < close[0];
  let inView = 0;

  function flow(track, i, gone, way, alpha, size) {
    const gap = (way * tail) / Math.max(size, 0.02) / metresPerSecond / (TAIL - 1);
    let [last, now, next] = turns;
    along(track, gone - gap * TAIL, last);
    along(track, gone - gap * (TAIL - 1), now);
    for (let k = 0; k < TAIL; k += 1) {
      along(track, gone - gap * (TAIL - 2 - k), next);
      const east = next[X] - last[X];
      const north = next[Y] - last[Y];
      const off = leftOf(fleet, now, i, way) / (Math.sqrt(east * east + north * north) || 1);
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
    const off = leftOf(fleet, here, i, way);
    const scale = Math.min(boost.most, Math.max(1, boost.pixels / size)) * grown * (cars ? 1 : 0.92 + 0.15 * tint[i]);
    draw.model(
      sort[i], here[X] - north * off - middleX, here[Y] + east * off - middleY, hills ? here[Z] : 0, scale,
      east, north, hills ? (after[Z] - before[Z]) / length : 0, tint[i], (time * pace[i] - (lag?.[i] ?? 0)) * STRIDES_A_SECOND + i * 0.37,
    );
  }

  for (const track of tracks) {
    const { box, seconds, full, from, movers } = track;
    if (box[0] - MARGIN_M > right || box[2] + MARGIN_M < left || box[1] - MARGIN_M > top || box[3] + MARGIN_M < bottom) continue;
    const [a, b, c] = rates(track.road);
    const busiest = (track.first * a + track.second * b + track.third * c) / full;
    for (let i = from; i < from + movers; i += 1) {
      if (rank[i] >= busiest || (flat && tint[i] >= share)) continue;
      const way = cars || side[i] > 0 ? 1 : -1;
      const gone = (((phase[i] + way * (time * pace[i] - (lag?.[i] ?? 0))) % seconds) + seconds) % seconds;
      along(track, gone, here);
      const x = here[X] - middleX;
      const y = here[Y] - middleY;
      const z = hills ? here[Z] : 0;
      const size = onScreen(m, x, y, z) * pixels;
      if (size <= 0) continue;
      const rate = (here[FIRST] * a + here[SECOND] * b + here[THIRD] * c) / full;
      const ends = Math.min(1, gone / FADE_S, (seconds - gone) / FADE_S);
      const shown = Math.min(ends, (rate - rank[i]) / 0.02);
      if (shown <= 0.02) continue;
      const shaped = smooth(close[0], close[1], size);
      if (shaped < 1) {
        const kept = shareApart(apart, metresPerSecond, full, size);
        const seen = Math.min(ends, (rate * kept - rank[i]) / (0.02 * kept));
        if (seen > 0.02) {
          inView += 1;
          if (tint[i] < share) flow(track, i, gone, way, seen * (1 - shaped), size);
        }
      }
      if (shaped > 0 && draw.model) shape(track, i, gone, way, Math.min(smooth(0, 0.25, shown), shaped), size);
    }
  }
  return flat ? inView / Math.max(share, 0.01) : inView;
}
