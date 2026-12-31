import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PlaceMenu from './PlaceMenu';
import { PLACES, PLACES_ELSEWHERE } from './places';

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
  expect(screen.getByRole('combobox', { name: 'All cities' })).toBeDisabled();
});

it('keeps two rows of buttons however many cities there are, and lists every city by name', () => {
  const onFly = vi.fn();
  render(<PlaceMenu places={PLACES_ELSEWHERE} onFly={onFly} />);
  expect(screen.getAllByRole('button')).toHaveLength(6);
  const list = screen.getByRole('combobox', { name: 'All cities' });
  const names = [...list.options].slice(1).map(({ value }) => value);
  expect(names).toEqual(PLACES_ELSEWHERE.slice(1).map(({ name }) => name).sort((a, b) => a.localeCompare(b)));
  fireEvent.change(list, { target: { value: 'Dundee' } });
  expect(onFly).toHaveBeenCalledWith(PLACES_ELSEWHERE.find(({ name }) => name === 'Dundee'));
});
