import { SERVER_WAKE_HINT } from '../../useApiResource';
import { useLayoutEffect, useRef, useState } from 'react';
import { EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from '../../config';
import { getWardRiskBand, highDataZoneSummary } from '../../riskBands';
import { topBaselineWards } from '../../wardRanking';
import { projectionSummary } from '../../wardProjection';
import '../Dashboard/TopRiskAreas.css';
import RiskMap from './RiskMap';
import WardForecastDetails from './WardForecastDetails';
import WardLink from './WardLink';
import { wardFill, wardMeasure } from './wardAppearance';
import './WardExplorer.css';

function wardOptionId(wardId) {
  return 'ward-option-' + encodeURIComponent(wardId);
}

function WardSearch({ wards, onChoose, inputRef, selectedWardId }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState('');
  const expanded = open && wards.length > 0;
  const terms = query.toLowerCase().trim().split(/\s+/);
  const results = wards.filter((ward) => {
    const name = ward.ward_name.toLowerCase();
    return terms.every((term) => name.includes(term));
  });
  const activeIndex = expanded ? results.findIndex((ward) => ward.ward_id === activeId) : -1;
  const activeWard = results[activeIndex];
  const activeOption = activeWard ? wardOptionId(activeWard.ward_id) : undefined;

  useLayoutEffect(() => {
    if (activeOption) document.getElementById(activeOption)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOption]);

  function closeSearch() {
    setOpen(false);
    setActiveId('');
  }

  function choose(ward) {
    setQuery('');
    closeSearch();
    onChoose(ward.ward_id, inputRef.current);
  }

  function handleSearchKey(event) {
    if (event.key === 'Tab') {
      closeSearch();
      return;
    }
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    const edge = expanded && (event.key === 'Home' || event.key === 'End');
    if (!move && !edge) return;

    if (!wards.length) return;
    event.preventDefault();
    setOpen(true);
    const last = results.length - 1;
    const index = edge ? (event.key === 'Home' ? 0 : last)
      : activeIndex < 0 ? (move > 0 ? 0 : last)
        : Math.max(0, Math.min(last, activeIndex + move));
    setActiveId(results[index]?.ward_id ?? '');
  }

  return (
    <form
      className="ward-search"
      role="search"
      aria-label="Glasgow wards"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeSearch();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.preventDefault();
          event.stopPropagation();
          closeSearch();
          inputRef.current?.focus();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (expanded && results.length) choose(activeWard ?? results[0]);
        else if (wards.length) setOpen(true);
      }}
    >
      <label htmlFor="find-ward">Find a ward</label>
      <div className="ward-search-controls">
        <input
          ref={inputRef}
          id="find-ward"
          type="search"
          role="combobox"
          placeholder="Search Glasgow wards"
          autoComplete="off"
          aria-expanded={expanded}
          aria-autocomplete="list"
          aria-controls="ward-search-options"
          aria-activedescendant={activeOption}
          value={query}
          onClick={() => setOpen(wards.length > 0)}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveId('');
            setOpen(wards.length > 0);
          }}
          onKeyDown={handleSearchKey}
        />
        <button
          type="button"
          aria-expanded={expanded}
          disabled={!wards.length}
          aria-controls="ward-search-options"
          onClick={() => {
            if (expanded) closeSearch();
            else setOpen(true);
            inputRef.current?.focus();
          }}
        >
          Browse wards
        </button>
      </div>
      <div className="ward-search-results" hidden={!expanded}>
        <p className={results.length ? 'sr-only' : ''} role="status">
          {results.length ? results.length + ' wards found.' : 'No matching wards.'}
        </p>
        <ul id="ward-search-options" role="listbox" aria-label="Matching wards">
          {results.map((ward) => {
            const band = getWardRiskBand(ward.risk_score);
            return (
              <li
                id={wardOptionId(ward.ward_id)}
                key={ward.ward_id}
                role="option"
                aria-selected={ward.ward_id === activeWard?.ward_id}
                aria-current={ward.ward_id === selectedWardId ? 'true' : undefined}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(ward)}
              >
                <span>{ward.ward_name}</span>
                <small>{band ? `${ward.risk_score}/100 · band ${band.label}` : 'Score unavailable'}</small>
              </li>
            );
          })}
        </ul>
      </div>
    </form>
  );
}

