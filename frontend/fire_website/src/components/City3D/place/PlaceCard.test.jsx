import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rankText, rateText, rangeText } from './likely';
import PlaceCard from './PlaceCard';

const NO_ARRIVALS = { status: 'idle', at: () => null };
const engine = (station) => ({ station, usual: 360, low: 300, high: 480 });
const ARRIVALS = { status: 'ready', moment: { hour: 17, day: 'weekday' }, at: () => ({ now: { first: engine('Cookridge'), second: engine('Moortown') }, basis: 'england' }) };
const HERE = [-1.577, 53.82];
const accuracy = { homes: { what: 'home fires' }, buildings: { what: 'commercial building fires' } };
const AT = {
  area: { area: 'E01', name: 'Leeds 042B', homes_score: 76, homes_expected: 0.72, homes_low: 0, homes_high: 2, buildings_score: 12, buildings_expected: 0.02, buildings_low: 0, buildings_high: 0 },
  ward: 'Headingley and Hyde Park', council: { code: 'E08000035', nation: 'england', name: 'Leeds', homes_expected: 400 }, nation: { rests_on: 'its own fires', accuracy }, year: '2026/27', middle: HERE,
};
const UK = { at: AT, atStatus: 'ready', measure: 'homes', ahead: null, outlook: null, council: AT.council };
const sign = (kind, name, metres) => ({ properties: { kind, name }, geometry: { type: 'Point', coordinates: [HERE[0], HERE[1] + metres / 111_195] } });
const SITES = { data: { features: [sign('fire', 'Cookridge', 900), sign('hospital', 'Leeds General Infirmary', 2600)] } };
const OFF = { on: false };

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ E01: [1310, 600], E02: [480_000, 399_400] })))));
afterEach(() => vi.unstubAllGlobals());

const card = (props) => render(
  <PlaceCard kind="street" title="Brudenell Road" place={HERE} uk={UK} arrivals={NO_ARRIVALS} sites={SITES} water={OFF} essentials={OFF} onClose={() => {}} {...props} />,
);

describe('the words for a number of fires', () => {
  it.each([[3.24, 'About 3.2 a year'], [1, 'About 1.0 a year'], [14.6, 'About 15 a year'], [0.72, 'About 7 in ten years'], [0.1, 'About 1 in ten years'], [0.02, 'Fewer than 1 in ten years']])(
    'says %d a year as "%s"', (expected, text) => expect(rateText(expected)).toBe(text),
  );

  it.each([[76, 'More than in 76 of every 100 small areas of England.'], [99, 'More than in 99 of every 100 small areas of England.'], [100, 'More than in nearly every small area of England.'], [12, 'Fewer than in 88 of every 100 small areas of England.'], [0, 'Fewer than in nearly every small area of England.']])(
    'says a score of %d as "%s"', (score, text) => expect(rankText(score, 'england')).toBe(text),
  );

  it.each([[0, 0, 'most likely none'], [0, 2, 'likely 0 to 2'], [3, 3, 'likely 3']])('says %d to %d as "%s"', (low, high, text) => expect(rangeText(low, high)).toBe(text));
});

