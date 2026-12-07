import { useEffect, useRef, useState } from 'react';
import './App.css';
import WardExplorer from './components/Map/WardExplorer';
import Overview from './components/Dashboard/Overview';
import { BACKEND_URL, EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from './config';
import ForecastStatusNotice from './ForecastStatusNotice';
import { useApiResource } from './useApiResource';
import { locationUrl, useAppLocation } from './useAppLocation';

const SAMPLE_PERIODS = [
  { lead: 6, months: 6, label: 'Sample months 1–6' },
  { lead: 12, months: 12, label: 'Sample months 7–12' },
  { lead: 18, months: 18, label: 'Sample months 13–18' },
];

const MAP_LAYERS = ['premises', ...(EVENTS_DEMO_MODE || EVENTS_API_URL ? ['events'] : []),
  'patterns', ...(MAP_BASEMAP_ENABLED ? ['boundaries'] : []), 'forecast', 'concentration'];

const FINANCIAL_YEAR = /^(\d{4})\/(\d{4})$/;

function isWardFeature(feature) {
  const ward = feature?.properties;
  if (typeof ward?.ward_id !== 'string' || typeof ward.ward_name !== 'string') return false;

  const { drivers, score_method_note: scoreNote, zone_count: zoneCount, prediction } = ward;
  const displayStrings = [scoreNote, prediction?.first_financial_year, prediction?.last_financial_year];
  const displayNumbers = [zoneCount, prediction?.last_observed_count];
  return (drivers == null || (Array.isArray(drivers) && drivers.every((driver) => typeof driver === 'string')))
    && displayStrings.every((value) => value == null || typeof value === 'string')
    && displayNumbers.every((value) => value == null || Number.isFinite(value));
}

function App() {
  const { entry, update, dismissPanel } = useAppLocation(MAP_LAYERS);
  const { view, ward, pin, source, panel, layers } = entry;
  const overviewHeading = useRef(null);
  const explorerHeading = useRef(null);
  const previousView = useRef(view);
  const statusLoad = useApiResource('/api/status', 'Could not check forecast availability.');
  const modelStatus = statusLoad.status === 'ready' && typeof statusLoad.data?.model_loaded !== 'boolean'
    ? { ...statusLoad, status: 'error', data: null }
    : statusLoad;
  const modelLoaded = modelStatus.data?.model_loaded === true;
  const dataSource = source === 'mock' ? 'mock'
    : modelLoaded ? 'model'
      : modelStatus.status === 'loading' ? null : 'mock';
  const wardLoad = useApiResource(
    dataSource ? '/api/strategic/wards.geojson?source=' + dataSource : null,
    'Could not load Glasgow wards.',
    { modelRequest: dataSource === 'model' },
  );
  const features = wardLoad.data?.features;
  const invalidWards = wardLoad.status === 'ready'
    && (!Array.isArray(features) || !features.every(isWardFeature));
  const wardResult = invalidWards
    ? { ...wardLoad, data: null, status: 'error', error: 'Could not read Glasgow ward data.' }
    : wardLoad.status === 'idle' ? { ...wardLoad, status: 'loading' } : wardLoad;
  const [nightMode, setNightMode] = useState(() => {
    try {
      const stored = window.localStorage.getItem('fireSightNightMode');
      if (stored === 'true' || stored === 'false') return stored === 'true';
    } catch {
      // Storage can be unavailable in restricted browser contexts.
    }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const publishedPeriods = modelStatus.data?.ward_projection_periods;
  const modelPeriods = Array.isArray(publishedPeriods)
    ? publishedPeriods.filter((period) => Number.isInteger(period?.lead)
      && Array.isArray(period.financial_years)
      && period.lead > 0
      && period.financial_years.every((year) => typeof year === 'string'))
    : [];
  const periods = dataSource === 'model'
    ? modelPeriods.map(({ lead, financial_years: years }) => {
        const fy = years.length === 1 ? FINANCIAL_YEAR.exec(years[0]) : null;
        return {
          lead,
          // Fallback window: model leads count financial years after the data.
          months: lead * 12,
          // Events run from now to the end of the selected financial year (31 March).
          until: fy && Number(fy[2]) === Number(fy[1]) + 1 ? `${fy[2]}-03-31` : undefined,
          years,
          label: years.length === 1
            ? `FY ${years[0]} · Year ${lead} after data`
            : `Year ${lead} after data`,
        };
      })
    : dataSource === 'mock' ? SAMPLE_PERIODS : [];
  const requestedSource = source ?? dataSource;
  const chosenLead = requestedSource === dataSource ? entry.lead : null;
  const defaultLead = dataSource === 'model' ? periods[0]?.lead ?? 0 : 0;
  const lead = chosenLead === 0 || periods.some((period) => period.lead === chosenLead)
    ? chosenLead
    : defaultLead;
  const selectedPeriod = periods.find((period) => period.lead === lead);
  // Without a chosen period the events overlay keeps its short "current" window of one month.
  const overlayMonths = selectedPeriod?.months ?? 1;
  const overlayUntil = selectedPeriod?.until;

  const hasRequestedSource = Boolean(dataSource) && requestedSource === dataSource
    && (source === 'mock' || modelStatus.status === 'ready');
  const modelAbsent = source === 'model' && modelStatus.status === 'ready' && !modelLoaded;
  const hasPublishedPeriods = Array.isArray(publishedPeriods) && modelPeriods.length === publishedPeriods.length;
  const wardsReady = wardResult.status === 'ready';
  const availableWard = (id) => wardsReady
    ? features.find((feature) => feature.properties.ward_id === id)?.properties
    : null;
  const currentWard = availableWard(ward);
  const selectedWardId = currentWard?.ward_id ?? '';
  const pinnedWardId = availableWard(pin)?.ward_id ?? '';
  const hasSelectedPeriod = Boolean(selectedPeriod);
  const year = selectedPeriod?.years?.length === 1 ? FINANCIAL_YEAR.exec(selectedPeriod.years[0]) : null;
  const periodTitle = year ? `FY ${year[1]}/${year[2].slice(2)}` : selectedPeriod?.label;

  useEffect(() => {
    const patch = {};
    if (modelAbsent) {
      patch.source = 'mock';
      patch.lead = entry.lead === 0 ? 0 : null;
    }
    if (hasRequestedSource && wardsReady && ward && !selectedWardId) {
      patch.ward = '';
      if (panel === 'ward') patch.panel = '';
    }
    if (hasRequestedSource && wardsReady && pin && !pinnedWardId) patch.pin = '';
    if (entry.lead > 0 && hasRequestedSource && entry.lead !== lead
        && (dataSource === 'mock' || hasPublishedPeriods)) {
      patch.lead = null;
    }
    const sampleSource = source === 'mock' || modelAbsent || hasRequestedSource && dataSource === 'mock';
    const noForecast = entry.lead === 0 || sampleSource || hasRequestedSource
      && hasPublishedPeriods && !hasSelectedPeriod;
    if (noForecast || sampleSource) {
      patch.layers = layers.filter((layer) => !(noForecast && layer === 'forecast')
        && !(sampleSource && layer === 'concentration'));
    }
    update(patch, false, entry);
  }, [entry, update, wardsReady, ward, panel, pin, selectedWardId, pinnedWardId, lead, hasPublishedPeriods,
    hasRequestedSource, dataSource, layers, source, hasSelectedPeriod, modelAbsent]);

  useEffect(() => {
    const title = view === 'overview' ? ['Glasgow fire forecasts']
      : [currentWard?.ward_name ?? 'Glasgow ward map', periodTitle];
    document.title = [...title.filter(Boolean), 'Fire Sight'].join(' · ');
  }, [view, currentWard?.ward_name, periodTitle]);

  useEffect(() => {
    const changedView = previousView.current !== view;
    if (view === 'explorer' && panel === '' && (changedView || entry.restoreFocus)) {
      explorerHeading.current?.focus();
    } else if (view === 'overview' && changedView) overviewHeading.current?.focus();
    previousView.current = view;
  }, [view, panel, entry.restoreFocus]);

  const selectLead = (nextLead) => update({
    lead: nextLead,
    layers: nextLead ? layers : layers.filter((layer) => layer !== 'forecast'),
  });

  const selectSource = (nextSource) => {
    if (nextSource !== requestedSource) {
      update({
        source: nextSource,
        lead: null,
        layers: layers.filter((layer) => layer !== 'forecast' && !(nextSource === 'mock' && layer === 'concentration')),
      });
    }
  };

  const openExplorer = (wardId = '') => update({
    view: 'explorer', ward: wardId, panel: wardId ? 'ward' : '',
  }, true);

  function changeLayer(layer, enabled) {
    update({ layers: enabled ? [...layers, layer] : layers.filter((item) => item !== layer) });
  }

  if (BACKEND_URL === null) {
    return (
      <main className="app-recovery" role="alert">
        <h1>Fire Sight is misconfigured</h1>
        <p>The forecast service address is missing. The site operator must set VITE_BACKEND_URL.</p>
      </main>
    );
  }

  if (view === 'overview') {
    return (
      <Overview
        dataSource={dataSource}
        lead={lead}
        periods={periods}
        selectedPeriod={selectedPeriod}
        periodTitle={periodTitle}
        nightMode={nightMode}
        onSelectLead={selectLead}
        wardResult={wardResult}
        modelStatus={modelStatus}
        onExplore={openExplorer}
        focusRef={overviewHeading}
      />
    );
  }

  return (
    <div className={`app-container${nightMode ? ' night-mode' : ''}`}>
      <a className="ward-skip-link" href="#find-ward">Skip to ward search</a>
      <header className="app-header">
        <div className="app-header-brand">
          <div className="app-header-logo" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M12.4 2.2c-.4 2.1-1.8 3.4-3.1 4.7-1.8 1.8-3.6 3.7-3.6 6.8 0 3.3 2.6 6.1 6.3 6.1 3.8 0 6.3-2.8 6.3-6.2 0-4.2-2.8-7.6-5.9-11.4z"
                fill="url(#flameOuter)"
              />
              <path
                d="M12.2 8.1c-1 1.3-2.2 2.4-2.2 4.4 0 1.7 1.3 3.1 3.1 3.1 1.8 0 3.1-1.4 3.1-3.2 0-1.8-1.1-3.1-2.8-4.3-.4-.3-.8-.6-1.2-1z"
                fill="url(#flameInner)"
              />
              <path d="M16.8 4.2l.5-1.5.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z" fill="#fde68a" />
              <defs>
                <linearGradient id="flameOuter" x1="12" y1="2.2" x2="12" y2="19.8" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#fff7ed" />
                  <stop offset="0.5" stopColor="#fdba74" />
                  <stop offset="1" stopColor="#f97316" />
                </linearGradient>
                <linearGradient id="flameInner" x1="13.1" y1="8.1" x2="13.1" y2="15.6" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#fef3c7" />
                  <stop offset="1" stopColor="#fb923c" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div className="app-header-text">
            <h1 ref={explorerHeading} tabIndex={-1}>Glasgow ward map</h1>
            <p>Explore Glasgow wards and the evidence behind their scores</p>
          </div>
        </div>

        <div className="app-header-controls">
          <button type="button" className="app-explorer-back" onClick={() => update({ view: 'overview', ward: '', panel: '' }, true)}>
            ← Overview
          </button>
          <label className="header-toggle" title="Switch map to dark style">
            <input
              type="checkbox"
              checked={nightMode}
              onChange={(e) => {
                const next = e.target.checked;
                setNightMode(next);
                try {
                  window.localStorage.setItem('fireSightNightMode', String(next));
                } catch {
                  // ignore
                }
              }}
            />
            <span>Night mode</span>
          </label>

          <div className="data-source-toggle">
            <span className="data-source-label">Data source</span>
            <div className="data-source-buttons">
              <button
                className={`ds-btn ${dataSource === 'mock' ? 'ds-btn--active' : ''}`}
                onClick={() => selectSource('mock')}
                aria-pressed={dataSource === 'mock'}
              >
                Sample
              </button>
              <button
                className={`ds-btn ${dataSource === 'model' ? 'ds-btn--active' : ''}`}
                onClick={() => selectSource('model')}
                aria-pressed={dataSource === 'model'}
                disabled={!modelLoaded}
                title={modelLoaded ? 'Switch to linear model output'
                  : modelStatus.status === 'error' ? 'Forecast service unreachable'
                    : modelStatus.status === 'ready' ? 'Run the data pipeline first' : 'Checking forecast availability'}
              >
                Model
              </button>
            </div>
          </div>
        </div>
      </header>

      <p className={`source-notice${dataSource === 'mock' ? ' source-notice-warning' : ''}`} role="note">
        {dataSource === 'model'
          ? 'Fire Sight forecasts use SFRS observations. Baseline scores use SIMD 2020.'
          : dataSource === 'mock'
            ? 'Sample data for demonstration.'
            : 'Checking forecast availability…'}
      </p>

      <ForecastStatusNotice result={modelStatus}
        className={modelStatus.status === 'error' ? 'source-notice source-notice-warning' : 'source-notice'} />

      <main className="app-main explorer-main">
        <WardExplorer
          result={wardResult}
          dataSource={dataSource}
          lead={lead}
          periods={periods}
          onSelectLead={selectLead}
          overlayMonths={overlayMonths}
          overlayUntil={overlayUntil}
          nightMode={nightMode}
          selectedWardId={selectedWardId}
          onSelectWard={openExplorer}
          activePanel={panel}
          getWardLink={() => locationUrl({
            ...entry, source: source ?? (hasRequestedSource ? requestedSource : null), lead: entry.lead ?? (hasRequestedSource ? lead : null),
          }).href}
          onChangePanel={(nextPanel) => {
            if (nextPanel) update({ panel: nextPanel }, true);
            else dismissPanel();
          }}
          restoreFocus={entry.restoreFocus}
          layers={layers}
          onChangeLayer={changeLayer}
          pinnedWardId={pinnedWardId}
          onPin={(id) => update({ pin: pin === id ? '' : id })}
        />
      </main>
    </div>
  );
}

export default App;
