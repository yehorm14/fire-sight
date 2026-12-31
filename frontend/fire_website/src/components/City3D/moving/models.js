/** The shapes, made from a few numbers: x runs forward, y to the left, z up, all in metres. */
export const PAINT = 0;
export const GLASS = 1;
export const RUBBER = 2;
export const LAMP = 3;
export const TAIL_LAMP = 4;
export const TRIM = 5;
export const SKIN = 6;
export const TROUSERS = 7;
/** Which part swings as a walker walks. */
export const [STILL, LEFT_LEG, RIGHT_LEG, LEFT_ARM, RIGHT_ARM, LEFT_SHIN, RIGHT_SHIN] = [0, 1, 2, 3, 4, 5, 6];
/** Numbers in a corner: x, y, z, its normal, the material and the part. */
export const VERTEX = 8;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((value) => value / length);
};

function shape() {
  const out = [];
  const triangle = (a, b, c, material, part = STILL, normals = null) => {
    const flat = unit(cross(sub(b, a), sub(c, a)));
    [a, b, c].forEach((point, i) => out.push(...point, ...(normals?.[i] ?? flat), material, part));
  };
  const quad = (a, b, c, d, material, part, normals) => {
    triangle(a, b, c, material, part, normals && [normals[0], normals[1], normals[2]]);
    triangle(a, c, d, material, part, normals && [normals[0], normals[2], normals[3]]);
  };
  /**
   * A body from stations along its length, each { x, half, low, high, round }: a box with rounded upper edges.
   * `materialOf(station, face)` names what each face is made of: faces run from the right sill over the roof to the left.
   */
  const body = (stations, materialOf) => {
    const rings = stations.map(({ x, half, low, high, round, top = half }) => [
      [x, -half * 0.94, low], [x, -half, low + (high - low) * 0.35], [x, -top, high - round], [x, -top + round, high],
      [x, top - round, high], [x, top, high - round], [x, half, low + (high - low) * 0.35], [x, half * 0.94, low],
    ]);
    for (let i = 1; i < rings.length; i += 1) {
      for (let k = 1; k < 8; k += 1) quad(rings[i - 1][k - 1], rings[i][k - 1], rings[i][k], rings[i - 1][k], materialOf(i, k), STILL);
    }
    const cap = (ring, material, turn) => {
      for (let k = 1; k < 7; k += 1) {
        if (turn) triangle(ring[0], ring[k + 1], ring[k], material);
        else triangle(ring[0], ring[k], ring[k + 1], material);
      }
    };
    cap(rings[0], materialOf(0, 0), false);
    cap(rings.at(-1), materialOf(rings.length, 0), true);
  };
  const wheel = (x, y, radius, width) => {
    const outer = Math.sign(y);
    for (let i = 0; i < 10; i += 1) {
      const [p, q] = [i, i + 1].map((step) => {
        const angle = (step / 10) * 2 * Math.PI;
        return [x + Math.cos(angle) * radius, radius + Math.sin(angle) * radius];
      });
      const [inside, outside] = [y - (outer * width) / 2, y + (outer * width) / 2];
      quad([p[0], inside, p[1]], [q[0], inside, q[1]], [q[0], outside, q[1]], [p[0], outside, p[1]], RUBBER);
      triangle([x, outside, radius], outer > 0 ? [q[0], outside, q[1]] : [p[0], outside, p[1]], outer > 0 ? [p[0], outside, p[1]] : [q[0], outside, q[1]], RUBBER);
      const hub = 0.58;
      const rim = (point) => [x + (point[0] - x) * hub, outside + outer * 0.01, radius + (point[1] - radius) * hub];
      triangle([x, outside + outer * 0.01, radius], outer > 0 ? rim(q) : rim(p), outer > 0 ? rim(p) : rim(q), TRIM);
    }
  };
  /** A small upright plate facing forward (1) or back (-1). */
  const plate = (x, y, z, width, height, facing, material) => {
    const [a, b] = [y - width / 2, y + width / 2];
    const corners = [[x, a, z], [x, b, z], [x, b, z + height], [x, a, z + height]];
    quad(...(facing > 0 ? corners : corners.reverse()), material);
  };
  const box = ([x0, y0, z0], [x1, y1, z1], material, part = STILL) => {
    const p = (x, y, z) => [x, y, z];
    quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), material, part);
    quad(p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1), material, part);
    quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1), material, part);
    quad(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), material, part);
    quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), material, part);
  };
  const ball = ([x, y, z], radius, material, over = null) => {
    const [rows, columns] = [5, 8];
    const at = (row, column) => {
      const [tilt, turn] = [(row / rows) * Math.PI, (column / columns) * 2 * Math.PI];
      return [Math.sin(tilt) * Math.cos(turn), Math.sin(tilt) * Math.sin(turn), Math.cos(tilt)];
    };
    const place = (normal) => [x + normal[0] * radius, y + normal[1] * radius, z + normal[2] * radius * 1.15];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const normals = [at(row, column), at(row + 1, column), at(row + 1, column + 1), at(row, column + 1)];
        quad(...normals.map(place), over !== null && (row < 2 || (row === 2 && normals[0][0] < 0.2)) ? over : material, STILL, normals);
      }
    }
  };
  return { out, body, wheel, plate, box, ball };
}

