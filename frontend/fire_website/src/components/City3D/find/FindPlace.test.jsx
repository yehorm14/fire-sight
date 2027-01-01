import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import FindPlace from './FindPlace';

const leeds = { name: 'Leeds', camera: { center: [-1.5479, 53.7974], zoom: 11.8 } };
const councils = new Map([['S12000036', { code: 'S12000036', name: 'City of Edinburgh', nation: 'scotland' }]]);
const wards = [{ id: 'S13002976', name: 'Calton' }];
const noStreets = { status: 'idle', where: null, far: true, unpublished: null, find: () => [] };
const inLeeds = { status: 'ready', where: 'Leeds', far: false, unpublished: null, find: (typed) => (typed === 'park' ? [{ name: 'Park Row', at: [-1.548, 53.798], metres: 240 }] : []) };

function shown(props = {}) {
  const calls = { onShowPlace: vi.fn(), onShowStreet: vi.fn(), onWanted: vi.fn() };
  const view = render(<FindPlace cities={[leeds]} councils={councils} wards={wards} streets={noStreets} areaNameAt={() => 'Little London and Woodhouse'} {...calls} {...props} />);
  return { ...calls, ...view };
}
const type = (value) => fireEvent.change(screen.getByRole('searchbox', { name: 'Find a city, council or street' }), { target: { value } });

it('is a search of its own, with a field that says what it finds', () => {
  shown();
  expect(within(screen.getByRole('search')).getByRole('searchbox')).toHaveAccessibleName('Find a city, council or street');
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByRole('status')).toBeNull();
});

it('lists the places that match with what each is, and shows the one chosen', () => {
  const { onShowPlace } = shown();
  type('lee');
  expect(screen.getByRole('listitem')).toHaveTextContent('Leedscity');
  fireEvent.click(screen.getByRole('button', { name: 'Leeds' }));
  expect(onShowPlace).toHaveBeenCalledWith({ kind: 'city', name: 'Leeds', place: leeds, note: 'city' });
});

