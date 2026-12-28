import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

const cfg = vi.hoisted(() => ({
  EVENTS_API_URL: '', EVENTS_DEMO_MODE: false, MAP_BASEMAP_ENABLED: false,
  MAP_TILE_ATTRIBUTION: '', MAP_TILE_CONFIG_INCOMPLETE: false, MAP_TILE_SUBDOMAINS: [], MAP_TILE_URL: '',
}));
vi.mock('../../config', () => cfg);
vi.mock('./RiskMap', () => ({
  default: ({ activeBand, forecastPeriod, onShowCity }) => (
    <>
      <div data-testid="map" data-active-band={activeBand ?? ''} data-forecast={forecastPeriod?.lead ?? ''} />
      <button type="button" onClick={onShowCity}>Show all Glasgow</button>
    </>
  ),
}));

import WardExplorer from './WardExplorer';

const periods = [
  { lead: 1, months: 12, years: ['2026/2027'], label: 'FY 2026/2027' },
  { lead: 2, months: 24, years: ['2027/2028'], label: 'FY 2027/2028' },
];
const ward = (ward_id, ward_name, risk_score, forecast) => ({ properties: {
  ward_id, ward_name, risk_score,
  prediction: { period_unit: 'financial_year', projections: [{ lead: 2, financial_year: '2027/2028', forecast }] },
} });
const result = { status: 'ready', data: { features: [
  ward('w2', 'Linn', 50, 16), ward('w1', 'Anderston/City/Yorkhill', 46, 23), ward('w3', 'Govan', 58, null),
] } };

function Harness({ source = 'model', loaded = result, start = '' }) {
  const [lead, setLead] = useState(1);
  const [panel, setPanel] = useState('');
  const [layers, setLayers] = useState([]);
  const [chosen, setChosen] = useState(start);
  return (
    <WardExplorer
      result={loaded} dataSource={source} lead={lead} periods={periods}
      onSelectLead={(next) => {
        setLead(next);
        setLayers(next ? ['forecast'] : []);
      }}
      activePanel={panel} onChangePanel={setPanel} layers={layers}
      onChangeLayer={(layer, enabled) => setLayers(enabled ? [layer] : [])}
      overlayMonths={lead ? lead * 12 : 1} nightMode={false} onNightModeChange={() => {}} brand={() => null}
      selectedWardId={chosen}
      onSelectWard={(id, next = panel) => {
        setChosen(id);
        setPanel(next);
      }}
      getWardLink={() => 'https://example.test/'}
    />
  );
}

const timeline = () => screen.getByRole('slider', { name: 'Forecast timeline' });
const setYear = (value) => fireEvent.change(timeline(), { target: { value } });
const openMenu = (user) => user.click(screen.getByRole('button', { name: 'Menu' }));

afterEach(() => vi.unstubAllGlobals());

it('uses the native timeline to switch between annual colouring and baseline', () => {
  render(<Harness />);
  expect(timeline()).toHaveAttribute('aria-valuetext', 'Baseline');
  expect(timeline()).toHaveAttribute('max', '2');

  setYear('1');
  expect(timeline()).toHaveAttribute('aria-valuetext', 'FY 2026/27, annual estimate');
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '1');
  setYear('2');
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '2');
  setYear('0');
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '');
});

it('moves between the menu tabs by keyboard and gives focus back when it closes', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await openMenu(user);
  const layers = screen.getByRole('tab', { name: 'Layers' });
  expect(layers).toHaveAttribute('aria-selected', 'true');
  layers.focus();
  await user.keyboard('{ArrowRight}');
  const ranking = screen.getByRole('tab', { name: 'Ranking' });
  expect(ranking).toHaveFocus();
  expect(ranking).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel', { name: 'Ranking' })).toBeVisible();
  await user.keyboard('{Home}');
  expect(screen.getByRole('tab', { name: 'Ward' })).toHaveFocus();
  expect(screen.getByText('Choose a ward on the map to see its forecast and evidence.')).toBeVisible();
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
  expect(screen.queryByRole('tab')).not.toBeInTheDocument();
});

