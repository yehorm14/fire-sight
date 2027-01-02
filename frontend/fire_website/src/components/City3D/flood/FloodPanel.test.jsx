import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cityStyle } from '../cityStyle';
import { SourcesContext } from '../credits/useSources';
import { floodsFixture, wardTextFixture } from '../testData';
import { useCityLocation } from '../useCityLocation';
import FloodKey from './FloodKey';
import { FloodChoices, FloodDetail } from './FloodPanel';
import { floodLayer } from './floodLayer';
import { useFlood } from './useFlood';

const INDICATIVE = 'The information shown in the flood maps is indicative.';
const sources = {
  floods: { limits: [INDICATIVE, "SEPA's wording ends here.", 'A note by Fire Sight.'] },
  wards_text: { limits: ['The counts are of building footprints, not of homes.'] },
};
const ready = { status: 'ready', data: wardTextFixture };
const respond = (body) => vi.fn(async () => ({ ok: true, json: async () => body, headers: new Headers() }));

// As the menu shows them: the choices among its switches, the detail once there is a scenario.
function FloodPanel({ flood, ...rest }) {
  return (
    <>
      <FloodChoices flood={flood} />
      {flood.scenario && <FloodDetail flood={flood} {...rest} />}
    </>
  );
}

function Harness({ wardText = ready, onShow = null, mapErrors = new Set() }) {
  const { entry, update } = useCityLocation();
  const flood = useFlood({ entry, update, wardText, wanted: true });
  return (
    <SourcesContext.Provider value={sources}>
      <FloodPanel flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />
    </SourcesContext.Provider>
  );
}
const source = () => screen.getByRole('combobox', { name: 'Flood map' });
const likelihood = () => screen.getByRole('combobox', { name: 'Likelihood' });
const choose = (select, name) => fireEvent.change(select, { target: { value: within(select).getByRole('option', { name }).value } });
const openList = (summary) => {
  const details = screen.getByText(summary).closest('details');
  details.open = true;
  fireEvent(details, new Event('toggle'));
};

beforeEach(() => {
  window.history.replaceState(null, '', '/?view=3d');
  vi.stubGlobal('fetch', respond(floodsFixture));
});
afterEach(() => vi.unstubAllGlobals());

it('starts off, keeps the chosen likelihood and writes the scenario to the URL', async () => {
  render(<Harness />);
  expect(await screen.findByRole('combobox', { name: 'Flood map' })).toHaveDisplayValue('Off');
  // The likelihood means nothing without a source, so it is asked for only once there is one.
  expect(screen.queryByRole('combobox', { name: 'Likelihood' })).not.toBeInTheDocument();
  choose(source(), 'River flooding');
  choose(likelihood(), 'Low likelihood');
  expect(window.location.search).toContain('flood=river-low');
  choose(source(), 'Off');
  expect(window.location.search).not.toContain('flood=');
  choose(source(), 'River flooding');
  expect(window.location.search).toContain('flood=river-low');
  choose(likelihood(), 'High likelihood');
  expect(window.location.search).toContain('flood=river-high');
});

it("gives SEPA's definition, version, date, licence, credit and limits", async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=surface-water-medium');
  render(<Harness />);
  expect(await screen.findByText(/Fixture definition of medium likelihood\./)).toBeInTheDocument();
  expect(screen.getByText(/SEPA version fixture\. Issue date: 2000-01-01\./)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Open Government Licence v3.0' })).toBeInTheDocument();
  expect(screen.getByText('Fixture attribution.')).toBeInTheDocument();
  expect(screen.getByText(INDICATIVE).closest('details')).toContainElement(screen.getByText("Limits of SEPA's flood maps"));
  expect(screen.getByText("Limits of SEPA's flood maps")).toBeInTheDocument();
  expect(screen.getByText(/about 70% of the area/)).toBeInTheDocument();
});

