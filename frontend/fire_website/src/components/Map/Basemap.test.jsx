import { tileLayer } from 'leaflet';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const tileFixture = vi.hoisted(() => ({
  eventHandlers: null,
  mountCount: 0,
}));

const config = vi.hoisted(() => ({
  MAP_BASEMAP_ENABLED: true,
  MAP_TILE_URL: null,
  MAP_TILE_SUBDOMAINS: undefined,
  MAP_TILE_ATTRIBUTION: undefined,
  MAP_TILE_CONFIG_INCOMPLETE: false,
}));

vi.mock('../../config', () => config);
vi.mock('react-leaflet', async () => {
  const { useEffect } = await import('react');
  return {
    TileLayer: ({ url, eventHandlers, ...options }) => {
      useEffect(() => { tileFixture.mountCount += 1; }, []);
      tileFixture.layer = tileLayer(url, options);
      tileFixture.layer._tileZoom = 12;
      tileFixture.eventHandlers = eventHandlers;
      return <div data-testid="local-tile-fixture" />;
    },
  };
});

import Basemap, { BoundaryCredits, StreetCredits } from './Basemap';

describe('basemap and credits', () => {
  beforeEach(() => {
    config.MAP_BASEMAP_ENABLED = true;
    config.MAP_TILE_URL = '/fixtures/tiles/{z}/{x}/{y}.png';
    tileFixture.mountCount = 0;
  });

  afterEach(() => {
    config.MAP_TILE_SUBDOMAINS = undefined;
    config.MAP_TILE_ATTRIBUTION = undefined;
    config.MAP_TILE_CONFIG_INCOMPLETE = false;
  });

  it('passes the configured tile subdomains to Leaflet', () => {
    config.MAP_TILE_URL = 'https://{s}.tiles.example.test/{z}/{x}/{y}.png';
    config.MAP_TILE_SUBDOMAINS = ['0', '1', '2', '3'];
    render(<Basemap />);
    expect(tileFixture.layer.getTileUrl({ x: 1, y: 2 })).toBe('https://3.tiles.example.test/12/1/2.png');
  });

  it('keeps both linked credits visible during a tile failure and recovers on retry', async () => {
    render(<><Basemap /><StreetCredits /><BoundaryCredits /></>);
    expect(tileFixture.layer.getTileUrl({ x: 1, y: 2 })).toBe('/fixtures/tiles/12/1/2.png');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    act(() => {
      tileFixture.eventHandlers.tileerror({ tile: document.createElement('img') });
      tileFixture.eventHandlers.load();
    });
    expect(screen.getByRole('status')).toHaveTextContent('could not fully load');
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(screen.getByRole('link', { name: 'Office for National Statistics' })).toBeVisible();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry street map' }));
    expect(tileFixture.mountCount).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Retrying street map');
    act(() => {
      tileFixture.eventHandlers.load();
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps a partial failure visible until the failed tile is removed', () => {
    const failedTile = document.createElement('img');
    render(<Basemap />);
    act(() => { tileFixture.eventHandlers.tileerror({ tile: failedTile }); });
    act(() => { tileFixture.eventHandlers.load(); });
    expect(screen.getByRole('status')).toHaveTextContent('could not fully load');

    act(() => { tileFixture.eventHandlers.tileunload({ tile: failedTile }); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('uses the configured provider credit without duplicating built-in attribution', () => {
    config.MAP_TILE_ATTRIBUTION = '<a href="https://provider.example/credit">Tile provider</a>';
    render(<StreetCredits />);
    expect(screen.getByRole('link', { name: 'Tile provider' })).toBeVisible();
    expect(screen.queryByRole('link', { name: '© OpenStreetMap contributors' })).not.toBeInTheDocument();
  });

  it('renders configured attribution as text and safe links, never as HTML', () => {
    config.MAP_TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" onclick="alert(1)">OpenStreetMap</a> contributors <img src=x onerror="alert(1)"><script>alert(1)</script> <a href="javascript:alert(1)">bad</a>';
    const { container } = render(<StreetCredits />);
    const credits = container.querySelector('.city-map-credit');

    const link = screen.getByRole('link', { name: 'OpenStreetMap' });
    expect(link).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(link).not.toHaveAttribute('onclick');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(credits).toHaveTextContent('© OpenStreetMap contributors');
    expect(credits.querySelector('img, script')).toBeNull();
    expect(screen.queryByRole('link', { name: 'bad' })).not.toBeInTheDocument();
  });

  it('uses only boundary credits when tiles are disabled', () => {
    config.MAP_BASEMAP_ENABLED = false;
    config.MAP_TILE_URL = null;
    render(<><Basemap /><StreetCredits /><BoundaryCredits /></>);
    expect(screen.queryByTestId('local-tile-fixture')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '© OpenStreetMap contributors' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Office for National Statistics' })).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('explains an incomplete provider override with the tiles off', () => {
    config.MAP_BASEMAP_ENABLED = false;
    config.MAP_TILE_URL = null;
    config.MAP_TILE_CONFIG_INCOMPLETE = true;
    render(<Basemap />);
    expect(screen.queryByTestId('local-tile-fixture')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('needs a tile URL and attribution');
  });
});

it('keeps focus on the Menu button when the street map retry fails again', async () => {
  config.MAP_BASEMAP_ENABLED = true;
  config.MAP_TILE_URL = '/fixtures/tiles/{z}/{x}/{y}.png';
  const fail = () => act(() => { tileFixture.eventHandlers.tileerror({ tile: document.createElement('img') }); });
  render(
    <div className="ward-map-explorer">
      <button type="button" className="city-menu-button">Menu</button>
      <Basemap />
    </div>,
  );
  fail();

  screen.getByRole('button', { name: 'Retry street map' }).focus();
  await userEvent.setup().keyboard('{Enter}');
  fail();

  expect(screen.getByRole('button', { name: 'Retry street map' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Menu' })).toHaveFocus();
});
