import { expect, it, vi } from 'vitest';
import { slideSorter, turnWithTrackpad } from './turn';

const slide = (deltaX, deltaY, timeStamp, more) => ({ deltaX, deltaY, deltaMode: 0, ctrlKey: false, timeStamp, ...more });

it('turns by a slide sideways and leaves one up or down to the zoom', () => {
  const sideways = slideSorter();
  expect([sideways(slide(4, 1, 0)), sideways(slide(5, 1, 8)), sideways(slide(6, 9, 16))]).toEqual([null, 5, 6]);
  const down = slideSorter();
  expect([down(slide(1, 9, 0)), down(slide(9, 1, 8))]).toEqual([null, null]);
});

it('decides afresh once the fingers have rested', () => {
  const sort = slideSorter();
  sort(slide(0, 20, 0));
  expect(sort(slide(20, 0, 400))).toBe(20);
});

it('never takes a pinch or a crooked slide for a turn', () => {
  const sort = slideSorter();
  expect(sort(slide(30, 0, 0, { ctrlKey: true }))).toBeNull();
  expect(slideSorter()(slide(12, 10, 0))).toBeNull();
});

function mapWith({ cooperative = false } = {}) {
  const container = document.createElement('div');
  const canvas = container.appendChild(document.createElement('canvas'));
  const heard = vi.fn();
  container.addEventListener('wheel', heard);
  const map = {
    getCanvasContainer: () => container, on: vi.fn(), easeTo: vi.fn(), getBearing: () => 10, getZoom: () => 14,
    cooperativeGestures: { isEnabled: () => cooperative },
  };
  const wheel = (deltaX, deltaY) => {
    const event = new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true });
    canvas.dispatchEvent(event);
    return event;
  };
  const gesture = (type, values) => canvas.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), values));
  return { map, heard, wheel, gesture };
}

it('turns the map on and on, and keeps the slide from the zoom and the browser', () => {
  const { map, heard, wheel } = mapWith();
  turnWithTrackpad(map);
  expect(wheel(100, 0).defaultPrevented).toBe(true);
  wheel(100, 0);
  expect(map.easeTo.mock.calls.map(([camera]) => Math.round(camera.bearing))).toEqual([40, 70]);
  expect(heard).not.toHaveBeenCalled();
});

it('leaves the wheel to a page that scrolls', () => {
  const { map, heard, wheel } = mapWith({ cooperative: true });
  turnWithTrackpad(map);
  wheel(100, 0);
  expect(map.easeTo).not.toHaveBeenCalled();
  expect(heard).toHaveBeenCalledTimes(1);
});

it('follows two twisting fingers in Safari, zoom and all', () => {
  const { map, gesture } = mapWith();
  turnWithTrackpad(map);
  gesture('gesturestart', { rotation: 0, scale: 1 });
  gesture('gesturechange', { rotation: 30, scale: 2 });
  expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ bearing: -20, zoom: 15 }));
});

