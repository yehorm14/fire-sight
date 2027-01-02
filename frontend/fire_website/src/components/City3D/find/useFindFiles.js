import { useMemo } from 'react';
import { useApiResource } from '../../../useApiResource';
import { readPlaces } from './find';
import { NORTHERN_IRELAND, POSTCODE_AREAS, postcodeAt, readPostcode } from './postcode';

const FOLDER = '/data/find';
const EXTERNAL = { external: true };

/** The towns and wards of Great Britain, asked for once `wanted`: { places, status, retry } for findPlaces. */
export function usePlaces(wanted) {
  const { data, status, retry } = useApiResource(wanted ? `${FOLDER}/places.json` : null, 'The towns could not load.', EXTERNAL);
  const places = useMemo(() => (data?.towns ? readPlaces(data) : null), [data]);
  return { places, status, retry };
}

/**
 * What the search can say about a postcode, or null where none was typed: { found, text, retry }. `found` is { text, at, council, area }, or null
 * with a `text` that says why. Only the file of its first letters is asked for, so where somebody lives stays on their device.
 */
export function usePostcode(typed) {
  const asked = readPostcode(typed);
  const isKnown = POSTCODE_AREAS.includes(asked?.letters);
  const { data, status, retry } = useApiResource(isKnown ? `${FOLDER}/postcodes/${asked.letters}.json` : null, 'The postcodes could not load.', EXTERNAL);
  if (!asked) return null;
  const say = (text, again = null) => ({ found: null, text, retry: again });
  if (asked.letters === NORTHERN_IRELAND) return say("Northern Ireland's postcodes are not open data. Type the name of a place.");
  if (!isKnown) return say(`No postcode of Great Britain begins with ${asked.letters}.`);
  if (!asked.whole) return say('Type the whole postcode to find it.');
  if (status === 'error') return say('The postcodes could not load.', retry);
  if (!data) return say(`Looking for ${asked.text}…`);
  const found = postcodeAt(data, asked);
  return found ? { found: { text: asked.text, ...found }, text: null, retry: null } : say(`${asked.text} is not a postcode in use.`);
}
