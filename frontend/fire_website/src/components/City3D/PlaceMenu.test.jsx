import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PlaceMenu from './PlaceMenu';
import { PLACES } from './places';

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
