import { useContext } from 'react';
import LayerStatus from '../LayerStatus';
import { keepFocus } from '../keepFocus';
import Limits from '../credits/Limits';
import { SourcesContext } from '../credits/useSources';
import FloodLists from './FloodLists';
import Statements from './Statements';
import { KEY_LIMITS } from './keyLimits';
import './flood.css';

function Choice({ name, checked, onChange, children }) {
  return (
    <label className="city-button city-toggle">
      <input type="radio" name={name} checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

/** A source whose dataset statements are not carried has an incomplete credit. */
function creditGap(scenarios) {
  const gaps = [...new Set(scenarios.filter((item) => !item.dataset_statements_carried).map((item) => item.source_title))];
  return gaps.length
    ? `The credit for ${gaps.map((title) => title.toLowerCase()).join(' and ')} is incomplete: SEPA's attribution statements for ${gaps.length > 1 ? 'them' : 'it'} are not carried.`
    : null;
}

// SEPA's page leaves "area" out of its medium likelihood definition. The data keeps SEPA's words; the
// bracketed mark is ours, so that the gap does not read as a fault of this page.
const asQuoted = (definition) => definition?.replace('in the defined on average', 'in the defined [sic] on average');

function Scenario({ data, scenario, tilesFailed, onRetryTiles }) {
  const limits = useContext(SourcesContext).floods?.limits;
  const issued = scenario.issue_dates?.join(', ');
  const drawn = scenario.zooms?.['10']?.covered_percent;
  return (
    <>
      <h3>{scenario.source_title}, {scenario.likelihood_label.toLowerCase()}</h3>
      <p>SEPA&apos;s definition: &ldquo;{asQuoted(scenario.definition)}&rdquo;</p>
      <p className="city-muted">SEPA: &ldquo;{data.likelihood_note}&rdquo;</p>
      <p>
        Shaded purple: where SEPA&apos;s map shows this extent, for the present day. Extent only. A purple building is a
        listed block that the extent touches.
      </p>
      {drawn < 99 && (
        <p>
          Zoomed out, the shapes are simplified and small patches left out: at zoom 10, a whole-city view, about
          {' '}{Math.round(drawn)}% of the area on SEPA&apos;s map is shaded. Zoom in to see the full extent.
        </p>
      )}
      {tilesFailed && (
        <div role="status">
          <p>Some flood extent tiles could not load, so the map may show less than SEPA&apos;s map. The lists are not affected.</p>
          <button
            type="button"
            className="city-button"
            onClick={(event) => {
              keepFocus(event.currentTarget);
              onRetryTiles();
            }}
          >
            Retry the flood tiles
          </button>
        </div>
      )}
      {limits ? (
        <>
          {KEY_LIMITS.filter((line) => limits.includes(line)).map((line) => <p key={line}>SEPA: &ldquo;{line}&rdquo;</p>)}
          <Limits name="SEPA's flood maps" limits={limits} />
        </>
      ) : <p role="status">SEPA&apos;s notes on the limits of these maps have not loaded.</p>}
      <p className="city-muted city-flood-credit">
        SEPA version {scenario.version}. {issued ? `Issue date: ${issued}.` : "SEPA's features for this layer carry no issue date."}
        {' '}Licence: <a href={data.licence_url} target="_blank" rel="noreferrer">Open Government Licence v3.0</a>.
      </p>
      <p className="city-muted city-flood-credit">{data.attribution}</p>
      <Statements statements={data.attribution_statements?.[scenario.source]} />
    </>
  );
}

export default function FloodPanel({ flood, wardText, mapErrors, onShow }) {
  const { scenario, likelihood, data } = flood;
  const gap = creditGap(data?.scenarios ?? []);
  return (
    <section className="city-panel city-flood" aria-labelledby="city-flood-title">
      <h2 id="city-flood-title">Flood scenarios</h2>
      <LayerStatus
        status={flood.status}
        loading="Loading SEPA's flood information…"
        error="SEPA's flood information could not load, so no flood extents are shown."
        onRetry={flood.retry}
      >
        {data && (
          <>
            <fieldset>
              <legend>Source</legend>
              <Choice name="flood-source" checked={!scenario} onChange={() => flood.selectSource(null)}>Off</Choice>
              {flood.sources.map((item) => (
                <Choice
                  key={item.source}
                  name="flood-source"
                  checked={scenario?.source === item.source}
                  onChange={() => flood.selectSource(item.source)}
                >
                  {item.source_title}
                </Choice>
              ))}
            </fieldset>
            <fieldset>
              <legend>Likelihood</legend>
              {flood.likelihoods.map((item) => (
                <Choice
                  key={item.likelihood}
                  name="flood-likelihood"
                  checked={likelihood === item.likelihood}
                  onChange={() => flood.selectLikelihood(item.likelihood)}
                >
                  {item.likelihood_label}
                </Choice>
              ))}
            </fieldset>
            {gap && <p className="city-flood-gap">{gap}</p>}
            {scenario ? (
              <>
                <Scenario
                  data={data}
                  scenario={scenario}
                  tilesFailed={mapErrors.has(flood.mapState.sourceId)}
                  onRetryTiles={flood.retryTiles}
                />
                <FloodLists scenario={scenario} wardText={wardText} onShow={onShow} />
              </>
            ) : <p className="city-muted">Choose a source to see where SEPA&apos;s map shows flood extents.</p>}
          </>
        )}
      </LayerStatus>
    </section>
  );
}
