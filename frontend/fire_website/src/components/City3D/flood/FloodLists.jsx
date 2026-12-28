import { useContext, useState } from 'react';
import LayerStatus from '../LayerStatus';
import Limits from '../credits/Limits';
import { SourcesContext } from '../credits/useSources';

const number = (value) => value.toLocaleString('en-GB');
const plural = (count, noun) => `${number(count)} ${noun}${count === 1 ? '' : 's'}`;
const NO_STREETS = 'Street names are not included.';

/** A long list, closed at first so that it does not push the other panels away. */
function Listed({ summary, label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && <div className="city-flood-scroll" role="region" aria-label={label} tabIndex={0}>{children}</div>}
    </details>
  );
}

function Streets({ streets, result }) {
  if (!streets?.included) return <p className="city-muted">{streets?.reason ?? NO_STREETS}</p>;
  if (!Array.isArray(result.streets)) return <p>Streets were not compared with this extent.</p>;
  if (result.streets.length === 0) return <p>SEPA&apos;s map shows this extent touching no named street in the ward.</p>;
  const total = result.streets_touched ?? result.streets.length;
  return (
    <>
      <p>SEPA&apos;s map shows this extent touching {plural(total, 'named street')} in the ward.</p>
      <p className="city-muted">A road on a bridge over the extent counts as touched.</p>
      <Listed summary={`Streets listed (${number(result.streets.length)})`} label="Streets touched">
        <ul>{result.streets.map((street) => <li key={street}>{street}</li>)}</ul>
      </Listed>
    </>
  );
}

function Blocks({ data, result, onShow }) {
  const { streets, block_details: details = {} } = data;
  const total = result.blocks_touched;
  const listed = result.blocks.length;
  const streetText = (block) => {
    if (!streets?.included) return '';
    return block.street
      ? `, nearest named street: ${block.street}`
      : `, no named street within ${streets.max_distance_m ?? 50} m`;
  };
  if (total === 0) {
    return (
      <>
        <p>SEPA&apos;s map shows this extent touching no building blocks in {data.ward_name}.</p>
        <p className="city-muted">SEPA: &ldquo;If the flood maps do not show any risk of flooding for your site, this does not confirm there is no risk.&rdquo;</p>
      </>
    );
  }
  return (
    <>
      <p data-testid="flood-count">
        SEPA&apos;s map shows this extent touching <strong>{plural(total, 'building block')}</strong> in {data.ward_name}.
        {total > listed
          ? ` The first ${number(listed)} are listed, tallest first, of ${number(total)}.`
          : ' All are listed, tallest first.'}
        {onShow && (total > listed ? ' The map marks only the listed blocks.' : ' The map marks them.')}
      </p>
      <Listed
        summary={total > listed ? `Blocks listed (first ${number(listed)} of ${number(total)})` : `Blocks listed (${number(listed)})`}
        label="Blocks touched"
      >
        <ol>
          {result.blocks.map((uid) => {
            const block = details[uid];
            return (
              <li key={uid}>
                <span>
                  {block ? `${block.height} m average${block.estimated ? ' (estimated)' : ''}${streetText(block)} (${uid})` : uid}
                </span>
                {block && (
                  <button type="button" className="city-button" disabled={!onShow} onClick={() => onShow({ uid, ...block })}>
                    Show on map<span className="city-visually-hidden">: {uid}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </Listed>
    </>
  );
}

/** The text form of one scenario in the selected ward. It never reads from the map. */
export default function FloodLists({ scenario, wardText, onShow }) {
  const limits = useContext(SourcesContext).wards_text?.limits;
  const data = wardText.data;
  const result = data?.floods?.[scenario.id];
  const failed = wardText.status === 'error' || (wardText.status === 'ready' && !data?.floods);
  return (
    <div className="city-flood-lists">
      <h3 className="city-visually-hidden">In the selected ward</h3>
      <LayerStatus
        status={failed ? 'error' : wardText.status}
        loading="Loading the flood lists for this ward…"
        error="The flood lists for this ward could not load."
        onRetry={wardText.retry}
      >
        {data && (result ? (
          <>
            <Blocks key={`${data.ward_id}-${scenario.id}`} data={data} result={result} onShow={onShow} />
            <Streets key={scenario.id} streets={data.streets} result={result} />
          </>
        ) : <p>SEPA&apos;s map was not compared with the blocks of this ward for this scenario, so there is no count.</p>)}
      </LayerStatus>
      {limits?.length > 0 && <Limits name="the flood lists" limits={limits} />}
    </div>
  );
}