const wheels = (model, places, y, radius, width = 0.24) => {
  for (const x of places) for (const side of [-1, 1]) model.wheel(x, side * y, radius, width);
};

/** A car: a lower body from nose to tail, and over it a cabin of glass under a painted roof. */
function car({ length, half, nose, bonnet, waist, roof, cabin, wheel, glassy = true }) {
  const model = shape();
  const [front, back] = [length / 2, -length / 2];
  const low = wheel * 0.62;
  model.body([
    { x: back, half: half * 0.86, low: low + 0.12, high: waist - 0.12, round: 0.1 },
    { x: back + 0.18, half: half * 0.97, low, high: waist, round: 0.1 },
    { x: cabin[0], half, low, high: waist + 0.02, round: 0.08 },
    { x: cabin[3], half, low, high: bonnet + 0.04, round: 0.12 },
    { x: front - 0.35, half: half * 0.95, low, high: nose + 0.06, round: 0.14 },
    { x: front, half: half * 0.8, low: low + 0.1, high: nose - 0.16, round: 0.12 },
  ], () => PAINT);
  const top = half * 0.74;
  const pillar = (i, k) => (k >= 3 && k <= 5 && i === 2 ? PAINT : GLASS);
  model.body([
    { x: cabin[0] + 0.02, half: half * 0.92, low: waist - 0.1, high: waist + 0.02, round: 0.02, top: half * 0.88 },
    { x: cabin[1], half: half * 0.92, low: waist - 0.1, high: roof - 0.03, round: 0.12, top },
    { x: cabin[2], half: half * 0.92, low: waist - 0.1, high: roof, round: 0.12, top },
    { x: cabin[3] + 0.05, half: half * 0.92, low: bonnet - 0.1, high: bonnet + 0.05, round: 0.02, top: half * 0.88 },
  ], glassy ? pillar : () => PAINT);
  wheels(model, [back + length * 0.185, front - length * 0.185], half - 0.1, wheel);
  for (const side of [-1, 1]) {
    model.plate(front - 0.1, side * half * 0.62, nose - 0.3, 0.34, 0.15, 1, LAMP);
    model.plate(back - 0.01, side * half * 0.62, waist - 0.32, 0.3, 0.16, -1, TAIL_LAMP);
    model.box([cabin[3] - 0.32, side * half - (side < 0 ? 0.16 : 0), waist + 0.02], [cabin[3] - 0.16, side * half + (side < 0 ? 0 : 0.16), waist + 0.15], TRIM);
  }
  model.box([front - 0.12, -0.32, nose - 0.46], [front + 0.01, 0.32, nose - 0.3], TRIM);
  return model.out;
}

function van() {
  const model = shape();
  model.body([
    { x: -2.7, half: 0.94, low: 0.36, high: 2.2, round: 0.12, top: 0.88 },
    { x: 1.05, half: 0.98, low: 0.32, high: 2.28, round: 0.14, top: 0.9 },
    { x: 1.25, half: 0.98, low: 0.32, high: 2.2, round: 0.14, top: 0.86 },
    { x: 2.1, half: 0.97, low: 0.32, high: 1.32, round: 0.12, top: 0.88 },
    { x: 2.72, half: 0.86, low: 0.36, high: 1.02, round: 0.14 },
  ], (i, k) => (i === 3 && k >= 3 && k <= 5 ? GLASS : PAINT));
  for (const side of [-1, 1]) {
    model.box([0.55, side * 0.955 - 0.03, 1.3], [1.5, side * 0.955 + 0.03, 1.85], GLASS);
    model.plate(2.63, side * 0.6, 0.78, 0.32, 0.2, 1, LAMP);
    model.plate(-2.71, side * 0.8, 0.9, 0.14, 0.4, -1, TAIL_LAMP);
  }
  wheels(model, [-1.7, 1.75], 0.88, 0.35);
  return model.out;
}

