import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { formatCamera, parseCamera, readCityLocation, useCityLocation } from './useCityLocation';

beforeEach(() => window.history.replaceState(null, '', '/'));

const NONE = { reach: null, fire: null, people: null, hour: null, day: null, ward: null, year: null, flood: null, zones: null, burnt: null, traffic: null, signs: null, water: null, essentials: null, place: null, risk: null, areas: null, ahead: null, at: null };

it('reads every param and drops values in the wrong format', () => {
  expect(readCityLocation('?ward=S13002975&year=2027&flood=river-medium&traffic=1&at=55.86,-4.25,15,60,-24'))
    .toEqual({ ...NONE, ward: 'S13002975', year: '2027', flood: 'river-medium', traffic: '1', at: '55.86,-4.25,15,60,-24' });
  expect(readCityLocation('?place=E08000035.E01011264&risk=buildings&areas=1&signs=0&water=1&zones=1&essentials=1'))
    .toEqual({ ...NONE, signs: '0', water: '1', zones: '1', essentials: '1', place: 'E08000035.E01011264', risk: 'buildings', areas: '1' });
  expect(readCityLocation('?ward=../x&year=1999&flood=A%20B&traffic=yes&at=1,2,3&place=Leeds&risk=homes&areas=yes&signs=1&water=0&essentials=yes')).toEqual(NONE);
});

it('round-trips the camera', () => {
  const camera = { center: [-4.2508, 55.8606], zoom: 15, pitch: 60, bearing: -24 };
  expect(parseCamera(formatCamera(camera))).toEqual(camera);
  expect(parseCamera('55,-4,15,99,0')).toBeNull();
  expect(parseCamera('55,,15,60,0')).toBeNull();
});

it('writes changes to the URL and removes invalid values on the next write', () => {
  window.history.replaceState(null, '', '/?year=abc');
  const { result } = renderHook(() => useCityLocation());
  act(() => result.current.update({ traffic: '1' }));
  expect(window.location.search).toBe('?traffic=1');
  act(() => result.current.update({ at: '55.86000,-4.25000,15.00,60,-24' }));
  expect(window.location.search).toContain('at=55.86000,-4.25000,15.00,60,-24');
});

it('drops what links to the earlier pages carried, but keeps their ward', () => {
  window.history.replaceState(null, '', '/?view=map&ward=S13002975&source=model&fy=1&layers=premises,forecast');
  const { result } = renderHook(() => useCityLocation());
  expect(result.current.entry.ward).toBe('S13002975');
  act(() => result.current.update({ traffic: '1' }));
  expect(window.location.search).toBe('?ward=S13002975&traffic=1');
});

it('drops the live flood warnings from a link of before they went, and keeps the place', () => {
  window.history.replaceState(null, '', '/?warnings=1&zones=1&at=53.20000,-1.80000,6.00,0,0');
  const { result } = renderHook(() => useCityLocation());
  expect(result.current.entry).not.toHaveProperty('warnings');
  act(() => result.current.update({ burnt: '1' }));
  expect(window.location.search).toBe('?zones=1&at=53.20000,-1.80000,6.00,0,0&burnt=1');
});

it('undoes a ward change on Back, with the camera of an entry that has no ward, and keeps the camera between wards', async () => {
  const push = vi.spyOn(window.history, 'pushState');
  window.history.replaceState(null, '', '/?at=55.80000,-4.20000,14.00,0,0');
  const { result } = renderHook(() => useCityLocation());
  act(() => result.current.update({ ward: 'S13002975' }, { push: true }));
  act(() => result.current.update({ at: '55.86000,-4.25000,15.00,60,-24' }));
  expect(push).toHaveBeenCalledTimes(1);
  const back = () => act(async () => {
    const popped = new Promise((done) => window.addEventListener('popstate', done, { once: true }));
    window.history.back();
    await popped;
  });
  await back();
  expect(result.current.entry.ward).toBeNull();
  expect(window.location.search).toBe('?at=55.80000,-4.20000,14.00,0,0');

  act(() => result.current.update({ ward: 'S13002973' }));
  act(() => result.current.update({ ward: 'S13002975' }, { push: true }));
  act(() => result.current.update({ at: '55.86000,-4.25000,15.00,60,-24' }));
  await back();
  expect(window.location.search).toBe('?at=55.86000,-4.25000,15.00,60,-24&ward=S13002973');

  act(() => result.current.update({ ward: null, at: null }));
  act(() => result.current.update({ ward: 'S13002975', at: '55.90000,-4.30000,13.00,45,0' }, { push: true }));
  await back();
  expect(result.current.entry).toMatchObject({ ward: null, at: null });
  expect(window.location.search).toBe('');
  push.mockRestore();
});

it('reads the hour and the kind of day, and shows the moving traffic for a link to the live readings of before', () => {
  expect(readCityLocation('?hour=0&day=weekend&traffic=live&people=1'))
    .toEqual({ ...NONE, hour: '0', day: 'weekend', traffic: '1', people: '1' });
  expect(readCityLocation('?hour=24&day=monday&traffic=2&people=0')).toEqual(NONE);
});

it('reads which engine and which stations the streets show', () => {
  expect(readCityLocation('?reach=after-second')).toEqual({ ...NONE, reach: 'after-second' });
  expect(readCityLocation('?reach=later-third')).toEqual(NONE);
});
