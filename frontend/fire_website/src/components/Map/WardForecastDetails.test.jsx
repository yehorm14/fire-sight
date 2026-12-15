import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import WardForecastDetails from './WardForecastDetails';

const periods = [
  { lead: 1, years: ['2026/2027'] },
  { lead: 2, years: ['2027/2028'] },
  { lead: 3, years: ['2028/2029'] },
];

describe('WardForecastDetails', () => {
  it('keeps a ward usable when malformed release metadata is mounted in collapsed evidence', async () => {
    const user = userEvent.setup();
    const ward = {
      ward_id: 'w1',
      ward_name: 'Linn',
      risk_score: 54,
      prediction: {
        forecast_release: {
          observation_source: { label: { malformed: true }, method: 'Recorded observations' },
          boundary: { edition: 'May 2024' },
          model: { id: 'trend', version: 1 },
          issue_date: '2026-11-27',
        },
      },
    };
    render(<WardForecastDetails ward={ward} dataSource="model" lead={1} periods={periods} selectedPeriod={periods[0]} onPin={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Pin ward for comparison' })).toBeVisible();
    const evidence = screen.getByRole('button', { name: 'Show evidence' });
    expect(evidence).toHaveAttribute('aria-expanded', 'false');
    await user.click(evidence);
    expect(screen.getByText('Forecast release metadata unavailable.')).toBeVisible();
    expect(screen.getByText('Scottish Fire and Rescue Service (SFRS)')).toBeVisible();
  });

  it('compares annual model estimates, including zero, and omits the difference when a year is unavailable', async () => {
    const user = userEvent.setup();
    const ward = {
      ward_id: 'w1',
      ward_name: 'Linn',
      risk_score: 54,
      prediction: {
        period_unit: 'financial_year',
        projections: [
          { lead: 1, financial_year: '2026/2027', forecast: 12 },
          { lead: 2, financial_year: '2027/2028', forecast: 0 },
        ],
      },
    };
    render(<WardForecastDetails ward={ward} dataSource="model" lead={1} periods={periods} selectedPeriod={periods[0]} onPin={vi.fn()} />);

    const disclosure = screen.getByRole('button', { name: 'Compare years' });
    disclosure.focus();
    await user.keyboard('{Enter}');
    const comparison = screen.getByRole('group', { name: 'Compare annual estimates' });
    expect(within(comparison).getByText('0').parentElement).toHaveTextContent('0 dwelling fires');
    expect(within(comparison).getByRole('status')).toHaveTextContent('−12 predicted dwelling fires');

    const first = within(comparison).getByRole('combobox', { name: 'First year' });
    const second = within(comparison).getByRole('combobox', { name: 'Second year' });
    await user.selectOptions(second, '3');
    expect(within(comparison).getByText('Estimate unavailable')).toBeVisible();
    expect(within(comparison).getByRole('status')).toBeEmptyDOMElement();
    await user.selectOptions(first, '2');
    await user.selectOptions(second, '1');
    expect(within(comparison).getByRole('status')).toHaveTextContent('+12 predicted dwelling fires');

    await user.click(screen.getByRole('button', { name: 'Hide year comparison' }));
    expect(disclosure).toHaveFocus();
    expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(comparison.closest('[inert]')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'First year' })).not.toBeInTheDocument();
  });
});