it("marks SEPA's own missing word without changing the quote", async () => {
  const definition = 'A flood event is likely to occur in the defined on average once in every two hundred years (1:200).';
  vi.stubGlobal('fetch', respond({
    ...floodsFixture, scenarios: floodsFixture.scenarios.map((item) => ({ ...item, definition })),
  }));
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  render(<Harness />);
  expect(await screen.findByText(/SEPA's definition/))
    .toHaveTextContent('likely to occur in the defined [sic] on average once in every two hundred years (1:200).');
});

it("shows SEPA's attribution statements of the source on the map, word for word, and none for another", async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=surface-water-medium');
  render(<Harness />);
  const summary = await screen.findByText("SEPA's attribution statements for surface water & small watercourses flood maps");
  const details = summary.closest('details');
  expect(details).toHaveTextContent("From SEPA's Fixture water document, 2025-02-05.");
  expect(details).toHaveTextContent('Fixture required line.');
  expect(details).toHaveTextContent('Fixture water holder (PDF page 7 to 8): Fixture first line. Fixture second line.');
  // SEPA's own document is linked outside the closed list.
  const link = screen.getByRole('link', { name: "SEPA's Fixture water document, 2025-02-05 (PDF)" });
  expect(link).toHaveAttribute('href', '/fixture-water.pdf');
  expect(details).not.toContainElement(link);
  expect(screen.queryByText(/Fixture river holder/)).not.toBeInTheDocument();
});

it('says a credit is incomplete only while its source is there without its statements', async () => {
  const { unmount } = render(<Harness />);
  await screen.findByRole('combobox', { name: 'Flood map' });
  choose(source(), 'Coastal flooding');
  expect(screen.getByText("The credit for coastal flooding is incomplete: SEPA's attribution statements for it are not carried."))
    .toBeInTheDocument();
  expect(screen.queryByText(/SEPA's attribution statements for coastal/)).not.toBeInTheDocument();
  unmount();
  vi.stubGlobal('fetch', respond({ ...floodsFixture, scenarios: floodsFixture.scenarios.filter(({ source }) => source !== 'coastal') }));
  window.history.replaceState(null, '', '/?view=3d&flood=coastal-high');
  render(<Harness />);
  expect(await screen.findByRole('combobox', { name: 'Flood map' })).toHaveDisplayValue('Off');
  expect(screen.queryByRole('option', { name: 'Coastal flooding' })).not.toBeInTheDocument();
  expect(screen.queryByText(/coastal/i)).not.toBeInTheDocument();
});

it('lists the touched blocks and streets and shows one on the map', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  const onShow = vi.fn();
  render(<Harness onShow={onShow} />);
  expect(await screen.findByTestId('flood-count'))
    .toHaveTextContent("SEPA's map shows this extent touching 1 building block in Anderston/City/Yorkhill.");
  openList('Blocks listed (1)');
  expect(screen.getByText('21.5 m average, no named street within 50 m (NS56NE_2)')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show on map: NS56NE_2' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ uid: 'NS56NE_2', lat: 55.8583 }));
  // Beside the list, not only inside the closed limits.
  expect(screen.getByText('A road on a bridge over the extent counts as touched.').closest('details')).toBeNull();
  openList('Streets listed (1)');
  expect(screen.getByText('Broomielaw')).toBeInTheDocument();
  expect(screen.getByText('Limits of the flood lists')).toBeInTheDocument();
});

it('gives the full count beside the listed ones and says street names are missing', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  const data = {
    ...wardTextFixture,
    streets: { included: false, reason: 'Street names are not included.', max_distance_m: null },
    floods: { 'river-high': { blocks_touched: 941, blocks: Array(200).fill(0).map((_, i) => `NS_${i}`), streets_touched: null, streets: null } },
  };
  render(<Harness wardText={{ status: 'ready', data }} onShow={() => {}} />);
  expect(await screen.findByTestId('flood-count'))
    .toHaveTextContent('941 building blocks in Anderston/City/Yorkhill. The first 200 are listed, tallest first, of 941. The map marks only the listed blocks.');
  expect(screen.getByText('Blocks listed (first 200 of 941)')).toBeInTheDocument();
  expect(screen.getByText('Street names are not included.')).toBeInTheDocument();
  expect(screen.queryByText(/named street/)).not.toBeInTheDocument();
});

it('says not compared, never zero, when the ward has no entry for the scenario', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=coastal-low');
  render(<Harness />);
  expect(await screen.findByText(/was not compared/)).toBeInTheDocument();
  expect(screen.queryByTestId('flood-count')).not.toBeInTheDocument();
});

it('offers Retry when the ward list fails, with no empty list', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  const retry = vi.fn();
  render(<Harness wardText={{ status: 'error', retry }} mapErrors={new Set(['flood-high'])} />);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('flood lists for this ward could not load');
  fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalled();
  expect(screen.queryByText(/^Blocks listed/)).not.toBeInTheDocument();
  expect(screen.queryByTestId('flood-count')).not.toBeInTheDocument();
  expect(screen.getByText(/flood extent tiles could not load/)).toBeInTheDocument();
});

