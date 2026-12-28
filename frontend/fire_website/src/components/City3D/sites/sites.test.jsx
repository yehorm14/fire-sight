import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SiteCard from './SiteCard';
import { NearestStations } from './SitesPanel';
import { metresBetween } from '../shape';
import { distanceLabel, nearestSites } from './sites';
import { sitesLayer } from './sitesLayer';

const site = (kind, name, lon, lat, more) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { kind, name, ...more } });
const data = { features: [
  site('fire', 'Springburn Fire Station', -4.23, 55.885), site('fire', 'Calton Fire Station', -4.2241, 55.8528, { crew: 'full-time', engines: 2 }),
  site('hospital', 'Glasgow Royal Infirmary', -4.235, 55.865), site('fire', 'Cowcaddens Fire Station', -4.2563, 55.8697),
] };
const CENTRE = [-4.25, 55.861];

it('measures as the crow flies', () => {
  expect(metresBetween([-4.25, 55.86], [-3.19, 55.95])).toBeCloseTo(66_825, -1);
  expect(metresBetween(CENTRE, CENTRE)).toBe(0);
  expect([20, 340, 940, 960, 9940, 12_400].map(distanceLabel)).toEqual(['50 m', '350 m', '950 m', '1.0 km', '9.9 km', '12 km']);
});

it('finds the nearest signs of one kind, and none before the file has loaded', () => {
  expect(nearestSites(data, 'fire', CENTRE, 2).map(({ name }) => name)).toEqual(['Cowcaddens Fire Station', 'Calton Fire Station']);
  expect(nearestSites(null, 'fire', CENTRE)).toEqual([]);
});

it('tells how a station is crewed and which ones are next', () => {
  const onShow = vi.fn();
  const calton = { ...data.features[1].properties, at: data.features[1].geometry.coordinates };
  render(<SiteCard site={calton} sites={{ data }} onClose={() => {}} onShow={onShow} />);
  expect(screen.getByText('2 fire engines, crew at the station day and night.')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Cowcaddens Fire Station' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ at: [-4.2563, 55.8697] }));
});

it('describes a power station, and a station without a name', () => {
  const show = (properties) => render(<SiteCard site={{ at: CENTRE, ...properties }} sites={{ data: { features: [] } }} onClose={() => {}} />);
  show({ kind: 'power', name: 'Torness', fuel: 'Nuclear', mw: 1185 });
  expect(screen.getByText('Nuclear power station, 1,185 MW')).toBeInTheDocument();
  show({ kind: 'fire', name: 'Fire station' });
  expect(screen.getByText('Its name is not on the open map.')).toBeInTheDocument();
});

it('lists the nearest stations for those who do not use the map', () => {
  render(<NearestStations sites={{ status: 'ready', data }} centre={CENTRE} onShow={null} />);
  expect(screen.getAllByRole('button', { hidden: true })[0]).toBeDisabled();
});

it('draws nothing while off, and names only with the glyphs of the street style', () => {
  expect(sitesLayer.sources({ sites: null })).toEqual({});
  expect(sitesLayer.layers({ sites: null })).toEqual({});
  const [plain] = sitesLayer.layers({ sites: 'uk-risk://signs/1' }).labels;
  expect(plain.layout).not.toHaveProperty('text-field');
  expect(sitesLayer.layers({ sites: 'uk-risk://signs/1', hasStreets: true }).labels[0].layout).toHaveProperty('text-field');
});
