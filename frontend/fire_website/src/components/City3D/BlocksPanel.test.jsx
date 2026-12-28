import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import BlocksPanel from './BlocksPanel';
import { SourcesContext } from './credits/useSources';
import { wardTextFixture } from './testData';

const ward = { ward_id: 'S13002976', ward_name: 'Anderston/City/Yorkhill' };
const withLow = {
  ...wardTextFixture,
  blocks: { ...wardTextFixture.blocks, tallest: ['NS56NE_1', 'NS56NE_2', 'NS56NE_3'] },
  block_details: { ...wardTextFixture.block_details, NS56NE_3: { height: 18, street: 'Low Street', lon: -4.2, lat: 55.8 } },
};
const show = (data, onShow = null) => render(<BlocksPanel ward={ward} wardText={{ status: 'ready', data }} onShow={onShow} />);

it('lists the blocks that are too high to reach from outside, and says why they matter', () => {
  const onShow = vi.fn();
  show(withLow, onShow);
  const items = screen.getAllByRole('listitem');
  expect(items).toHaveLength(2);
  expect(items[0]).toHaveTextContent('32.8 m on average, nearest named street: Hope Street');
  expect(items[1]).toHaveTextContent('21.5 m on average, no named street within 50 m');
  expect(screen.getByText(/cannot easily reach floors above 18 m from outside/)).toBeInTheDocument();
  expect(screen.getByText('A street is the nearest one within 50 m, not the address.')).toBeInTheDocument();
  expect(screen.queryByText(/highest blocks/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show on map: NS56NE_1' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ uid: 'NS56NE_1', lon: -4.2578 }));
});

it('says that the list is only the start when every block in it is high', () => {
  show(wardTextFixture);
  expect(screen.getByText('The 2 highest blocks:')).toBeInTheDocument();
});

it('says so when the ward has none', () => {
  show({ ...withLow, blocks: { tallest: ['NS56NE_3'] } });
  expect(screen.getByText('No block in Anderston/City/Yorkhill is higher than 18 m on average.')).toBeInTheDocument();
});

it('is closed until asked for', () => {
  show(wardTextFixture);
  expect(screen.getByText('High buildings in this ward').closest('details')).not.toHaveAttribute('open');
});

it('says so when the ward list cannot load', () => {
  const retry = vi.fn();
  render(<BlocksPanel ward={ward} wardText={{ status: 'error', retry }} onShow={null} />);
  expect(screen.getByRole('alert')).toHaveTextContent('could not load');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalled();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
});

it('says street names are missing instead of claiming no street is nearby', () => {
  show({ ...wardTextFixture, streets: { included: false, reason: 'Street names are not included.', max_distance_m: null } });
  expect(screen.getByText('Street names are not included.')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(/^32\.8 m on averageShow on map/);
  expect(screen.queryByText(/no named street/)).not.toBeInTheDocument();
});

it("says that newer buildings are missing, with the source's date", () => {
  render(
    <SourcesContext.Provider value={{ buildings: { source_date: '2025-03-10' } }}>
      <BlocksPanel ward={ward} wardText={{ status: 'loading' }} onShow={null} />
    </SourcesContext.Provider>,
  );
  expect(screen.getByText(/laser scan of 2020 to 2021, published on 2025-03-10, so newer buildings are missing/)).toBeInTheDocument();
});
