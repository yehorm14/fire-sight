import { useLayoutEffect, useRef, useState } from 'react';
import { EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from '../../config';
import { getRiskBand } from '../../riskBands';
import { topBaselineWards } from '../../wardRanking';
import { projectionSummary } from '../../wardProjection';
import WardEvidence from '../Dashboard/WardEvidence';
import '../Dashboard/TopRiskAreas.css';
import RiskMap from './RiskMap';
import { wardMeasure } from './wardAppearance';
import './WardExplorer.css';

function WardSearch({ wards, onChoose, inputRef, selectedWardId }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = wards.filter((ward) => {
    const name = ward.ward_name.toLowerCase();
    return terms.every((term) => name.includes(term));
  });

  function choose(ward) {
    setQuery('');
    setOpen(false);
    onChoose(ward.ward_id, inputRef.current);
  }

  return (
    <form
      className="ward-search"
      role="search"
      aria-label="Glasgow wards"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          inputRef.current?.focus();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (open && results.length) choose(results[0]);
        else setOpen(wards.length > 0);
      }}
    >
      <label htmlFor="find-ward">Find a ward</label>
      <div className="ward-search-controls">
        <input
          ref={inputRef}
          id="find-ward"
          type="search"
          placeholder="Search Glasgow wards"
          autoComplete="off"
          aria-controls="ward-search-results"
          value={query}
          onClick={() => setOpen(wards.length > 0)}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(wards.length > 0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              const list = event.currentTarget.form?.querySelector('ul');
              if (open) list?.querySelector('button')?.focus();
              else setOpen(wards.length > 0);
            }
          }}
        />
        <button
          type="button"
          aria-expanded={open}
          disabled={!wards.length}
          aria-controls="ward-search-results"
          onClick={() => setOpen((shown) => !shown)}
        >
          Browse wards
        </button>
      </div>
      <div id="ward-search-results" className="ward-search-results" hidden={!open}>
        <p className={results.length ? 'sr-only' : ''} role="status">
          {results.length ? results.length + ' wards found.' : 'No matching wards.'}
        </p>
        {!!results.length && (
          <ul aria-label="Matching wards">
            {results.map((ward) => (
              <li key={ward.ward_id}>
                <button
                  type="button"
                  aria-current={ward.ward_id === selectedWardId ? 'true' : undefined}
                  onClick={() => choose(ward)}
                >
                  {ward.ward_name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </form>
  );
}

function WardSummary({ ward, dataSource, lead, selectedPeriod, pinned, onPin }) {
  const [showEvidence, setShowEvidence] = useState(false);
  const evidenceToggle = useRef(null);
  const band = getRiskBand(ward.risk_score);
  const projection = projectionSummary(ward.prediction, lead);
  const forecastLabel = selectedPeriod?.years?.map((year) => 'FY ' + year).join(' / ')
    || selectedPeriod?.label;
  const comparison = projectionSummary(pinned?.prediction, lead);

  return (
    <>
      <dl className="explorer-metrics">
        <div>
          <dt>{dataSource === 'model' ? 'Baseline vulnerability' : 'Baseline sample score'}</dt>
          <dd>
            {band && <span className="explorer-swatch" style={{ backgroundColor: band.color }} aria-hidden="true" />}
            {band ? band.label + ' · ' + ward.risk_score + '/100' : 'Unavailable'}
          </dd>
        </div>
        <div>
          <dt>{dataSource === 'model' ? 'Estimated dwelling fires' : 'Sample incident estimate'}{forecastLabel && ' · ' + forecastLabel}</dt>
          <dd>{projection ? projection.step.forecast + ' ' + projection.units : lead ? 'Estimate unavailable' : 'Choose a forecast period'}</dd>
          {projection?.uncertainty && <dd className="explorer-note">{projection.uncertainty}</dd>}
        </div>
      </dl>
      <p className="explorer-note">
        {dataSource === 'model'
          ? 'SIMD 2020 baseline · Fire Sight model estimates based on SFRS dwelling-fire observations'
          : 'Illustrative sample data'}
      </p>
      {pinned && pinned.ward_id !== ward.ward_id && (
        <div className="explorer-comparison">
          <strong>Pinned for comparison</strong>
          <p>{pinned.ward_name} · {getRiskBand(pinned.risk_score) ? pinned.risk_score + '/100 baseline' : 'Baseline unavailable'}</p>
          {lead > 0 && <p>{forecastLabel} · {comparison ? comparison.step.forecast + ' ' + comparison.units : 'Estimate unavailable'}</p>}
          <button type="button" onClick={() => {
            onPin(pinned.ward_id);
            evidenceToggle.current?.focus();
          }}>Clear pin</button>
        </div>
      )}
      <button
        type="button"
        ref={evidenceToggle}
        aria-expanded={showEvidence}
        aria-controls="explorer-ward-evidence"
        onClick={() => setShowEvidence((shown) => !shown)}
      >
        {showEvidence ? 'Hide evidence' : 'Show evidence and comparison'}
      </button>
      <div id="explorer-ward-evidence" hidden={!showEvidence}>
        {showEvidence && (
          <WardEvidence ward={ward} dataSource={dataSource} lead={lead} onPin={onPin} pinned={pinned?.ward_id === ward.ward_id} />
        )}
      </div>
    </>
  );
}

export default function WardExplorer({
  result, dataSource, lead, periods, onSelectLead, overlayTimeFrame, nightMode,
  selectedWardId, onSelectWard, pinnedWardId, onPin,
}) {
  const [activePanel, setActivePanel] = useState(null);
  const [localPin, setLocalPin] = useState('');
  const [forecastMap, setForecastMap] = useState(false);
  const [showBasemap, setShowBasemap] = useState(true);
  const [showPatterns, setShowPatterns] = useState(false);
  const [showPremises, setShowPremises] = useState(false);
  const [showEvents, setShowEvents] = useState(false);
  const [premisesStatus, setPremisesStatus] = useState('');
  const [eventsStatus, setEventsStatus] = useState('');
  const [frameRevision, setFrameRevision] = useState(0);
  const [yearUpdate, setYearUpdate] = useState('');
  const search = useRef(null);
  const close = useRef(null);
  const wardOpener = useRef(null);
  const layersOpener = useRef(null);
  const rankingOpener = useRef(null);
  const pendingRestore = useRef(false);
  const retrying = useRef(false);
  const retryButton = useRef(null);
  const wards = (result.data?.features ?? [])
    .map(({ properties }) => properties)
    .filter((ward) => ward?.ward_id && ward.ward_name)
    .sort((a, b) => a.ward_name.localeCompare(b.ward_name));
  const selected = wards.find((ward) => ward.ward_id === selectedWardId);
  const pinned = wards.find((ward) => ward.ward_id === (pinnedWardId ?? localPin));
  const selectedPeriod = periods.find((period) => period.lead === lead);
  const panel = activePanel ?? (selected ? 'ward' : '');
  const eventAvailability = EVENTS_DEMO_MODE ? 'Illustrative sample events'
    : EVENTS_API_URL ? 'Configured event feed' : 'Unavailable in this deployment';
  const eventsAvailable = EVENTS_DEMO_MODE || Boolean(EVENTS_API_URL);

  useLayoutEffect(() => {
    if (!panel) {
      const opener = pendingRestore.current;
      if (opener) {
        const target = opener.isConnected ? opener : search.current;
        target?.focus();
        pendingRestore.current = false;
      }
      return;
    }
    if (!close.current) return;
    const sheet = close.current.closest('.explorer-panel');
    sheet.scrollTop = 0;
    close.current.focus({ preventScroll: true });
    const closeBounds = close.current.getBoundingClientRect();
    if (closeBounds.bottom > window.innerHeight || closeBounds.top < 0) {
      close.current.scrollIntoView({ block: 'nearest' });
    }
  }, [panel, selectedWardId]);

  useLayoutEffect(() => {
    if (!retrying.current || result.status === 'loading') return;
    retrying.current = false;
    if (document.activeElement === document.body) {
      (retryButton.current ?? search.current)?.focus();
    }
  }, [result.status]);

  function chooseWard(id, opener) {
    setYearUpdate('');
    wardOpener.current = opener;
    onSelectWard(id);
    setActivePanel(null);
    if (panel === 'ward' && id === selectedWardId) {
      close.current?.focus();
    }
  }

  function dismissPanel() {
    pendingRestore.current = (panel === 'layers' ? layersOpener.current
      : panel === 'ranking' ? rankingOpener.current : wardOpener.current) ?? search.current;
    setActivePanel('');
  }

  function useBoundaries() {
    setShowBasemap(false);
    layersOpener.current?.focus({ preventScroll: true });
  }

  function togglePin(id) {
    if (onPin) onPin(id);
    else setLocalPin((current) => current === id ? '' : id);
  }

  function showCity() {
    setYearUpdate('');
    onSelectWard('');
    setActivePanel(null);
    setFrameRevision((revision) => revision + 1);
  }

  function changeYear(event) {
    const nextLead = Number(event.target.value);
    onSelectLead(nextLead);
    if (!selected || !nextLead) {
      setYearUpdate('');
      return;
    }
    const period = event.target.selectedOptions[0].text;
    const projection = projectionSummary(selected.prediction, nextLead);
    const estimate = projection
      ? projection.step.forecast + ' ' + projection.units
      : 'estimate unavailable';
    setYearUpdate(selected.ward_name + ', ' + period + ', ' + estimate + '.');
  }

  const wardStatus = result.status === 'loading' ? 'Loading Glasgow wards…'
    : result.status === 'ready' ? (wards.length ? wards.length + ' Glasgow wards available.' : 'No wards are available.')
      : '';
  const showForecastBands = forecastMap && Boolean(selectedPeriod) && dataSource === 'model';
  const ranked = panel === 'ranking' ? topBaselineWards(wards) : [];
  const panelTitle = panel === 'ward' ? selected?.ward_name : panel === 'layers' ? 'Layers' : 'Ward ranking';

  return (
    <section
      className="ward-map-explorer"
      aria-label="Glasgow ward explorer"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && panel) {
          event.preventDefault();
          dismissPanel();
        }
      }}
    >
      <div className="explorer-toolbar">
        <WardSearch wards={wards} onChoose={chooseWard} inputRef={search} selectedWardId={selectedWardId} />
        <label className="explorer-year">
          <span>{dataSource === 'model' ? 'Forecast year' : 'Sample period'}</span>
          <select
            value={lead}
            disabled={!periods.length}
            onChange={changeYear}
          >
            <option value={0}>{periods.length ? 'Choose a period' : 'Unavailable'}</option>
            {periods.map((period) => (
              <option key={period.lead} value={period.lead}>
                {period.years?.length === 1 ? 'FY ' + period.years[0] : period.label}
              </option>
            ))}
          </select>
        </label>
        <div className="explorer-actions">
          <button type="button" onClick={showCity}>Show all Glasgow</button>
          <button ref={layersOpener} type="button" aria-expanded={panel === 'layers'} onClick={() => panel === 'layers' ? dismissPanel() : setActivePanel('layers')}>Layers</button>
          <button ref={rankingOpener} type="button" aria-expanded={panel === 'ranking'} onClick={() => panel === 'ranking' ? dismissPanel() : setActivePanel('ranking')}>Ranking</button>
          {selected && (
            <button type="button" aria-expanded={panel === 'ward'} onClick={(event) => panel === 'ward' ? dismissPanel() : chooseWard(selectedWardId, event.currentTarget)}>Ward details</button>
          )}
        </div>
      </div>

      {result.status === 'error' && (
        <div className="explorer-status">
          <span role="alert">{result.error}</span>
          <button ref={retryButton} type="button" onClick={() => {
            retrying.current = true;
            result.retry();
          }}>Retry wards</button>
        </div>
      )}
      <p className="sr-only" role="status">{yearUpdate}</p>
      <p className={wardStatus && !wards.length ? 'explorer-status' : 'sr-only'} role="status">{wardStatus}</p>

      <div className={'explorer-layout' + (panel && panelTitle ? ' explorer-layout--panel' : '')}>
        <RiskMap
          lead={lead}
          forecastPeriod={showForecastBands ? selectedPeriod : null}
          overlayTimeFrame={overlayTimeFrame}
          dataSource={dataSource}
          nightMode={nightMode}
          patterned={showPatterns}
          showBasemap={showBasemap}
          onUseBoundaries={useBoundaries}
          showPremises={showPremises}
          showEvents={showEvents}
          geoData={result.data}
          selectedWardId={selectedWardId}
          onSelectWard={chooseWard}
          frameRevision={frameRevision}
          onPremisesStatus={setPremisesStatus}
          onEventsStatus={setEventsStatus}
        />
        {panel && panelTitle && (
          <aside className="explorer-panel" aria-labelledby="explorer-panel-title">
            <div className="explorer-panel-header">
              <h2 id="explorer-panel-title">{panelTitle}</h2>
              <button ref={close} type="button" aria-describedby="explorer-panel-title" aria-label={'Close ' + (panel === 'ward' ? 'ward details' : panel)} onClick={dismissPanel}>Close</button>
            </div>
            {panel === 'ward' && (
              <WardSummary key={selected.ward_id} ward={selected} dataSource={dataSource} lead={lead} selectedPeriod={selectedPeriod} pinned={pinned} onPin={togglePin} />
            )}
            {panel === 'ranking' && (
              <>
                <p className="explorer-note">{dataSource === 'model' ? 'Top five by baseline vulnerability index' : 'Top five by baseline sample score'}</p>
                {ranked.length === 0 && <p>Ward scores are unavailable.</p>}
                <ol className="explorer-ranking">
                  {ranked.map((ward) => {
                    const band = getRiskBand(ward.risk_score);
                    return (
                      <li key={ward.ward_id}>
                        <button
                          type="button"
                          aria-current={ward.ward_id === selectedWardId ? 'true' : undefined}
                          aria-label={ward.ward_name + ', ' + ward.risk_score + ' out of 100, ' + band.label}
                          onClick={() => chooseWard(ward.ward_id, rankingOpener.current)}
                        >
                          <strong>{ward.ward_name}</strong>
                          <span>
                            <span className="explorer-swatch" style={{ backgroundColor: band.color }} aria-hidden="true" />
                            {ward.risk_score}/100 · {band.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
                <details>
                  <summary>All wards in the current map view</summary>
                  <ul className="explorer-ranking" aria-label="Ward map values">
                    {wards.map((ward) => {
                      const { band, value } = wardMeasure(ward, showForecastBands, lead);
                      return (
                        <li key={ward.ward_id}>
                          <strong>{ward.ward_name}</strong>
                          <div>{value == null ? 'Unavailable' : showForecastBands
                            ? `${value} dwelling fires · ${band.label}` : `${value}/100 · ${band.label}`}</div>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </>
            )}
            {panel === 'layers' && (
              <div className="explorer-layers">
                <fieldset>
                  <legend>Colour wards by</legend>
                  <label><input type="radio" name="ward-map-measure" checked={!forecastMap || !selectedPeriod || dataSource !== 'model'} onChange={() => setForecastMap(false)} /> Baseline score</label>
                  <label><input type="radio" name="ward-map-measure" checked={forecastMap && !!selectedPeriod && dataSource === 'model'} disabled={dataSource !== 'model' || !selectedPeriod} onChange={() => setForecastMap(true)} /> Annual forecast count</label>
                  {dataSource !== 'model' || !selectedPeriod ? <p className="explorer-note">Choose a model forecast year to colour wards by estimated incidents.</p> : null}
                </fieldset>
                <fieldset>
                  <legend>Map overlays</legend>
                  {MAP_BASEMAP_ENABLED && (
                    <label>
                      <input type="checkbox" checked={showBasemap} onChange={(event) => setShowBasemap(event.target.checked)} />
                      <span>Street map</span>
                    </label>
                  )}
                  <label>
                    <input type="checkbox" checked={showPatterns} onChange={(event) => setShowPatterns(event.target.checked)} />
                    <span>Ward patterns</span>
                  </label>
                  <label>
                    <input type="checkbox" checked={showPremises} onChange={(event) => setShowPremises(event.target.checked)} />
                    <span>Sample premises<small>Illustrative locations{showPremises && premisesStatus && ' · ' + premisesStatus}</small></span>
                  </label>
                  <label>
                    <input type="checkbox" checked={showEvents} disabled={!eventsAvailable} onChange={(event) => setShowEvents(event.target.checked)} />
                    <span>{EVENTS_API_URL && !EVENTS_DEMO_MODE ? 'Events' : 'Sample events'}<small>{eventAvailability}{showEvents && eventsStatus && ' · ' + eventsStatus}</small></span>
                  </label>
                </fieldset>
              </div>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
