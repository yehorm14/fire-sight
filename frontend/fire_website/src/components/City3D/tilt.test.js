import { describe, expect, it } from 'vitest';
import { MAX_TILT, TILT, tiltAfterZoom, tiltAt, tiltFollower } from './tilt';

const zooms = Array.from({ length: 101 }, (_, step) => 9 + step / 10);
const through = (tilt, path) => path.slice(1).reduce((now, zoom, at) => tiltAfterZoom(now, path[at], zoom), tilt);

describe('the tilt of the map', () => {
  it('is flat from high up, full near the ground, and never less when closer', () => {
    expect(tiltAt(9)).toBe(0);
    expect(tiltAt(12)).toBe(0);
    expect(tiltAt(14.5)).toBe(TILT);
    expect(tiltAt(19)).toBe(TILT);
    zooms.slice(1).forEach((zoom, at) => expect(tiltAt(zoom)).toBeGreaterThanOrEqual(tiltAt(zooms[at])));
  });

  it('follows the zoom in and out again', () => {
    expect(through(0, zooms)).toBeCloseTo(TILT);
    expect(through(TILT, zooms.toReversed())).toBeCloseTo(0);
  });

  it.each([0, 20, 60, 70])('comes back to flat from a tilt of %d chosen by hand, without a jump', (tilt) => {
    const path = zooms.toReversed();
    let now = tilt;
    path.slice(1).forEach((zoom, at) => {
      const next = tiltAfterZoom(now, path[at], zoom);
      expect(Math.abs(next - now)).toBeLessThan(5);
      expect(next).toBeGreaterThanOrEqual(0);
      expect(next).toBeLessThanOrEqual(MAX_TILT);
      now = next;
    });
    expect(now).toBeCloseTo(0);
  });

  it('leaves a map alone that was laid flat near the ground', () => {
    expect(tiltAfterZoom(0, 16, 14)).toBe(0);
  });
});

describe('following a movement', () => {
  it('adds what the reader tilts to what the zoom does', () => {
    const follower = tiltFollower();
    follower.rest({ zoom: 12, pitch: 0 });
    // MapLibre's proposals never hold the tilt that was added.
    expect(follower.move({ zoom: 14.5, pitch: 0 }).pitch).toBeCloseTo(TILT);
    expect(follower.move({ zoom: 14.5, pitch: 5 }).pitch).toBeCloseTo(TILT + 5);
    expect(follower.move({ zoom: 14.5, pitch: 40 }).pitch).toBe(MAX_TILT);
    expect(follower.move({ zoom: 14.5, pitch: 30 }).pitch).toBeCloseTo(MAX_TILT - 10);
  });

  it('leaves a flight its own tilt', () => {
    const follower = tiltFollower();
    follower.rest({ zoom: 12, pitch: 0 });
    follower.pause();
    expect(follower.move({ zoom: 15, pitch: 33 })).toEqual({});
  });
});
