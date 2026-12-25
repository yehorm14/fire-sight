import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';

const cfg = vi.hoisted(() => ({ EVENTS_API_URL: '', EVENTS_DEMO_MODE: false, MAP_BASEMAP_ENABLED: false }));
vi.mock('../../config', () => cfg);
vi.mock('./RiskMap', () => ({
  default: ({ forecastPeriod, options }) => (
    <>
      <div data-testid="map" data-forecast={forecastPeriod?.lead ?? ''} />
      {options}
    </>
  ),
}));

import WardExplorer from './WardExplorer';

const periods = [
  { lead: 1, months: 12, years: ['2026/2027'], label: 'FY 2026/2027' },
  { lead: 2, months: 24, years: ['2027/2028'], label: 'FY 2027/2028' },
];
const result = {
  status: 'ready',
  data: { features: [{ properties: { ward_id: 'w1', ward_name: 'Linn', risk_score: 50 } }] },
};

function Harness() {
  const [lead, setLead] = useState(1);
  const [panel, setPanel] = useState('');
  const [layers, setLayers] = useState([]);
  function selectLead(nextLead) {
    setLead(nextLead);
    setLayers(nextLead ? ['forecast'] : []);
  }
  return (
    <WardExplorer
      result={result}
      dataSource="model"
      lead={lead}
      periods={periods}
      onSelectLead={selectLead}
      activePanel={panel}
      onChangePanel={setPanel}
      layers={layers}
      onChangeLayer={(layer, enabled) => setLayers(enabled ? [layer] : [])}
      overlayMonths={lead ? lead * 12 : 1}
      nightMode={false}
      selectedWardId=""
      onSelectWard={() => {}}
    />
  );
}

it('uses the native timeline to switch between annual colouring and baseline', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(screen.getByRole('button', { name: 'Map options' }));
  const timeline = screen.getByRole('slider', { name: 'Forecast timeline' });
  expect(timeline).toHaveAttribute('aria-valuetext', 'Baseline');
  expect(document.getElementById(timeline.getAttribute('list')).options).toHaveLength(3);

  fireEvent.change(timeline, { target: { value: '1' } });
  expect(timeline).toHaveAttribute('aria-valuetext', 'FY 2026/27, annual estimate');
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '1');
  fireEvent.change(timeline, { target: { value: '2' } });
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '2');
  fireEvent.change(timeline, { target: { value: '0' } });
  expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '');
});

it('changes sheet size by button and keeps keyboard focus on the chosen tab', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const opener = screen.getByRole('button', { name: 'Map options' });
  await user.click(opener);
  const options = screen.getByRole('complementary', { name: 'Map options' });
  expect(options).toHaveAttribute('data-snap', 'half');
  const full = screen.getByRole('button', { name: 'Expand map options to full' });
  await user.click(full);
  expect(options).toHaveAttribute('data-snap', 'full');
  expect(full).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Collapse map options to peek' }));
  expect(options).toHaveAttribute('data-snap', 'peek');
  await user.click(screen.getByRole('button', { name: 'Expand map options to half' }));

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
  await user.keyboard('{Escape}');
  expect(opener).toHaveFocus();
});

it('navigates matching wards without moving focus into the popup', async () => {
  const user = userEvent.setup();
  const choose = vi.fn();
  const data = { status: 'ready', data: { features: ['Calton', 'Linn', 'Maryhill'].map((ward_name, index) => ({
    properties: { ward_id: 'w' + index, ward_name, risk_score: 42 + index },
  })) } };
  render(<WardExplorer result={data} periods={periods} lead={1} onSelectWard={choose} />);
  const input = screen.getByRole('combobox', { name: 'Find a ward' });
  await user.click(screen.getByRole('button', { name: 'Browse wards' }));
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getAllByRole('option').filter((option) => option.id.startsWith('ward-option-'))).toHaveLength(3);

  await user.keyboard('{ArrowDown}{ArrowDown}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w1');
  await user.keyboard('{ArrowUp}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w0');
  await user.keyboard('{End}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w2');
  await user.keyboard('{Home}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w0');
  expect(input).toHaveFocus();
  expect(screen.getByText('3 wards found.')).toHaveAttribute('role', 'status');
  await user.keyboard('{Escape}');
  expect(input).toHaveAttribute('aria-expanded', 'false');
  expect(input).not.toHaveAttribute('aria-activedescendant');

  await user.type(input, 'lin');
  expect(screen.getByText('1 ward found.')).toHaveAttribute('role', 'status');
  await user.keyboard('{ArrowDown}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w1');
  await user.keyboard('{Enter}');
  expect(choose).toHaveBeenCalledWith('w1');
  expect(input).toHaveAttribute('aria-expanded', 'false');

  await user.keyboard('{ArrowUp}');
  expect(input).toHaveAttribute('aria-activedescendant', 'ward-option-w2');
  await user.tab();
  expect(input).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Browse wards' })).toHaveFocus();
});

it('leads a long ward card with its year and estimate and wraps the name after slashes', () => {
  const ward = {
    ward_id: 'S13002976', ward_name: 'Anderston/City/Yorkhill', risk_score: 46,
    prediction: { period_unit: 'financial_year', projections: [{ lead: 2, financial_year: '2027/28', forecast: 23 }] },
  };
  render(
    <WardExplorer
      result={{ status: 'ready', data: { features: [{ properties: ward }] } }}
      dataSource="model" lead={2} periods={periods} onSelectLead={() => {}}
      activePanel="ward" onChangePanel={() => {}} layers={['forecast']} onChangeLayer={() => {}}
      overlayMonths={24} nightMode={false} selectedWardId={ward.ward_id} onSelectWard={() => {}}
      getWardLink={() => 'https://example.test/'}
    />,
  );

  const heading = screen.getByRole('heading', { name: 'Anderston/City/Yorkhill' });
  expect(heading.querySelectorAll('wbr')).toHaveLength(2);
  expect(heading.innerHTML).toBe('Anderston/<wbr>City/<wbr>Yorkhill');

  // The summary right after the heading carries the year and estimate.
  expect(heading.parentElement.querySelector('.explorer-peek-summary'))
    .toHaveTextContent('FY 2027/28 · 23 dwelling fires');

  // Sharing follows the headline forecast instead of preceding it.
  const forecast = screen.getByText('23', { selector: '.explorer-forecast-figure' });
  const copy = screen.getByRole('button', { name: 'Copy link' });
  expect(forecast.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(copy.compareDocumentPosition(screen.getByRole('button', { name: 'Show evidence' }))
    & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
});

it('says in the events layer description which events it shows', async () => {
  cfg.EVENTS_DEMO_MODE = true;
  try {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Map options' }));
    expect(screen.getByRole('checkbox', { name: /Sample events/ }))
      .toHaveAccessibleName(/Only events over 1,000 expected people/);
  } finally {
    cfg.EVENTS_DEMO_MODE = false;
  }
});
