import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { KeyPlacesToggle } from './KeyPlaces';

const kind = (on) => ({ on, setOn: vi.fn() });
const filter = () => within(screen.getByRole('group', { name: 'Which key places' }));

it('is one switch for the key places and the water, with no filter while it is off', () => {
  const [essentials, water] = [kind(false), kind(false)];
  render(<KeyPlacesToggle essentials={essentials} water={water} />);
  expect(screen.queryByRole('group', { name: 'Which key places' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Key places and water' }));
  expect(essentials.setOn).toHaveBeenCalledWith(true);
  expect(water.setOn).toHaveBeenCalledWith(true);
});

it('filters by kind once it is on, and one kind can be pressed away', () => {
  const [essentials, water] = [kind(true), kind(true)];
  render(<KeyPlacesToggle essentials={essentials} water={water} />);
  expect(screen.getByRole('checkbox', { name: 'Key places and water' })).toBeChecked();
  const hydrants = filter().getByRole('button', { name: 'Hydrants and open water' });
  expect(hydrants).toHaveAttribute('aria-pressed', 'true');
  expect(filter().getByRole('button', { name: 'Care homes, schools and other places' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(hydrants);
  expect(water.setOn).toHaveBeenCalledWith(false);
  expect(essentials.setOn).not.toHaveBeenCalled();
});

it('shows a link of before with one kind as it was, and switches both off together', () => {
  const [essentials, water] = [kind(false), kind(true)];
  render(<KeyPlacesToggle essentials={essentials} water={water} />);
  const both = screen.getByRole('checkbox', { name: 'Key places and water' });
  expect(both).toBeChecked();
  expect(filter().getByRole('button', { name: 'Care homes, schools and other places' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(filter().getByRole('button', { name: 'Care homes, schools and other places' }));
  expect(essentials.setOn).toHaveBeenCalledWith(true);
  fireEvent.click(both);
  expect(essentials.setOn).toHaveBeenLastCalledWith(false);
  expect(water.setOn).toHaveBeenLastCalledWith(false);
});
