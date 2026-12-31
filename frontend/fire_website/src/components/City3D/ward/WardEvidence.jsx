import { useState } from 'react';
import { BACKEND_URL } from '../../../config';
import { getRiskBand, highDataZoneSummary } from '../../../riskBands';
import { EXPLANATION_TIMEOUT_MS, SERVER_WAKE_HINT, useApiResource } from '../../../useApiResource';
import LayerStatus from '../LayerStatus';
import ExplanationResult from './ExplanationResult';
import { contributionLabels } from './scoreContributions';
import './ward.css';

const RELEASE_DOCS = 'https://github.com/yehorm14/fire-sight/blob/main/docs/PIPELINE.md#glasgow-ward-forecast-release';
const isText = (value) => value == null || typeof value === 'string';

function isDataZone(zone) {
  return typeof zone?.datazone_id === 'string' && isText(zone.name)
    && (zone.risk_score == null || Number.isFinite(zone.risk_score))
    && (zone.drivers == null || (Array.isArray(zone.drivers) && zone.drivers.every((driver) => typeof driver === 'string')));
}

/** A service answer that does not hold what it should counts as a failed one. */
const checked = (result, isRight, error) => (
  result.status === 'ready' && !isRight(result.data) ? { ...result, status: 'error', error } : result
);
const waiting = (result, loading) => (result.waking ? SERVER_WAKE_HINT : loading);

export function WardZones({ wardId }) {
  const loaded = useApiResource(
    `/api/strategic/wards/${encodeURIComponent(wardId)}/zones`, 'Could not load the ward’s DataZones.', { modelRequest: true },
  );
  const result = checked(loaded, (data) => Array.isArray(data?.zones) && data.zones.every(isDataZone), 'Could not read the ward’s DataZones.');
  const zones = result.status === 'ready' ? result.data.zones : [];
  const rows = zones.map((zone) => ({ zone, band: getRiskBand(zone.risk_score) }));
  const count = (id) => rows.filter(({ band }) => (band?.id ?? 'unavailable') === id).length;
  return (
    <LayerStatus status={result.status} error={result.error} onRetry={result.retry} loading={waiting(result, 'Loading DataZones…')}>
      {zones.length ? (
        <>
          <p>
            {zones.length} {zones.length === 1 ? 'DataZone' : 'DataZones'}: {count('high')} high, {count('medium')} medium, {count('low')} low
            {count('unavailable') > 0 && `, ${count('unavailable')} unavailable`}
          </p>
          <ul className="ward-zones" aria-label="DataZones in this ward">
            {rows.map(({ zone, band }) => (
              <li key={zone.datazone_id}>
                <strong>{zone.name || zone.datazone_id}</strong>{' '}
                <span>{band ? `${zone.risk_score} of 100, ${band.label.toLowerCase()}` : 'score unavailable'}</span>
              </li>
            ))}
          </ul>
        </>
      ) : <p>No scored DataZones are assigned to this ward.</p>}
    </LayerStatus>
  );
}

// The explanation must describe the ward, release and financial year on screen.
function explanationMatches(data, { wardId, sourceVersion, financialYear }) {
  const differs = (value, expected) => value !== undefined && expected != null && value !== expected;
  return !differs(data?.id, wardId) && !differs(data?.data_source, 'model')
    && !differs(data?.source_version, sourceVersion)
    && !differs(data?.projection?.financial_year, financialYear);
}

