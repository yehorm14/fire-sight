import { useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import WardExplorer from './components/Map/WardExplorer';
import Overview from './components/Dashboard/Overview';
import { BACKEND_URL, EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from './config';
import ForecastStatusNotice from './ForecastStatusNotice';
import SiteHeader from './components/SiteHeader';
import { useApiResource } from './useApiResource';
import { locationUrl, useAppLocation } from './useAppLocation';

const SAMPLE_PERIODS = [
  { lead: 6, months: 6, label: 'Sample months 1–6' },
  { lead: 12, months: 12, label: 'Sample months 7–12' },
  { lead: 18, months: 18, label: 'Sample months 13–18' },
];

const MAP_LAYERS = ['premises', ...(EVENTS_DEMO_MODE || EVENTS_API_URL ? ['events'] : []),
  'patterns', ...(MAP_BASEMAP_ENABLED ? ['boundaries'] : []), 'forecast', 'concentration'];

const OVERVIEW = { view: 'overview', ward: '', panel: '' };
const FINANCIAL_YEAR = /^(\d{4})\/(\d{4})$/;

function isPosition(position) {
  return Array.isArray(position) && position.length >= 2 && position.every(Number.isFinite)
    && Math.abs(position[0]) <= 180 && Math.abs(position[1]) <= 90;
}

function isLinearRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPosition)) return false;
  const first = ring[0];
  const last = ring.at(-1);
  return first.length === last.length && first.every((coordinate, index) => coordinate === last[index]);
}

function isPolygon(coordinates) {
  return Array.isArray(coordinates) && coordinates.length > 0 && coordinates.every(isLinearRing);
}

function isWardFeature(feature) {
  if (feature?.type !== 'Feature') return false;
  const { geometry, properties: ward } = feature;
  const coordinates = geometry?.coordinates;
  const validGeometry = geometry?.type === 'Polygon' ? isPolygon(coordinates)
    : geometry?.type === 'MultiPolygon' && Array.isArray(coordinates)
      && coordinates.length > 0 && coordinates.every(isPolygon);
  if (!validGeometry) return false;

  if (typeof ward?.ward_id !== 'string' || typeof ward.ward_name !== 'string') return false;

  const { drivers, score_method_note: scoreNote, zone_count: zoneCount, prediction } = ward;
  const displayStrings = [scoreNote, prediction?.first_financial_year, prediction?.last_financial_year];
  const displayNumbers = [zoneCount, prediction?.last_observed_count];
  return (drivers == null || (Array.isArray(drivers) && drivers.every((driver) => typeof driver === 'string')))
    && displayStrings.every((value) => value == null || typeof value === 'string')
    && displayNumbers.every((value) => value == null || Number.isFinite(value));
}

