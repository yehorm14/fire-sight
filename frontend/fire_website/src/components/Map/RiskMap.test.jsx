import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import RiskMap from './RiskMap';

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }) => <div>{children}</div>,
  ZoomControl: () => null,
}));
vi.mock('./Basemap', () => ({ default: () => null, MapCredits: () => null }));
vi.mock('./EventLayer', () => ({ default: () => null }));
vi.mock('./PremisesLayer', () => ({ default: () => null }));
vi.mock('./RiskLayer', () => ({
  default: ({ highlightedBand, lead, selectedWardId }) => (
    <div aria-label="Ward polygons" data-active-band={highlightedBand ?? ''} data-lead={lead} data-ward={selectedWardId} />
  ),
}));

const features = [30, 39, 49, 58].map((risk_score) => ({ properties: { risk_score } }));

it('keeps an explicit band above hover and clears under the pointer without changing the ward or year', async () => {
  const user = userEvent.setup();
  render(<RiskMap dataSource="model" geoData={{ features }} lead={2} selectedWardId="w1" />);
  const low = screen.getByRole('button', { name: '28–35' });
  const high = screen.getByRole('button', { name: '52–100' });
  const polygons = screen.getByLabelText('Ward polygons');

  fireEvent.pointerOver(low, { pointerType: 'touch' });
  expect(polygons).toHaveAttribute('data-active-band', '');
  await user.hover(low);
  expect(polygons).toHaveAttribute('data-active-band', 'ward-2');
  expect(low).toHaveAttribute('aria-pressed', 'false');

  await user.click(high);
  expect(high).toHaveAttribute('aria-pressed', 'true');
  expect(polygons).toHaveAttribute('data-active-band', 'ward-5');
  await user.hover(low);
  expect(polygons).toHaveAttribute('data-active-band', 'ward-5');

  await user.click(high);
  expect(high).toHaveFocus();
  expect(high).toHaveAttribute('aria-pressed', 'false');
  expect(polygons).toHaveAttribute('data-active-band', '');
  expect(polygons).toHaveAttribute('data-ward', 'w1');
  expect(polygons).toHaveAttribute('data-lead', '2');
});

it('resets highlight on changing the measure or data source', async () => {
  const user = userEvent.setup();
  const props = { dataSource: 'model', geoData: { features }, lead: 2 };
  const { rerender } = render(<RiskMap {...props} />);
  const polygons = () => screen.getByLabelText('Ward polygons');

  await user.click(screen.getByRole('button', { name: '52–100' }));
  rerender(<RiskMap {...props} forecastPeriod={{ years: ['2027/2028'] }} />);
  expect(polygons()).toHaveAttribute('data-active-band', '');
  await user.click(screen.getByRole('button', { name: 'Unavailable' }));
  expect(polygons()).toHaveAttribute('data-active-band', 'unavailable');

  rerender(<RiskMap {...props} />);
  expect(polygons()).toHaveAttribute('data-active-band', '');
  await user.click(screen.getByRole('button', { name: '52–100' }));
  rerender(<RiskMap {...props} dataSource="mock" />);
  expect(polygons()).toHaveAttribute('data-active-band', '');
});
