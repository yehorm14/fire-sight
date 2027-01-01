import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import NearestPlaces from './NearestPlaces';

const CENTRE = [-4.25, 55.86];
const off = { on: false };
const sites = {
  on: true, status: 'ready',
  data: { features: [{ properties: { kind: 'fire', name: 'Calton' }, geometry: { type: 'Point', coordinates: [-4.22, 55.85] } }] },
};
const water = { on: true, accessStatus: 'loading', hydrantStatus: 'loading', access: null, hydrants: null };
const essentials = { on: true, status: 'loading', data: null };
const show = (layers) => render(<NearestPlaces sites={off} water={off} essentials={off} centre={CENTRE} onShowSite={() => {}} {...layers} />);

it('is one list of the layers that are on, and says how to add the others', () => {
  show({ sites });
  expect(screen.getAllByRole('group', { hidden: true })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Calton', hidden: true })).toBeEnabled();
  expect(screen.getByText('Switch on hydrants and open water, or care homes, schools and other key places above to list them here too.')).toBeInTheDocument();
  expect(screen.queryByText('Hydrants that volunteers have mapped')).toBeNull();
});

it('asks for a closer look from high up, where the nearest to the middle is near nothing', () => {
  show({ sites, far: true });
  expect(screen.getByText('Zoom in to a place to list what is nearest to it.')).toBeInTheDocument();
  expect(screen.queryByText('Nearest to here')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Calton', hidden: true })).toBeNull();
});

it('has every part with all three on, and is gone with none', () => {
  const { unmount } = show({ sites, water, essentials });
  expect(screen.getByText('Fire stations')).toBeInTheDocument();
  expect(screen.getByText('Hydrants that volunteers have mapped')).toBeInTheDocument();
  expect(screen.getByText('Loading the places…')).toBeInTheDocument();
  expect(screen.queryByText(/^Switch on/)).toBeNull();
  unmount();
  show({});
  expect(screen.queryByText('Nearest to here')).toBeNull();
});
