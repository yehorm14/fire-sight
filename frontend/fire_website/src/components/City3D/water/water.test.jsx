import { readFileSync } from 'node:fs';
import { expression } from '@maplibre/maplibre-gl-style-spec';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { hydrantImage } from './hydrantSign';
import WaterCard, { HydrantCard } from './WaterCard';
import { NearestWater, WaterToggle } from './WaterPanel';
import { useWater } from './useWater';
import { areaLabel, hydrantShapes, joinAccess, nearestHydrants, nearestWaters, reachesOf, volumeLabel } from './water';
import { WATER_SOURCE, waterLayer } from './waterLayer';

const CENTRE = [-4.25, 55.86];
const loch = { id: 2, name: 'Hogganfield Loch', area: 214_000, how: 'estimate', volume: 360_000, depth: 1.7, low: 160_000, high: 720_000, road: 10, track: 10 };
const pond = { id: 4, name: '', area: 4490, track: 30 };
const access = { waters: [loch, pond], places: [[-4.17, 55.88, 0, 1], [-4.26, 55.86, 1, 0], [-4.2, 55.87, 0, 0]] };
const hydrants = { features: [
  { geometry: { coordinates: [-4.251, 55.861] }, properties: { type: 'underground', edited: '2026-08-02' } },
  { geometry: { coordinates: [-2.1, 57.15] }, properties: { type: 'pillar' } },
] };
const state = { water: { hydrants: null, reaches: null, picked: 2 }, nightMode: false, hasStreets: true };
const ready = { access, accessStatus: 'ready', hydrants, hydrantStatus: 'ready' };

afterEach(() => vi.unstubAllGlobals());

it('writes amounts so that an estimate can be told from a measurement', () => {
  expect(volumeLabel(loch)).toBe('about 360,000 m³');
  expect(volumeLabel({ how: 'survey', volume: 7_450_000_000 })).toBe('7,450 million m³');
  expect([4490, 1_360_000].map(areaLabel)).toEqual(['0.4 hectares', '1.4 km²']);
});

it('puts the same words on the map as on the card', () => {
  const [names] = waterLayer.layers(state).labels.filter(({ id }) => id === 'open-water-names');
  const label = expression.createExpression(names.layout['text-field'], { type: 'formatted', 'property-type': 'data-driven', expression: { interpolated: false, parameters: ['zoom', 'feature'] } });
  expect(label.result).toBe('success');
  const read = (properties) => label.value.evaluate({ zoom: 14 }, { properties }).toString();
  expect(read(loch)).toBe(`Hogganfield Loch\n${volumeLabel(loch)}`);
  expect(read({ name: 'Loch Ness', how: 'survey', volume: 7_450_000_000, area: 56_000_000 })).toBe('Loch Ness\n7,450 million m³');
  expect(read(pond)).toBe(areaLabel(pond.area));
});

it('lists each water once, at the nearest place that a road reaches', () => {
  expect(nearestWaters(access, CENTRE, 5).map(({ name, at }) => [name, at])).toEqual([
    ['Unnamed water, 0.4 hectares', [-4.26, 55.86]], ['Hogganfield Loch, about 360,000 m³', [-4.2, 55.87]],
  ]);
  expect(reachesOf(access, 2, CENTRE, 3).map(({ name }) => name)).toEqual(['Place 1, track or private road', 'Place 2, public road']);
  expect(nearestWaters(access, [-0.1, 51.5], 5)).toEqual([]);
  expect(nearestHydrants(hydrants, CENTRE, 5)).toHaveLength(1);
  expect([nearestWaters(null, CENTRE, 5), nearestHydrants(null, CENTRE, 5)]).toEqual([[], []]);
});

it('asks for nothing and draws nothing while off, and names only with the glyphs of the street style', () => {
  expect(waterLayer.sources({ water: null })).toEqual({});
  expect(waterLayer.layers({ water: null })).toEqual({});
  expect(waterLayer.layers({ ...state, hasStreets: false }).labels.some(({ layout }) => layout?.['text-field'])).toBe(false);
  expect(Object.keys(waterLayer.pickable).sort()).toEqual(
    Object.values(waterLayer.layers(state)).flat().map(({ id }) => id).filter((id) => id !== 'water-reaches').sort());
  expect(hydrantImage('sign-fire')).toBeNull();
});

