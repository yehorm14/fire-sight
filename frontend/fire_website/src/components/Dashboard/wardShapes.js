// Looked at from the south and from above: the model lies back, and heights go straight up the page.
const LIE = .84;

const line = (points) => points.map(([x, y]) => `${x},${y.toFixed(1)}`).join('L');

/**
 * The wards of overviewWardPaths.json (one ring each) laid back, the northernmost first, so that a tall
 * ward covers what lies behind it. `wall(height)` is what its sides sweep: one four-sided face for each side, all
 * drawn the same way round, so that faces which overlap do not cancel out.
 */
export function wardShapes(paths) {
  return Object.entries(paths).map(([id, path]) => {
    const ring = path.slice(1, -1).split('L').map((point) => {
      const [x, y] = point.split(',').map(Number);
      return [x, y * LIE];
    });
    const xs = ring.map(([x]) => x);
    const ys = ring.map(([, y]) => y);
    return {
      id,
      top: `M${line(ring)}Z`,
      wall: (height) => ring.map((from, at) => {
        const to = ring[(at + 1) % ring.length];
        const [left, right] = from[0] < to[0] ? [from, to] : [to, from];
        return `M${line([left, right, [right[0], right[1] - height], [left[0], left[1] - height]])}Z`;
      }).join(''),
      west: Math.min(...xs),
      east: Math.max(...xs),
      north: Math.min(...ys),
      south: Math.max(...ys),
      depth: ys.reduce((sum, y) => sum + y, 0) / ys.length,
    };
  }).sort((a, b) => a.depth - b.depth);
}
