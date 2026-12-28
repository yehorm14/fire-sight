import { useState } from 'react';
import ExplanationResult from '../ExplanationResult';
import { keepFocus } from '../City3D/keepFocus';
import './WardPanels.css';
import { getRiskBand, getWardRiskBand, highDataZoneSummary } from '../../riskBands';
import { EXPLANATION_TIMEOUT_MS, SERVER_WAKE_HINT, useApiResource } from '../../useApiResource';
import { forecastReleaseDescription, projectionSummary } from '../../wardProjection';
import { contributionLabels } from '../../scoreContributions';

function Projection({ prediction, lead }) {
  if (!lead) return null;
  const projection = projectionSummary(prediction, lead);
  if (!projection) return <p>Projection unavailable for this period.</p>;
  const { step, period, units, uncertainty } = projection;
  return (
    <p>
      {period} · <strong>{step.forecast} {units}</strong>
      {uncertainty && ' · ' + uncertainty}
    </p>
  );
}

function isDataZone(zone) {
  return typeof zone?.datazone_id === 'string'
    && (zone.name == null || typeof zone.name === 'string')
    && (zone.risk_score == null || Number.isFinite(zone.risk_score))
    && (zone.drivers == null
      || (Array.isArray(zone.drivers) && zone.drivers.every((driver) => typeof driver === 'string')));
}

