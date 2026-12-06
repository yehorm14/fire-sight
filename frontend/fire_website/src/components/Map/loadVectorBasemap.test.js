import { point, Util } from 'leaflet';
import { expect, it, vi } from 'vitest';
import { makeVectorBasemap } from './loadVectorBasemap';

vi.mock('leaflet', async (importOriginal) => {
  const leaflet = await importOriginal();
  return {
    ...leaflet,
    Util: { ...leaflet.Util, requestAnimFrame: vi.fn(), cancelAnimFrame: vi.fn() },
  };
});

it('cancels pending frames and ignores deferred callbacks after the installed adapter removes the layer', async () => {
  const layer = await makeVectorBasemap(false);
  const container = document.createElement('div');
  const pane = document.createElement('div');
  pane.append(container);
  const map = {
    options: {},
    getPane: () => pane,
    getZoom: vi.fn(() => 12),
    getCenter: () => [55, -4],
    getBounds: () => ({ getNorthWest: () => [56, -5] }),
    latLngToContainerPoint: () => point(10, 20),
  };
  const renderer = {
    _actualCanvas: document.createElement('canvas'),
    jumpTo: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    remove: vi.fn(),
  };
  layer._map = map;
  layer._container = container;
  layer._glMap = renderer;
  layer._resizeContainer = vi.fn();
  layer._zoomEnd = vi.fn();

  Util.requestAnimFrame.mockReturnValueOnce(1).mockReturnValueOnce(2);
  layer._resize();
  Util.requestAnimFrame.mock.calls[0][0]();
  expect(renderer.jumpTo).toHaveBeenCalledWith({ center: [55, -4], zoom: 11 });
  const deferredMove = renderer.once.mock.calls[0][1];

  layer._resize();
  const deferredFrame = Util.requestAnimFrame.mock.calls[1][0];
  layer.onRemove(map);
  layer._map = null;

  expect(Util.cancelAnimFrame).toHaveBeenCalledWith(2);
  expect(renderer.off).toHaveBeenCalledWith('moveend', deferredMove);
  expect(renderer.remove).toHaveBeenCalledOnce();
  expect(() => deferredFrame()).not.toThrow();
  expect(() => deferredMove()).not.toThrow();
  expect(map.getZoom).toHaveBeenCalledOnce();
  expect(layer._zoomEnd).not.toHaveBeenCalled();
});