it('empties the field and takes the list away once a place is chosen, and keeps the keyboard in the field', () => {
  shown();
  type('calt');
  fireEvent.click(screen.getByRole('button', { name: 'Calton' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.getByRole('searchbox')).toHaveFocus();
});

it('leaves the keyboard where showing the place has put it', () => {
  const { container } = shown({ onShowPlace: () => document.getElementById('elsewhere').focus() });
  container.insertAdjacentHTML('beforeend', '<button id="elsewhere">Map</button>');
  type('calt');
  fireEvent.click(screen.getByRole('button', { name: 'Calton' }));
  expect(screen.getByRole('button', { name: 'Map' })).toHaveFocus();
});

it('asks for the streets once there are three letters', () => {
  const { onWanted } = shown();
  type('pa');
  expect(onWanted).not.toHaveBeenCalled();
  type('par');
  expect(onWanted).toHaveBeenCalled();
});

it('lists the streets of the city in view after the places, with their area and how far they are', () => {
  const { onShowStreet } = shown({ streets: inLeeds });
  type('park');
  expect(screen.getByRole('listitem')).toHaveTextContent('Park Rowstreet, Little London and Woodhouse, 0.2 km away');
  expect(screen.getByRole('status')).toHaveTextContent('1 found. Streets are searched in Leeds.');
  fireEvent.click(screen.getByRole('button', { name: 'Park Row' }));
  expect(onShowStreet).toHaveBeenCalledWith({ name: 'Park Row', at: [-1.548, 53.798] });
});

it('says where the streets are searched when nothing has that name', () => {
  shown({ streets: inLeeds });
  type('zzz');
  expect(screen.getByRole('status')).toHaveTextContent('Nothing of that name. Streets are searched in Leeds.');
});

it('says how to search the streets from high up, and where there are none to search', () => {
  const { rerender } = shown();
  type('calt');
  expect(screen.getByRole('status')).toHaveTextContent('1 found. Zoom in to a city to search its streets.');
  rerender(<FindPlace cities={[leeds]} councils={councils} wards={wards} streets={{ ...noStreets, status: 'ready', far: false, unpublished: 'Belfast' }} areaNameAt={() => null} />);
  expect(screen.getByRole('status')).toHaveTextContent('1 found. No streets are known in Belfast.');
  rerender(<FindPlace cities={[leeds]} councils={councils} wards={wards} streets={{ ...noStreets, status: 'ready', far: false }} areaNameAt={() => null} />);
  expect(screen.getByRole('status')).toHaveTextContent('1 found. No streets are known here yet.');
});

it('says so while the streets load, and offers to try again when they could not', () => {
  const retry = vi.fn();
  const { rerender } = shown({ streets: { ...noStreets, status: 'loading', far: false } });
  type('calt');
  expect(screen.getByRole('status')).toHaveTextContent('1 found. Loading the streets…');
  rerender(<FindPlace cities={[leeds]} councils={councils} wards={wards} streets={{ ...noStreets, status: 'error', far: false, retry }} areaNameAt={() => null} />);
  expect(screen.getByRole('status')).toHaveTextContent('1 found. The streets could not load.');
  fireEvent.click(screen.getByRole('button', { name: 'Retry the streets' }));
  expect(retry).toHaveBeenCalled();
});

it('says that postcodes are not searched yet, in place of finding nothing', () => {
  shown({ streets: inLeeds });
  type('LS2 9JT');
  expect(screen.getByRole('status')).toHaveTextContent('Postcodes are not searched yet. Type the name of a street or place.');
});

it('offers nothing to press before there is a map to show it on', () => {
  shown({ onShowPlace: null, onShowStreet: null, streets: inLeeds });
  type('lee');
  expect(screen.getByRole('button', { name: 'Leeds' })).toBeDisabled();
  type('park');
  expect(screen.getByRole('button', { name: 'Park Row' })).toBeDisabled();
});

it('shows the first of the list on Enter, and nothing while there is none or no map yet', () => {
  const enter = () => fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
  const { onShowPlace, onShowStreet, unmount } = shown({ streets: inLeeds, wards: [{ id: 'S13002988', name: 'Victoria Park' }] });
  enter();
  type('zzz');
  enter();
  expect([onShowPlace, onShowStreet].flatMap((show) => show.mock.calls)).toEqual([]);
  type('park');
  enter();
  expect(onShowStreet).toHaveBeenCalledWith({ name: 'Park Row', at: [-1.548, 53.798] });
  expect(screen.getByRole('searchbox')).toHaveValue('');
  type('lee');
  enter();
  expect(onShowPlace).toHaveBeenCalledWith(expect.objectContaining({ name: 'Leeds' }));
  unmount();
  shown({ onShowPlace: null });
  type('lee');
  enter();
  expect(screen.getByRole('searchbox')).toHaveValue('lee');
});

it('empties the field on Escape', () => {
  shown();
  type('lee');
  fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(screen.queryByRole('list')).toBeNull();
});

it('takes the list away when the keyboard or pointer leaves the search, and brings it back with the field', () => {
  shown();
  type('lee');
  fireEvent.blur(screen.getByRole('searchbox'), { relatedTarget: document.body });
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.getByRole('searchbox')).toHaveValue('lee');
  fireEvent.focus(screen.getByRole('searchbox'));
  expect(screen.getByRole('list')).toBeInTheDocument();
});

it('keeps the list while the keyboard moves from the field into it', () => {
  shown();
  type('lee');
  fireEvent.blur(screen.getByRole('searchbox'), { relatedTarget: screen.getByRole('button', { name: 'Leeds' }) });
  expect(screen.getByRole('list')).toBeInTheDocument();
});

it('says only Search in the short field of a phone, and all of it once the field has the screen to itself', () => {
  shown({ compact: true });
  const field = screen.getByRole('searchbox', { name: 'Find a city, council or street' });
  expect(field).toHaveAttribute('placeholder', 'Search');
  fireEvent.focus(field);
  expect(field).toHaveAttribute('placeholder', 'Find a city, council or street');
  fireEvent.blur(field, { relatedTarget: document.body });
  expect(field).toHaveAttribute('placeholder', 'Search');
});

it('says all of it in the field of a wide screen', () => {
  shown();
  expect(screen.getByRole('searchbox')).toHaveAttribute('placeholder', 'Find a city, council or street');
});

it('puts a street before a place that only holds what was typed, and after one that begins with it', () => {
  const streets = { ...inLeeds, find: (typed) => [{ name: typed === 'park' ? 'Park Row' : 'Lee Lane', at: [-1.548, 53.798], metres: 240 }] };
  shown({ streets, wards: [{ id: 'S13002988', name: 'Victoria Park' }] });
  type('park');
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Park Row', 'Victoria Park']);
  type('lee');
  expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Leeds', 'Lee Lane']);
});
