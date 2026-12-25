import { useId, useRef, useState } from 'react';
import { getWardRiskBand, highDataZoneSummary } from '../../riskBands';
import { forecastReleaseDescription, projectionSummary } from '../../wardProjection';
import { wardFill } from './wardAppearance';
import { contributionLabels } from '../../scoreContributions';
import { WardExplanation, WardZones } from '../Dashboard/WardEvidence';

const RELEASE_DOCS = 'https://github.com/yehorm14/fire-sight/blob/main/docs/PIPELINE.md#glasgow-ward-forecast-release';

function Disclosure({ label, expandedLabel = label, children }) {
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  return (
    <>
      <button
        className="explorer-disclosure-toggle"
        type="button"
        aria-expanded={expanded}
        aria-controls={contentId}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setExpanded((current) => !current);
        }}
      >
        {expanded ? expandedLabel : label}
        <span className="explorer-chevron" aria-hidden="true" />
      </button>
      <div
        id={contentId}
        className="explorer-disclosure"
        data-expanded={expanded}
        aria-hidden={expanded ? undefined : true}
        inert={!expanded}
      >
        <div>{children}</div>
      </div>
    </>
  );
}

function YearComparison({ periods, lead, prediction }) {
  const years = periods.filter((period) => period.years?.length === 1);
  const currentYear = years.find((period) => period.lead === lead) ?? years[0];
  const nextYear = years.find((period) => period.lead > currentYear?.lead);
  const [chosenYears, setChosenYears] = useState(null);
  if (years.length < 2) return <p>Two released annual forecasts are unavailable.</p>;

  // The last year has none after it, so the year before leads: the default always runs forwards in time.
  const defaultYears = nextYear ? [currentYear, nextYear] : [years.at(-2), currentYear];
  const [first, second] = chosenYears ?? defaultYears.map((period) => period.lead);
  const firstEstimate = projectionSummary(prediction, first);
  const secondEstimate = projectionSummary(prediction, second);
  const difference = firstEstimate && secondEstimate
    ? secondEstimate.step.forecast - firstEstimate.step.forecast
    : null;
  const signedDifference = difference > 0 ? '+' + difference : difference < 0 ? '−' + Math.abs(difference) : '0';

  function yearField(label, value, otherYear, setYear, estimate) {
    return (
      <div className="explorer-comparison-year">
        <label>
          {label}
          <select value={value} onChange={(event) => setYear(Number(event.target.value))}>
            {years.map((period) => (
              <option key={period.lead} value={period.lead} disabled={period.lead === otherYear}>
                FY {period.years[0]}
              </option>
            ))}
          </select>
        </label>
        <p>
          {estimate ? <><strong>{estimate.step.forecast}</strong> {estimate.units}</> : 'Estimate unavailable'}
        </p>
      </div>
    );
  }

  return (
    <div className="explorer-detail-group" role="group" aria-label="Compare annual estimates">
      <div className="explorer-year-comparison">
        {yearField('First year', first, second, (value) => setChosenYears([value, second]), firstEstimate)}
        {yearField('Second year', second, first, (value) => setChosenYears([first, value]), secondEstimate)}
      </div>
      <p className="explorer-difference" role="status">
        {difference !== null && <>Change from first to second year <strong>{signedDifference}</strong> predicted dwelling fires</>}
      </p>
    </div>
  );
}

