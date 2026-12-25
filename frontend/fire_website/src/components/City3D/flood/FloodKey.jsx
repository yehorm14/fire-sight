import { useContext } from 'react';
import { cityColors } from '../cityStyle';
import { SourcesContext } from '../credits/useSources';
import { EXTENT_OPACITY, extentColor } from './floodLayer';
import { INDICATIVE } from './keyLimits';
import './flood.css';

const number = (value) => value.toLocaleString('en-GB');

function Swatch({ color, opacity = 1 }) {
  return <span className="city-flood-swatch" style={{ background: color, opacity }} aria-hidden="true" />;
}

function blocksText(data, result) {
  if (!result?.blocks?.length) {
    return result?.blocks_touched === 0
      ? `No blocks are marked: SEPA's map shows this extent touching none in ${data.ward_name}.`
      : 'No blocks are marked.';
  }
  const listed = result.blocks.length;
  const some = result.blocks_touched > listed ? ` (${number(listed)} of ${number(result.blocks_touched)} touched)` : '';
  return `Purple blocks: listed blocks in ${data.ward_name} only${some}.`;
}

/** The key directly under the map while a scenario is drawn, so that a shared link cannot be read as fire data. */
export default function FloodKey({ scenario, wardText, nightMode }) {
  const limits = useContext(SourcesContext).floods?.limits;
  const data = wardText.data;
  const result = data?.floods?.[scenario.id];
  return (
    <div className="city-flood-key" role="group" aria-label="Flood map key">
      <p>
        <Swatch color={extentColor(nightMode)} opacity={EXTENT_OPACITY} />
        <strong>SEPA&apos;s map shows: {scenario.source_title}, {scenario.likelihood_label.toLowerCase()}</strong>
      </p>
      <p>
        {result?.blocks?.length > 0 && <Swatch color={cityColors(nightMode).flooded} />}
        {blocksText(data, result)}
      </p>
      {limits?.includes(INDICATIVE) && <p className="city-muted">SEPA: &ldquo;{INDICATIVE}&rdquo;</p>}
      {scenario.required_attribution && (
        <p className="city-muted city-flood-required">
          {scenario.required_attribution}
          {scenario.statements_url && (
            <>
              {' '}
              <a href={scenario.statements_url} target="_blank" rel="noreferrer">
                <span className="city-visually-hidden">SEPA&apos;s attribution</span>{' '}Statements (PDF)
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}
