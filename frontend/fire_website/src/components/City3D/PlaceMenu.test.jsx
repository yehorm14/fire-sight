import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PlaceMenu from './PlaceMenu';
import { CITIES } from './cities';
import { MORE_CITIES, PLACES, PLACES_ELSEWHERE } from './places';

it('offers the places as buttons and flies to the one chosen', () => {
  const onFly = vi.fn();
  render(<PlaceMenu places={PLACES} onFly={onFly} />);
  expect(screen.getByRole('group', { name: 'Fly to' })).toBeInTheDocument();
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['UK', 'Glasgow', 'City centre', 'The Clyde']);
  fireEvent.click(screen.getByRole('button', { name: 'The Clyde' }));
  expect(onFly).toHaveBeenCalledWith(PLACES.find(({ name }) => name === 'The Clyde'));
});

it('cannot be used while the data has not loaded', () => {
  render(<PlaceMenu places={PLACES} disabled onFly={() => {}} />);
  expect(screen.getByRole('button', { name: 'Glasgow' })).toBeDisabled();
});

it('reaches every city: the largest by a button and all others from one list, in the order of the alphabet', () => {
  const names = PLACES_ELSEWHERE.concat(MORE_CITIES).map(({ name }) => name);
  expect([...names].sort()).toEqual(['UK', ...CITIES.map(({ name }) => name)].sort());
  expect(MORE_CITIES.map(({ name }) => name)).toEqual(MORE_CITIES.map(({ name }) => name).sort());
  const onFly = vi.fn();
  render(<PlaceMenu places={PLACES_ELSEWHERE} more={MORE_CITIES} onFly={onFly} />);
  const list = screen.getByRole('combobox', { name: 'More cities' });
  fireEvent.change(list, { target: { value: 'York' } });
  expect(onFly).toHaveBeenCalledWith(MORE_CITIES.find(({ name }) => name === 'York'));
  expect(list).toHaveValue('');
});
