import ForecastStatusNotice from '../../ForecastStatusNotice';
import { SERVER_WAKE_HINT } from '../../useApiResource';
import { getWardRiskBand, highDataZoneSummary, WARD_RISK_BANDS, WARD_SCALE_DESCRIPTION } from '../../riskBands';
import { topBaselineWards } from '../../wardRanking';
import wardPaths from './overviewWardPaths.json';
import './Overview.css';

// Projected from backend/data/glasgow_wards.geojson (ONS 2024), keyed by ward ID.
function WardPreview({ features, sample }) {
  const wardScores = new Map(features.map(({ properties }) => [properties.ward_id, properties.risk_score]));
  const represented = new Set(features.map(({ properties }) => getWardRiskBand(properties.risk_score)?.id).filter(Boolean));
  const hasScores = represented.size > 0;
  return (
    <figure className="overview-map">
      <figcaption className="overview-map-heading">
        <strong>Glasgow City</strong>
        <span>23 wards{hasScores ? (sample ? ' · Sample baseline scores' : ' · Baseline vulnerability') : ''}</span>
      </figcaption>
      <svg viewBox="0 0 640 400" role="img" aria-label="Map of Glasgow City's 23 ward boundaries">
        {Object.entries(wardPaths).map(([wardId, path]) => (
          <path key={wardId} d={path} fill={getWardRiskBand(wardScores.get(wardId))?.color} fillRule="evenodd" />
        ))}
      </svg>
      <div className="overview-map-footer">
        {hasScores && <>
          <p className="overview-scale-note">{WARD_SCALE_DESCRIPTION}</p>
          <ul aria-label="Ward baseline score bands">
            {WARD_RISK_BANDS.map((band) => (
              <li key={band.id}>
                <span className="overview-swatch" style={{ backgroundColor: band.color }} />
                {band.label}{!represented.has(band.id) && ' · No wards'}
              </li>
            ))}
          </ul>
        </>}
        <small>
          <a href="https://www.ons.gov.uk/methodology/geography/licences">ONS ward boundaries</a>
          {' · Contains OS data © Crown copyright and database right 2024'}
        </small>
      </div>
    </figure>
  );
}

export default function Overview({
  dataSource, lead, periods, onSelectLead, wardResult, modelStatus, onExplore, focusRef,
}) {
  const sample = dataSource === 'mock';
  const features = wardResult.data?.features ?? [];
  const ranked = topBaselineWards(features.map(({ properties }) => properties));

  return (
    <main className="overview">
      <header className="overview-header">
        <span className="overview-brand">Fire Sight</span>
        <a href="https://github.com/yehorm14/fire-sight/blob/main/docs/PIPELINE.md#glasgow-ward-forecast-release">
          How forecasts work
        </a>
      </header>
      <div className="overview-content">
        <section className="overview-hero" aria-labelledby="overview-title">
          <div className="overview-intro">
            <h1 id="overview-title" tabIndex={-1} ref={focusRef}>Glasgow fire forecasts</h1>
            <p>Explore projected dwelling fires by ward across Glasgow City.</p>
            <div className="overview-period">
              <label htmlFor="overview-period">{sample ? 'Sample period' : 'Forecast period'}</label>
              <select
                id="overview-period"
                value={lead}
                disabled={periods.length === 0}
                aria-describedby="overview-period-note"
                onChange={(event) => onSelectLead(Number(event.target.value))}
              >
                <option value={0}>{!dataSource ? 'Loading forecast years…' : 'Baseline scores'}</option>
                {periods.map((period) => (
                  <option key={period.lead} value={period.lead}>
                    {period.years?.length === 1 ? `FY ${period.years[0]}` : period.label}
                  </option>
                ))}
              </select>
              <small id="overview-period-note">
                Sets the {sample ? 'sample period' : 'forecast year'} the map explorer opens with. This page
                keeps showing baseline scores.
              </small>
            </div>
            {sample && <p className="overview-status">Sample data for demonstration. Financial-year forecasts are unavailable in this view.</p>}
            {dataSource === 'model' && periods.length === 0 && <p className="overview-status">Financial-year forecasts are currently unavailable.</p>}
            <ForecastStatusNotice result={modelStatus} className="overview-status" />
            <button type="button" className="overview-primary" onClick={() => onExplore()}>
              Explore the map <span aria-hidden="true">→</span>
            </button>
          </div>
          <WardPreview features={features} sample={sample} />
        </section>
        <section className="overview-ranking" aria-labelledby="overview-ranking-title">
          <div>
            <h2 id="overview-ranking-title">Top five wards</h2>
            <p>{!dataSource ? 'Baseline scores' : sample ? 'Baseline sample score' : 'SIMD 2020 baseline vulnerability index'} · out of 100</p>
          </div>
          {wardResult.status === 'loading' && (
            <p className="overview-status" role="status">{wardResult.waking ? SERVER_WAKE_HINT : 'Loading Glasgow ward scores…'}</p>
          )}
          {wardResult.status === 'error' && (
            <div className="overview-load-error">
              <p className="overview-status" role="alert">{wardResult.error}</p>
              <button type="button" className="overview-link-button" onClick={wardResult.retry}>Retry ward scores</button>
            </div>
          )}
          {wardResult.status === 'ready' && ranked.length === 0 && <p className="overview-status">Baseline scores are unavailable.</p>}
          {ranked.length > 0 && (
            <ol className="overview-wards">
              {ranked.map((ward) => {
                const band = getWardRiskBand(ward.risk_score);
                return (
                  <li key={ward.ward_id}>
                    <button
                      type="button"
                      aria-label={`Open ${ward.ward_name} on the map, ${ward.risk_score} out of 100`}
                      aria-describedby={dataSource === 'model' ? `overview-high-zones-${ward.ward_id}` : undefined}
                      onClick={() => onExplore(ward.ward_id)}
                    >
                      <span className="overview-swatch" style={{ backgroundColor: band.color }} />
                      <span>
                        {ward.ward_name}
                        {dataSource === 'model' && (
                          <small className="overview-ward-concentration" id={`overview-high-zones-${ward.ward_id}`}>
                            {highDataZoneSummary(ward)}
                          </small>
                        )}
                      </span>
                      <span className="overview-score">{ward.risk_score}<span>/100</span></span>
                      <span className="overview-ward-arrow" aria-hidden="true">↗</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}
