import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  map: null,
  geoJsonMounts: [],
  wardStyle: null,
  observers: [],
}));

vi.mock('react-leaflet', async () => {
  const { forwardRef, useEffect, useImperativeHandle } = await import('react');
  return {
    useMap: () => fixture.map,
    GeoJSON: forwardRef(function GeoJSON({ data, style }, ref) {
      const isWards = Array.isArray(data.features);
      if (isWards) fixture.wardStyle = style;
      useImperativeHandle(ref, () => ({
        eachLayer: () => {},
        getLayers: () => [],
        getBounds: () => ({ isValid: () => true }),
      }));
      // Mount only: like the real component, a changed data prop alone does not rebuild the layers.
      useEffect(() => {
        if (isWards) fixture.geoJsonMounts.push(data);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    }),
  };
});

import RiskLayer from './RiskLayer';

const geo = () => ({
  features: [{ properties: { ward_id: 'w1', ward_name: 'Linn', risk_score: 60 } }],
});

const props = (overrides = {}) => ({
  lead: 0,
  forecastMode: false,
  geoData: geo(),
  nightMode: false,
  patterned: false,
  selectedWardId: '',
  onSelectWard: () => {},
  frameRevision: 0,
  ...overrides,
});

describe('RiskLayer framing', () => {
  beforeEach(() => {
    fixture.geoJsonMounts = [];
    fixture.observers = [];
    fixture.map = {
      invalidateSize: vi.fn(),
      fitBounds: vi.fn(),
      fire: vi.fn(),
      getContainer: () => document.createElement('div'),
    };
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback) {
        this.callback = callback;
        this.disconnect = vi.fn();
        fixture.observers.push(this);
      }

      observe() {}
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('frames the city once on load and leaves the viewport alone when the container resizes', () => {
    render(<RiskLayer {...props()} />);
    expect(fixture.map.fitBounds).toHaveBeenCalledOnce();
    fixture.map.invalidateSize.mockClear();

    fixture.observers.forEach((observer) => observer.callback());
    fixture.observers.forEach((observer) => observer.callback());

    expect(fixture.map.invalidateSize).toHaveBeenCalledWith({ pan: false, debounceMoveend: true });
    expect(fixture.map.fitBounds).toHaveBeenCalledOnce();
  });

  it('does not refit when unrelated props change', () => {
    const initial = props();
    const { rerender } = render(<RiskLayer {...initial} />);
    rerender(<RiskLayer {...initial} nightMode patterned lead={1} />);
    expect(fixture.map.fitBounds).toHaveBeenCalledOnce();
  });

  it('refits for a ward choice and for "Show all Glasgow"', () => {
    const initial = props();
    const { rerender } = render(<RiskLayer {...initial} />);
    rerender(<RiskLayer {...initial} selectedWardId="w1" />);
    expect(fixture.map.fitBounds).toHaveBeenCalledTimes(2);
    rerender(<RiskLayer {...initial} selectedWardId="w1" frameRevision={1} />);
    expect(fixture.map.fitBounds).toHaveBeenCalledTimes(3);
  });

  it('announces the framing of new geometry as its own move, but not a ward choice', () => {
    const moves = [];
    fixture.map.fire.mockImplementation((type) => moves.push(type));
    fixture.map.fitBounds.mockImplementation(() => moves.push('fit'));
    const initial = props();
    const { rerender } = render(<RiskLayer {...initial} />);
    rerender(<RiskLayer {...initial} selectedWardId="w1" />);
    rerender(<RiskLayer {...initial} geoData={geo()} selectedWardId="w1" />);
    expect(moves).toEqual([
      'autoframestart', 'fit', 'autoframeend',
      'fit',
      'autoframestart', 'fit', 'autoframeend',
    ]);
  });

  it('marks positive model counts and leaves measured zero and unavailable wards unmarked', () => {
    const ward = (high, total) => ({
      properties: { ward_id: 'w1', risk_score: 58, high_zone_count: high, zone_count: total },
    });
    render(<RiskLayer {...props({ showConcentration: true, selectedWardId: 'w1' })} />);
    const positive = fixture.wardStyle(ward(3, 20));
    expect(positive.fillColor).toMatch(/-concentration\)$/);
    expect(positive.weight).toBe(4.5);
    expect(fixture.wardStyle(ward(0, 20)).fillColor).toBe('#871b46');
    expect(fixture.wardStyle(ward(null, null)).fillColor).toBe('#871b46');
  });

  it('distinguishes matching outlines while retaining the selected ward and missing dash', () => {
    const ward = (id, score) => ({ properties: { ward_id: id, risk_score: score } });
    const initial = props({ highlightedBand: 'ward-5', selectedWardId: 'selected' });
    const { rerender } = render(<RiskLayer {...initial} />);
    expect(fixture.wardStyle(ward('matching', 52))).toMatchObject({ weight: 3.2, fillOpacity: 0.46 });
    expect(fixture.wardStyle(ward('selected', 21))).toMatchObject({ weight: 4.5, fillOpacity: 0.46 });
    expect(fixture.wardStyle(ward('other', 21)).fillOpacity).toBeLessThan(0.46);
    expect(fixture.wardStyle(ward('missing', null)).dashArray).toBe('5 4');
    expect(fixture.map.fitBounds).toHaveBeenCalledOnce();

    rerender(<RiskLayer {...initial} highlightedBand="unavailable" />);
    expect(fixture.wardStyle(ward('missing', null))).toMatchObject({ weight: 3.2, dashArray: '5 4' });
    expect(fixture.map.fitBounds).toHaveBeenCalledOnce();
  });

  it('stops observing the container on unmount', () => {
    const { unmount } = render(<RiskLayer {...props()} />);
    unmount();
    expect(fixture.observers.every((observer) => observer.disconnect.mock.calls.length === 1)).toBe(true);
  });

  it('rebuilds the ward polygons and reframes when the same source reloads new geometry', () => {
    const first = props();
    const { rerender } = render(<RiskLayer {...first} />);
    rerender(<RiskLayer {...first} nightMode />);
    expect(fixture.geoJsonMounts).toEqual([first.geoData]);

    const reloaded = geo();
    rerender(<RiskLayer {...first} geoData={reloaded} />);
    expect(fixture.geoJsonMounts).toEqual([first.geoData, reloaded]);
    expect(fixture.map.fitBounds).toHaveBeenCalledTimes(2);
  });
});
