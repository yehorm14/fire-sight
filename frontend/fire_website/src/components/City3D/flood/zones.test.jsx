import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { cityStyle } from '../cityStyle';
import { ZonesKey, ZonesToggle } from './Zones';
import { ZONES, useZones, zonesLayer } from './zones';

const at = (zoom, inGlasgow = false) => ({ zoom, inGlasgow });
const zones = (props) => renderHook(() => useZones({ entry: { zones: '1' }, update: () => {}, region: at(12), nation: 'england', ...props })).result.current;

it('draws nothing while it is off, and nothing in Glasgow, which has its own flood map', () => {
  expect(zones({ entry: { zones: null } }).drawn).toBe(false);
  expect(zones({ region: at(12, true) }).drawn).toBe(false);
  expect(zones().drawn).toBe(true);
  expect(zonesLayer.sources({ zones: false })).toEqual({});
  expect(zonesLayer.layers({ zones: false })).toEqual({});
});

it('asks each nation for pictures of the zones only from as close as its service draws them', () => {
  const sources = zonesLayer.sources({ zones: true });
  expect(Object.keys(sources)).toEqual(['flood-zones-england', 'flood-zones-wales']);
  const [england, wales] = Object.values(sources).map((source) => ({ ...source, url: new URL(source.tiles[0].replace('{bbox-epsg-3857}', '1,2,3,4')) }));
  expect([england.minzoom, wales.minzoom]).toEqual([10, 12]);
  expect([england.url.host, wales.url.host]).toEqual(['environment.data.gov.uk', 'datamap.gov.wales']);
  for (const { url, tiles } of [england, wales]) {
    expect(tiles[0]).toContain('bbox={bbox-epsg-3857}');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ service: 'WMS', request: 'GetMap', crs: 'EPSG:3857', transparent: 'true', format: 'image/png' });
  }
  expect(wales.url.searchParams.get('width')).toBe('1024');
});

it('lies over the colours of the areas and under the names', () => {
  const style = cityStyle({ zones: true, elsewhere: true, wards: { type: 'FeatureCollection', features: [] }, year: { year: '2025/2026', forecast: false }, wardId: null, traffic: null, nightMode: false }, null);
  expect(style.layers.filter(({ id }) => id.startsWith('flood-zones')).map(({ type }) => type)).toEqual(['raster', 'raster']);
});

it('is switched on for England and Wales', () => {
  const update = vi.fn();
  const { result } = renderHook(() => useZones({ entry: { zones: null }, update, region: at(12), nation: 'england' }));
  render(<ZonesToggle zones={result.current} />);
  act(() => fireEvent.click(screen.getByRole('checkbox', { name: 'Flood zones (England and Wales)' })));
  expect(update).toHaveBeenCalledWith({ zones: '1' });
});

it.each([
  ['england', 12, /zone 3.*1 in 100 a year.*Environment Agency/s],
  ['wales', 12, /zone 3.*1 in 100 a year.*Natural Resources Wales/s],
  ['england', 9.5, /Zoom in to see the flood zones/],
  ['wales', 11, /Zoom in to see the flood zones/],
  ['scotland', 12, /covers England and Wales only/],
  ['northern_ireland', 12, /covers England and Wales only/],
])('says in %s at zoom %s what the blue means, or why there is none', (nation, zoom, words) => {
  render(<ZonesKey zones={zones({ region: at(zoom), nation })} />);
  expect(screen.getByRole('group', { name: 'Flood zones key' })).toHaveTextContent(words);
});

it.each(['england', 'wales'])('keeps the key short in %s, and says the rest under the switch in the menu', (nation) => {
  render(<ZonesKey zones={zones({ nation })} />);
  const key = screen.getByRole('group', { name: 'Flood zones key' });
  expect(key).toHaveTextContent(/zone 3.*1 in 100.*Zone 2.*1 in 1,000.*not for judging a single home/s);
  expect(key).toHaveTextContent(ZONES[nation].credit);
  expect(key).not.toHaveTextContent(ZONES[nation].words);
  render(<ZonesToggle zones={zones({ nation })} />);
  expect(screen.getByRole('checkbox')).toHaveAccessibleDescription(new RegExp(`sea, zone 3 starts at 1 in 200.*${ZONES[nation].words}`, 's'));
});

it('says nothing more under the switch while it is off, or where there are no zones', () => {
  render(<ZonesToggle zones={zones({ entry: { zones: null } })} />);
  render(<ZonesToggle zones={zones({ nation: 'scotland' })} />);
  expect(screen.queryByText(/1 in 200/)).not.toBeInTheDocument();
});