export function WardZones({ wardId }) {
  const result = useApiResource(
    '/api/strategic/wards/' + encodeURIComponent(wardId) + '/zones',
    'Could not load the ward’s DataZones.',
    { modelRequest: true },
  );
  function retry(event) {
    keepFocus(event.currentTarget, '.explorer-detail-group, .ward-evidence', 'h3, h4');
    result.retry();
  }
  if (result.status === 'loading') return <p role="status">{result.waking ? SERVER_WAKE_HINT : 'Loading DataZones…'}</p>;
  if (result.status === 'error') {
    return (
      <>
        <p role="alert">{result.error}</p>
        <button type="button" className="top-area-ai-btn" onClick={retry}>Retry DataZones</button>
      </>
    );
  }
  const zones = result.data?.zones;
  if (!Array.isArray(zones) || !zones.every(isDataZone)) {
    return (
      <>
        <p role="alert">Could not read the ward’s DataZones.</p>
        <button type="button" className="top-area-ai-btn" onClick={retry}>Retry DataZones</button>
      </>
    );
  }
  if (!zones.length) return <p role="status">No scored DataZones are assigned to this ward.</p>;
  const rows = zones.map((zone) => ({ zone, band: getRiskBand(zone.risk_score) }));
  const totals = { high: 0, medium: 0, low: 0, unavailable: 0 };
  for (const { band } of rows) totals[band?.id ?? 'unavailable']++;

  return (
    <>
      <p className="zone-summary">
        {zones.length} {zones.length === 1 ? 'DataZone' : 'DataZones'} · {totals.high} High · {totals.medium} Medium · {totals.low} Low
        {totals.unavailable > 0 && ` · ${totals.unavailable} unavailable`}
      </p>
      <ul className="zone-list" role="list" aria-label="DataZones in this ward">
        {rows.map(({ zone, band }) => (
          <li key={zone.datazone_id}>
            <strong>{zone.name || 'DataZone'} · {band ? `${zone.risk_score}/100` : 'Score unavailable'}</strong>
            {band && (
              <span className="zone-band">
                <span aria-hidden="true" style={{ backgroundColor: band.color }} />
                {band.label}
              </span>
            )}
            <p>{zone.datazone_id}</p>
            {!!contributionLabels(zone).length && <p>{contributionLabels(zone).join(' · ')}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

// The explanation must describe the ward, source, release and financial year on screen.
function explanationMatches(data, { wardId, dataSource, sourceVersion, financialYear }) {
  const differs = (value, expected) => value !== undefined && expected != null && value !== expected;
  return !differs(data?.id, wardId) && !differs(data?.data_source, dataSource)
    && !differs(data?.source_version, sourceVersion)
    && !differs(data?.projection?.financial_year, financialYear);
}

export function WardExplanation({ wardId, ward, dataSource, lead }) {
  const query = new URLSearchParams({ mode: 'ward', id: wardId, source: dataSource, lead }).toString();
  const expected = {
    wardId,
    dataSource,
    sourceVersion: typeof ward?.source_version === 'string' ? ward.source_version : null,
    financialYear: lead ? projectionSummary(ward?.prediction, lead)?.step.financial_year ?? null : null,
  };
  return <WardExplanationRequest key={query} query={query} modelRequest={dataSource === 'model'} expected={expected} />;
}

function WardExplanationRequest({ query, modelRequest, expected }) {
  const [requested, setRequested] = useState(false);
  const loaded = useApiResource(
    requested ? '/api/explain?' + query : null,
    'Could not load the explanation.',
    { modelRequest, timeoutMs: EXPLANATION_TIMEOUT_MS },
  );
  const result = loaded.status === 'ready' && !explanationMatches(loaded.data, expected)
    ? {
        ...loaded,
        data: null,
        status: 'error',
        error: 'This explanation comes from a different data release than the map. Reload the page to see the latest data.',
      }
    : loaded;
  const loading = result.status === 'loading';

  return (
    <>
      {/* aria-disabled, not disabled: a disabled button drops keyboard focus while it loads. */}
      <button
        type="button"
        className="top-area-ai-btn"
        onClick={() => {
          if (loading) return;
          if (requested) result.retry();
          else setRequested(true);
        }}
        aria-disabled={loading || undefined}
      >
        {loading ? 'Loading explanation…' : result.status === 'error' ? 'Retry explanation' : 'Explain this ward'}
      </button>
      <ExplanationResult result={result} className="top-area-ai-text" />
    </>
  );
}

export default function WardEvidence({ ward, dataSource, lead, onPin, pinned }) {
  const [showZones, setShowZones] = useState(false);
  const { ward_id: wardId, prediction, risk_score: score } = ward;
  const band = getWardRiskBand(score);
  const isModel = dataSource === 'model';
  const hasWardZones = isModel && ward.score_method === 'datazone_aggregate';
  const release = isModel ? forecastReleaseDescription(prediction) : '';
  return (
    <section className="ward-evidence top-area-item" aria-label={ward.ward_name + ' evidence'}>
      <h4>{ward.ward_name}</h4>
      <p>{wardId} · May 2024 ward boundary</p>

      <dl>
        <dt>{isModel ? 'Vulnerability index' : 'Sample score'}</dt>
        <dd>
          {band ? (
            <>
              <strong>{score}/100</strong> · score band {band.label}
              {isModel && ' · SIMD 2020'}
            </>
          ) : 'Score unavailable'}
          {isModel && <p>{highDataZoneSummary(ward)}. High means 75/100 or more.</p>}
          {isModel && ward.score_method_note && <p>{ward.score_method_note}</p>}
          {!!contributionLabels(ward).length && <p>{contributionLabels(ward).join(' · ')}</p>}
        </dd>
        {isModel && (
          <>
            <dt>Observed dwelling fires · SFRS</dt>
            <dd>
              {prediction?.last_observed_count != null && prediction.last_financial_year
                ? <p><strong>{prediction.last_observed_count} fires</strong> · FY {prediction.last_financial_year}</p>
                : <p>Latest observed count unavailable.</p>}
              {prediction?.first_financial_year && prediction.last_financial_year && (
                <p>Observation period FY {prediction.first_financial_year}–{prediction.last_financial_year}</p>
              )}
            </dd>
          </>
        )}
        <dt>{isModel ? 'Annual projection · SFRS linear trend' : 'Sample projection'}</dt>
        <dd>
          {lead
            ? <Projection prediction={prediction} lead={lead} />
            : <p>Choose a period in the Ward projection control.</p>}
          {release && <p>{release}</p>}
        </dd>
      </dl>

      <div className="ward-evidence-actions">
        <button type="button" className="top-area-ai-btn" aria-pressed={pinned} onClick={() => onPin(wardId)}>
          {pinned ? 'Unpin comparison' : 'Pin for comparison'}
        </button>
        {hasWardZones && (
          <button
            type="button"
            className="top-area-ai-btn"
            aria-expanded={showZones}
            aria-controls="ward-zone-details"
            onClick={() => setShowZones((shown) => !shown)}
          >
            {showZones ? 'Hide DataZones' : 'Show DataZones (' + ward.zone_count + ')'}
          </button>
        )}
        <WardExplanation wardId={wardId} ward={ward} dataSource={dataSource} lead={lead} />
      </div>
      {hasWardZones && (
        <div id="ward-zone-details" hidden={!showZones}>
          {showZones && <WardZones wardId={wardId} />}
        </div>
      )}
    </section>
  );
}
