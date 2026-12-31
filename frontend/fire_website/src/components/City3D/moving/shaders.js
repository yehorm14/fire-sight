const HEAD = `#version 300 es
precision highp float;
`;

/** A ribbon through six points, thin at the tail and round at the head. */
export const FLOW_VERTEX = `${HEAD}
layout(location = 0) in vec3 p0;
layout(location = 1) in vec3 p1;
layout(location = 2) in vec3 p2;
layout(location = 3) in vec3 p3;
layout(location = 4) in vec3 p4;
layout(location = 5) in vec3 p5;
layout(location = 6) in vec3 look; // alpha, width in pixels, tint
uniform mat4 matrix;
uniform vec2 screen;
uniform float lift;
uniform float bias;
uniform float rim;
out vec3 at; // share of the way to the head, across, pixels past the head
flat out vec3 seen;
vec4 clip(vec3 p) { return matrix * vec4(p.xy, p.z + lift, 1.0); }
vec2 pixel(vec4 c) { return c.xy / max(c.w, 1e-6) * screen * 0.5; }
void main() {
  vec3 points[6] = vec3[6](p0, p1, p2, p3, p4, p5);
  int k = gl_VertexID / 2;
  float across = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec4 c = clip(points[k]);
  vec2 here = pixel(c);
  vec2 back = pixel(clip(points[max(k - 1, 0)]));
  vec2 next = pixel(clip(points[min(k + 1, 5)]));
  vec2 way = next - back;
  float reach = length(way);
  way = reach > 0.01 ? way / reach : vec2(1.0, 0.0);
  float share = float(k) / 5.0;
  float half_width = look.y * 0.5 * mix(0.35, 1.0, share) + 0.75 + rim;
  float past = k == 5 ? half_width : 0.0;
  vec2 to = here + vec2(-way.y, way.x) * across * half_width + way * past;
  vec4 nearer = matrix * vec4(points[k].xy, points[k].z + lift + bias, 1.0);
  gl_Position = vec4(to / (screen * 0.5) * c.w, nearer.z / nearer.w * c.w, c.w);
  at = vec3(share, across * half_width, past);
  seen = vec3(look.x, look.y * 0.5, look.z);
}`;

export const FLOW_FRAGMENT = `${HEAD}
in vec3 at;
flat in vec3 seen;
uniform vec4 tail_colour;
uniform vec4 head_colour;
uniform vec3 rim_colour;
uniform float rim;
out vec4 colour;
void main() {
  float half_width = seen.y * mix(0.35, 1.0, at.x);
  float off = length(vec2(at.y, at.z));
  float edge = 1.0 - smoothstep(half_width + rim - 0.5, half_width + rim + 0.75, off);
  float core = 1.0 - smoothstep(half_width - 0.5, half_width + 0.5, off);
  vec4 paint = mix(tail_colour, head_colour, at.x * at.x);
  paint.rgb = mix(rim_colour, paint.rgb, rim > 0.0 ? core : 1.0);
  float alpha = paint.a * edge * seen.x * mix(0.0, 1.0, pow(at.x, 1.3));
  colour = vec4(paint.rgb * alpha, alpha);
}`;

const INSTANCE = `
layout(location = 4) in vec4 place; // x, y, z, size
layout(location = 5) in vec4 heading; // east, north, slope, tint
layout(location = 6) in float stride; // a walker's steps, or how far a car's brake lights are on
uniform mat4 matrix;
uniform float bias;
vec3 turned(vec3 p) {
  return vec3(heading.x * p.x - heading.y * p.y, heading.y * p.x + heading.x * p.y, p.z + heading.z * p.x);
}
vec4 seen_at(vec3 p) {
  vec3 to = place.xyz + turned(p) * place.w;
  vec4 c = matrix * vec4(to, 1.0);
  vec4 nearer = matrix * vec4(to.xy, to.z + bias, 1.0);
  return vec4(c.xy, nearer.z / nearer.w * c.w, c.w);
}`;

export const MODEL_VERTEX = `${HEAD}
layout(location = 0) in vec3 point;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec2 kind; // material, part
${INSTANCE}
uniform vec3 paints[10];
uniform vec3 trousers[4];
uniform vec3 skins[4];
uniform vec3 materials[8];
uniform vec3 sun;
uniform float night;
uniform bool walks;
out vec3 lit;
vec3 bent(vec3 p, float pivot, float angle) {
  float down = pivot - p.z;
  return vec3(p.x * cos(angle) + down * sin(angle), p.y, pivot - down * cos(angle) + p.x * sin(angle));
}
void main() {
  vec3 p = point;
  int part = int(kind.y + 0.5);
  float turn = stride * 6.28318;
  if (part > 0) {
    float to = part == 1 || part == 4 || part == 5 ? 1.0 : -1.0;
    if (part > 4) p = bent(p, 0.46, -1.05 * pow(max(0.0, to * cos(turn)), 1.5));
    p = part == 3 || part == 4 ? bent(p, 1.36, 0.42 * to * sin(turn)) : bent(p, 0.84, 0.5 * to * sin(turn));
  }
  if (walks) p.z -= 0.84 * (1.0 - cos(0.5 * sin(turn)));
  gl_Position = seen_at(p);
  int material = int(kind.x + 0.5);
  vec3 base = materials[material];
  if (material == 0) base = paints[int(heading.w * 9.999)];
  if (material == 6) base = skins[int(fract(heading.w * 7.3) * 3.999)];
  if (material == 7) base = trousers[int(fract(heading.w * 13.7) * 3.999)];
  vec3 n = normalize(turned(normal));
  float light = 0.62 + 0.42 * max(dot(n, sun), 0.0) + 0.1 * n.z;
  bool lamp = material == 3 || material == 4;
  lit = base * (lamp ? 1.0 : light * mix(1.0, 0.62, night));
  if (lamp) lit *= mix(0.85, 1.25, night);
  if (material == 4) lit = mix(lit, vec3(1.0, 0.2, 0.1), stride);
}`;

export const MODEL_FRAGMENT = `${HEAD}
in vec3 lit;
out vec4 colour;
void main() { colour = vec4(lit, 1.0); }`;

/** A soft patch on the ground: the shadow under a car, or the light in front of it. */
export const PATCH_VERTEX = `${HEAD}
${INSTANCE}
uniform vec3 patch_size; // length, width, how far ahead
out vec2 at;
void main() {
  at = vec2(gl_VertexID % 2 == 0 ? -1.0 : 1.0, gl_VertexID < 2 ? -1.0 : 1.0);
  gl_Position = seen_at(vec3(patch_size.z + at.x * patch_size.x * 0.5, at.y * patch_size.y * 0.5, 0.04));
}`;

export const PATCH_FRAGMENT = `${HEAD}
in vec2 at;
uniform vec4 patch_colour;
uniform float beam;
out vec4 colour;
void main() {
  float round_off = 1.0 - smoothstep(0.55, 1.0, length(pow(abs(at), vec2(1.6))));
  float ahead = 1.0 - (at.x * 0.5 + 0.5);
  float spread = 1.0 - smoothstep(0.15, 0.35 + 0.65 * (1.0 - ahead), abs(at.y));
  float alpha = patch_colour.a * mix(round_off, ahead * spread, beam);
  colour = vec4(patch_colour.rgb * alpha, alpha * (1.0 - beam));
}`;
