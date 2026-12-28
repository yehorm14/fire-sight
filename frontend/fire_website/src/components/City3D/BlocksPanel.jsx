import { useContext } from 'react';
import LayerStatus from './LayerStatus';
import { SourcesContext } from './credits/useSources';

const number = (value) => value.toLocaleString('en-GB');

function tallestBlocks(data) {
  const { blocks, block_details: details } = data ?? {};
  return Array.isArray(blocks?.tallest)
    ? blocks.tallest.flatMap((uid) => (details?.[uid] ? [{ uid, ...details[uid] }] : []))
    : [];
}

/**
 * The text form of the buildings, closed until asked for. Counts come from the data files, never from the map.
 */
export default function BlocksPanel({ ward, index, wardText, onShow }) {
  const count = index.data?.counts?.wards?.[ward?.ward_id];
  const tallest = tallestBlocks(wardText.data);
  const streets = wardText.data?.streets;
  const published = useContext(SourcesContext).buildings?.source_date;
  // "No named street" is only true once streets have been looked for. It says what was looked for, never an address.
  const streetText = (block) => {
    if (streets?.included === false) return '';
    return block.street
      ? `, nearest named street: ${block.street}`
      : `, no named street within ${streets?.max_distance_m ?? 50} m`;
  };
  const list = tallest.length > 0 && (
    <>
      {streets?.included === false && <p className="city-muted">{streets.reason}</p>}
      {streets?.included && (
        <p className="city-muted">
          The street is the nearest named street within {streets.max_distance_m} m of the block&apos;s outline.
          It is not the block&apos;s address.
        </p>
      )}
      <ol>
        {tallest.map((block) => (
          <li key={block.uid}>
            <span>{block.height} m average{streetText(block)} ({block.uid})</span>
            <button type="button" className="city-button" disabled={!onShow} onClick={() => onShow(block)}>
              Show on map<span className="city-visually-hidden">: {block.uid}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
  return (
    <details className="city-more city-blocks">
      <summary>Tallest buildings in this ward</summary>
      <LayerStatus status={index.status} error="The building counts could not load." onRetry={index.retry}>
        {count !== undefined && (
          <p data-testid="block-count">
            <strong>{number(count)}</strong> building blocks in {ward.ward_name}, of {number(index.data.counts.buildings)} in the city.
            {index.data.counts.estimated > 0 && ` ${number(index.data.counts.estimated)} heights are estimated.`}
          </p>
        )}
      </LayerStatus>
      <LayerStatus
        status={wardText.status}
        loading="Loading the tallest blocks…"
        error="The list of tallest blocks for this ward could not load."
        onRetry={wardText.retry}
      >
        {list}
      </LayerStatus>
      <p className="city-muted">
        Some newer estates are missing from the source: it was built from a laser scan flown in 2020 to 2021
        {published ? ` and published on ${published}` : ''}.
      </p>
    </details>
  );
}