describe('the card of a place', () => {
  it('says where it is, in names that people know, with the code of its small area', () => {
    card();
    const region = screen.getByRole('region', { name: 'Brudenell Road' });
    expect(region).toHaveTextContent('Street in Headingley and Hyde Park, Leeds');
  });

  it('says how likely fires are, for homes and for commercial buildings, and compares the homes with the council', async () => {
    card();
    expect(screen.getByRole('heading', { name: 'How likely are fires here?' })).toBeInTheDocument();
    const region = screen.getByRole('region');
    expect(region).toHaveTextContent('Home firesAbout 7 in ten yearsMore than in 76 of every 100 small areas of England. In 2026/27 likely 0 to 2.');
    expect(region).toHaveTextContent('Commercial building firesFewer than 1 in ten yearsFewer than in 88 of every 100 small areas of England. In 2026/27 most likely none.');
    expect(await screen.findByText(/for every 1,000 homes/)).toHaveTextContent(/^1.2 home fires a year for every 1,000 homes, 20% above the average for Leeds.$/);
    expect(region).toHaveTextContent('For the small area around here (Leeds 042B, about 1,300 people)');
    expect(region).toHaveTextContent('They do not say that a building will burn.');
    expect(screen.getByRole('link', { name: 'How past predictions for Leeds held up' })).toHaveAttribute('href', '/predictions/?nation=england&fires=homes&council=E08000035');
  });

  it('looks ahead where the map does', () => {
    const ahead = { years: 20, year: '2046/47', of: () => ({ chance: 34, expected: 0.6, low: 0, high: 3 }) };
    card({ uk: { ...UK, measure: 'homes', ahead, outlook: { tested_to: 15, ahead: [5, 10, 15, 20], nations: { england: { leads: [5, 10, 15, 20] } } } } });
    expect(screen.getByRole('region')).toHaveTextContent('In 2046/47, home fires34% chance to be in the riskiest tenth of EnglandThe average chance is 10%. About 6 in ten years, likely 0 to 3 in 2046/47. A rough guide: small areas could be tested 15 years ahead at most.');
  });

  it('says so while the numbers load and when they could not, and is silent where there are none', () => {
    const retryAreas = vi.fn();
    const { rerender } = card({ uk: { ...UK, at: null, atStatus: 'loading' } });
    expect(screen.getByText('Looking up the fires around here…')).toBeInTheDocument();
    const props = { kind: 'street', title: 'Road', place: HERE, arrivals: NO_ARRIVALS, sites: SITES, water: OFF, essentials: OFF, onClose: () => {} };
    rerender(<PlaceCard {...props} uk={{ ...UK, at: null, atStatus: 'error', retryAreas }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retryAreas).toHaveBeenCalled();
    rerender(<PlaceCard {...props} uk={{ ...UK, at: null, atStatus: 'none' }} />);
    expect(screen.queryByText('How likely are fires here?')).toBeNull();
  });

  it('does not repeat the name of a building that has none while its area is not known', () => {
    card({ kind: 'building', title: 'Building', uk: { ...UK, at: null, atStatus: 'loading' } });
    expect(screen.getAllByText('Building')).toHaveLength(1);
  });

  it('says who comes, and lets a fire be started there', () => {
    const onStartFire = vi.fn();
    card({ arrivals: ARRIVALS, onStartFire });
    expect(screen.getByText(/Cookridge, about 6 minutes/)).toBeInTheDocument();
    expect(screen.queryByText(/Nearest fire station/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Simulate a fire and watch the engines' }));
    expect(onStartFire).toHaveBeenCalledWith(HERE);
  });

  it('names the nearest fire station where there are no arrival times, and says that there are none', () => {
    const onShowSite = vi.fn();
    card({ onShowSite });
    expect(screen.getByRole('region')).toHaveTextContent('There are no arrival times for this place yet. The nearest fire station, in a straight line:');
    fireEvent.click(screen.getByRole('button', { name: 'Cookridge' }));
    expect(onShowSite).toHaveBeenCalledWith(expect.objectContaining({ name: 'Cookridge' }));
  });

  it('lists what is near, and offers the key places and water while they are off', () => {
    const onKeyPlaces = vi.fn();
    card({ onKeyPlaces });
    expect(screen.getByRole('region')).toHaveTextContent('Leeds General InfirmaryHospital with emergency care2.6 km');
    fireEvent.click(screen.getByRole('button', { name: 'Show care homes, schools and water' }));
    expect(onKeyPlaces).toHaveBeenCalled();
    /** The button goes once they are on. */
    expect(screen.getByRole('heading', { name: 'What is near?' })).toHaveFocus();
  });

  it('says that the key places are on their way, and when they could not load', () => {
    const essentials = { on: true, status: 'loading', data: null };
    const { rerender } = card({ sites: { data: { features: [] } }, essentials });
    expect(screen.getByText('Loading the key places…')).toBeInTheDocument();
    const retry = vi.fn();
    rerender(<PlaceCard kind="street" title="Road" place={HERE} uk={UK} arrivals={NO_ARRIVALS} sites={SITES} water={OFF} essentials={{ ...essentials, status: 'error', retry }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('says that the engines of a small area are those to its middle', () => {
    card({ kind: 'area', title: null, arrivals: ARRIVALS });
    expect(screen.getByRole('heading', { name: 'Who comes to a fire in the middle of this area' })).toBeInTheDocument();
  });

  it('lists the nearest key place of each kind once they are on', () => {
    const essentials = { on: true, status: 'ready', data: { features: [sign('school', 'Brudenell Primary', 300), sign('school', 'Far School', 900), sign('care', 'Abbey House', 400)] } };
    const onShowEssential = vi.fn();
    card({ essentials, onShowEssential, onKeyPlaces: vi.fn() });
    expect(screen.getByRole('region')).toHaveTextContent('Brudenell PrimarySchool300 mAbbey HouseCare home400 mLeeds General Infirmary');
    expect(screen.queryByText('Far School')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Abbey House' }));
    expect(onShowEssential).toHaveBeenCalledWith(expect.objectContaining({ name: 'Abbey House', kind: 'care' }));
    expect(screen.queryByRole('button', { name: /Show care homes/ })).toBeNull();
  });

  it('names a small area by its ward, and one of Scotland by its own name', () => {
    const { rerender } = card({ kind: 'area', title: null });
    expect(screen.getByRole('region', { name: 'Headingley and Hyde Park' })).toHaveTextContent('Small area Leeds 042B in Leeds');
    const scotland = { ...AT, ward: null, area: { ...AT.area, name: 'Calton - 03' }, council: { ...AT.council, nation: 'scotland', name: 'Glasgow City' } };
    rerender(<PlaceCard kind="area" title={null} place={HERE} uk={{ ...UK, at: scotland }} arrivals={NO_ARRIVALS} sites={SITES} water={OFF} essentials={OFF} onClose={() => {}} />);
    expect(screen.getByRole('region', { name: 'Calton - 03' })).toHaveTextContent('Small area in Glasgow City');
  });
});