function lorry() {
  const model = shape();
  model.body([
    { x: -4.2, half: 1.24, low: 1.0, high: 3.6, round: 0.05 },
    { x: 2.05, half: 1.24, low: 1.0, high: 3.6, round: 0.05 },
  ], () => TROUSERS);
  model.box([-4.1, -0.5, 0.6], [2.3, 0.5, 1.0], TRIM);
  model.body([
    { x: 2.3, half: 1.2, low: 0.5, high: 2.95, round: 0.14, top: 1.12 },
    { x: 3.7, half: 1.2, low: 0.45, high: 2.85, round: 0.16, top: 1.1 },
    { x: 3.95, half: 1.18, low: 0.45, high: 1.75, round: 0.08, top: 1.14 },
    { x: 4.05, half: 1.12, low: 0.5, high: 1.5, round: 0.1 },
  ], (i, k) => (i === 2 && k >= 3 && k <= 5 ? GLASS : PAINT));
  for (const side of [-1, 1]) {
    model.box([2.8, side * 1.17 - 0.03, 1.65], [3.6, side * 1.17 + 0.03, 2.4], GLASS);
    model.plate(4.06, side * 0.82, 0.7, 0.34, 0.2, 1, LAMP);
    model.plate(-4.21, side * 1.0, 0.8, 0.3, 0.18, -1, TAIL_LAMP);
  }
  wheels(model, [-3.0, -1.95, 3.1], 1.05, 0.5, 0.32);
  return model.out;
}

/** A double-decker, as most of Glasgow's are. */
function bus() {
  const model = shape();
  model.body([
    { x: -5.4, half: 1.22, low: 0.45, high: 4.2, round: 0.2 },
    { x: -5.2, half: 1.26, low: 0.35, high: 4.3, round: 0.22 },
    { x: 5.0, half: 1.26, low: 0.35, high: 4.3, round: 0.24 },
    { x: 5.4, half: 1.2, low: 0.4, high: 4.1, round: 0.26 },
  ], () => PAINT);
  for (const side of [-1, 1]) {
    for (const [from, to] of [[1.35, 2.15], [2.85, 3.65]]) model.box([-4.8, side * 1.26 - 0.03, from], [4.9, side * 1.26 + 0.03, to], GLASS);
    model.plate(5.43, side * 0.92, 0.75, 0.34, 0.22, 1, LAMP);
    model.plate(-5.43, side * 1.0, 0.9, 0.22, 0.4, -1, TAIL_LAMP);
  }
  model.plate(5.44, 0, 1.25, 2.1, 1.05, 1, GLASS);
  model.plate(5.44, 0, 2.85, 2.1, 0.8, 1, GLASS);
  model.plate(-5.44, 0, 2.85, 1.7, 0.8, -1, GLASS);
  wheels(model, [-3.2, 3.3], 1.14, 0.5, 0.3);
  return model.out;
}

