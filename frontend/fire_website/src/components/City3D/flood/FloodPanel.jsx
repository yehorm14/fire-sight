import { useContext } from 'react';
import LayerStatus from '../LayerStatus';
import Limits from '../credits/Limits';
import { SourcesContext } from '../credits/useSources';
import { keepFocus } from '../keepFocus';
import FloodLists from './FloodLists';
import Statements from './Statements';
import { NOT_PROPERTIES } from './keyLimits';
import './flood.css';

function Choice({ id, label, value, onChange, children }) {
  return (
    <div className="city-choice">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  );
}

/** A source whose dataset statements are not carried has an incomplete credit. */
function creditGap(scenarios) {
  const gaps = [...new Set(scenarios.filter((item) => !item.dataset_statements_carried).map((item) => item.source_title))];
  return gaps.length
    ? `The credit for ${gaps.map((title) => title.toLowerCase()).join(' and ')} is incomplete: SEPA's attribution statements for ${gaps.length > 1 ? 'them' : 'it'} are not carried.`
    : null;
}

function About({ data, scenario }) {
  const limits = useContext(SourcesContext).floods?.limits;
  const issued = scenario.issue_dates?.join(', ');
  const drawn = scenario.zooms?.['10']?.covered_percent;
  // SEPA's page leaves "area" out of one definition. Its words are kept, with our mark in brackets.
  const definition = scenario.definition?.replace('in the defined on average', 'in the defined [sic] on average');
  return (
    <details>
      <summary>About this flood map</summary>
      <p>SEPA&apos;s definition: &ldquo;{definition}&rdquo;</p>
      <p>
        Shaded blue: where SEPA&apos;s map shows this extent, for the present day. Extent only. A blue building is a
        listed block that the extent touches.
      </p>
      <p>SEPA: &ldquo;{data.likelihood_note}&rdquo;</p>
      {drawn < 99 && (
        <p>
          Zoomed out, the shapes are simplified and small patches left out: at zoom 10, a whole-city view, about
          {' '}{Math.round(drawn)}% of the area on SEPA&apos;s map is shaded. Zoom in to see the full extent.
        </p>
      )}
      <p>
        SEPA version {scenario.version}. {issued ? `Issue date: ${issued}.` : "SEPA's features for this layer carry no issue date."}
        {' '}Licence: <a href={data.licence_url} target="_blank" rel="noreferrer">Open Government Licence v3.0</a>.
      </p>
      <p>{data.attribution}</p>
      {limits && <Limits name="SEPA's flood maps" limits={limits} />}
      <Statements statements={data.attribution_statements?.[scenario.source]} />
    </details>
  );
}

/** The two choices, among the menu's other switches. */
export function FloodChoices({ flood }) {
  const { scenario, likelihood, data } = flood;
  return (
    <section aria-labelledby="city-flood-title">
      <h2 id="city-flood-title" className="city-visually-hidden">Flood map</h2>
      <LayerStatus
        status={flood.status}
        loading="Loading SEPA's flood information…"
        error="SEPA's flood information could not load, so no flood extents are shown."
        onRetry={flood.retry}
      >
        {data && (
          <Choice id="city-flood-source" label="Flood map" value={scenario?.source ?? ''} onChange={(source) => flood.selectSource(source || null)}>
            <option value="">Off</option>
            {flood.sources.map((item) => <option key={item.source} value={item.source}>{item.source_title}</option>)}
          </Choice>
        )}
        {data && scenario && (
          <Choice id="city-flood-likelihood" label="Likelihood" value={likelihood} onChange={flood.selectLikelihood}>
            {flood.likelihoods.map((item) => <option key={item.likelihood} value={item.likelihood}>{item.likelihood_label}</option>)}
          </Choice>
        )}
      </LayerStatus>
    </section>
  );
}

/** What the flood map says about the chosen ward, and what stands behind it. */
export function FloodDetail({ flood, wardText, mapErrors, onShow }) {
  const limits = useContext(SourcesContext).floods?.limits;
  const { scenario, data } = flood;
  const gap = creditGap(data.scenarios);
  return (
    <section className="city-group city-flood-detail" aria-labelledby="city-flood-detail-title">
      <h2 id="city-flood-detail-title" className="city-visually-hidden">{scenario.source_title}</h2>
      {mapErrors.has(flood.mapState.sourceId) && (
        <div role="status">
          <p>Some flood extent tiles could not load, so the map may show less than SEPA&apos;s map. The lists are not affected.</p>
          <button
            type="button"
            className="city-button"
            onClick={(event) => {
              keepFocus(event.currentTarget);
              flood.retryTiles();
            }}
          >
            Retry the flood tiles
          </button>
        </div>
      )}
      <FloodLists scenario={scenario} wardText={wardText} onShow={onShow} />
      <About data={data} scenario={scenario} />
      {limits?.includes(NOT_PROPERTIES) && <p className="city-muted">SEPA: &ldquo;{NOT_PROPERTIES}&rdquo;</p>}
      {!limits && <p role="status">SEPA&apos;s notes on the limits of these maps have not loaded.</p>}
      {gap && <p className="city-muted">{gap}</p>}
    </section>
  );
}
