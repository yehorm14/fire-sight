import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import BurntCard from './BurntCard';
import { BurntKey, BurntList, BurntToggle } from './BurntPanel';
import { burntTitle, largestFires, viewOfShape } from './burnt';
import { burntLayer } from './burntLayer';
import { useBurnt } from './useBurnt';

const square = (west, south, size) => ({
  type: 'Polygon', coordinates: [[[west, south], [west + size, south], [west + size, south + size], [west, south + size], [west, south]]],
});
const area = (id, by, date, hectares, name, geometry = square(-4, 57, 0.1)) => ({
  type: 'Feature', id, geometry, properties: { by, date, area: hectares, ...(name && { name }) },
});
const FILE = {
  type: 'FeatureCollection',
  features: [
    area(0, 'hand', '2025-08-02', 9679, 'Dava-Carrbridge'), area(1, 'effis', '2025-04-04', 6719, 'Dumfries and Galloway'),
    area(2, 'hand', '2018-02-25', 3034, 'Isle of Skye'), area(3, 'hand', '2018-02-25', 778, 'Isle of Skye'),
    area(4, 'hand', '2025-04-03', 189), area(5, 'program', '2025-04-03', 40),
  ],
};

it('lists the largest wildfires with a name, each name once a month, and never what may be a planned burn', () => {
  expect(largestFires(FILE).map(({ id, name, area: hectares }) => [id, name, hectares])).toEqual([[0, 'Dava-Carrbridge', 9679], [2, 'Isle of Skye', 3034]]);
  expect(largestFires(FILE, 1)).toHaveLength(1);
});

it('calls it a wildfire only where a person mapped it as one', () => {
  expect(burntTitle({ by: 'hand', name: 'Rum' })).toBe('Wildfire: Rum');
  expect(burntTitle({ by: 'hand' })).toBe('Wildfire');
  expect(burntTitle({ by: 'effis', name: 'Lochaber' })).toBe('Burnt ground: Lochaber');
  expect(burntTitle({ by: 'program' })).toBe('Burnt ground');
});

it('shows a large fire from further off than a small one, around its middle', () => {
  const large = viewOfShape(square(-4, 57, 0.2));
  expect(large.center[0]).toBeCloseTo(-3.9);
  expect(large.center[1]).toBeCloseTo(57.1);
  expect(viewOfShape(square(-4, 57, 0.01)).zoom).toBeGreaterThan(large.zoom + 3);
  const [ring] = square(-4, 57, 0.2).coordinates;
  expect(viewOfShape({ type: 'MultiPolygon', coordinates: [[ring]] })).toEqual(large);
});

it('draws nothing while off, and marks the picked one', () => {
  expect(burntLayer.sources({ burnt: null })).toEqual({});
  expect(burntLayer.layers({ burnt: null })).toEqual({});
  const { overStreets } = burntLayer.layers({ burnt: { url: 'uk-risk://burnt/1', picked: 3 }, nightMode: false });
  expect(overStreets.map(({ id }) => id)).toEqual(['burnt', 'burnt-line', 'burnt-picked']);
  expect(overStreets[2].filter).toEqual(['==', ['id'], 3]);
  expect(burntLayer.pickable).toEqual({ burnt: 'burnt' });
});

let answer;
beforeEach(() => {
  answer = () => new Response(JSON.stringify(FILE));
  vi.stubGlobal('fetch', vi.fn(async () => answer()));
});
afterEach(() => vi.unstubAllGlobals());
const hook = (burnt, update = () => {}) => renderHook(() => useBurnt({ entry: { burnt }, update, picked: 2 }));

it('downloads nothing while off, and the outlines once on', async () => {
  const update = vi.fn();
  const off = hook(null, update);
  expect(fetch).not.toHaveBeenCalled();
  expect(off.result.current.mapState).toBeNull();
  act(() => off.result.current.setOn(true));
  expect(update).toHaveBeenCalledWith({ burnt: '1' });
  const { result } = hook('1');
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.mapState.picked).toBe(2);
  expect(result.current.fires).toHaveLength(2);
});

it('says so when the file is not what it should be', async () => {
  answer = () => new Response('{"features":"none"}');
  const { result } = hook('1');
  await waitFor(() => expect(result.current.status).toBe('error'));
  render(<BurntKey burnt={result.current} nightMode={false} />);
  expect(screen.getByRole('status')).toHaveTextContent('The burnt ground could not load.');
});

const ready = { on: true, status: 'ready', fires: largestFires(FILE), retry: () => {} };

it('says in the key what is shown, and that it may be a planned burn', () => {
  render(<BurntKey burnt={ready} nightMode={false} />);
  const key = screen.getByRole('group', { name: 'Burnt ground key' });
  expect(key).toHaveTextContent('Burnt since 2018 (Scotland only)');
  expect(key).toHaveTextContent('Wildfires and planned heather burning');
});

it('gives month, size and source of a wildfire', () => {
  render(<BurntCard ground={FILE.features[0].properties} onClose={() => {}} />);
  const card = screen.getByRole('region', { name: 'Wildfire: Dava-Carrbridge' });
  expect(card).toHaveTextContent('August 2025');
  expect(card).toHaveTextContent('9,679 hectares');
  expect(card).toHaveTextContent('Mapped by NatureScot as a wildfire');
  expect(card).not.toHaveTextContent('planned');
});

it.each([['effis', 'European Forest Fire Information System'], ['program', 'NatureScot’s program'], ['jhi', 'JHI']])(
  'says that a burn found otherwise (%s) may have been planned', (by, source) => {
    render(<BurntCard ground={{ by, date: '2025-04-03', area: 40 }} onClose={() => {}} />);
    const card = screen.getByRole('region', { name: 'Burnt ground' });
    expect(card).toHaveTextContent('A wildfire or a planned burn: the data does not say which.');
    expect(card).toHaveTextContent(source);
  },
);

it('lists the largest for those who do not use the map, and shows one', () => {
  const onShow = vi.fn();
  render(<BurntList burnt={ready} onShow={onShow} />);
  expect(screen.getByRole('list')).toHaveClass('city-nearest');
  fireEvent.click(screen.getByRole('button', { name: 'Isle of Skye' }));
  expect(onShow).toHaveBeenCalledWith(ready.fires[1]);
  expect(screen.getByText('Feb 2018, 3,034 ha')).toBeInTheDocument();
});

it('is switched on by a switch that says where it works', () => {
  const setOn = vi.fn();
  render(<BurntToggle burnt={{ on: false, setOn }} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Burnt ground (Scotland)' }));
  expect(setOn).toHaveBeenCalledWith(true);
});
