import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MapFallback from './MapFallback';

const fires = {
  year: { year: '2025/2026', forecast: false },
  wardId: 'S13002975',
  wards: [
    { ward_id: 'S13002975', ward_name: 'Calton', y2025: 28 },
    { ward_id: 'S13002967', ward_name: 'Linn', y2025: 0 },
  ],
};

it('explains why there is no map, and lets a ward be chosen on a model of them instead', () => {
  const onSelectWard = vi.fn();
  render(<MapFallback reason="unsupported" fires={fires} onSelectWard={onSelectWard} />);
  expect(screen.getByRole('heading', { name: 'The full map is not available in this browser' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Reload/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Calton: 28 dwelling fires' })).toHaveAttribute('aria-pressed', 'true');
  const linn = screen.getByRole('button', { name: 'Linn: 0 dwelling fires' });
  fireEvent.click(linn);
  fireEvent.keyDown(linn, { key: 'Enter' });
  fireEvent.keyDown(linn, { key: 'Enter', repeat: true });
  expect(onSelectWard.mock.calls).toEqual([['S13002967'], ['S13002967']]);
});

it('draws no model before the figures have loaded', () => {
  render(<MapFallback reason="unsupported" fires={{ year: null, wards: [], wardId: 'S13002975' }} />);
  expect(screen.queryByRole('figure')).not.toBeInTheDocument();
});

it.each(['lost', 'failed'])('offers a reload when the map is %s', (reason) => {
  const onReload = vi.fn();
  render(<MapFallback reason={reason} fires={fires} onReload={onReload} />);
  fireEvent.click(screen.getByRole('button', { name: 'Reload the map' }));
  expect(onReload).toHaveBeenCalled();
});
