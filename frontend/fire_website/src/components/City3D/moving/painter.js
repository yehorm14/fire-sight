import { CAR_MODELS, CAR_SHADOWS, ENGINE_MODELS, ENGINE_SHADOWS, PEOPLE_MODELS, PEOPLE_SHADOWS, VERTEX } from './models';
import { TAIL } from './place';
import { FLOW_FRAGMENT, FLOW_VERTEX, MODEL_FRAGMENT, MODEL_VERTEX, PATCH_FRAGMENT, PATCH_VERTEX } from './shaders';

const RIBBON = TAIL * 3 + 3;
const INSTANCE = 9;
const FLOAT = 4;
const RIM_PX = { day: 1.5, night: 1.1 };
const LIFT_M = { cars: 1.2, people: 1, engines: 1.2 };
const MODELS = { cars: [CAR_MODELS, CAR_SHADOWS], people: [PEOPLE_MODELS, PEOPLE_SHADOWS], engines: [ENGINE_MODELS, ENGINE_SHADOWS] };
/** Things on the ground count as this much higher when compared with it, since the ground is drawn more coarsely. */
const BIAS_M = 3;

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
const flat = (...colours) => colours.flatMap(rgb);
/** No red but for the fire engines, which are red: on this map red means fires. */
const PAINTS = {
  cars: flat('#f1f1f0', '#24262a', '#8b9097', '#c4c8cc', '#33517a', '#e9e7e2', '#4b4f56', '#17181b', '#5f7f9c', '#a9adb2'),
  people: flat('#2f4858', '#c9a227', '#6b7a8f', '#e4ddd3', '#33658a', '#3c3f45', '#5b8e7d', '#8c6a5d', '#d6d9dd', '#4a4e69'),
  engines: flat(...Array(10).fill('#c8102e')),
};
/** In the order of the materials in models.js; the first, the paint, is chosen for each. */
const MATERIALS = flat('#ffffff', '#1c2830', '#1a1a1c', '#fff3d1', '#8f3b2e', '#8d9196', '#ffffff', '#ffffff');
const SKINS = flat('#f0cdb0', '#d9a883', '#a06f4d', '#5f4030');
const TROUSERS = flat('#2b3444', '#3f4147', '#77705f', '#1f2023');
const BOX_BODY = flat('#eceae4', '#d9dcde', '#eceae4', '#5b7d95');
/** Of an engine: its stripe, and its lamps, which are lit in every second of the four tints. */
const STRIPE = flat(...Array(4).fill('#e8f000'));
const LAMPS = flat('#4fa3ff', '#1a2c55', '#4fa3ff', '#1a2c55');
const SECOND_PAINTS = { cars: BOX_BODY, people: TROUSERS, engines: STRIPE };
const SUN = [-0.42, -0.55, 0.72];
/** Neither is a colour of any layer below. The rim, white by day and dark at night, keeps them apart from every ground. */
const RIM = { day: '#ffffff', night: '#17101f' };
/** A pale patch under each, so that dark clothes and dark cars show on a dark ground: how far it reaches, and how pale it is. */
const GLOW = { cars: [1.5, 0.7], people: [2.6, 0.85], engines: [1.5, 0.7] };
const FLOWS = {
  cars: { day: ['#8a3dff', '#6a00f4'], night: ['#a95cff', '#d3a6ff'], pixels: [5.2, 7.6] },
  people: { day: ['#2b3350', '#0d1328'], night: ['#fff3d1', '#ffffff'], pixels: [3.8, 5.8] },
};

function link(gl, vertex, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(program) || gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader)).join('\n'));
  }
  const uniforms = new Map();
  return {
    use: () => gl.useProgram(program),
    at: (name) => {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
      return uniforms.get(name);
    },
    remove: () => gl.deleteProgram(program),
  };
}

/** Numbers for the graphics card that grow as needed. */
function growing(width) {
  let values = new Float32Array(width * 256);
  let used = 0;
  return {
    clear: () => { used = 0; },
    room() {
      if (used + width > values.length) {
        const wider = new Float32Array(values.length * 2);
        wider.set(values);
        values = wider;
      }
      used += width;
      return used - width;
    },
    get values() { return values; },
    get count() { return used / width; },
    get filled() { return values.subarray(0, used); },
  };
}