it('shows the chosen ward with the number its colour stands for, and marks its step in the key', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const figure = screen.getByTestId('ward-figure');
  const choice = screen.getByRole('combobox', { name: 'Ward' });
  expect(within(choice).getAllByRole('option').map((option) => option.textContent))
    .toEqual(['All Glasgow', 'Anderston/City/Yorkhill', 'Govan', 'Linn']);
  expect(figure).toHaveTextContent('Pick a ward on the map');

  await user.selectOptions(choice, 'w1');
  expect(figure).toHaveTextContent('46 baseline risk score out of 100');
  expect(screen.getByText('Anderston/City/Yorkhill, 46 out of 100.')).toHaveAttribute('role', 'status');
  expect(screen.getByText('44–51').closest('li')).toHaveTextContent('44–51 (the chosen ward)');

  setYear('2');
  expect(figure).toHaveTextContent('23 dwelling fires forecast for FY 2027/28');
  expect(screen.getByText('Anderston/City/Yorkhill, 23 dwelling fires forecast for FY 2027/28.')).toBeInTheDocument();
  expect(screen.getByText('15–29').closest('li')).toHaveTextContent('15–29 (the chosen ward)');

  await user.selectOptions(choice, 'w3');
  expect(figure).toHaveTextContent('estimate unavailable');
  await user.click(screen.getByRole('button', { name: 'Show all Glasgow' }));
  expect(choice).toHaveValue('');
});

it('keeps an explicit band above hover, and drops it with the measure or the data source', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Harness start="w1" />);
  await openMenu(user);
  await user.click(screen.getByRole('tab', { name: 'Layers' }));
  const map = screen.getByTestId('map');
  const band = (name) => screen.getByRole('button', { name });

  fireEvent.pointerOver(band('28–35 · No wards'), { pointerType: 'touch' });
  expect(map).toHaveAttribute('data-active-band', '');
  await user.hover(band('44–51'));
  expect(map).toHaveAttribute('data-active-band', 'ward-4');
  expect(band('44–51')).toHaveAttribute('aria-pressed', 'false');
  await user.click(band('52–100'));
  expect(band('52–100')).toHaveAttribute('aria-pressed', 'true');
  await user.hover(band('44–51'));
  expect(map).toHaveAttribute('data-active-band', 'ward-5');
  await user.click(band('52–100'));
  expect(band('52–100')).toHaveFocus();
  expect(map).toHaveAttribute('data-active-band', '');

  await user.click(band('52–100'));
  setYear('2');
  expect(map).toHaveAttribute('data-active-band', '');
  setYear('0');
  await user.click(band('52–100'));
  rerender(<Harness start="w1" source="mock" />);
  expect(map).toHaveAttribute('data-active-band', '');
});

it('closes the menu on a small screen when a ward is chosen from the ranking, and keeps it open beside the map', async () => {
  const user = userEvent.setup();
  const { unmount } = render(<Harness />);
  await openMenu(user);
  await user.click(screen.getByRole('tab', { name: 'Ranking' }));
  await user.click(screen.getByRole('button', { name: /^Govan/ }));
  expect(screen.getByRole('tab', { name: 'Ward' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('heading', { name: 'Govan' })).toBeVisible();
  unmount();

  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  render(<Harness />);
  await openMenu(user);
  await user.click(screen.getByRole('tab', { name: 'Ranking' }));
  await user.click(screen.getByRole('button', { name: /^Govan/ }));
  expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Ward' })).toHaveValue('w3');
  expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
});

it('says while wards load and offers to try again when they fail', async () => {
  const retry = vi.fn();
  const { rerender } = render(<Harness loaded={{ status: 'loading' }} />);
  expect(screen.getByText('Loading Glasgow wards…')).toHaveAttribute('role', 'status');
  expect(screen.queryByTestId('ward-figure')).not.toBeInTheDocument();
  rerender(<Harness loaded={{ status: 'error', error: 'Could not load Glasgow wards.', retry }} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load Glasgow wards.');
  await userEvent.setup().click(screen.getByRole('button', { name: 'Retry wards' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('says in the events layer description which events it shows', async () => {
  cfg.EVENTS_DEMO_MODE = true;
  try {
    render(<Harness />);
    await openMenu(userEvent.setup());
    expect(screen.getByRole('checkbox', { name: /Sample events/ }))
      .toHaveAccessibleName(/Only events over 1,000 expected people/);
  } finally {
    cfg.EVENTS_DEMO_MODE = false;
  }
});
