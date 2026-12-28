import { readFileSync } from 'node:fs';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getForecastBand } from '../../../forecastBands';
import { wardBands, wardFill } from '../../Map/wardAppearance';
import { useCityLocation } from '../useCityLocation';
import WardFigure from './WardFigure';
import WardTable from './WardTable';
import YearStrip from './YearStrip';
import { wardColorExpression, wardLabelExpression } from './firesLayer';
import { useFires } from './useFires';

const wards = JSON.parse(readFileSync('public/data/city3d/wards.geojson', 'utf8'));

function Harness() {
  const { entry, update } = useCityLocation();
  const fires = useFires({ wards, entry, update });
  return (
    <>
      <WardFigure fires={fires} nightMode={false} onSelectWard={fires.selectWard} />
      <YearStrip fires={fires} />
      {fires.year && <WardTable fires={fires} nightMode={false} onSelect={fires.selectWard} />}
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

  it('lists all 23 wards, highest first, with the count and status of the chosen year', () => {
    render(<Harness />);
    const names = wards.features.map(({ properties }) => properties.ward_name).sort();
    expect(rows().map((row) => row.cells[0].textContent).sort()).toEqual(names);
    const counts = () => rows().map((row) => Number(row.cells[1].textContent));
    const linn = () => rows().find((row) => row.cells[0].textContent === 'Linn').cells[1].textContent;
    expect(counts()).toEqual(counts().sort((a, b) => b - a));
    expect(linn()).toBe('23');
    expect(screen.getByText('Dwelling fires observed in FY 2025/26')).toBeInTheDocument();
    fireEvent.change(slider(), { target: { value: '19' } });
    expect(counts()).toEqual(counts().sort((a, b) => b - a));
    expect(linn()).toBe('20');
    expect(screen.getByText('Dwelling fires forecast for FY 2028/29')).toBeInTheDocument();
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

it('says forecast in words on the slider, figure, key, years and map label', () => {
  render(<Harness />);
  expect(screen.getByRole('list', { name: 'Colours: fires per ward' })).toBeInTheDocument();
  expect(screen.queryByText(/no uncertainty range/)).not.toBeInTheDocument();
  fireEvent.change(slider(), { target: { value: '17' } });
  expect(slider().getAttribute('aria-valuetext')).toMatch(/^FY 2026\/27, \d+ dwelling fires, forecast$/);
  expect(screen.getByTestId('ward-figure')).toHaveTextContent('forecast for FY 2026/27');
  expect(screen.getByRole('list', { name: 'Colours: fires per ward, forecast' })).toBeInTheDocument();
  expect(screen.getByText(/no uncertainty range/)).toBeInTheDocument();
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

describe('dragging the lens along the years', () => {
  const YEARS = 20;
  const track = () => document.querySelector('.city-track');
  const at = (year) => ({ button: 0, clientX: (year + .5) * 10 });
  beforeEach(() => {
    vi.useFakeTimers();
    render(<Harness />);
    // A made-up press has no real pointer to capture.
    track().setPointerCapture = () => {};
    track().getBoundingClientRect = () => ({ left: 0, width: YEARS * 10 });
  });
  const place = () => Number(track().style.getPropertyValue('--at'));

  it('goes to the year that is pressed and stays there', () => {
    fireEvent.pointerDown(track(), at(4));
    expect(slider()).toHaveValue('4');
    fireEvent.pointerUp(track(), at(4));
    act(() => vi.advanceTimersByTime(2_000));
    expect(place()).toBe(4);
  });

  it('keeps its distance to the finger when held, stops at the ends and settles on a whole year', () => {
    const lens = document.querySelector('.city-lens');
    fireEvent.pointerDown(lens, at(16.3));
    expect(slider()).toHaveValue('16');
    fireEvent.pointerMove(lens, at(10.7));
    expect(slider()).toHaveValue('10');
    fireEvent.pointerMove(lens, at(-9));
    expect(slider()).toHaveValue('0');
    fireEvent.pointerMove(lens, at(2.7));
    fireEvent.pointerUp(lens, at(2.7));
    act(() => vi.advanceTimersByTime(2_000));
    expect(slider()).toHaveValue('2');
    expect(place()).toBe(2);
    // Let go, it no longer follows.
    fireEvent.pointerMove(lens, at(12));
    expect(slider()).toHaveValue('2');
  });
});
