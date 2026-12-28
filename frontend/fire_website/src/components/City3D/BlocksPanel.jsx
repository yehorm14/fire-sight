import { useContext } from 'react';
import LayerStatus from './LayerStatus';
import { SourcesContext } from './credits/useSources';

/** Above this, floors "cannot be easily reached by fire and rescue service equipment and personnel" (clause 2.14.2). */
const HIGH_M = 18;
const STANDARD = 'https://www.gov.scot/publications/building-standards-technical-handbook-2022-domestic/2-fire/2-14-fire-rescue-service-facilities/';

function tallestBlocks(data) {
  const { blocks, block_details: details } = data ?? {};
  return Array.isArray(blocks?.tallest)
    ? blocks.tallest.flatMap((uid) => (details?.[uid] ? [{ uid, ...details[uid] }] : []))
    : [];
}

/** The ward's high blocks, which are the hard ones for fire crews. Closed until asked for. From the data files, never from the map. */
export default function BlocksPanel({ ward, wardText, onShow }) {
  const listed = tallestBlocks(wardText.data);
  const high = listed.filter(({ height }) => height > HIGH_M);
  const streets = wardText.data?.streets;
  const published = useContext(SourcesContext).buildings?.source_date;
  // "No named street" is only true once streets have been looked for. It says what was looked for, never an address.
  const streetText = (block) => {
    if (streets?.included === false) return '';
    return block.street
      ? `, nearest named street: ${block.street}`
      : `, no named street within ${streets?.max_distance_m ?? 50} m`;
  };
  return (
    <details className="city-more city-blocks">
      <summary>High buildings in this ward</summary>
      <p>
        Fire crews cannot easily reach floors above {HIGH_M} m from outside, so they need stairs, lifts and water mains
        inside (<a href={STANDARD} target="_blank" rel="noreferrer">Scottish building standards</a>).
      </p>
      <LayerStatus
        status={wardText.status}
        loading="Loading the high buildings…"
        error="The list of high buildings for this ward could not load."
        onRetry={wardText.retry}
      >
        {high.length === 0 ? <p>No block in {ward?.ward_name} is higher than {HIGH_M} m on average.</p> : (
          <>
            {high.length === listed.length && <p>The {high.length} highest blocks:</p>}
            <ol>
              {high.map((block) => (
                <li key={block.uid}>
                  <span>{block.height} m on average{streetText(block)}</span>
                  <button type="button" className="city-button" disabled={!onShow} onClick={() => onShow(block)}>
                    Show on map<span className="city-visually-hidden">: {block.uid}</span>
                  </button>
                </li>
              ))}
            </ol>
            {streets?.included === false && <p className="city-muted">{streets.reason}</p>}
            {streets?.included && <p className="city-muted">A street is the nearest one within {streets.max_distance_m} m, not the address.</p>}
          </>
        )}
      </LayerStatus>
      <p className="city-muted">
        Heights are from a laser scan of 2020 to 2021{published ? `, published on ${published}` : ''}, so newer buildings are missing.
      </p>
    </details>
  );
}
