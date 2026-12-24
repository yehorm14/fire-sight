import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getForecastBand } from '../../../forecastBands';
import { wardBands, wardFill } from '../../Map/wardAppearance';
import { useCityLocation } from '../useCityLocation';
import FiresLegend from './FiresLegend';
import FiresPanel from './FiresPanel';
import WardTable from './WardTable';
import { wardColorExpression, wardLabelExpression } from './firesLayer';
import { useFires } from './useFires';

const wards = JSON.parse(readFileSync('public/data/city3d/wards.geojson', 'utf8'));

function Harness() {
  const { entry, update } = useCityLocation();
  const fires = useFires({ wards, entry, update });
  return (
    <>
      <FiresPanel fires={fires} />
      <FiresLegend year={fires.year} />
      {fires.year && <WardTable wards={fires.wards} year={fires.year} wardId={fires.wardId} onSelect={fires.selectWard} />}
    </>
  );
}

let motion;
beforeEach(() => {
  window.history.replaceState(null, '', '/?view=3d');
  const listeners = new Set();
  motion = {
    matches: false,
    addEventListener: (_, listener) => listeners.add(listener),
    removeEventListener: (_, listener) => listeners.delete(listener),
    set(matches) {
      this.matches = matches;
      listeners.forEach((listener) => listener());
    },
  };
  vi.stubGlobal('matchMedia', () => motion);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const slider = () => screen.getByRole('slider', { name: 'Financial year' });
const tick = () => act(() => vi.advanceTimersByTime(800));

describe('the ward table', () => {
  const rows = () => within(screen.getByRole('table', { hidden: true })).getAllByRole('row', { hidden: true }).slice(1);

  it('lists all 23 wards by name with the count and status of the chosen year', () => {
    render(<Harness />);
    const names = wards.features.map(({ properties }) => properties.ward_name).sort((a, b) => a.localeCompare(b));
    expect(rows().map((row) => row.cells[0].textContent)).toEqual(names);
    const linn = () => rows().find((row) => row.cells[0].textContent === 'Linn');
    expect([linn().cells[1].textContent, linn().cells[2].textContent]).toEqual(['23', 'Observed']);
    fireEvent.change(slider(), { target: { value: '19' } });
    expect([linn().cells[1].textContent, linn().cells[2].textContent]).toEqual(['20', 'Forecast']);
    expect(screen.getByText(/Dwelling fires by ward, FY 2028\/29 \(forecast\)/)).toBeInTheDocument();
  });

  it('selects a ward', () => {
    render(<Harness />);
    const button = within(screen.getByRole('table', { hidden: true })).getByText('Linn');
    fireEvent.click(button);
    expect(screen.getByLabelText('Ward')).toHaveValue('S13002967');
    expect(button).toHaveAttribute('aria-current', 'true');
    expect(window.location.search).toContain('ward=S13002967');
  });
});

it('says forecast in words on the slider, figure, legend and map label', () => {
  render(<Harness />);
  expect(screen.queryByText(/forecast, striped/)).not.toBeInTheDocument();
  fireEvent.change(slider(), { target: { value: '17' } });
  expect(slider().getAttribute('aria-valuetext')).toMatch(/^FY 2026\/27, \d+ dwelling fires, forecast$/);
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('forecast for FY 2026/27');
  expect(screen.getByText(/FY 2026\/27 \(forecast, striped\)/)).toBeInTheDocument();
  expect(wardLabelExpression(wards.years[17])).toContain(' forecast');
  expect(wardLabelExpression(wards.years[16])).not.toContain(' forecast');
});

it('colours every count as the Leaflet map does, by day and by night', () => {
  for (const night of [false, true]) {
    const [, , first, ...steps] = wardColorExpression(wards.years[0], night);
    for (let count = 0; count <= 60; count += 1) {
      let color = first;
      for (let i = 0; i < steps.length; i += 2) if (count >= steps[i]) color = steps[i + 1];
      const band = wardBands(true).find(({ id }) => id === getForecastBand(count).id);
      expect(color).toBe(wardFill(band, night));
    }
  }
});

describe('playing the years', () => {
  it('advances until paused', () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/?view=3d&year=2009');
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Play years' }));
    tick();
    expect(slider()).toHaveValue('1');
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    tick();
    expect(slider()).toHaveValue('1');
  });

  it('steps one year per press, with no timer, when motion is reduced', () => {
    vi.useFakeTimers();
    motion.matches = true;
    window.history.replaceState(null, '', '/?view=3d&year=2028');
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Play years' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
    expect(slider()).toHaveValue('0');
    tick();
    expect(slider()).toHaveValue('0');
  });

  it('stops when reduced motion is turned on while playing', () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/?view=3d&year=2009');
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Play years' }));
    act(() => motion.set(true));
    tick();
    expect(slider()).toHaveValue('0');
    act(() => motion.set(false));
    tick();
    expect(slider()).toHaveValue('0');
  });
});
