import { expect, it } from 'vitest';
import { wardShapes } from './wardShapes';

// Two squares, the second north of the first.
const paths = { south: 'M0,100L100,100L100,200L0,200Z', north: 'M0,0L100,0L100,100L0,100Z' };

it('lays the wards back and draws the northern one first, so that a ward covers what is behind it', () => {
  const [first, second] = wardShapes(paths);
  expect([first.id, second.id]).toEqual(['north', 'south']);
  expect(second.top).toBe('M0,84.0L100,84.0L100,168.0L0,168.0Z');
  expect(second).toMatchObject({ west: 0, east: 100, north: 84, south: 168 });
});

it('sweeps one face for each side, all the same way round', () => {
  const faces = wardShapes(paths)[1].wall(10).match(/M[^Z]+Z/g);
  expect(faces).toHaveLength(4);
  const area = (face) => {
    const points = face.slice(1, -1).split('L').map((point) => point.split(',').map(Number));
    return points.reduce((sum, [x, y], at) => {
      const [nextX, nextY] = points[(at + 1) % points.length];
      return sum + x * nextY - nextX * y;
    }, 0);
  };
  expect(faces.map(area).filter((value) => value > 0)).toHaveLength(0);
  expect(faces).toContain('M0,168.0L100,168.0L100,158.0L0,158.0Z');
});
