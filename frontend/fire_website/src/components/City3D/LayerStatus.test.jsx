import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import LayerStatus from './LayerStatus';

const panel = (status, onRetry) => (
  <section aria-labelledby="t">
    <h2 id="t">Panel</h2>
    <LayerStatus status={status} error="Did not load." onRetry={onRetry} loading="Loading it…">content</LayerStatus>
  </section>
);

it('is not a live region while loading, because panels reload on every ward change', () => {
  render(panel('loading'));
  expect(screen.getByText('Loading it…')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('moves keyboard focus to the panel heading when Retry is pressed, since the button goes away', () => {
  const onRetry = vi.fn();
  const { rerender } = render(panel('error', onRetry));
  const retry = screen.getByRole('button', { name: 'Retry' });
  retry.focus();
  fireEvent.click(retry);
  expect(onRetry).toHaveBeenCalled();
  expect(screen.getByRole('heading', { name: 'Panel' })).toHaveFocus();
  rerender(panel('loading', onRetry));
  expect(screen.getByRole('heading', { name: 'Panel' })).toHaveFocus();
  rerender(panel('ready', onRetry));
  expect(screen.getByRole('heading', { name: 'Panel' })).toHaveFocus();
});
