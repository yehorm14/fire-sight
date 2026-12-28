import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PickCard from './PickCard';

it('is a named section with its Close button next to the heading, and is not a live region', () => {
  render(<PickCard title="18.4 m" onClose={() => {}} />);
  const card = screen.getByRole('region', { name: '18.4 m' });
  expect(card).not.toHaveAttribute('aria-live');
  expect(card.querySelector('h2 + button')).toHaveTextContent('Close');
});

it('closes with the Close button and with Escape', () => {
  const onClose = vi.fn();
  render(<PickCard title="18.4 m" onClose={onClose} />);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(2);
});
