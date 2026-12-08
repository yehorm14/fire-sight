import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import Overview from './Overview';
import wardPaths from './overviewWardPaths.json';

const [first, second, third, missing, tied] = Object.keys(wardPaths).sort();
const wards = [
  [second, 'Second ward', 60, 10, 30],
  [first, 'First ward', 30, 20, 14],
  [third, 'Measured zero', 25, 0, 0],
  [missing, 'Unreported ward', 58, null, null],
  [tied, 'Tied ward', 51, null, 30],
].map(([ward_id, ward_name, risk_score, firstCount, secondCount]) => ({
  properties: {
    ward_id, ward_name, risk_score,
    prediction: {
      period_unit: 'financial_year',
      projections: [
        { lead: 1, financial_year: '2026/2027', forecast: firstCount },
        { lead: 2, financial_year: '2027/2028', forecast: secondCount },
      ],
    },
  },
}));
const periods = [
  { lead: 1, years: ['2026/2027'] },
  { lead: 2, years: ['2027/2028'] },
];
const props = {
  dataSource: 'model', periods, wardResult: { status: 'ready', data: { features: wards } },
  modelStatus: { status: 'ready' },
};
const ranking = () => within(screen.getByRole('region', { name: 'Top five wards' })).getAllByRole('button');

it('redraws the preview and ranking with actual counts, deterministic ties and missing values', () => {
  const { rerender } = render(<Overview {...props} lead={1} selectedPeriod={periods[0]} periodTitle="FY 2026/27" />);
  expect(ranking().map((button) => button.textContent)).toEqual([
    'First ward20 fires→', 'Second ward10 fires→', 'Measured zero0 fires→',
  ]);
  expect(screen.getByRole('button', { name: /First ward: 20 dwelling fires/ })).toHaveAttribute('fill', '#3987bc');
  expect(screen.getByRole('button', { name: /Unreported ward: Estimate unavailable/ })).toHaveClass('overview-ward-unavailable');
  expect(screen.getByRole('button', { name: /Measured zero: 0 dwelling fires/ })).toHaveAttribute('fill', '#c6d9e8');
  const bands = within(screen.getByRole('list', { name: 'Forecast count bands' })).getAllByRole('listitem');
  expect(bands.map((band) => band.textContent.replace(/ · No wards$/, ''))).toEqual([
    '0', '1–14', '15–29', '30 or more', 'Unavailable',
  ]);

  rerender(<Overview {...props} lead={2} selectedPeriod={periods[1]} periodTitle="FY 2027/28" />);
  expect(ranking().map((button) => button.textContent)).toEqual([
    'Second ward30 fires→', 'Tied ward30 fires→', 'First ward14 fires→', 'Measured zero0 fires→',
  ]);
  expect(screen.getByRole('button', { name: /Second ward: 30 dwelling fires/ })).toHaveAttribute('fill', '#184785');
  expect(screen.getAllByText(/Estimated dwelling fires · FY 2027\/28/)).toHaveLength(2);

  rerender(<Overview {...props} lead={0} nightMode />);
  expect(screen.getByRole('main')).toHaveClass('night-mode');
  expect(ranking()[0]).toHaveAccessibleName('Open Second ward on the map, 60 out of 100');
  expect(screen.getByRole('button', { name: /Second ward: 60 out of 100/ })).toHaveAttribute('fill', '#a63a66');
});

it('labels a ward on focus and opens it with Enter, Space or click', async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<Overview {...props} onExplore={open} lead={2} selectedPeriod={periods[1]} periodTitle="FY 2027/28" />);

  const preview = screen.getByRole('button', { name: /Unreported ward: Estimate unavailable/ });
  act(() => preview.focus());
  expect(screen.getByText('Unreported ward', { selector: '.overview-ward-readout strong' })).toBeVisible();
  await user.keyboard('{Enter} ');
  await user.click(preview);
  expect(open.mock.calls).toEqual([[missing], [missing], [missing]]);
});

it('explains sample preview limits and opens methodology in place', async () => {
  const user = userEvent.setup();
  render(<Overview {...props} dataSource="mock" lead={6} />);
  expect(screen.getByRole('combobox', { name: 'Sample period' })).toHaveAccessibleDescription(/preview shows sample baseline scores/i);
  expect(ranking()[0]).toHaveAccessibleName('Open Second ward on the map, 60 out of 100');
  expect(screen.getByText(/sample data for demonstration/i)).toHaveClass('overview-status-warning');
  await user.click(screen.getByText('How forecasts work'));
  expect(screen.getByText(/prediction intervals were withheld/i)).toBeVisible();
  expect(screen.getByRole('link', { name: /forecast release and sources on GitHub/i })).toHaveAttribute('rel', 'noopener noreferrer');
});

it('keys the legend to displayed polygons, including an omitted ward', () => {
  const features = Object.keys(wardPaths).slice(0, -1).map((wardId) => ({
    properties: { ward_id: wardId, ward_name: wardId, risk_score: 45 },
  }));
  features.push({ properties: { ward_id: 'no-boundary', ward_name: 'Unknown geometry', risk_score: 99 } });
  const { container } = render(<Overview {...props} lead={0}
    wardResult={{ status: 'ready', data: { features } }} />);

  const legend = within(screen.getByRole('list', { name: 'Ward baseline score bands' }));
  expect(legend.getByText('Unavailable', { exact: true })).toBeVisible();
  expect(legend.getByText('52–100 · No wards', { exact: true })).toBeVisible();
  const missingShape = container.querySelector('svg path.overview-ward-unavailable');
  expect(missingShape).toHaveAttribute('aria-hidden', 'true');
  expect(missingShape).not.toHaveAttribute('tabindex');
  expect(container.querySelectorAll('svg path[role="button"]')).toHaveLength(22);
});