it('keys the map with the scenario and says which blocks are blue', () => {
  const [scenario] = floodsFixture.scenarios;
  const many = {
    ...wardTextFixture,
    floods: { 'river-high': { blocks_touched: 412, blocks: Array(200).fill('NS56NE_2') } },
  };
  const key = (data) => (
    <SourcesContext.Provider value={sources}>
      <FloodKey scenario={scenario} wardText={{ data }} nightMode={false} />
    </SourcesContext.Provider>
  );
  const { rerender } = render(key(many));
  const card = screen.getByRole('group', { name: 'Flood map key' });
  expect(card).toHaveTextContent("SEPA's map shows: River flooding, high likelihood");
  expect(card).toHaveTextContent('Blue blocks: listed blocks in Anderston/City/Yorkhill only (200 of 412 touched).');
  expect(card).toHaveTextContent(INDICATIVE);
  // SEPA's required line is on the key itself, with nothing to open.
  expect(card).toHaveTextContent('Fixture required line.');
  expect(card.querySelector('details')).toBeNull();
  expect(within(card).getByRole('link', { name: "SEPA's attribution Statements (PDF)" })).toHaveAttribute('href', '/fixture.pdf');
  rerender(key(wardTextFixture));
  expect(card).toHaveTextContent('listed blocks in Anderston/City/Yorkhill only.');
  rerender(key({ ...wardTextFixture, floods: { 'river-high': { blocks_touched: 0, blocks: [] } } }));
  expect(card).toHaveTextContent("No blocks are marked: SEPA's map shows this extent touching none");
  rerender(key(undefined));
  expect(card).toHaveTextContent('No blocks are marked.');
});

it('offers Retry when floods.json fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, headers: new Headers() })));
  render(<Harness />);
  expect(await screen.findByRole('alert')).toHaveTextContent('no flood extents are shown');
  vi.stubGlobal('fetch', respond(floodsFixture));
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('combobox', { name: 'Flood map' })).toBeInTheDocument();
});

it('draws only the chosen source over the streets and flags the listed blocks', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  const { result } = renderHook(() => useFlood({ entry: { flood: 'river-high' }, update: () => {}, wardText: ready, wanted: true }));
  await vi.waitFor(() => expect(result.current.mapState).not.toBeNull());
  const state = { flood: result.current.mapState, nightMode: false };
  expect(floodLayer.flaggedBlocks(state)).toEqual(['NS56NE_2']);
  expect(floodLayer.sources(state)['flood-high'].tiles[0])
    .toBe(`${window.location.origin}/data/city3d/floods/high/{z}/{x}/{y}.pbf`);
  expect(floodLayer.layers(state).overStreets).toEqual([expect.objectContaining({ source: 'flood-high', 'source-layer': 'river' })]);
  expect(floodLayer.sources({ flood: null })).toEqual({});
  const wards = { type: 'FeatureCollection', features: [] };
  const ids = cityStyle({ ...state, wards, year: { year: '2025/2026', forecast: false }, wardId: null, traffic: null }, null)
    .layers.map(({ id }) => id);
  expect(ids.indexOf('flood-extent')).toBeLessThan(ids.indexOf('buildings'));
});

