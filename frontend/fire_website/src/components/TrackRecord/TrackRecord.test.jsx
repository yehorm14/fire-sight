import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TrackRecord from './TrackRecord';

const file = (path) => JSON.parse(readFileSync(`public${path}`, 'utf8'));

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({ matches: false }));
  vi.stubGlobal('fetch', vi.fn(async (path) => new Response(JSON.stringify(file(path)))));
  window.history.replaceState(null, '', '/predictions/');
});
afterEach(() => vi.unstubAllGlobals());

it('opens on the newest year of homes in England, and says that it is a replay', async () => {
  render(<TrackRecord />);
  expect(await screen.findByText(/^23 of every 100 home fires in England/)).toHaveTextContent('2025/26');
  expect(screen.getByText('This is a replay')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '2025/26' })).toHaveAttribute('aria-pressed', 'true');
});

it('shows a council of a link, and keeps the link up to date', async () => {
  window.history.replaceState(null, '', '/predictions/?nation=england&fires=homes&year=2021/22&council=E08000019');
  const user = userEvent.setup();
  render(<TrackRecord />);
  const council = await screen.findByRole('region', { name: 'Look up a council' });
  expect(within(council).getByRole('status')).toHaveTextContent('Sheffield, 2021/22: 264 home fires forecast, 354 happened. That is above the likely range');
  await user.click(within(council).getByRole('button', { name: /Portsmouth/ }));
  expect(within(council).getByRole('status')).toHaveTextContent('Portsmouth, 2021/22');
  expect(new URLSearchParams(window.location.search).get('council')).toBe('E06000044');
  expect(within(council).getByRole('link', { name: 'See Portsmouth on the map' })).toHaveAttribute('href', '/?place=E06000044');
});

it('changes the nation, with its own years and its own words', async () => {
  const user = userEvent.setup();
  render(<TrackRecord />);
  await screen.findByText(/in England were in/);
  await user.click(screen.getByRole('button', { name: 'Scotland' }));
  await user.click(screen.getByRole('button', { name: 'Other buildings' }));
  expect(await screen.findByText(/fires in other buildings in Scotland were in/)).toHaveTextContent('2024/25');
  await user.click(screen.getByRole('button', { name: '2020/21' }));
  expect(screen.getByText(/It did no better than a list/)).toBeInTheDocument();
});

it('offers to try again when the file does not load', async () => {
  fetch.mockResolvedValueOnce(new Response('', { status: 404 }));
  const user = userEvent.setup();
  render(<TrackRecord />);
  await user.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/^23 of every 100/)).toBeInTheDocument();
});
