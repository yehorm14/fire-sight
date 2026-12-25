import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('../../config', () => ({ BACKEND_URL: 'https://forecast.test' }));
vi.mock('react-leaflet', () => ({
  Pane: ({ children }) => <div>{children}</div>,
}));
vi.mock('./PointMarker', () => ({
  default: ({ name, position, wardAction, children }) => (
    <>
      {children}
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

it('sends each committed sample marker to the ward it lies in', async () => {
  const { default: fixture } = await import('../../../../../backend/data/city_centre_premises.json');
  const { default: wardsText } = await import('../../../../../backend/data/glasgow_wards.geojson?raw');
  const wards = JSON.parse(wardsText);
  const wardNames = new Map(wards.features.map(({ properties: p }) => [p.ward_id, p.ward_name]));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => fixture }));
  const onSelectWard = vi.fn();
  const user = userEvent.setup();
  render(<PremisesLayer wardNames={wardNames} onSelectWard={onSelectWard} />);

  await screen.findByRole('heading', { name: fixture[0].name });
  const actions = screen.getAllByRole('button', { name: /^View / });
  expect(actions).toHaveLength(fixture.length);
  for (const [index, item] of fixture.entries()) {
    expect(actions[index]).toHaveTextContent(`View ${item.ward_name}`);
    await user.click(actions[index]);
    expect(onSelectWard).toHaveBeenLastCalledWith(item.ward_id, undefined);
  }
  for (const id of ['P002', 'P012', 'P014']) {
    const index = fixture.findIndex((item) => item.id === id);
    expect(actions[index]).toHaveTextContent('View Anderston/City/Yorkhill');
  }
});

it('keeps the guidance button focused and ignores further presses while it loads', async () => {
  let answer;
  const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => [location] })
    .mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
  vi.stubGlobal('fetch', fetcher);
  const user = userEvent.setup();
  render(<PremisesLayer />);

  const button = await screen.findByRole('button', { name: 'Recommended actions' });
  button.focus();
  await user.keyboard('{Enter}');
  expect(button).toHaveAccessibleName('Loading guidance…');
  // A browser drops focus from a button that becomes disabled; jsdom does not.
  expect(button).not.toHaveAttribute('disabled');
  expect(button).toHaveAttribute('aria-disabled', 'true');
  await user.keyboard('{Enter} ');
  await user.click(button);
  expect(fetcher).toHaveBeenCalledTimes(2);

  answer({ ok: true, json: async () => ({ text: 'Check the alarms.', source: 'fallback' }) });
  expect(await screen.findByRole('status')).toHaveTextContent('Built-in template');
  expect(button).toHaveFocus();
  expect(button).not.toHaveAttribute('aria-disabled');
});

it('keeps focus on Map options when the premises retry fails again', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetch);
  render(
    <div className="ward-map-explorer">
      <button type="button" className="map-options-opener">Map options</button>
      <PremisesLayer />
    </div>,
  );
  const user = userEvent.setup();

  (await screen.findByRole('button', { name: 'Retry' })).focus();
  await user.keyboard('{Enter}');

  expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Map options' })).toHaveFocus();
});
