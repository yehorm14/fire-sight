import { act, render } from '@testing-library/react';
import L from 'leaflet';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import RiskMap from './RiskMap';

vi.mock('./Basemap', () => ({ default: () => null, MapCredits: () => null }));

let map;
L.Map.addInitHook(function () { map = this; });

const ward = (ward_id, west) => ({
  type: 'Feature',
  properties: { ward_id, ward_name: ward_id, risk_score: 40 },
  geometry: {
    type: 'Polygon',
    coordinates: [[[west, 55.8], [west + 0.05, 55.8], [west + 0.05, 55.85], [west, 55.85], [west, 55.8]]],
  },
});
const wards = () => ({ type: 'FeatureCollection', features: [ward('w1', -4.4), ward('w2', -4.15)] });

let fit;
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  fit = vi.spyOn(L.Map.prototype, 'fitBounds');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function open(initial = {}) {
  let props = { dataSource: 'model', geoData: null, selectedWardId: '', frameRevision: 0, ...initial };
  const { rerender } = render(<RiskMap {...props} />);
  return (changes) => {
    props = { ...props, ...changes };
    rerender(<RiskMap {...props} />);
  };
}

const drag = () => act(() => { map.panBy([120, 80], { animate: false }); });
const zoom = () => act(() => { map.setZoom(map.getZoom() + 1, { animate: false }); });

it('frames the first wards when the person has not moved the map', () => {
  const change = open({ dataSource: null });
  change({ dataSource: 'model' });
  change({ geoData: wards() });
  expect(fit).toHaveBeenCalledOnce();
});

it.each([['dragged', drag], ['zoomed', zoom]])('leaves the map alone when wards arrive after the person has %s it', (_, move) => {
  const change = open({ dataSource: null });
  move();
  const center = map.getCenter();
  change({ dataSource: 'model' });
  change({ geoData: wards() });
  expect(fit).not.toHaveBeenCalled();
  expect(map.getCenter().distanceTo(center)).toBeLessThan(100);
});

it('does not count the pan that brings a popup into view as the person moving the map', () => {
  const change = open();
  act(() => { map.fire('autopanstart').panBy([0, -150], { animate: false }); });
  change({ geoData: wards() });
  expect(fit).toHaveBeenCalledOnce();
});

it('keeps the view when wards are reloaded, by a retry or a status response, after a move', () => {
  const change = open({ geoData: wards() });
  drag();
  change({ geoData: wards() });
  // A retried status request passes through no source at all on its way to the other one.
  change({ dataSource: 'mock', geoData: wards() });
  drag();
  change({ dataSource: null, geoData: null });
  change({ dataSource: 'model' });
  change({ geoData: wards() });
  expect(fit).toHaveBeenCalledTimes(2);
});

it('frames a linked ward when its geometry first arrives, but not when it is reloaded', () => {
  const change = open();
  drag();
  change({ geoData: wards(), selectedWardId: 'w1' });
  expect(fit).toHaveBeenCalledOnce();
  drag();
  change({ geoData: null, selectedWardId: '' });
  change({ geoData: wards(), selectedWardId: 'w1' });
  expect(fit).toHaveBeenCalledOnce();
});

it('still frames a chosen ward and Show all Glasgow after a move', () => {
  const change = open({ geoData: wards() });
  drag();
  change({ selectedWardId: 'w2' });
  expect(fit).toHaveBeenCalledTimes(2);
  drag();
  change({ selectedWardId: '', frameRevision: 1 });
  expect(fit).toHaveBeenCalledTimes(3);
  drag();
  change({ frameRevision: 2 });
  expect(fit).toHaveBeenCalledTimes(4);
});

it('still frames when the person changes the data source, unless they move the map while it loads', () => {
  const change = open({ geoData: wards() });
  drag();
  change({ dataSource: 'mock', geoData: null });
  change({ geoData: wards() });
  expect(fit).toHaveBeenCalledTimes(2);
  change({ dataSource: 'model', geoData: null });
  drag();
  change({ geoData: wards() });
  expect(fit).toHaveBeenCalledTimes(2);
});