function EvidenceGroups({ ward, dataSource, lead }) {
  const [showZones, setShowZones] = useState(false);
  const zonesId = useId();
  const { ward_id: wardId, prediction } = ward;
  const model = dataSource === 'model';
  const releaseDescription = forecastReleaseDescription(prediction);
  const sourceLabel = prediction?.forecast_release?.observation_source?.label;
  const observed = prediction?.last_observed_count;
  const firstYear = prediction?.first_financial_year;
  const lastYear = prediction?.last_financial_year;

  return (
    <section className="explorer-evidence" aria-label={ward.ward_name + ' evidence'}>
      {model && (
        <div className="explorer-detail-group">
          <h3>Observed dwelling fires</h3>
          <p>{observed != null && lastYear ? <><strong>{observed} fires</strong> in FY {lastYear}</> : 'Latest observed count unavailable.'}</p>
          {firstYear && lastYear && <p className="explorer-note">Observation period FY {firstYear} to FY {lastYear}</p>}
          <p className="explorer-note">{typeof sourceLabel === 'string' && sourceLabel ? sourceLabel : 'Scottish Fire and Rescue Service (SFRS)'}</p>
        </div>
      )}
      <div className="explorer-detail-group">
        <h3>{model ? 'Largest score contributions' : 'Baseline drivers'}</h3>
        <p>
          {contributionLabels(ward).length
            ? contributionLabels(ward).join(' · ')
            : model ? 'Score contributions unavailable.' : 'Baseline drivers unavailable.'}
        </p>
        {model && <>
          {ward.score_method_note && <p className="explorer-note">{ward.score_method_note}</p>}
          <p className="explorer-note">Scottish Index of Multiple Deprivation (SIMD) 2020</p>
          {ward.score_method === 'datazone_aggregate' && (
            <>
              <button type="button" aria-controls={zonesId} aria-expanded={showZones} onClick={() => setShowZones((shown) => !shown)}>
                {showZones ? 'Hide DataZones' : 'Show DataZones (' + ward.zone_count + ')'}
              </button>
              <div id={zonesId} hidden={!showZones}>{showZones && <WardZones wardId={wardId} />}</div>
            </>
          )}
        </>}
      </div>
      <div className="explorer-detail-group">
        <h3>Forecast source and method</h3>
        {model ? (
          <>
            <p>Fire Sight fits a linear trend to SFRS dwelling-fire observations, giving more weight to recent years.</p>
            <p className="explorer-note">{releaseDescription || 'Forecast release metadata unavailable.'}</p>
            <p className="explorer-note">{wardId} · May 2024 ward boundary</p>
            <a href={RELEASE_DOCS}>Forecast release and sources</a>
          </>
        ) : <p>Illustrative sample estimates for demonstration.</p>}
        <WardExplanation wardId={wardId} ward={ward} dataSource={dataSource} lead={lead} />
      </div>
    </section>
  );
}

export default function WardForecastDetails({ ward, dataSource, lead, periods, selectedPeriod, pinned, nightMode, onPin }) {
  const pinButton = useRef(null);
  const band = getWardRiskBand(ward.risk_score);
  const model = dataSource === 'model';
  const projection = projectionSummary(ward.prediction, lead);
  const forecastLabel = selectedPeriod?.years?.map((year) => 'FY ' + year).join(' / ') || selectedPeriod?.label;
  const pinnedProjection = projectionSummary(pinned?.prediction, lead);
  const pinnedBand = getWardRiskBand(pinned?.risk_score);
  const isPinned = pinned?.ward_id === ward.ward_id;

  return (
    <>
      <dl className="explorer-metrics">
        <div>
          <dt>{model ? 'Annual forecast' : 'Sample estimate'}{forecastLabel && ' · ' + forecastLabel}</dt>
          <dd>
            {projection
              ? <><strong className="explorer-forecast-figure">{projection.step.forecast}</strong> {projection.units}</>
              : lead ? 'Estimate unavailable' : 'Choose a forecast period'}
          </dd>
          {projection?.uncertainty && <dd className="explorer-note">{projection.uncertainty}</dd>}
        </div>
        <div>
          <dt>{model ? 'Baseline vulnerability' : 'Baseline sample score'}</dt>
          <dd>
            {band && <span className="explorer-swatch" style={{ backgroundColor: wardFill(band, nightMode) }} aria-hidden="true" />}
            {band ? <><strong>{ward.risk_score}/100</strong> · score band {band.label}</> : 'Score unavailable'}
          </dd>
          {model && <dd className="explorer-note">{highDataZoneSummary(ward)}. High means 75/100 or more.</dd>}
        </div>
      </dl>
      <p className="explorer-note explorer-summary-source">
        {model ? 'SIMD 2020 baseline · Fire Sight estimates based on SFRS observations' : 'Illustrative sample data'}
      </p>
      <div className="explorer-detail-group">
        <button ref={pinButton} type="button" aria-pressed={isPinned} onClick={() => onPin(ward.ward_id)}>
          Pin ward for comparison
        </button>
        {pinned && !isPinned && (
          <div className="explorer-pinned">
            <h3>Pinned ward · {pinned.ward_name}</h3>
            <p>{pinnedBand ? pinned.risk_score + '/100 baseline · score band ' + pinnedBand.label : 'Baseline unavailable'}</p>
            {model && <p>{highDataZoneSummary(pinned)}</p>}
            {lead > 0 && <p>{forecastLabel} · {pinnedProjection ? pinnedProjection.step.forecast + ' ' + pinnedProjection.units : 'Estimate unavailable'}</p>}
            <button type="button" onClick={() => {
              onPin(pinned.ward_id);
              pinButton.current?.focus();
            }}>Clear pin</button>
          </div>
        )}
      </div>
      {model && (
        <Disclosure label="Compare years" expandedLabel="Hide year comparison">
          <YearComparison periods={periods} lead={lead} prediction={ward.prediction} />
        </Disclosure>
      )}
      <Disclosure label="Show evidence" expandedLabel="Hide evidence">
        <EvidenceGroups ward={ward} dataSource={dataSource} lead={lead} />
      </Disclosure>
    </>
  );
}