/** Draws what place.js gives it, for one fleet. */
export function createPainter(gl, kind) {
  const people = kind === 'people';
  const [models, shadows] = MODELS[kind];
  const programs = {
    flow: link(gl, FLOW_VERTEX, FLOW_FRAGMENT), model: link(gl, MODEL_VERTEX, MODEL_FRAGMENT), patch: link(gl, PATCH_VERTEX, PATCH_FRAGMENT),
  };
  const buffers = [];
  const buffer = () => {
    const made = gl.createBuffer();
    buffers.push(made);
    return made;
  };
  const vertexArrays = [];
  const vertexArray = (fill) => {
    const made = gl.createVertexArray();
    vertexArrays.push(made);
    gl.bindVertexArray(made);
    fill();
    gl.bindVertexArray(null);
    return made;
  };
  const attributes = (from, sizes, width, each) => {
    let start = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(from + i);
      gl.vertexAttribPointer(from + i, size, gl.FLOAT, false, width * FLOAT, start * FLOAT);
      gl.vertexAttribDivisor(from + i, each);
      start += size;
    });
  };

  const ribbons = growing(RIBBON);
  const ribbonBuffer = buffer();
  const ribbonArray = vertexArray(() => {
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuffer);
    attributes(0, Array(TAIL + 1).fill(3), RIBBON, 1);
  });
  const sorts = models.map((model, i) => {
    const [points, instances] = [buffer(), buffer()];
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, model, gl.STATIC_DRAW);
    return {
      corners: model.length / VERTEX,
      list: growing(INSTANCE),
      instances,
      shadow: shadows[i],
      array: vertexArray(() => {
        gl.bindBuffer(gl.ARRAY_BUFFER, points);
        attributes(0, [3, 3, 2], VERTEX, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        attributes(4, [4, 4, 1], INSTANCE, 1);
      }),
    };
  });

  const { pixels: [thin, thick] } = FLOWS[kind] ?? FLOWS.cars;
  const draw = {
    flow(points, alpha, size, tint) {
      const at = ribbons.room();
      ribbons.values.set(points, at);
      ribbons.values[at + RIBBON - 3] = alpha;
      ribbons.values[at + RIBBON - 2] = Math.min(thick, thin + size * (people ? 1.1 : 2.4));
      ribbons.values[at + RIBBON - 1] = tint;
    },
    model(sort, ...values) {
      const { list } = sorts[sort];
      const at = list.room();
      for (let i = 0; i < INSTANCE; i += 1) list.values[at + i] = values[i];
    },
  };

  /** `matrix` is for metres around the middle of the map; `screen` its size in CSS pixels. */
  function paint({ matrix, screen, nightMode, amount }) {
    const night = nightMode ? 1 : 0;
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);
    const full = sorts.filter(({ list }) => list.count);
    for (const { instances, list } of full) {
      gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      gl.bufferData(gl.ARRAY_BUFFER, list.filled, gl.DYNAMIC_DRAW);
    }
    const patches = (colour, beam, sizeOf) => {
      const { patch } = programs;
      patch.use();
      gl.uniformMatrix4fv(patch.at('matrix'), false, matrix);
      gl.uniform1f(patch.at('bias'), BIAS_M * 0.9);
      gl.uniform1f(patch.at('beam'), beam);
      gl.uniform4f(patch.at('patch_colour'), ...colour);
      for (const { array, list, shadow } of full) {
        gl.bindVertexArray(array);
        gl.uniform3f(patch.at('patch_size'), ...sizeOf(shadow));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.count);
      }
    };
    gl.depthMask(false);
    if (full.length) {
      const [reach, pale] = GLOW[kind];
      if (!nightMode || people) patches([1, 1, 1, nightMode ? pale / 2 : pale], 0, ([length, width]) => [length * reach, width * reach, 0]);
      patches([0.05, 0.04, 0.08, nightMode ? 0.55 : 0.4], 0, ([length, width]) => [length * 1.12, width * 1.25, 0]);
      if (nightMode && !people) patches([1, 0.88, 0.62, 0.5], 1, ([length]) => [11, 6, length / 2 + 5.2]);
      const { model } = programs;
      model.use();
      gl.uniformMatrix4fv(model.at('matrix'), false, matrix);
      gl.uniform1f(model.at('bias'), BIAS_M);
      gl.uniform1f(model.at('night'), night);
      gl.uniform1i(model.at('walks'), people ? 1 : 0);
      gl.uniform3fv(model.at('paints'), PAINTS[kind]);
      gl.uniform3fv(model.at('trousers'), SECOND_PAINTS[kind]);
      gl.uniform3fv(model.at('skins'), kind === 'engines' ? LAMPS : SKINS);
      gl.uniform3fv(model.at('materials'), MATERIALS);
      gl.uniform3f(model.at('sun'), ...SUN);
      gl.depthMask(true);
      for (const { array, list, corners } of full) {
        gl.bindVertexArray(array);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, list.count);
      }
      gl.depthMask(false);
    }
    if (ribbons.count) {
      const { flow } = programs;
      gl.bindBuffer(gl.ARRAY_BUFFER, ribbonBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, ribbons.filled, gl.DYNAMIC_DRAW);
      flow.use();
      gl.uniformMatrix4fv(flow.at('matrix'), false, matrix);
      gl.uniform2f(flow.at('screen'), ...screen);
      gl.uniform1f(flow.at('lift'), LIFT_M[kind]);
      gl.uniform1f(flow.at('bias'), BIAS_M);
      const { day, night: dark } = FLOWS[kind];
      const [tail, head] = nightMode ? dark : day;
      gl.uniform4f(flow.at('tail_colour'), ...rgb(tail), amount);
      gl.uniform4f(flow.at('head_colour'), ...rgb(head), amount);
      const mode = nightMode ? 'night' : 'day';
      gl.uniform1f(flow.at('rim'), RIM_PX[mode]);
      gl.uniform3f(flow.at('rim_colour'), ...rgb(RIM[mode]));
      gl.bindVertexArray(ribbonArray);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, TAIL * 2, ribbons.count);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  return {
    draw,
    paint,
    clear() {
      ribbons.clear();
      for (const { list } of sorts) list.clear();
    },
    counts: () => ({ flow: ribbons.count, shapes: sorts.reduce((sum, { list }) => sum + list.count, 0) }),
    remove() {
      for (const made of vertexArrays) gl.deleteVertexArray(made);
      for (const made of buffers) gl.deleteBuffer(made);
      for (const program of Object.values(programs)) program.remove();
    },
  };
}
