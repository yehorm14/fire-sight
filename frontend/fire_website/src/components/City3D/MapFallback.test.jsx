import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MapFallback from './MapFallback';

it('explains that 3D is not available and links to the same ward on the ward map', () => {
  render(<MapFallback reason="unsupported" wardId="S13002975" />);
  expect(screen.getByRole('heading', { name: '3D is not available in this browser' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /ward map/ })).toHaveAttribute('href', '/?view=map&ward=S13002975');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it.each(['lost', 'failed'])('offers a reload when the map is %s', (reason) => {
  const onReload = vi.fn();
  render(<MapFallback reason={reason} wardId="S13002975" onReload={onReload} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reload 3D map' }));
  expect(onReload).toHaveBeenCalled();
});
