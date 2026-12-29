import { readFileSync } from 'node:fs';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { cellsAround } from '../useCells';
import EssentialCard from './EssentialCard';
import { EssentialsToggle, NearestEssentials } from './EssentialsPanel';
import { ESSENTIAL_SIGNS, essentialImage } from './essentialSigns';
import { KINDS, describe as wordsFor, nearestOf, shapesOf } from './essentials';
import { essentialsLayer } from './essentialsLayer';
import { useEssentials } from './useEssentials';

const CENTRE = [-4.25, 55.86];
const index = JSON.parse(readFileSync('public/data/places/index.json', 'utf8'));
const rows = [
  [0, -4.251, 55.861, 'Rose Court Care Home'], [1, -4.26, 55.87, 'Hill Primary School', 'Primary', 1521], [1, -4.2, 55.86, 'Low School'],
  [3, -4.24, 55.86, 'M8 Services', 'Shell', true], [4, -4.1, 55.86, 'Big Battery', false, 320], [2, -2.1, 57.15, 'Far Ambulance Station'],
  [5, -4.23, 55.86, 'North Point', 22],
];
const data = shapesOf(rows, index.kinds);
const at = (name) => data.features.find(({ properties }) => properties.name === name);
const sites = { data: { features: [{ properties: { kind: 'fire', name: 'Cowcaddens' }, geometry: { coordinates: [-4.26, 55.87] } }] } };

afterEach(() => vi.unstubAllGlobals());

it('knows every kind of the files, each with a sign', () => {
  expect(index.kinds).toEqual(KINDS.map(({ id }) => id));
  expect(ESSENTIAL_SIGNS).toEqual(KINDS.map(({ id }) => `essential-${id}`));
  expect([essentialImage('sign-fire'), essentialImage('essential-other')]).toEqual([null, null]);
});

it('finds the file a place is in, and the ones around it', () => {
  const cells = cellsAround(CENTRE, index.zoom);
  expect(cells).toHaveLength(9);
  const middle = JSON.parse(readFileSync(`public/data/places/cells/${cells[4]}.json`, 'utf8'));
  expect(middle.some(([, lon, lat]) => Math.abs(lon - CENTRE[0]) < 0.02 && Math.abs(lat - CENTRE[1]) < 0.02)).toBe(true);
});

it('says what each place is', () => {
  expect(data.features.map(({ properties }) => wordsFor(properties))).toEqual([
    'Care home', 'Primary school, 1,521 pupils', 'School', 'Fuel station on a motorway, Shell', 'Battery storage site, 320 MW, being built', 'Ambulance station', 'Block of flats, 22 floors',
  ]);
  expect(wordsFor({ kind: 'care', beds: 45 })).toBe('Care home, 45 beds');
  expect(wordsFor({ kind: 'care', beds: 1 })).toBe('Care home, 1 bed');
  expect(wordsFor({ kind: 'care', beds: 0 })).toBe('Care home');
  expect(wordsFor({ kind: 'care', beds: 1126, homes: 12 })).toBe('12 care homes at one postcode, 1,126 beds in all');
  expect(wordsFor({ kind: 'flats' })).toBe('Block of flats, 18 m tall or more');
  expect(wordsFor({ kind: 'fuel', name: 'Esso', brand: 'Esso' })).toBe('Fuel station');
});

it('lists the nearest of a kind, and none that the files could have missed a nearer one for', () => {
  expect(nearestOf(data, 'school', CENTRE, 5).map(({ name }) => name)).toEqual(['Hill Primary School', 'Low School']);
  expect(nearestOf(data, 'ambulance', CENTRE, 5)).toEqual([]);
  expect(nearestOf(null, 'care', CENTRE, 5)).toEqual([]);
});

it('draws nothing while off, and names only with the glyphs of the street style', () => {
  expect([essentialsLayer.sources({ essentials: null }), essentialsLayer.layers({ essentials: null })]).toEqual([{}, {}]);
  const [plain] = essentialsLayer.layers({ essentials: 'x', hasStreets: false }).labels;
  const [named] = essentialsLayer.layers({ essentials: 'x', hasStreets: true }).labels;
  expect([plain.layout['text-field'], named.layout['text-field'].at(-1)]).toEqual([undefined, ['case', ['==', ['get', 'name'], 'Tall block of flats'], '', ['get', 'name']]]);
  expect(Object.keys(essentialsLayer.pickable)).toEqual([named.id]);
});

