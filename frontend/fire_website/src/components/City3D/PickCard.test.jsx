import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import BlockCard from './BlockCard';

const block = { uid: 'NS56NE_1', height: 18.4, highest: 36.9, estimated: false };

it('is a named section with its Close button next to the heading, and is not a live region', () => {
  render(<BlockCard block={block} onClose={() => {}} />);
  const card = screen.getByRole('region', { name: '18.4 m average height' });
  expect(card).not.toHaveAttribute('aria-live');
  expect(card.querySelector('h2 + button')).toHaveTextContent('Close');
});

it('closes with the Close button and with Escape', () => {
  const onClose = vi.fn();
  render(<BlockCard block={block} onClose={onClose} />);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(2);
});