/** `step` is the ward's forecast for the chosen year, null for a recorded one. */
export function WardExplanation({ wardId, sourceVersion, step }) {
  const [requested, setRequested] = useState(false);
  const query = new URLSearchParams({ mode: 'ward', id: wardId, source: 'model', lead: step?.lead ?? 0 });
  const loaded = useApiResource(
    requested ? `/api/explain?${query}` : null, 'Could not load the explanation.', { modelRequest: true, timeoutMs: EXPLANATION_TIMEOUT_MS },
  );
  const result = checked(loaded, (data) => explanationMatches(data, { wardId, sourceVersion, financialYear: step?.financial_year }),
    'This explanation comes from a different data release than the map. Reload the page to see the latest data.');
  const loading = result.status === 'loading';
  return (
    <>
      {/* aria-disabled, not disabled: a disabled button drops keyboard focus while it loads. */}
      <button
        type="button" className="city-button" aria-disabled={loading || undefined}
        onClick={() => {
          if (loading) return;
          if (requested) result.retry();
          else setRequested(true);
        }}
      >
        {loading ? 'Loading explanation…' : result.status === 'error' ? 'Retry explanation' : 'Explain this ward'}
      </button>
      <ExplanationResult result={result} className="ward-explanation" />
    </>
  );
}

function isWard(ward) {
  const { prediction } = ward;
  return isText(ward.score_method_note) && (prediction?.projections == null || Array.isArray(prediction.projections));
}

function Evidence({ ward, year, sourceVersion }) {
  const [showZones, setShowZones] = useState(false);
  const score = Number.isFinite(ward.risk_score) ? ward.risk_score : null;
  const contributions = contributionLabels(ward);
  const step = year.forecast ? ward.prediction?.projections?.find((item) => item?.financial_year === year.year) ?? null : null;
  return (
    <>
      <p className="ward-score">
        {score === null ? 'Vulnerability score unavailable.' : <><strong>{score}</strong> out of 100 on the vulnerability score</>}
      </p>
      <p>{highDataZoneSummary(ward)}. High means 75 or more.</p>
      {contributions.length > 0 && (
        <>
          <h3>What the score is made of</h3>
          <ul className="ward-parts">{contributions.map((label) => <li key={label}>{label}</li>)}</ul>
        </>
      )}
      <p className="city-muted">Scottish Index of Multiple Deprivation 2020. The parts show how the score is built, not what causes fires.</p>
      <div className="ward-actions">
        <button type="button" className="city-button" aria-expanded={showZones} onClick={() => setShowZones(!showZones)}>
          {showZones ? 'Hide DataZones' : 'Show DataZones'}
        </button>
        <WardExplanation key={`${ward.ward_id} ${step?.lead}`} wardId={ward.ward_id} sourceVersion={sourceVersion} step={step} />
      </div>
      {showZones && <WardZones wardId={ward.ward_id} />}
    </>
  );
}

/** Why the ward stands where it does. From the forecast service, which may be asleep, so it is asked only once opened. */
export default function WardEvidence({ ward, year }) {
  const [opened, setOpened] = useState(false);
  const loaded = useApiResource(
    opened ? '/api/strategic/wards.geojson?source=model' : null, 'Could not load the ward scores.', { modelRequest: true },
  );
  const find = (data) => (Array.isArray(data?.features)
    ? data.features.find((feature) => feature?.properties?.ward_id === ward.ward_id)?.properties : null);
  const result = checked(loaded, (data) => find(data) && isWard(find(data)), 'Could not read the ward scores.');
  return (
    <details onToggle={(event) => event.currentTarget.open && setOpened(true)}>
      <summary>Why this ward</summary>
      <div className="ward-evidence">
        <h3>{ward.ward_name}</h3>
        {BACKEND_URL === null ? <p>The ward scores are not part of this deployment.</p> : (
          <LayerStatus status={result.status} error={result.error} onRetry={result.retry} loading={waiting(result, 'Loading the ward scores…')}>
            {result.status === 'ready' && (
              <Evidence key={ward.ward_id} ward={find(result.data)} year={year} sourceVersion={result.data.source_version} />
            )}
          </LayerStatus>
        )}
        <h3>How the forecast works</h3>
        <p>
          A straight-line trend through each ward&apos;s recorded dwelling fires, with more weight on recent years. Each forecast is one
          number without a range: the ranges were withheld after testing.
        </p>
        <p><a href={RELEASE_DOCS} target="_blank" rel="noopener noreferrer">Forecast release and sources on GitHub</a></p>
      </div>
    </details>
  );
}