/** A British pumping appliance: a crew cab, lockers behind it, a stripe along each side, a ladder and blue lamps on top. */
function engine() {
  const model = shape();
  model.body([
    { x: -4.0, half: 1.2, low: 0.55, high: 3.0, round: 0.06 },
    { x: 1.35, half: 1.23, low: 0.5, high: 3.0, round: 0.06 },
  ], () => PAINT);
  model.body([
    { x: 1.4, half: 1.22, low: 0.45, high: 2.95, round: 0.14, top: 1.16 },
    { x: 3.75, half: 1.22, low: 0.42, high: 2.9, round: 0.16, top: 1.14 },
    { x: 3.95, half: 1.2, low: 0.42, high: 1.6, round: 0.08, top: 1.16 },
    { x: 4.05, half: 1.14, low: 0.48, high: 1.45, round: 0.1 },
  ], (i, k) => (i === 2 && k >= 3 && k <= 5 ? GLASS : PAINT));
  for (const side of [-1, 1]) {
    model.box([-3.9, side * 1.25 - 0.02, 1.05], [3.7, side * 1.25 + 0.02, 1.4], TROUSERS);
    for (const [from, to] of [[1.6, 2.45], [2.65, 3.6]]) model.box([from, side * 1.2 - 0.04, 1.65], [to, side * 1.2 + 0.04, 2.45], GLASS);
    for (const from of [-3.8, -2.1, -0.4]) model.box([from, side * 1.23 - 0.03, 1.55], [from + 1.5, side * 1.23 + 0.03, 2.75], TRIM);
    model.plate(4.06, side * 0.84, 0.72, 0.36, 0.22, 1, LAMP);
    model.plate(-4.01, side * 1.0, 0.8, 0.26, 0.3, -1, TAIL_LAMP);
    model.box([-3.7, side * 0.42 - 0.05, 3.02], [2.2, side * 0.42 + 0.05, 3.2], TRIM);
    model.box([2.75, side * 0.75 - 0.32, 2.95], [3.15, side * 0.75 + 0.32, 3.2], SKIN);
    model.box([-3.95, side * 1.0 - 0.14, 3.0], [-3.65, side * 1.0 + 0.14, 3.22], SKIN);
  }
  for (let x = -3.4; x < 2.1; x += 0.6) model.box([x, -0.4, 3.08], [x + 0.08, 0.4, 3.16], TRIM);
  model.plate(-4.02, 0, 0.95, 1.9, 0.5, -1, TROUSERS);
  wheels(model, [-2.5, 2.7], 1.08, 0.5, 0.32);
  return model.out;
}

function person(hair) {
  const model = shape();
  model.body([
    { x: -0.12, half: 0.19, low: 0.82, high: 1.44, round: 0.08, top: 0.2 },
    { x: 0.12, half: 0.19, low: 0.82, high: 1.44, round: 0.08, top: 0.2 },
  ], () => PAINT);
  for (const [side, leg, shin, arm] of [[1, LEFT_LEG, LEFT_SHIN, LEFT_ARM], [-1, RIGHT_LEG, RIGHT_SHIN, RIGHT_ARM]]) {
    const y = side * 0.1;
    model.box([-0.085, y - 0.08, 0.44], [0.085, y + 0.08, 0.86], TROUSERS, leg);
    model.box([-0.07, y - 0.07, 0.06], [0.07, y + 0.07, 0.48], TROUSERS, shin);
    model.box([-0.09, y - 0.08, 0], [0.17, y + 0.08, 0.08], RUBBER, shin);
    const out = side * 0.26;
    model.box([-0.055, out - 0.05, 0.82], [0.055, out + 0.05, 1.4], PAINT, arm);
    model.box([-0.05, out - 0.045, 0.72], [0.05, out + 0.045, 0.82], SKIN, arm);
  }
  model.ball([0.02, 0, 1.6], 0.125, SKIN, hair);
  return model.out;
}

/** In the order of a fleet's `sort`. */
export const CAR_MODELS = [
  car({ length: 4.1, half: 0.88, nose: 0.86, bonnet: 0.96, waist: 0.96, roof: 1.47, cabin: [-1.95, -1.45, 0.25, 1.05], wheel: 0.32 }),
  car({ length: 4.65, half: 0.9, nose: 0.8, bonnet: 0.92, waist: 0.95, roof: 1.43, cabin: [-1.75, -0.95, 0.35, 1.2], wheel: 0.33 }),
  car({ length: 4.5, half: 0.94, nose: 1.0, bonnet: 1.1, waist: 1.12, roof: 1.68, cabin: [-2.12, -1.75, 0.4, 1.15], wheel: 0.37 }),
  van(), lorry(), bus(),
].map((model) => Float32Array.from(model));
export const PEOPLE_MODELS = [person(RUBBER), person(TRIM)].map((model) => Float32Array.from(model));
/** SKIN is their lamps and TROUSERS their stripe: see painter.js. */
export const ENGINE_MODELS = [Float32Array.from(engine())];
export const ENGINE_SHADOWS = [[8.6, 2.9]];
/** Length and width of the shadow under each, in metres. */
export const CAR_SHADOWS = [[4.5, 2.1], [5.1, 2.2], [5, 2.3], [5.9, 2.4], [8.8, 2.9], [11.4, 3]];
export const PEOPLE_SHADOWS = [[0.7, 0.7], [0.7, 0.7]];
