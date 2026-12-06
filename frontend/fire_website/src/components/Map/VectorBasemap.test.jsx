import { act, render, waitFor } from '@testing-library/react';
import { CRS, latLngBounds, point } from 'leaflet';
import { expect, it, vi } from 'vitest';
import VectorBasemap from './VectorBasemap';

const fixture = vi.hoisted(() => ({
  map: { getBounds: vi.fn(), unproject: vi.fn(), hasLayer: vi.fn(() => true) },
  makeLayer: vi.fn(),
}));

vi.mock('react-leaflet', () => ({ useMap: () => fixture.map }));
vi.mock('./loadVectorBasemap', () => ({ makeVectorBasemap: fixture.makeLayer }));

it('keeps a failed visible tile reported until recovery or a new viewport', async () => {
  const events = new Map();
  const renderer = {
    getZoom: vi.fn(() => 11),
    on: (name, callback) => events.set(name, callback),
    off: (name) => events.delete(name),
  };
  const layer = { addTo: vi.fn(), remove: vi.fn(), getMaplibreMap: () => renderer };
  fixture.makeLayer.mockResolvedValue(layer);
  fixture.map.unproject.mockImplementation((pixel, zoom) => CRS.EPSG3857.pointToLatLng(point(pixel), zoom));
  fixture.map.getBounds.mockReturnValue(latLngBounds([55.85, -4.28], [55.88, -4.22]));

  const onStatus = vi.fn();
  const view = render(<VectorBasemap onStatus={onStatus} />);
  await waitFor(() => expect(events.has('idle')).toBe(true));

  const tileID = { canonical: { x: 999, y: 639, z: 11 }, overscaledZ: 11, wrap: 0, key: '11/999/639' };
  act(() => {
    events.get('error')({ tile: { tileID }, sourceId: 'openmaptiles' });
    events.get('idle')();
  });
  expect(onStatus).toHaveBeenLastCalledWith('failed');

  fixture.map.getBounds.mockReturnValue(latLngBounds([55.8, -4.05], [55.9, -3.98]));
  act(() => events.get('idle')());
  expect(onStatus).toHaveBeenLastCalledWith(null);

  fixture.map.getBounds.mockReturnValue(latLngBounds([55.85, -4.28], [55.88, -4.22]));
  act(() => events.get('idle')());
  expect(onStatus).toHaveBeenLastCalledWith('failed');

  act(() => {
    events.get('sourcedata')({ coord: tileID, sourceId: 'openmaptiles', tile: { state: 'loaded' } });
    events.get('idle')();
  });
  expect(onStatus).toHaveBeenLastCalledWith(null);

  view.unmount();
  expect(events.size).toBe(0);
  expect(layer.remove).toHaveBeenCalledOnce();
});

it('ignores a renderer callback after Leaflet removes it first and unregisters the original listener', async () => {
  const renderer = { getZoom: vi.fn(), on: vi.fn(), off: vi.fn() };
  const getMaplibreMap = vi.fn(() => renderer);
  const layer = { addTo: vi.fn(), remove: vi.fn(), getMaplibreMap };
  fixture.makeLayer.mockResolvedValue(layer);
  const onStatus = vi.fn();
  const view = render(<VectorBasemap onStatus={onStatus} />);
  await waitFor(() => expect(renderer.on).toHaveBeenCalledWith('idle', expect.any(Function)));
  const report = renderer.on.mock.calls.find(([event]) => event === 'idle')[1];

  getMaplibreMap.mockReturnValue(null);
  act(() => report());
  expect(onStatus).not.toHaveBeenCalled();
  expect(renderer.getZoom).not.toHaveBeenCalled();
  view.unmount();
  expect(renderer.off).toHaveBeenCalledWith('idle', report);
});
