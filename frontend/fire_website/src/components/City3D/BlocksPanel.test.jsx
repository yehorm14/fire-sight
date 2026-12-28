import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import BlocksPanel from './BlocksPanel';
import { SourcesContext } from './credits/useSources';
import { wardTextFixture } from './testData';

const ward = { ward_id: 'S13002976', ward_name: 'Anderston/City/Yorkhill' };
const index = { status: 'ready', data: { counts: { buildings: 61470, estimated: 0, wards: { S13002976: 870 } } } };

it('gives the count from the index and lists the tallest blocks', () => {
  const onShow = vi.fn();
  render(<BlocksPanel ward={ward} index={index} wardText={{ status: 'ready', data: wardTextFixture }} onShow={onShow} />);
  expect(screen.getByTestId('block-count')).toHaveTextContent('870 building blocks in Anderston/City/Yorkhill, of 61,470 in the city.');
  expect(screen.getAllByRole('listitem')[1]).toHaveTextContent('21.5 m average, no named street within 50 m');
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('32.8 m average, nearest named street: Hope Street');
  expect(screen.getByText(/nearest named street within 50 m of the block's outline\. It is not the block's address\./)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show on map: NS56NE_1' }));
  expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ uid: 'NS56NE_1', lon: -4.2578 }));
});

it('keeps the list of tallest blocks closed on one column, where it is over a screen long', () => {
  const props = { ward, index, wardText: { status: 'ready', data: wardTextFixture }, onShow: () => {} };
  const { rerender } = render(<BlocksPanel {...props} folded />);
  const summary = screen.getByText('Tallest blocks (2)');
  expect(summary.closest('details')).not.toHaveAttribute('open');
  expect(summary.closest('details')).toContainElement(screen.getByText(/nearest named street: Hope Street/));
  rerender(<BlocksPanel {...props} />);
  expect(screen.getByRole('heading', { name: 'Tallest blocks' })).toBeInTheDocument();
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
});

it('keeps the count and says so when the ward list cannot load', () => {
  const retry = vi.fn();
  render(<BlocksPanel ward={ward} index={index} wardText={{ status: 'error', retry }} onShow={null} />);
  expect(screen.getByTestId('block-count')).toHaveTextContent('870');
  expect(screen.getByRole('alert')).toHaveTextContent('could not load');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(retry).toHaveBeenCalled();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
});

it('says street names are missing instead of claiming no street is nearby', () => {
  const data = {
    ...wardTextFixture,
    streets: { included: false, reason: 'Street names are not included.', max_distance_m: null },
    block_details: { ...wardTextFixture.block_details, NS56NE_1: { ...wardTextFixture.block_details.NS56NE_1, street: null } },
  };
  render(<BlocksPanel ward={ward} index={index} wardText={{ status: 'ready', data }} onShow={null} />);
  expect(screen.getByText('Street names are not included.')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('32.8 m average (NS56NE_1)');
  expect(screen.queryByText(/no named street/)).not.toBeInTheDocument();
});

it("says beside the count that newer estates are missing, with the source's date", () => {
  render(
    <SourcesContext.Provider value={{ buildings: { source_date: '2025-03-10' } }}>
      <BlocksPanel ward={ward} index={index} wardText={{ status: 'loading' }} onShow={null} />
    </SourcesContext.Provider>,
  );
  expect(screen.getByTestId('block-count').closest('section'))
    .toHaveTextContent('Some newer estates are missing from the source: it was built from a laser scan flown in 2020 to 2021 and published on 2025-03-10.');
});
