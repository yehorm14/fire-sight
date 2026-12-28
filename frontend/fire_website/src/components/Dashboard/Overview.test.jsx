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
    'First ward20', 'Second ward10', 'Measured zero0',
  ]);
  expect(screen.getByRole('button', { name: /First ward: 20 dwelling fires/ })).toHaveAttribute('fill', '#d43a26');
  expect(screen.getByRole('button', { name: /Unreported ward: Estimate unavailable/ })).toHaveClass('overview-ward-unavailable');
  expect(screen.getByRole('button', { name: /Measured zero: 0 dwelling fires/ })).toHaveAttribute('fill', '#fde4d3');
  const bands = within(screen.getByRole('list', { name: 'Forecast count bands' })).getAllByRole('listitem');
  expect(bands.map((band) => band.textContent)).toEqual(['30+ or more', '15–29', '1–14', '0']);
  expect(screen.getByText('Grey: no figure')).toBeInTheDocument();

  rerender(<Overview {...props} lead={2} selectedPeriod={periods[1]} periodTitle="FY 2027/28" />);
  expect(ranking().map((button) => button.textContent)).toEqual([
    'Second ward30', 'Tied ward30', 'First ward14', 'Measured zero0',
  ]);
  expect(screen.getByRole('button', { name: /Second ward: 30 dwelling fires/ })).toHaveAttribute('fill', '#7d0b1f');
  expect(screen.getByText('Dwelling fires expected in each ward in FY 2027/28.')).toBeInTheDocument();

  rerender(<Overview {...props} lead={0} nightMode />);
  expect(screen.getByRole('main').parentElement).toHaveClass('night-mode');
  expect(ranking()[0]).toHaveAccessibleName('Open Second ward on the map, 60 out of 100');
  expect(screen.getByRole('button', { name: /Second ward: 60 out of 100/ })).toHaveAttribute('fill', '#a63a66');
});

it('labels a ward on focus and opens it with Enter, Space or click', async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<Overview {...props} onExplore={open} lead={2} selectedPeriod={periods[1]} periodTitle="FY 2027/28" />);

  const preview = screen.getByRole('button', { name: /Unreported ward: Estimate unavailable/ });
  act(() => preview.focus());
  expect(screen.getByText('Unreported ward', { selector: '.overview-ward-name strong' }).parentElement)
    .toHaveTextContent('Unreported ward Estimate unavailable');
  await user.keyboard('{Enter} ');
  await user.click(preview);
  expect(open.mock.calls).toEqual([[missing], [missing], [missing]]);
});

it('explains sample preview limits and opens methodology in place', async () => {
  const user = userEvent.setup();
  render(<Overview {...props} dataSource="mock" lead={6} periods={[{ lead: 6, label: 'Sample months 1–6' }]} />);
  expect(screen.getByRole('slider', { name: 'Sample period' })).toHaveAccessibleDescription(/map shows sample baseline scores/i);
  expect(ranking()[0]).toHaveAccessibleName('Open Second ward on the map, 60 out of 100');
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  await user.click(screen.getByText('How forecasts work'));
  expect(screen.getByText(/prediction intervals were withheld/i)).toBeVisible();
  expect(screen.getByRole('link', { name: /forecast release and sources on GitHub/i })).toHaveAttribute('rel', 'noopener noreferrer');
});

it('draws a ward without data in grey and leaves it out of the keyboard order', () => {
  const features = Object.keys(wardPaths).slice(0, -1).map((wardId) => ({
    properties: { ward_id: wardId, ward_name: wardId, risk_score: 45 },
  }));
  features.push({ properties: { ward_id: 'no-boundary', ward_name: 'Unknown geometry', risk_score: 99 } });
  const { container } = render(<Overview {...props} lead={0}
    wardResult={{ status: 'ready', data: { features } }} />);

  expect(within(screen.getByRole('list', { name: 'Ward baseline score bands' })).getAllByRole('listitem')).toHaveLength(5);
  const missingShape = container.querySelector('svg path.overview-ward-unavailable');
  expect(missingShape).toHaveAttribute('aria-hidden', 'true');
  expect(missingShape).not.toHaveAttribute('tabindex');
  expect(container.querySelectorAll('svg path[role="button"]')).toHaveLength(22);
});

it('draws the wards from north to south, each as tall as its number', () => {
  const { container } = render(<Overview {...props} lead={1} selectedPeriod={periods[0]} periodTitle="FY 2026/27" />);
  const lift = (name) => Number(/-([\d.]+)\)$/.exec(screen.getByRole('button', { name }).getAttribute('transform'))[1]);
  expect(lift(/First ward: 20/)).toBeGreaterThan(lift(/Second ward: 10/));
  expect(lift(/Second ward: 10/)).toBeGreaterThan(lift(/Measured zero: 0/));
  expect(container.querySelectorAll('.overview-wall')).toHaveLength(23);
});

it('opens the 3D view and the ward map, and gives focus back when the menu closes', async () => {
  const open = vi.fn();
  const user = userEvent.setup();
  render(<Overview {...props} onExplore={open} lead={1} selectedPeriod={periods[0]} periodTitle="FY 2026/27" />);
  expect(screen.getByRole('link', { name: 'Open Glasgow in 3D' })).toHaveAttribute('href', '/?view=3d');
  await user.click(screen.getByRole('button', { name: 'Explore the ward map' }));
  expect(open).toHaveBeenCalledWith();
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
});
