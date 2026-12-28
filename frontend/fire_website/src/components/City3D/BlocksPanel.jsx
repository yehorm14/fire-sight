import { useContext } from 'react';
import LayerStatus from './LayerStatus';
import SourceLine from './credits/SourceLine';
import { SourcesContext } from './credits/useSources';

const number = (value) => value.toLocaleString('en-GB');

function tallestBlocks(data) {
  const { blocks, block_details: details } = data ?? {};
  return Array.isArray(blocks?.tallest)
    ? blocks.tallest.flatMap((uid) => (details?.[uid] ? [{ uid, ...details[uid] }] : []))
    : [];
}

/**
 * The text form of the buildings. Counts come from the data files, never from the map.
 * `folded` keeps the list closed until asked for: on one column its ten rows are over a screen long.
 */
export default function BlocksPanel({ ward, index, wardText, onShow, folded = false }) {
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
    <section className="city-panel city-blocks" aria-labelledby="city-blocks-title">
      <h2 id="city-blocks-title">Building blocks</h2>
      <LayerStatus status={index.status} error="The building counts could not load." onRetry={index.retry}>
        {count !== undefined && (
          <p data-testid="block-count">
            <strong>{number(count)}</strong> building blocks in {ward.ward_name}, of {number(index.data.counts.buildings)} in the city.
            {index.data.counts.estimated > 0 && ` ${number(index.data.counts.estimated)} heights are estimated.`}
          </p>
        )}
      </LayerStatus>
      <p className="city-muted">
        Some newer estates are missing from the source: it was built from a laser scan flown in 2020 to 2021
        {published ? ` and published on ${published}` : ''}.
      </p>
      <LayerStatus
        status={wardText.status}
        loading="Loading the tallest blocks…"
        error="The list of tallest blocks for this ward could not load."
        onRetry={wardText.retry}
      >
        {list && (folded
          ? <details className="city-blocks-list"><summary>Tallest blocks ({tallest.length})</summary>{list}</details>
          : <><h3>Tallest blocks</h3>{list}</>)}
      </LayerStatus>
      <SourceLine id="buildings" />
    </section>
  );
}
