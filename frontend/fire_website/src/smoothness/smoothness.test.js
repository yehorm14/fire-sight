import { afterEach, expect, it, vi } from 'vitest';
import { readReport } from '../../api/smoothness.js';
import { createSmoothness, errorText, reportSmoothness, watchFrames } from './smoothness';

const WHO = { screen: 'large', browser: 'chrome' };
afterEach(() => vi.restoreAllMocks());

const start = (hidden = false) => {
  const clock = { time: 0, hidden };
  return { clock, smooth: createSmoothness({ now: () => clock.time, hidden: () => clock.hidden }) };
};

it('tells how soon the map was there and how it moved', () => {
  const { clock, smooth } = start();
  smooth.firstPaint(400.4);
  clock.time = 2300;
  smooth.mapReady();
  [16, 16, 16, 152].forEach(smooth.frame);
  smooth.pressed(80);
  smooth.pressed(40);
  const report = smooth.take(WHO);
  expect(report).toEqual({
    kind: 'visit', ...WHO, map: 'ready', first_ms: 400, ready_ms: 2300, fps: 20, longest_frame_ms: 152, press_ms: 80, layers: [], errors: [],
  });
  expect(readReport(JSON.stringify(report))).not.toBeNull();
});

it('gives no loading time for a page that was opened in the background or left meanwhile', () => {
  const behind = start(true).smooth;
  behind.mapReady();
  expect(behind.take(WHO)).not.toHaveProperty('ready_ms');
  const left = start().smooth;
  left.hide();
  expect(left.take(WHO)).toMatchObject({ kind: 'visit', map: 'loading' });
  left.mapReady();
  expect(left.take(WHO)).toBeNull();
});

it('counts a visit once, and tells later only what is new', () => {
  const { smooth } = start();
  expect(smooth.take(WHO).kind).toBe('visit');
  expect(smooth.take(WHO)).toBeNull();
  smooth.serverAnswered(41_000);
  smooth.layerFailed('terrain');
  smooth.layerFailed('terrain');
  expect(smooth.take(WHO)).toMatchObject({ kind: 'more', server_ms: 41_000, layers: ['terrain'] });
});

it('keeps at most five different errors, without the addresses in them', () => {
  const { smooth } = start();
  for (let i = 0; i < 9; i += 1) smooth.error(new TypeError(`fault ${i % 7}`));
  expect(smooth.take(WHO).errors).toHaveLength(5);
  expect(errorText(new Error('Failed: https://site.example/?at=55.86,-4.25,16 again'))).toBe('Error: Failed: (address) again');
  expect(errorText('x'.repeat(900))).toHaveLength(200);
});

it.each([
  ['The years ahead of S01009758 are missing.', 'The years ahead of (place) are missing.'],
  ['E08000025/E01008881 could not load.', '(place)/(place) could not load.'],
  ['/data/engines/london/3_4.json: 404', '(address): 404'],
  ['Failed to load "/data/people/manchester.json"', 'Failed to load "(address)"'],
  ['london/3_4 could not load.', '(place) could not load.'],
  ['No street near 55.86123, -4.25012', 'No street near (place)'],
  ['No street near [-4.25012,55.86123]', 'No street near [(place)]'],
  ['fps/frames is 2.5, not 3', 'fps/frames is 2.5, not 3'],
])('names no place that somebody looked at: %s', (said, kept) => {
  expect(errorText(new Error(said))).toBe(`Error: ${kept}`);
});

it('asks for frames only while the map moves', () => {
  const steps = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((step) => steps.push(step));
  const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  const on = {};
  const frame = vi.fn();
  watchFrames({ on: (name, act) => { on[name] = act; } }, { frame });
  expect(steps).toHaveLength(0);
  on.movestart();
  steps[0](1000);
  steps[1](1016);
  on.moveend();
  expect(frame.mock.calls).toEqual([[16]]);
  expect(cancel).toHaveBeenCalledWith(3);
  on.movestart();
  steps[3](9000);
  expect(frame).toHaveBeenCalledTimes(1);
});

it('sends its report when the page is put away', () => {
  const sendBeacon = vi.fn();
  vi.stubGlobal('navigator', { userAgent: 'Mozilla Version/20 Mobile Safari/604', sendBeacon });
  const { smooth } = start();
  reportSmoothness(smooth);
  window.dispatchEvent(new ErrorEvent('error', { error: new RangeError('too far') }));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(sendBeacon).not.toHaveBeenCalled();
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  const [url, body] = sendBeacon.mock.calls[0];
  expect(url).toBe('/api/smoothness');
  expect(JSON.parse(body)).toMatchObject({ browser: 'safari', errors: ['RangeError: too far'] });
  vi.unstubAllGlobals();
});