export default function WardExplorer({
  result, dataSource, lead, periods, onSelectLead, overlayMonths, overlayUntil, nightMode,
  selectedWardId, onSelectWard, pinnedWardId, onPin,
  activePanel, onChangePanel, restoreFocus, layers = [], onChangeLayer, getWardLink,
}) {
  const [localPin, setLocalPin] = useState('');
  const forecastMap = layers.includes('forecast');
  const showBasemap = !layers.includes('boundaries');
  const showPatterns = layers.includes('patterns');
  const showPremises = layers.includes('premises');
  const showEvents = layers.includes('events');
  const [premisesStatus, setPremisesStatus] = useState('');
  const [eventsStatus, setEventsStatus] = useState('');
  const [frameRevision, setFrameRevision] = useState(0);
  const [yearUpdate, setYearUpdate] = useState('');
  const search = useRef(null);
  const close = useRef(null);
  const panelHeading = useRef(null);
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
  const panel = activePanel === 'ward' && !selected ? '' : activePanel;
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
    const target = panel === 'ward' && restoreFocus ? panelHeading.current : close.current;
    target?.focus({ preventScroll: true });
    const closeBounds = close.current.getBoundingClientRect();
    if (closeBounds.bottom > window.innerHeight || closeBounds.top < 0) {
      sheet.scrollIntoView({ block: 'nearest' });
    }
  }, [panel, selectedWardId, restoreFocus]);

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
    if (panel === 'ward' && id === selectedWardId) {
      close.current?.focus();
    }
  }

  function dismissPanel() {
    pendingRestore.current = (panel === 'layers' ? layersOpener.current
      : panel === 'ranking' ? rankingOpener.current : wardOpener.current) ?? search.current;
    onChangePanel('');
  }

  function useBoundaries() {
    onChangeLayer('boundaries', true);
    layersOpener.current?.focus({ preventScroll: true });
  }

  function togglePin(id) {
    if (onPin) onPin(id);
    else setLocalPin((current) => current === id ? '' : id);
  }

  function showCity() {
    setYearUpdate('');
    onSelectWard('');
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

  const wardStatus = result.status === 'loading' ? (result.waking ? SERVER_WAKE_HINT : 'Loading Glasgow wards…')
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
          <button ref={layersOpener} type="button" aria-expanded={panel === 'layers'} onClick={() => panel === 'layers' ? dismissPanel() : onChangePanel('layers')}>Layers</button>
          <button ref={rankingOpener} type="button" aria-expanded={panel === 'ranking'} onClick={() => panel === 'ranking' ? dismissPanel() : onChangePanel('ranking')}>Ranking</button>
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
          overlayMonths={overlayMonths}
          overlayUntil={overlayUntil}
          dataSource={dataSource}
          nightMode={nightMode}
          patterned={showPatterns}
          showConcentration={dataSource === 'model' && !showForecastBands && layers.includes('concentration')}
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
              <h2 id="explorer-panel-title" ref={panelHeading} tabIndex={-1}>{panelTitle}</h2>
              <button ref={close} type="button" aria-describedby="explorer-panel-title" aria-label={'Close ' + (panel === 'ward' ? 'ward details' : panel)} onClick={dismissPanel}>Close</button>
            </div>
            {panel === 'ward' && (
              <>
                <WardLink key={'link-' + selected.ward_id} getLink={getWardLink} />
                <WardForecastDetails
                  key={selected.ward_id}
                  ward={selected}
                  dataSource={dataSource}
                  lead={lead}
                  periods={periods}
                  selectedPeriod={selectedPeriod}
                  pinned={pinned}
                  nightMode={nightMode}
                  onPin={togglePin}
                />
              </>
            )}
            {panel === 'ranking' && (
              <>
                <p className="explorer-note">{dataSource === 'model' ? 'Top five by baseline vulnerability index' : 'Top five by baseline sample score'}</p>
                {ranked.length === 0 && <p>Ward scores are unavailable.</p>}
                <ol className="explorer-ranking">
                  {ranked.map((ward) => {
                    const band = getWardRiskBand(ward.risk_score);
                    return (
                      <li key={ward.ward_id}>
                        <button
                          type="button"
                          aria-current={ward.ward_id === selectedWardId ? 'true' : undefined}
                          aria-label={ward.ward_name + ', ' + ward.risk_score + ' out of 100, score band ' + band.label}
                          aria-describedby={dataSource === 'model' ? `explorer-high-zones-${ward.ward_id}` : undefined}
                          onClick={() => chooseWard(ward.ward_id, rankingOpener.current)}
                        >
                          <strong>{ward.ward_name}</strong>
                          <span>
                            <span className="explorer-swatch" style={{ backgroundColor: wardFill(band, nightMode) }} aria-hidden="true" />
                            {ward.risk_score}/100 · {band.label}
                          </span>
                          {dataSource === 'model' && (
                            <small className="explorer-note" id={`explorer-high-zones-${ward.ward_id}`}>
                              {highDataZoneSummary(ward)}
                            </small>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
                {dataSource === 'model' && (
                  <p className="explorer-note">A High DataZone has an absolute score of 75/100 or more.</p>
                )}
                <details>
                  <summary>All wards in the current map view</summary>
                  <ul className="explorer-ranking" aria-label="Ward map values">
                    {wards.map((ward) => {
                      const { band, value } = wardMeasure(ward, showForecastBands, lead);
                      return (
                        <li key={ward.ward_id}>
                          <strong>{ward.ward_name}</strong>
                          <div>{value == null ? 'Unavailable' : showForecastBands
                            ? `${value} dwelling fires · ${band.label}` : `${value}/100 · score band ${band.label}`}</div>
                          {dataSource === 'model' && <small className="explorer-note">{highDataZoneSummary(ward)}</small>}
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
                  <label><input type="radio" name="ward-map-measure" checked={!forecastMap || !selectedPeriod || dataSource !== 'model'} onChange={() => onChangeLayer('forecast', false)} /> Baseline score</label>
                  <label><input type="radio" name="ward-map-measure" checked={forecastMap && !!selectedPeriod && dataSource === 'model'} disabled={dataSource !== 'model' || !selectedPeriod} onChange={() => onChangeLayer('forecast', true)} /> Annual forecast count</label>
                  {dataSource !== 'model' || !selectedPeriod ? <p className="explorer-note">Choose a model forecast year to colour wards by estimated incidents.</p> : null}
                </fieldset>
                <fieldset>
                  <legend>Map overlays</legend>
                  {MAP_BASEMAP_ENABLED && (
                    <label>
                      <input type="checkbox" checked={showBasemap} onChange={(event) => onChangeLayer('boundaries', !event.target.checked)} />
                      <span>Street map</span>
                    </label>
                  )}
                  <label>
                    <input type="checkbox" checked={showPatterns} onChange={(event) => onChangeLayer('patterns', event.target.checked)} />
                    <span>Ward patterns</span>
                  </label>
                  {dataSource === 'model' && (
                    <label>
                      <input type="checkbox" checked={layers.includes('concentration')} onChange={(event) => onChangeLayer('concentration', event.target.checked)} />
                      <span>High DataZone concentration<small>Shown with baseline colours</small></span>
                    </label>
                  )}
                  <label>
                    <input type="checkbox" checked={showPremises} onChange={(event) => onChangeLayer('premises', event.target.checked)} />
                    <span>Sample premises<small>Illustrative locations{showPremises && premisesStatus && ' · ' + premisesStatus}</small></span>
                  </label>
                  <label>
                    <input type="checkbox" checked={showEvents} disabled={!eventsAvailable} onChange={(event) => onChangeLayer('events', event.target.checked)} />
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
