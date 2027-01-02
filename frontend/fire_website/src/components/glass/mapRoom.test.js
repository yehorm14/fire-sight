import { expect, it } from 'vitest';
import { mapRoom, pickRoom } from './mapRoom';

const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });

it('frames beside the drop and above the years on a wide screen', () => {
  expect(mapRoom(box(0, 0, 1440, 900), box(16, 584, 248, 296), box(278, 760, 688, 120)))
    .toEqual({ top: 72, right: 24, bottom: 156, left: 280 });
});

it('frames above both pieces on a phone', () => {
  expect(mapRoom(box(0, 0, 390, 844), box(12, 420, 192, 250), box(12, 711, 366, 95)))
    .toEqual({ top: 72, right: 24, bottom: 440, left: 24 });
});

it('takes the whole map where the pieces leave no useful room', () => {
  expect(mapRoom(box(0, 0, 320, 256), box(12, 60, 192, 250), box(12, 340, 296, 95)))
    .toEqual({ top: 24, right: 24, bottom: 24, left: 24 });
});

it('starts under the bar of questions where there is one', () => {
  expect(mapRoom(box(0, 0, 1440, 900), box(16, 584, 248, 296), box(278, 760, 688, 120), box(16, 68, 709, 44)))
    .toEqual({ top: 128, right: 24, bottom: 156, left: 280 });
  expect(mapRoom(box(0, 0, 390, 844), box(12, 420, 192, 250), box(12, 711, 366, 95), box(12, 64, 366, 36)))
    .toEqual({ top: 116, right: 24, bottom: 440, left: 24 });
});

it('frames above the one card of a phone with the bar of tabs, and beside it when the phone lies on its side', () => {
  expect(mapRoom(box(0, 0, 384, 629), box(10, 380, 364, 171), undefined, box(10, 10, 364, 44)))
    .toEqual({ top: 72, right: 24, bottom: 265, left: 24 });
  expect(mapRoom(box(0, 0, 780, 300), box(88, 90, 272, 200), undefined, box(88, 10, 272, 44)))
    .toEqual({ top: 72, right: 24, bottom: 24, left: 376 });
});

it('takes no notice of years that do not show, as under the card of a fire on a phone', () => {
  expect(mapRoom(box(0, 0, 384, 629), box(10, 262, 364, 289), box(0, 0, 0, 0), box(10, 10, 364, 44)))
    .toEqual({ top: 72, right: 24, bottom: 383, left: 24 });
});

it('keeps a pressed place above the card of an upright phone, and beside it where there is more room', () => {
  expect(pickRoom(box(0, 0, 384, 629), box(10, 312, 364, 250))).toEqual({ bottom: 252 });
  expect(pickRoom(box(0, 0, 780, 360), box(88, 64, 272, 286))).toEqual({ left: 390 });
  /** A card whose numbers are still on their way will be higher, up to its share of the screen. */
  expect(pickRoom(box(0, 0, 400, 600), box(10, 450, 380, 100), 0.5)).toEqual({ bottom: 190 });
});
