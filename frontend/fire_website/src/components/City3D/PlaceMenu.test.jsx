import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PlaceMenu from './PlaceMenu';
import { PLACES } from './places';

it('shows the places as buttons on a wide screen and flies to the one chosen', () => {
  const onFly = vi.fn();
  render(<PlaceMenu places={PLACES} compact={false} onFly={onFly} />);
  const group = screen.getByRole('group', { name: 'Fly to' });
  expect(group.closest('details')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'The Clyde' }));
  expect(onFly).toHaveBeenCalledWith(PLACES.find(({ name }) => name === 'The Clyde'));
});

it('keeps the places in a closed menu on a small screen, and closes it after a choice', () => {
  const onFly = vi.fn();
  render(<PlaceMenu places={PLACES} compact onFly={onFly} />);
  const menu = screen.getByText('Fly to a place').closest('details');
  expect(menu.open).toBe(false);
  menu.open = true;
  fireEvent.click(screen.getByRole('button', { name: 'Hope Street' }));
  expect(onFly).toHaveBeenCalledWith(PLACES[1]);
  expect(menu.open).toBe(false);
  expect(screen.getByText('Fly to a place')).toHaveFocus();
});

it('closes the menu with Escape and returns to its button', () => {
  render(<PlaceMenu places={PLACES} compact onFly={() => {}} />);
  const menu = screen.getByText('Fly to a place').closest('details');
  menu.open = true;
  fireEvent.keyDown(screen.getByRole('button', { name: 'Whole city' }), { key: 'Escape' });
  expect(menu.open).toBe(false);
  expect(screen.getByText('Fly to a place')).toHaveFocus();
});

it('cannot be used while the data has not loaded', () => {
  render(<PlaceMenu places={PLACES} compact={false} disabled onFly={() => {}} />);
  expect(screen.getByRole('button', { name: 'Whole city' })).toBeDisabled();
});
