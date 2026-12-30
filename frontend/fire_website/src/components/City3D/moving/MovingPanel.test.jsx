import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { MovingKey } from './MovingPanel';

const crowd = { most: 10, at: () => 5 };
const moment = { hour: 12, day: 'weekday' };
const both = {
  far: false, walkersFar: false, here: true, still: false,
  cars: { on: true, status: 'ready', here: true, crowd }, people: { on: true, status: 'ready', here: true, crowd },
};

it('names both kinds where both move', () => {
  render(<MovingKey moving={both} moment={moment} />);
  expect(screen.getByText('People walking')).toBeInTheDocument();
  expect(screen.queryByText(/No people walking/)).toBeNull();
});

it('says that a city has traffic but no walkers, and leaves them out of the key', () => {
  const people = { on: true, status: 'ready', here: false, crowd: null };
  const { rerender } = render(<MovingKey moving={{ ...both, people }} moment={moment} />);
  expect(screen.getByText('Traffic')).toBeInTheDocument();
  expect(screen.queryByText('People walking')).toBeNull();
  expect(screen.getByText(/No people walking are simulated for this place yet/)).toBeInTheDocument();
  rerender(<MovingKey moving={{ ...both, people: { ...people, status: 'loading' } }} moment={moment} />);
  expect(screen.queryByText(/No people walking/)).toBeNull();
});

it('names walkers alone where only they are switched on', () => {
  const off = { on: false, status: 'idle', here: false, crowd: null };
  const people = { on: true, status: 'ready', here: false, crowd: null };
  const { rerender } = render(<MovingKey moving={{ ...both, here: false, cars: off, people }} moment={moment} />);
  expect(screen.getByText('No people walking are simulated for this place yet.')).toBeInTheDocument();
  rerender(<MovingKey moving={{ ...both, here: false, cars: { ...people }, people }} moment={moment} />);
  expect(screen.getByText('Nothing is simulated for this place yet.')).toBeInTheDocument();
});
