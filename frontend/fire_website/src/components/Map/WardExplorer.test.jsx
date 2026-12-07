import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config', () => ({ EVENTS_API_URL: '', EVENTS_DEMO_MODE: false, MAP_BASEMAP_ENABLED: false }));
vi.mock('./RiskMap', () => ({
  default: ({ forecastPeriod }) => <div data-testid="map" data-forecast={forecastPeriod ? forecastPeriod.lead : ''} />,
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
    if (!nextLead) setLayers([]);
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

describe('WardExplorer forecast colouring', () => {
  it('clears the forecast colouring when the period is unset and does not revive it for the next year', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Layers' }));
    const forecast = screen.getByRole('radio', { name: 'Annual forecast count' });
    const baseline = screen.getByRole('radio', { name: 'Baseline score' });

    await user.click(forecast);
    expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '1');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Forecast year' }), '0');
    expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '');
    expect(forecast).toBeDisabled();
    expect(baseline).toBeChecked();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Forecast year' }), '2');
    expect(screen.getByTestId('map')).toHaveAttribute('data-forecast', '');
    expect(baseline).toBeChecked();
    expect(forecast).not.toBeChecked();
  });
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
  await user.keyboard('{Escape}');
  expect(input).toHaveAttribute('aria-expanded', 'false');
  expect(input).not.toHaveAttribute('aria-activedescendant');

  await user.type(input, 'lin');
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
