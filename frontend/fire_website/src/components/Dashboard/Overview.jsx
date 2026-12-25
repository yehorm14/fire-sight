import { useState } from 'react';
import SiteHeader from '../SiteHeader';
import { keepFocus } from '../City3D/keepFocus';
import ForecastStatusNotice from '../../ForecastStatusNotice';
import { SERVER_WAKE_HINT } from '../../useApiResource';
import { highDataZoneSummary, WARD_SCALE_DESCRIPTION } from '../../riskBands';
import { wardBands, wardFill, wardMeasure } from '../Map/wardAppearance';
import wardPaths from './overviewWardPaths.json';
import './Overview.css';

function describeValue(value, annual) {
  if (value == null) return annual ? 'Estimate unavailable' : 'Score unavailable';
  return annual ? `${value} dwelling fires` : `${value} out of 100`;
}

// Projected from backend/data/glasgow_wards.geojson (ONS 2024), keyed by ward ID.
function WardPreview({ rows, sample, annual, periodTitle, nightMode, onExplore }) {
  const [hovered, setHovered] = useState('');
  const [focused, setFocused] = useState('');
  const byId = new Map(rows.map((row) => [row.ward.ward_id, row]));
  const details = byId.get(focused || hovered);
  const represented = new Set(Object.keys(wardPaths).map((wardId) => byId.get(wardId)?.band.id ?? 'unavailable'));
  const caption = annual ? `Estimated dwelling fires · ${periodTitle}`
    : sample ? 'Sample baseline scores' : 'Baseline vulnerability';

  return (
    <figure className="overview-map" aria-labelledby="overview-map-title">
      <figcaption className="overview-map-heading" id="overview-map-title">
        <strong>Glasgow City</strong>
        <span>23 wards · {caption}</span>
      </figcaption>
      <svg viewBox="0 0 640 400">
        {Object.entries(wardPaths).map(([wardId, path]) => {
          const row = byId.get(wardId);
          if (!row) return <path key={wardId} d={path} fillRule="evenodd" className="overview-ward-unavailable" aria-hidden="true" />;
          const label = describeValue(row.value, annual);
          return (
            <path
              key={wardId}
              d={path}
              fill={wardFill(row.band, nightMode)}
              fillRule="evenodd"
              className={row.value == null ? 'overview-ward-unavailable' : undefined}
              role="button"
              tabIndex={0}
              aria-label={`${row.ward.ward_name}: ${label}. Open ward in explorer`}
              onFocus={() => setFocused(wardId)}
              onBlur={() => setFocused('')}
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch') setHovered(wardId);
              }}
              onPointerLeave={() => setHovered('')}
              onClick={() => onExplore(wardId)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                if (!event.repeat) onExplore(wardId);
              }}
            />
          );
        })}
        {details && <path d={wardPaths[details.ward.ward_id]} className="overview-ward-outline" aria-hidden="true" />}
      </svg>
      <div className="overview-map-footer">
        <p className="overview-ward-readout">
          {details ? <><strong>{details.ward.ward_name}</strong> · {describeValue(details.value, annual)}</>
            : 'Choose a ward to open it in the explorer.'}
        </p>
        {rows.length > 0 && <>
          <p className="overview-scale-note">{annual ? 'Estimated dwelling fires per ward' : WARD_SCALE_DESCRIPTION}</p>
          <ul aria-label={annual ? 'Forecast count bands' : 'Ward baseline score bands'}>
            {wardBands(annual).map((band) => (
              <li key={band.id}>
                <span className={`overview-swatch${band.dashed ? ' overview-swatch-unavailable' : ''}`}
                  style={band.dashed ? undefined : { backgroundColor: wardFill(band, nightMode) }} />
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

function ForecastMethodology() {
  return (
    <details className="overview-methodology">
      <summary>How forecasts work</summary>
      <p>The model fits a linear trend to Scottish Fire and Rescue Service dwelling-fire counts in each Glasgow ward, giving more weight to recent years.</p>
      <p>Each figure is a point estimate for one financial year. Prediction intervals were withheld after evaluation. The separate SIMD 2020 baseline score describes vulnerability out of 100.</p>
      <a href="https://github.com/yehorm14/fire-sight/blob/main/docs/PIPELINE.md#glasgow-ward-forecast-release"
        target="_blank" rel="noopener noreferrer">Forecast release and sources on GitHub (opens in a new tab)</a>
    </details>
  );
}

export default function Overview({
  dataSource, lead, periods, selectedPeriod, periodTitle, nightMode, onNightModeChange, onSelectLead, wardResult, modelStatus, onExplore, focusRef,
}) {
  const sample = dataSource === 'mock';
  const annual = dataSource === 'model' && Boolean(selectedPeriod);
  const features = wardResult.data?.features ?? [];
  const rows = features.map(({ properties: ward }) => ({ ward, ...wardMeasure(ward, annual, lead) }));
  const ranked = rows.filter(({ value }) => value != null)
    .sort((a, b) => b.value - a.value || a.ward.ward_id.localeCompare(b.ward.ward_id))
    .slice(0, 5);

  return (
    <main className={`overview${nightMode ? ' night-mode' : ''}`}>
      <SiteHeader nightMode={nightMode} onNightModeChange={onNightModeChange} />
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
                {sample ? 'Sets the sample period for the explorer. This preview shows sample baseline scores.'
                  : 'Changes the map preview and ranking and sets the year for the explorer.'}
              </small>
            </div>
            {sample && <p className="overview-status overview-status-warning">Sample data for demonstration. Financial-year forecasts are unavailable in this view.</p>}
            {dataSource === 'model' && periods.length === 0 && <p className="overview-status overview-status-warning">Financial-year forecasts are currently unavailable.</p>}
            <ForecastStatusNotice result={modelStatus}
              className={modelStatus.status === 'error' ? 'overview-status overview-status-warning' : 'overview-status'} />
            <button type="button" className="overview-primary" onClick={() => onExplore()}>
              Explore the map <span aria-hidden="true">→</span>
            </button>
            <p><a href="/?view=3d">Open Glasgow in 3D</a></p>
            <ForecastMethodology />
          </div>
          <WardPreview rows={rows} sample={sample} annual={annual} periodTitle={periodTitle} nightMode={nightMode} onExplore={onExplore} />
        </section>
        <section className="overview-ranking" aria-labelledby="overview-ranking-title">
          <div>
            <h2 id="overview-ranking-title">Top five wards</h2>
            <p>{annual ? `Estimated dwelling fires · ${periodTitle}`
              : `${!dataSource ? 'Baseline scores' : sample ? 'Baseline sample score' : 'SIMD 2020 baseline vulnerability index'} · out of 100`}</p>
          </div>
          {wardResult.status === 'loading' && (
            <p className="overview-status" role="status">{wardResult.waking ? SERVER_WAKE_HINT : 'Loading Glasgow ward scores…'}</p>
          )}
          {wardResult.status === 'error' && (
            <div className="overview-load-error">
              <p className="overview-status" role="alert">{wardResult.error}</p>
              <button
                type="button"
                className="overview-link-button"
                onClick={(event) => {
                  keepFocus(event.currentTarget);
                  wardResult.retry();
                }}
              >
                Retry ward scores
              </button>
            </div>
          )}
          {wardResult.status === 'ready' && ranked.length === 0 && (
            <p className="overview-status">{annual ? 'Annual estimates are unavailable for this year.' : 'Baseline scores are unavailable.'}</p>
          )}
          {ranked.length > 0 && (
            <ol className="overview-wards">
              {ranked.map(({ ward, value, band }) => (
                <li key={ward.ward_id}>
                  <button
                    type="button"
                    aria-label={`Open ${ward.ward_name} on the map, ${describeValue(value, annual)}`}
                    aria-describedby={dataSource === 'model' && !annual ? `overview-high-zones-${ward.ward_id}` : undefined}
                    onClick={() => onExplore(ward.ward_id)}
                  >
                    <span className="overview-swatch" style={{ backgroundColor: wardFill(band, nightMode) }} />
                    <span>
                      {ward.ward_name}
                      {dataSource === 'model' && !annual && (
                        <small className="overview-ward-concentration" id={`overview-high-zones-${ward.ward_id}`}>
                          {highDataZoneSummary(ward)}
                        </small>
                      )}
                    </span>
                    <span className="overview-score">{value}<span>{annual ? ' fires' : '/100'}</span></span>
                    <span className="overview-ward-arrow" aria-hidden="true">→</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </main>
  );
}
