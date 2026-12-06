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