it('says on the card where a place comes from and which fire station is nearest', () => {
  const onShow = vi.fn();
  render(<EssentialCard place={{ ...at('Rose Court Care Home').properties, at: CENTRE }} sites={sites} onClose={() => {}} onShow={onShow} />);
  expect(screen.getByRole('heading', { name: 'Rose Court Care Home' })).toBeInTheDocument();
  expect(screen.getByText(/some care homes are missing/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cowcaddens' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cowcaddens' }));
});

it('says that a care home in England is on the regulator\'s register, and that its sign is not at the door', () => {
  const [{ properties }] = shapesOf([[0, -1.5, 53.8, 'Rose Court', 0]], index.kinds).features;
  render(<EssentialCard place={{ ...properties, at: CENTRE }} sites={{}} onClose={() => {}} />);
  expect(screen.getByText(/Care Quality Commission.*middle of its postcode/)).toBeInTheDocument();
  expect(screen.queryByText(/food hygiene/)).toBeNull();
});

it('tells the government\'s own list of schools from the open map', () => {
  const { rerender } = render(<EssentialCard place={{ ...at('Hill Primary School').properties, at: CENTRE }} sites={{}} onClose={() => {}} />);
  expect(screen.getByText(/list of publicly funded schools/)).toBeInTheDocument();
  rerender(<EssentialCard place={{ ...at('Low School').properties, at: CENTRE }} sites={{}} onClose={() => {}} />);
  expect(screen.getByText(/From open maps/)).toBeInTheDocument();
});

it('says that the floors of a block of flats come from the open map, and nothing about how safe it is', () => {
  const [{ properties }] = shapesOf([[5, -1.5, 53.8, 'North Point', 22]], index.kinds).features;
  render(<EssentialCard place={{ ...properties, at: CENTRE }} sites={{}} onClose={() => {}} />);
  expect(screen.getByText('Block of flats, 22 floors')).toBeInTheDocument();
  expect(screen.getByText(/open maps.*many tall blocks are missing.*nothing about its walls or how safe it is/i)).toBeInTheDocument();
});

it('lists them for those who do not use the map, with a switch', () => {
  const [onShow, setOn] = [vi.fn(), vi.fn()];
  render(<><EssentialsToggle essentials={{ on: false, setOn }} /><NearestEssentials essentials={{ status: 'ready', data }} centre={CENTRE} onShow={onShow} /></>);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Care homes, schools and other key places' }));
  expect(setOn).toHaveBeenCalledWith(true);
  fireEvent.click(screen.getByRole('button', { name: 'M8 Services', hidden: true }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ kind: 'fuel', name: 'M8 Services', at: [-4.24, 55.86] }));
  expect(screen.getByText('None listed within 15 km.')).toBeInTheDocument();
});

it('reads only the files around the middle, keeps them, and can try again', async () => {
  let works = false;
  const json = (body) => ({ ok: true, json: async () => body, headers: new Headers() });
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('index.json')) return json(index);
    return works ? json(JSON.parse(readFileSync(`public${url}`, 'utf8'))) : { ok: false };
  });
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const use = (props) => useEssentials({ update: vi.fn(), centre: CENTRE, ...props });
  const { result, rerender } = renderHook(use, { initialProps: { entry: { essentials: null } } });
  expect(fetch).not.toHaveBeenCalled();
  rerender({ entry: { essentials: '1' } });
  await waitFor(() => expect(result.current.status).toBe('error'));
  works = true;
  result.current.retry();
  await waitFor(() => expect(result.current.status).toBe('ready'));
  expect(result.current.data.features.length).toBeGreaterThan(300);
  const { mapState } = result.current;
  const asked = fetch.mock.calls.length;
  rerender({ entry: { essentials: '1' }, centre: [CENTRE[0] + 0.001, CENTRE[1]] });
  expect([result.current.status, result.current.mapState, fetch.mock.calls.length]).toEqual(['ready', mapState, asked]);
  rerender({ entry: { essentials: null } });
  expect(result.current.mapState).toBeNull();
});