it('matches index.json', () => {
  const { tiles, ...rest } = JSON.parse(readFileSync('public/data/water/index.json', 'utf8'));
  expect(WATER_SOURCE).toEqual({ type: 'vector', tiles: [tiles], ...rest });
});

it('says how sure a volume is, and where a road reaches the shore', () => {
  const onShow = vi.fn();
  render(<WaterCard water={{ ...loch, at: CENTRE }} access={access} onClose={() => {}} onShow={onShow} />);
  expect(screen.getByText('Holds about 360,000 m³')).toBeInTheDocument();
  expect(screen.getByText(/Likely between 160,000 m³ and 720,000 m³/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Place 2, public road' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ kind: 'water', properties: loch, at: [-4.17, 55.88] }));
});

it('gives no volume where none is known, and warns of the tide', () => {
  render(<WaterCard water={{ id: 9, name: 'Low Loch', area: 5000, coast: true, dries: true, at: CENTRE }} access={null} onClose={() => {}} />);
  expect(screen.getByText('0.5 hectares. Its depth is not known: each metre of it would hold 5,000 m³.')).toBeInTheDocument();
  expect(screen.getByText(/may be salt or tidal/)).toBeInTheDocument();
  expect(screen.getByText(/It can dry up/)).toBeInTheDocument();
  expect(screen.getByText(/No mapped road or track/)).toBeInTheDocument();
});

it('says who mapped a hydrant and that others are missing', () => {
  render(<HydrantCard hydrant={hydrants.features[0].properties} onClose={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Underground hydrant' })).toBeInTheDocument();
  expect(screen.getByText(/most hydrants are not on the map/)).toBeInTheDocument();
});

it('lists the nearest water for those who do not use the map', () => {
  const { rerender } = render(<NearestWater water={ready} centre={CENTRE} onShow={null} />);
  expect(screen.getAllByRole('listitem', { hidden: true })).toHaveLength(3);
  rerender(<NearestWater water={ready} centre={[-0.1, 51.5]} onShow={null} />);
  expect(screen.getByText(/None on the map within 25 km/)).toBeInTheDocument();
  expect(screen.getByText(/That does not mean that there is none/)).toBeInTheDocument();
});

it('has a switch', () => {
  const setOn = vi.fn();
  render(<WaterToggle water={{ on: false, setOn }} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Hydrants and open water' }));
  expect(setOn).toHaveBeenCalledWith(true);
});

it('joins the files around the middle of the map, each with waters of its own', () => {
  const joined = joinAccess([{ waters: [loch], places: [[-4.17, 55.88, 0, 1]] }, { waters: [pond, loch], places: [[-4.26, 55.86, 0, 0], [-4.2, 55.87, 1, 0]] }]);
  expect(joined.places.map(([, , index]) => joined.waters[index].id)).toEqual([2, 4, 2]);
  expect(nearestWaters(joined, CENTRE, 5)).toHaveLength(2);
  expect(reachesOf(joined, 2, CENTRE, 5)).toHaveLength(2);
});

it('reads a hydrant, without what nobody noted', () => {
  expect(hydrantShapes([[[-4.2, 55.8, 'pillar', '', '2026-08-02'], [-4.3, 55.8, '', '', '']]]).features.map(({ properties }) => properties))
    .toEqual([{ type: 'pillar', edited: '2026-08-02' }, {}]);
});

it('says that a road reaches a water whose places are too far from the middle of the map to be read', () => {
  render(<WaterCard water={{ ...loch, at: CENTRE }} access={{ waters: [], places: [] }} onClose={() => {}} />);
  expect(screen.getByText(/Move the map to it to see where/)).toBeInTheDocument();
});

it('reads only the files around the middle of the map', async () => {
  const fetch = vi.fn(async (url) => ({ ok: true, headers: new Headers(), json: async () => JSON.parse(readFileSync(`public${url}`, 'utf8')) }));
  vi.stubGlobal('fetch', fetch);
  const { result } = renderHook(() => useWater({ entry: { water: '1' }, update: vi.fn(), picked: null, centre: [-0.1, 51.5] }));
  await waitFor(() => expect([result.current.accessStatus, result.current.hydrantStatus]).toEqual(['ready', 'ready']));
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(20);
  expect(nearestWaters(result.current.access, [-0.1, 51.5], 5)).toHaveLength(5);
  expect(nearestHydrants(result.current.hydrants, [-0.1, 51.5], 5).length).toBeGreaterThan(0);
});