it('gives failed flood tiles a Retry that draws from a new source and clears the notice', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  function Probe({ mapErrors }) {
    const { entry, update } = useCityLocation();
    const flood = useFlood({ entry, update, wardText: ready, wanted: true });
    return (
      <SourcesContext.Provider value={sources}>
        <output data-testid="source-id">{flood.mapState?.sourceId}</output>
        <FloodPanel flood={flood} wardText={ready} mapErrors={mapErrors} onShow={null} />
      </SourcesContext.Provider>
    );
  }
  const { rerender } = render(<Probe mapErrors={new Set(['flood-high'])} />);
  const retry = await screen.findByRole('button', { name: 'Retry the flood tiles' });
  expect(screen.getByTestId('source-id')).toHaveTextContent('flood-high');
  retry.focus();
  fireEvent.click(retry);
  // Failures are noted against a tile source, and the retry makes a new one: the notice goes at once.
  expect(screen.getByTestId('source-id')).toHaveTextContent('flood-high-1');
  rerender(<Probe mapErrors={new Set(['flood-high'])} />);
  expect(screen.queryByText(/flood extent tiles could not load/)).not.toBeInTheDocument();
  // If the new tiles fail too, the notice is back, and so is the Retry.
  rerender(<Probe mapErrors={new Set(['flood-high-1'])} />);
  expect(screen.getByRole('button', { name: 'Retry the flood tiles' })).toBeInTheDocument();
});

it('draws a retry from the new tile source', async () => {
  const { result } = renderHook(() => useFlood({ entry: { flood: 'river-high' }, update: () => {}, wardText: ready, wanted: true }));
  await vi.waitFor(() => expect(result.current.mapState).not.toBeNull());
  act(() => result.current.retryTiles());
  const state = { flood: result.current.mapState, nightMode: false };
  expect(floodLayer.sources(state)).toHaveProperty('flood-high-1');
  expect(floodLayer.sources(state)).not.toHaveProperty('flood-high');
  expect(floodLayer.layers(state).overStreets[0].source).toBe('flood-high-1');
});

it('does not bring back an old tile failure after the likelihood changes, by a choice or by Back', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  render(<Harness mapErrors={new Set(['flood-high'])} />);
  const notice = () => screen.queryByText(/flood extent tiles could not load/);
  await screen.findByRole('combobox', { name: 'Flood map' });
  expect(notice()).toBeInTheDocument();
  choose(likelihood(), 'Low likelihood');
  choose(likelihood(), 'High likelihood');
  expect(notice()).not.toBeInTheDocument();
});

it('uses a new tile source after Back or Forward changes the likelihood', async () => {
  let entry = { flood: 'river-high' };
  const { result, rerender } = renderHook(() => useFlood({ entry, update: () => {}, wardText: ready, wanted: true }));
  await vi.waitFor(() => expect(result.current.mapState?.sourceId).toBe('flood-high'));
  entry = { flood: 'river-low' };
  rerender();
  entry = { flood: 'river-high' };
  rerender();
  expect(result.current.mapState.sourceId).toBe('flood-high-2');
});

it('uses a new tile source each time floods are switched off, so an old failure is not shown again', async () => {
  window.history.replaceState(null, '', '/?view=3d&flood=river-high');
  render(<Harness mapErrors={new Set(['flood-high'])} />);
  expect(await screen.findByText(/flood extent tiles could not load/)).toBeInTheDocument();
  choose(source(), 'Off');
  choose(source(), 'River flooding');
  expect(screen.queryByText(/flood extent tiles could not load/)).not.toBeInTheDocument();
});
