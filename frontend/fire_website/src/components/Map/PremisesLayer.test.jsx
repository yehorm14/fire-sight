import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../config', () => ({ BACKEND_URL: 'https://forecast.test' }));
vi.mock('react-leaflet', () => ({
  Pane: ({ children }) => <div>{children}</div>,
}));
vi.mock('./PointMarker', () => ({
  default: ({ name, position, wardAction }) => (
    <>
      <h3 data-position={position.join(',')}>{name}</h3>
      {wardAction && <button type="button" onClick={() => wardAction.onChoose()}>View {wardAction.name}</button>}
    </>
  ),
}));

import PremisesLayer from './PremisesLayer';

afterEach(() => vi.unstubAllGlobals());

const location = { id: 'p1', name: 'Sample location', lat: 55.86, lng: -4.25, ward_id: 'w1' };

it('shows a premises map alert and recovers the layer when retried', async () => {
  const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ok: true, json: async () => [location] });
  vi.stubGlobal('fetch', fetcher);
  const user = userEvent.setup();
  render(<PremisesLayer />);

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load sample premises');
  await user.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('heading', { name: location.name })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('plots numeric coordinates and skips malformed or out-of-range premises', async () => {
  const invalid = [true, [], '   ', null, 181].map((lng, index) => ({
    ...location, id: 'invalid-' + index, name: 'Invalid premise ' + index, lng,
  }));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => [
      ...invalid,
      { ...location, lat: ' 55.86 ', lng: '-4.25' },
    ],
  }));
  render(<PremisesLayer />);

  const marker = await screen.findByRole('heading', { name: location.name });
  expect(marker).toHaveAttribute('data-position', '55.86,-4.25');
  expect(screen.getAllByRole('heading')).toEqual([marker]);
});

it('offers only a known ward using the currently loaded name', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => [
      { ...location, ward_name: 'Stale ward name' },
      { ...location, id: 'p2', name: 'Other location', ward_id: 'stale', ward_name: 'Unknown ward' },
    ],
  }));
  const onSelectWard = vi.fn();
  const user = userEvent.setup();
  render(<PremisesLayer wardNames={new Map([['w1', 'Calton']])} onSelectWard={onSelectWard} />);

  expect(await screen.findByRole('heading', { name: 'Other location' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'View Unknown ward' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'View Stale ward name' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'View Calton' }));
  expect(onSelectWard).toHaveBeenCalledWith('w1', undefined);
});
