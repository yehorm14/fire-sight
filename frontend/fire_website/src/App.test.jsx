import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

const config = vi.hoisted(() => ({ BACKEND_URL: 'https://forecast.test' }));
vi.mock('./config', () => config);
vi.mock('./components/Map/WardExplorer', () => ({
  default: ({ pinnedWardId, onPin }) => (
    <>
      <p>Comparison pin {pinnedWardId || 'empty'}</p>
      <button type="button" onClick={() => onPin('ward-one')}>Pin a ward</button>
    </>
  ),
}));

import App from './App';

const ok = (data) => ({ ok: true, json: async () => data });

afterEach(() => {
  cleanup();
  config.BACKEND_URL = 'https://forecast.test';
  vi.unstubAllGlobals();
});

it('identifies missing production config before making requests', () => {
  config.BACKEND_URL = '';
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  render(<App />);

  expect(screen.getByRole('alert')).toHaveTextContent('Fire Sight is misconfigured');
  expect(fetch).not.toHaveBeenCalled();
});

it('identifies a failed status check in both views and can retry from the map', async () => {
  let statusAvailable = false;
  const fetch = vi.fn(async (url) => {
    if (url.endsWith('/api/status')) {
      if (statusAvailable) return ok({ model_loaded: false });
      throw new Error('offline');
    }
    return ok({ features: [] });
  });
  vi.stubGlobal('fetch', fetch);
  const user = userEvent.setup();
  render(<App />);

  const notice = /couldn’t reach the forecast service/i;
  expect(await screen.findByText(notice)).toBeInTheDocument();
  expect(screen.getByText(/sample data for demonstration/i)).toBeInTheDocument();
  expect(within(screen.getByText(notice)).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /explore the map/i }));

  const model = screen.getByRole('button', { name: 'Model' });
  expect(model).toBeDisabled();
  expect(model).toHaveAttribute('title', 'Forecast service unreachable');
  statusAvailable = true;
  await user.click(within(screen.getByText(notice)).getByRole('button', { name: 'Retry' }));

  await waitFor(() => expect(model).toHaveAttribute('title', 'Run the data pipeline first'));
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/api/status'))).toHaveLength(2);
});

it('keeps a comparison pin across sources and views', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url) => url.endsWith('/api/status')
    ? ok({ model_loaded: true })
    : ok({ features: [] })));
  const user = userEvent.setup();
  render(<App />);

  const explore = () => user.click(screen.getByRole('button', { name: /explore the map/i }));
  await explore();
  await user.click(screen.getByRole('button', { name: 'Pin a ward' }));
  await user.click(screen.getByRole('button', { name: 'Sample' }));
  expect(screen.getByText('Comparison pin ward-one')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: /overview/i }));
  await explore();
  await user.click(screen.getByRole('button', { name: 'Model' }));
  expect(screen.getByText('Comparison pin ward-one')).toBeInTheDocument();
});
