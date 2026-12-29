import { flatAround } from '../shape';
import { partOf } from './roads';

/** How a fire engine drives a way: it pulls away, brakes for bends and junctions, and is there when the model says. */
const STEP_M = 6;
/** Metres a second gained and lost in each second, for a lorry of 14 tonnes that is in a hurry. */
const [PULL, BRAKE] = [1.3, 1.9];
/** The way is looked at this far before and after a point to see how it bends. */
const BEND_M = 12;
/** [degrees of the turn, km/h through it] */
const BENDS = [[12, 110], [25, 60], [45, 36], [75, 24], [100, 18], [180, 8]];
const SLOWEST = 1.5;
const FASTEST_KMH = 105;
/** How much faster or slower than the speed learned for a road an engine may go between its bends. */
const [LEAST, USUAL, MOST] = [0.55, 1.1, 2.5];
/** km/h over a junction with traffic: this or more, as the time allows. */
const [CREEP, FREE] = [9, 60];
const TRIES = 20;

const speedThrough = (degrees) => {
  if (degrees <= BENDS[0][0]) return Infinity;
  const i = BENDS.findIndex(([turn]) => degrees <= turn);
  const [[a, fast], [b, slow]] = [BENDS[i - 1], BENDS[i]];
  return (fast + ((slow - fast) * (degrees - a)) / (b - a)) / 3.6;
};

/** The parts of a way as one line of evenly spaced points: { points, roads, crossings, line, from }. */
function evenly(parts) {
  const lines = parts.map(({ road, from, until, slow }) => ({ road, slow, line: partOf(road, from, until) })).filter(({ line }) => line.length > 1);
  const { to, from } = flatAround(lines[0].line[0]);
  const corners = lines.flatMap(({ road, line, slow }, i) => line.slice(i ? 1 : 0)
    .map((at, k, all) => ({ road, at: to(at), slow: slow && k === all.length - 1 })));
  const crossings = [];
  const points = [corners[0].at];
  const roads = [corners[0].road];
  let left = STEP_M;
  for (let i = 1; i < corners.length; i += 1) {
    let [x, y] = corners[i - 1].at;
    const [bx, by] = corners[i].at;
    let length = Math.hypot(bx - x, by - y);
    while (length >= left) {
      const share = left / length;
      [x, y] = [x + (bx - x) * share, y + (by - y) * share];
      length -= left;
      left = STEP_M;
      points.push([x, y]);
      roads.push(corners[i].road);
    }
    left -= length;
    if (corners[i].slow) crossings.push(points.length - 1);
  }
  points.push(corners.at(-1).at);
  roads.push(corners.at(-1).road);
  return { points, roads, crossings, from, line: lines.flatMap(({ line }, i) => line.slice(i ? 1 : 0)) };
}

function bends(points) {
  const reach = Math.round(BEND_M / STEP_M);
  return points.map((point, i) => {
    const [before, after] = [points[i - reach], points[i + reach]];
    if (!before || !after) return Infinity;
    const turn = Math.atan2(after[1] - point[1], after[0] - point[0]) - Math.atan2(point[1] - before[1], point[0] - before[0]);
    return speedThrough(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * (180 / Math.PI));
  });
}

/** The seconds at which each point is passed, with straights at `times` their usual speed and junctions at `crossing` km/h. */
function passing({ points, crossings }, usual, bend, times, crossing) {
  const speed = usual.map((metres, i) => Math.max(SLOWEST, Math.min(metres * times, bend[i], FASTEST_KMH / 3.6)));
  for (const i of crossings) speed[i] = Math.min(speed[i], crossing / 3.6);
  speed[0] = SLOWEST;
  speed[speed.length - 1] = SLOWEST;
  const gaps = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  for (let i = 1; i < speed.length; i += 1) speed[i] = Math.min(speed[i], Math.sqrt(speed[i - 1] ** 2 + 2 * PULL * gaps[i - 1]));
  for (let i = speed.length - 2; i >= 0; i -= 1) speed[i] = Math.min(speed[i], Math.sqrt(speed[i + 1] ** 2 + 2 * BRAKE * gaps[i]));
  const at = [0];
  for (let i = 1; i < speed.length; i += 1) at.push(at[i - 1] + (2 * gaps[i - 1]) / (speed[i] + speed[i - 1]));
  return { at, speed, gaps };
}

/** The number between two for which `tooSlow` is only just false, where it is true of the low one. */
function between(low, high, tooSlow) {
  let [slow, fast] = [low, high];
  for (let i = 0; i < TRIES; i += 1) {
    const middle = (slow + fast) / 2;
    if (tooSlow(middle)) slow = middle;
    else fast = middle;
  }
  return fast;
}

/**
 * A drive along the parts of a way that takes `wanted` seconds, or less where no engine would dawdle so. Time is lost at
 * junctions first. Returns { line, metres, seconds, at(t) }, where at gives { place, heading: [east, north], kmh, left, road }
 * for t seconds after setting off.
 */
export function driveAlong(parts, speeds, wanted) {
  const way = evenly(parts);
  const { points, roads, from, line } = way;
  const usual = roads.map(({ kind }) => speeds[kind] / 3.6);
  const bend = bends(points);
  const drives = (times, crossing) => passing(way, usual, bend, times, crossing);
  const late = (times, crossing) => drives(times, crossing).at.at(-1) > wanted;
  let [times, crossing] = [USUAL, FREE];
  if (late(USUAL, FREE)) times = between(USUAL, MOST, (value) => late(value, FREE));
  else if (late(USUAL, CREEP)) crossing = between(CREEP, FREE, (value) => late(USUAL, value));
  else [times, crossing] = [late(LEAST, CREEP) ? between(LEAST, USUAL, (value) => late(value, CREEP)) : LEAST, CREEP];
  const drive = drives(times, crossing);
  const seconds = Math.min(wanted, drive.at.at(-1));
  const stretch = seconds / drive.at.at(-1);
  const gone = [0];
  for (const gap of drive.gaps) gone.push(gone.at(-1) + gap);
  const metres = gone.at(-1);
  return {
    line, metres, seconds,
    at(t) {
      const time = Math.min(drive.at.at(-1), Math.max(0, t / stretch));
      let [first, last] = [0, points.length - 2];
      while (first < last) {
        const middle = (first + last + 1) >> 1;
        if (drive.at[middle] <= time) first = middle;
        else last = middle - 1;
      }
      const [a, b] = [points[first], points[first + 1]];
      const whole = drive.at[first + 1] - drive.at[first] || 1;
      const passed = time - drive.at[first];
      const kmh = drive.speed[first] + (drive.speed[first + 1] - drive.speed[first]) * (passed / whole);
      const length = drive.gaps[first] || 1;
      const share = Math.min(1, ((drive.speed[first] + kmh) / 2) * passed / length);
      const behind = points[Math.max(0, first - 1)];
      const ahead = points[Math.min(points.length - 1, first + 2)];
      const [east, north] = [ahead[0] - behind[0], ahead[1] - behind[1]];
      const reach = Math.hypot(east, north) || 1;
      const still = t <= 0 || t >= seconds;
      return {
        place: from([a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share]),
        heading: [east / reach, north / reach], kmh: still ? 0 : (kmh * 3.6) / stretch, left: metres - gone[first] - share * length, road: roads[first],
      };
    },
  };
}
