import { useRef, useState } from 'react';
import { keepFocus } from '../City3D/keepFocus';
import ForecastStatusNotice from '../../ForecastStatusNotice';
import { SERVER_WAKE_HINT } from '../../useApiResource';
import { highDataZoneSummary } from '../../riskBands';
import Brand from '../glass/Brand';
import ColourKey from '../glass/ColourKey';
import MenuSheet from '../glass/MenuSheet';
import NightToggle from '../glass/NightToggle';
import PeriodStrip from '../glass/PeriodStrip';
import { useLiquidGlass } from '../glass/liquidGlass';
import { COMPACT, useMedia } from '../glass/useMedia';
import { describeValue, keySteps, wardFill, wardMeasure } from '../Map/wardAppearance';
import WardModel from './WardModel';
import './Overview.css';

const SAMPLE_NOTE = 'overview-sample';

function ForecastMethodology() {
  return (
    <details>
      <summary>How forecasts work</summary>
      <p>The model fits a linear trend to Scottish Fire and Rescue Service dwelling-fire counts in each Glasgow ward, giving more weight to recent years.</p>
      <p>Each figure is a point estimate for one financial year. Prediction intervals were withheld after evaluation. The separate SIMD 2020 baseline score describes vulnerability out of 100.</p>
      <a href="https://github.com/yehorm14/fire-sight/blob/main/docs/PIPELINE.md#glasgow-ward-forecast-release"
        target="_blank" rel="noopener noreferrer">Forecast release and sources on GitHub (opens in a new tab)</a>
    </details>
  );
}

/** The first page: the city as a model, what it shows, the two ways in, and the five highest wards. */
export default function Overview({
  dataSource, lead, periods, selectedPeriod, periodTitle, nightMode, onNightModeChange, onSelectLead, wardResult, modelStatus, onExplore, focusRef,
}) {
  const [open, setOpen] = useState(false);
  const compact = useMedia(COMPACT);
  const drop = useRef(null);
  const top = useRef(null);
  const menuButton = useRef(null);
  useLiquidGlass(drop, { id: 'overview-drop-glass', rim: 26, strength: 13, blur: 7, edge: 1.6 });
  useLiquidGlass(top, { id: 'overview-top-glass', rim: 26, strength: 13, blur: 7, edge: 1.6 });

  const sample = dataSource === 'mock';
  const annual = dataSource === 'model' && Boolean(selectedPeriod);
  const features = wardResult.data?.features ?? [];
  const rows = features.map(({ properties: ward }) => ({ ward, ...wardMeasure(ward, annual, lead) }));
  const ranked = rows.filter(({ value }) => value != null)
    .sort((a, b) => b.value - a.value || a.ward.ward_id.localeCompare(b.ward.ward_id))
    .slice(0, 5);
  const score = sample ? 'Sample baseline score' : 'Baseline vulnerability score';
  // On a small screen the menu covers the page.
  const covering = open && compact;

  function closeMenu() {
    setOpen(false);
    menuButton.current?.focus({ preventScroll: true });
  }

  return (
    <div className={`app-container city-view overview${nightMode ? ' night-mode' : ''}`}>
      <main
        className={`city-main${open ? ' city-menu-open' : ''}`}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open) return;
          event.preventDefault();
          closeMenu();
        }}
      >
        <Brand inert={covering} />
        <div className="overview-page" inert={covering}>
          <WardModel rows={rows} annual={annual} nightMode={nightMode} onExplore={onExplore} />
          <div ref={drop} className="city-glass city-drop overview-intro">
            <h1 tabIndex={-1} ref={focusRef}>Glasgow fire forecasts</h1>
            <p>{annual ? `Dwelling fires expected in each ward in ${periodTitle}.` : `${score} of each ward, out of 100.`}</p>
            {sample && <p id={SAMPLE_NOTE} className="city-muted">Sample data for demonstration. The map shows sample baseline scores.</p>}
            {dataSource === 'model' && periods.length === 0 && <p className="city-muted">Financial-year forecasts are currently unavailable.</p>}
            <ForecastStatusNotice result={modelStatus} className="city-muted" />
            <div className="overview-ways">
              <a className="city-button overview-primary" href="/?view=3d">Open Glasgow in 3D</a>
              <button type="button" className="city-button" onClick={() => onExplore()}>Explore the ward map</button>
            </div>
            {rows.length > 0 && (
              <div className="city-key-low">
                <ColourKey
                  steps={keySteps(annual, nightMode)} label={annual ? 'Forecast count bands' : 'Ward baseline score bands'}
                  caption={annual ? 'Fires per ward' : 'Score out of 100'}
                />
                {rows.some(({ value }) => value == null) && <p className="city-small">Grey: no figure</p>}
              </div>
            )}
          </div>
          <PeriodStrip
            dataSource={dataSource} periods={periods} activeLead={lead} onSelectLead={onSelectLead} describedBy={sample ? SAMPLE_NOTE : undefined}
          />
          <section ref={top} className="city-glass city-drop overview-top" aria-labelledby="overview-ranking-title">
            <h2 id="overview-ranking-title">Top five wards</h2>
            {wardResult.status === 'loading' && <p role="status">{wardResult.waking ? SERVER_WAKE_HINT : 'Loading Glasgow ward scores…'}</p>}
            {wardResult.status === 'error' && (
              <>
                <p role="alert">{wardResult.error}</p>
                <button
                  type="button" className="city-button"
                  onClick={(event) => {
                    keepFocus(event.currentTarget);
                    wardResult.retry();
                  }}
                >
                  Retry ward scores
                </button>
              </>
            )}
            {wardResult.status === 'ready' && ranked.length === 0 && (
              <p>{annual ? 'Annual estimates are unavailable for this year.' : 'Baseline scores are unavailable.'}</p>
            )}
            {ranked.length > 0 && (
              <ol>
                {ranked.map(({ ward, value, band }) => (
                  <li key={ward.ward_id}>
                    <button
                      type="button"
                      aria-label={`Open ${ward.ward_name} on the map, ${describeValue(value, annual)}`}
                      aria-describedby={dataSource === 'model' && !annual ? `overview-high-zones-${ward.ward_id}` : undefined}
                      onClick={() => onExplore(ward.ward_id)}
                    >
                      <span className="city-dot" style={{ '--bar': wardFill(band, nightMode) }} />
                      <span>
                        {ward.ward_name}
                        {dataSource === 'model' && !annual && (
                          <small id={`overview-high-zones-${ward.ward_id}`}>{highDataZoneSummary(ward)}</small>
                        )}
                      </span>
                      <strong>{value}</strong>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <p className="city-map-credit">
            <a href="https://www.ons.gov.uk/methodology/geography/licences">ONS ward boundaries</a>
            {' · Contains OS data © Crown copyright and database right 2024'}
          </p>
        </div>
        <MenuSheet id="overview-menu" open={open} toggleRef={menuButton} onOpen={() => setOpen(true)} onClose={closeMenu}>
          <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
          <div className="city-group"><ForecastMethodology /></div>
        </MenuSheet>
      </main>
    </div>
  );
}
