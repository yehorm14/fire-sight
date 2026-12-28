import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

const map = vi.hoisted(() => {
  const fake = { zoomIn: vi.fn(), zoomOut: vi.fn() };
  return Object.assign(fake, { on: () => fake, off: () => fake });
});
vi.mock('react-leaflet', () => ({
  MapContainer: ({ ref, children }) => <div ref={() => { ref(map); }}>{children}</div>,
}));
vi.mock('./Basemap', () => ({ default: () => null }));
vi.mock('./EventLayer', () => ({ default: () => null }));
vi.mock('./PremisesLayer', () => ({ default: () => null }));
vi.mock('./RiskLayer', () => ({ default: () => null }));

import RiskMap from './RiskMap';

it('zooms in and out and shows all of Glasgow from its own buttons', async () => {
  const user = userEvent.setup();
  const showCity = vi.fn();
  render(<RiskMap onShowCity={showCity} />);

  await user.click(screen.getByRole('button', { name: 'Zoom in' }));
  expect(map.zoomIn).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Zoom out' }));
  expect(map.zoomOut).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Show all Glasgow' }));
  expect(showCity).toHaveBeenCalledTimes(1);
});