// Map data must come from the source, release and financial years that status reports,
// so a count from an earlier release is never shown under a newer year.
function matchesRelease(payload, dataSource, statusVersion, modelPeriods) {
  if (payload?.data_source !== undefined && payload.data_source !== dataSource) return false;
  if (dataSource !== 'model') return true;
  if (statusVersion && payload.source_version !== undefined && payload.source_version !== statusVersion) return false;
  const years = new Map(modelPeriods.map(({ lead, financial_years: fys }) => [lead, fys]));
  return payload.features.every(({ properties }) => (properties.prediction?.projections ?? [])
    .every((step) => !years.has(step?.lead) || years.get(step.lead).includes(step.financial_year)));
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
  // A deployment configured for sample data only never opens or switches to Model.
  const sampleOnly = modelStatus.data?.data_mode === 'mock';
  const modelLoaded = modelStatus.data?.model_loaded === true && !sampleOnly;
  const dataSource = source === 'mock' ? 'mock'
    : modelLoaded ? 'model'
      : modelStatus.status === 'loading' ? null : 'mock';
  const statusVersion = typeof modelStatus.data?.source_version === 'string' && modelStatus.data.source_version
    ? modelStatus.data.source_version : null;
  // The version in the address keys the cached map data to the release that status reports,
  // so a cached map from an earlier release is not reused after a rollover.
  const wardLoad = useApiResource(
    dataSource
      ? '/api/strategic/wards.geojson?source=' + dataSource
        + (dataSource === 'model' && statusVersion ? '&version=' + encodeURIComponent(statusVersion) : '')
      : null,
    'Could not load Glasgow wards.',
    { modelRequest: dataSource === 'model' },
  );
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
  // Each ward carries the version of the payload it came from, so its explanation can be
  // checked against the same release.
  const wardData = useMemo(() => {
    const data = wardLoad.data;
    if (!Array.isArray(data?.features) || typeof data.source_version !== 'string') return data;
    return {
      ...data,
      features: data.features.map((feature) => (feature?.properties
        ? { ...feature, properties: { ...feature.properties, source_version: data.source_version } }
        : feature)),
    };
  }, [wardLoad.data]);
  const features = wardData?.features;
  const invalidWards = wardLoad.status === 'ready'
    && (!Array.isArray(features) || !features.every(isWardFeature));
  const otherRelease = wardLoad.status === 'ready' && !invalidWards
    && !matchesRelease(wardData, dataSource, statusVersion, modelPeriods);
  const wardResult = invalidWards
    ? { ...wardLoad, data: null, status: 'error', error: 'Could not read Glasgow ward data.' }
    : otherRelease
      ? {
          ...wardLoad,
          data: null,
          status: 'error',
          error: 'The forecast data was updated while the map was loading.',
          retry: () => {
            statusLoad.retry();
            wardLoad.retry();
          },
        }
      : wardLoad.status === 'idle' ? { ...wardLoad, status: 'loading' } : { ...wardLoad, data: wardData };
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
    if (view === 'explorer' && panel === '' && (changedView || entry.restoreFocus === 'history')) {
      explorerHeading.current?.focus();
    } else if (view === 'overview' && changedView) overviewHeading.current?.focus();
    previousView.current = view;
  }, [view, panel, entry.restoreFocus]);

  const selectLead = (nextLead) => update({
    lead: nextLead,
    layers: nextLead ? layers : layers.filter((layer) => layer !== 'forecast'),
  });

  function selectMapLead(nextLead) {
    const baselineLayers = layers.filter((layer) => layer !== 'forecast');
    update({
      lead: nextLead,
      layers: dataSource === 'model' && nextLead ? [...baselineLayers, 'forecast'] : baselineLayers,
    });
  }

  const selectSource = (nextSource) => {
    if (nextSource !== requestedSource) {
      update({
        source: nextSource,
        lead: null,
        layers: layers.filter((layer) => layer !== 'forecast' && !(nextSource === 'mock' && layer === 'concentration')),
      });
    }
  };

  // An annual overview year opens the explorer on the same year's forecast colours.
  const annualOverview = view === 'overview' && dataSource === 'model' && hasSelectedPeriod;
  const openExplorer = (wardId = '') => update({
    view: 'explorer', ward: wardId, panel: wardId ? 'ward' : '',
    ...(annualOverview ? { lead, layers: [...layers.filter((layer) => layer !== 'forecast'), 'forecast'] } : {}),
  }, true);

  function openOverview(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    update(OVERVIEW, true);
  }

  function changeNightMode(enabled) {
    setNightMode(enabled);
    try {
      window.localStorage.setItem('fireSightNightMode', String(enabled));
    } catch {
      // Storage can be unavailable in restricted browser contexts.
    }
  }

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
        onNightModeChange={changeNightMode}
        onSelectLead={selectLead}
        wardResult={wardResult}
        modelStatus={modelStatus}
        onExplore={openExplorer}
        focusRef={overviewHeading}
      />
    );
  }

  const header = (
    <SiteHeader
      overviewHref={locationUrl({ ...entry, ...OVERVIEW }).href}
      onOverview={openOverview}
      headingRef={explorerHeading}
      nightMode={nightMode}
      onNightModeChange={changeNightMode}
    />
  );

  const sourceControls = (
    <>
      <div className="data-source-toggle">
        <span className="data-source-label">Data source</span>
        <div className="data-source-buttons" role="group" aria-label="Data source">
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
                : sampleOnly ? 'This deployment serves sample data only'
                  : modelStatus.status === 'ready' ? 'Run the data pipeline first' : 'Checking forecast availability'}
          >
            Model
          </button>
        </div>
      </div>
      <p className={`source-notice${dataSource === 'mock' ? ' source-notice-warning' : ''}`} role="note">
        {dataSource === 'model'
          ? 'Fire Sight forecasts use SFRS observations. Baseline scores use SIMD 2020.'
          : dataSource === 'mock'
            ? 'Sample data for demonstration.'
            : 'Checking forecast availability…'}
      </p>
    </>
  );

  return (
    <div className={`app-container${nightMode ? ' night-mode' : ''}`}>
      <main className="app-main explorer-main">
        <WardExplorer
          header={header}
          sourceControls={sourceControls}
          modelNotice={<ForecastStatusNotice result={modelStatus}
        className={modelStatus.status === 'error' ? 'source-notice source-notice-warning' : 'source-notice'} />}
          result={wardResult}
          dataSource={dataSource}
          lead={lead}
          periods={periods}
          onSelectLead={selectMapLead}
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
            if (nextPanel) update({ panel: nextPanel }, !panel);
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
