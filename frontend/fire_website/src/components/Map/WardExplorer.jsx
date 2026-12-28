import { SERVER_WAKE_HINT } from '../../useApiResource';
import { useLayoutEffect, useRef, useState } from 'react';
import { EVENTS_API_URL, EVENTS_DEMO_MODE, MAP_BASEMAP_ENABLED } from '../../config';
import { getWardRiskBand, highDataZoneSummary } from '../../riskBands';
import { topBaselineWards } from '../../wardRanking';
import { projectionSummary, shortPeriodLabel } from '../../wardProjection';
import '../Dashboard/WardPanels.css';
import { MIN_ATTENDANCE } from './eventFeed';
import ForecastTimeline from './ForecastTimeline';
import MapOptionsCard from './MapOptionsCard';
import RiskMap from './RiskMap';
import WardForecastDetails from './WardForecastDetails';
import WardLink from './WardLink';
import { wardFill, wardMeasure } from './wardAppearance';
import './WardExplorer.css';

function LayerOption({ swatch, checked, onChange, disabled, title, description }) {
  return (
    <label className="explorer-layer-option">
      <span className="explorer-layer-preview" data-swatch={swatch} aria-hidden="true" />
      <span>
        <small aria-hidden="true">Overlay</small>
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} disabled={disabled} />
    </label>
  );
}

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
          {results.length ? results.length + (results.length === 1 ? ' ward found.' : ' wards found.') : 'No matching wards.'}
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
  header, sourceControls, modelNotice,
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
  const [sheetSize, setSheetSize] = useState(null);
  const [yearUpdate, setYearUpdate] = useState('');
  const search = useRef(null);
  const close = useRef(null);
  const panelHeading = useRef(null);
  const cardOpener = useRef(null);
  const optionsButton = useRef(null);
  const previousPanel = useRef('');
  const pendingRestore = useRef(false);
  const pendingWard = useRef(null);
  const retrying = useRef(false);
  const retryButton = useRef(null);
  const wards = (result.data?.features ?? [])
    .map(({ properties }) => properties)
    .filter((ward) => ward?.ward_id && ward.ward_name)
    .sort((a, b) => a.ward_name.localeCompare(b.ward_name));
  const selected = wards.find((ward) => ward.ward_id === selectedWardId);
  const pinned = wards.find((ward) => ward.ward_id === (pinnedWardId ?? localPin));
  const selectedPeriod = periods.find((period) => period.lead === lead);
  const panel = activePanel;
  const snap = sheetSize ?? (panel === 'ward' && selected ? 'peek' : 'half');
  const eventAvailability = EVENTS_DEMO_MODE ? 'Illustrative sample events'
    : EVENTS_API_URL ? 'Configured event feed' : 'Unavailable in this deployment';
  const eventsAvailable = EVENTS_DEMO_MODE || Boolean(EVENTS_API_URL);

  useLayoutEffect(() => {
    const previous = previousPanel.current;
    previousPanel.current = panel;
    if (!panel) {
      const opener = pendingRestore.current;
      if (opener) {
        const target = opener.isConnected ? opener : search.current;
        target?.focus({ preventScroll: true });
        pendingRestore.current = false;
      }
      return;
    }
    if (panel === 'ward' && selectedWardId && pendingWard.current === selectedWardId) {
      pendingWard.current = null;
      panelHeading.current?.focus({ preventScroll: true });
    } else if (restoreFocus || (!previous && panel === 'ward')) panelHeading.current?.focus({ preventScroll: true });
    else if (!previous) close.current?.focus({ preventScroll: true });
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
    setSheetSize(null);
    if (opener) cardOpener.current = opener;
    if (panel === 'ward' && id === selectedWardId) {
      panelHeading.current?.focus({ preventScroll: true });
    } else {
      pendingWard.current = id;
    }
    onSelectWard(id);
  }

  function dismissPanel() {
    pendingWard.current = null;
    pendingRestore.current = cardOpener.current ?? search.current;
    cardOpener.current = null;
    setSheetSize(null);
    onChangePanel('');
  }

  function openOptions(event, tab = selected ? 'ward' : 'layers') {
    if (!panel) cardOpener.current = event.currentTarget;
    setSheetSize('half');
    onChangePanel(tab);
  }

  function useBoundaries() {
    onChangeLayer('boundaries', true);
    optionsButton.current?.focus({ preventScroll: true });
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

  function changeYear(nextLead) {
    onSelectLead(nextLead);
    if (!selected || !nextLead) {
      setYearUpdate('');
      return;
    }
    const projection = projectionSummary(selected.prediction, nextLead);
    const estimate = projection
      ? projection.step.forecast + ' ' + projection.units
      : 'estimate unavailable';
    setYearUpdate(selected.ward_name + ', ' + estimate + '.');
  }

  const wardStatus = result.status === 'loading' ? (result.waking ? SERVER_WAKE_HINT : 'Loading Glasgow wards…')
    : result.status === 'ready' ? (wards.length ? wards.length + ' Glasgow wards available.' : 'No wards are available.')
      : '';
  const showForecastBands = forecastMap && Boolean(selectedPeriod) && dataSource === 'model';
  const ranked = panel === 'ranking' ? topBaselineWards(wards) : [];
  const panelTitle = panel === 'ward' ? selected?.ward_name ?? 'Ward details' : panel === 'layers' ? 'Map options' : 'Ward ranking';
  const currentMeasure = selected ? wardMeasure(selected, showForecastBands, lead) : null;
  const estimate = selectedPeriod && projectionSummary(selected?.prediction, lead);
  const baselineDetail = currentMeasure?.value == null ? 'Baseline unavailable'
    : `${currentMeasure.value}/100 · band ${currentMeasure.band.label}`;
  const estimateDetail = selectedPeriod && `${shortPeriodLabel(selectedPeriod)} · ${
    estimate ? `${estimate.step.forecast} ${estimate.units}` : 'Estimate unavailable'}`;
  const summary = selected && [
    showForecastBands ? (currentMeasure.value != null && `Band ${currentMeasure.band.label}`) : baselineDetail,
    estimateDetail,
  ].filter(Boolean).join(' · ');
  const overlayCount = Number(showPremises) + Number(showEvents);

  const options = panel && (
    <MapOptionsCard panel={panel} onTab={onChangePanel} onClose={dismissPanel} closeRef={close}
      headingRef={panelHeading} title={panelTitle} summary={panel === 'ward' ? summary : ''}
      snap={snap} onSnap={setSheetSize}
      timeline={<ForecastTimeline dataSource={dataSource} periods={periods}
        activeLead={showForecastBands || dataSource === 'mock' ? lead : 0} onSelectLead={changeYear} />}>
      {panel === 'ward' && selected && (
        <>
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
          <WardLink key={'link-' + selected.ward_id} getLink={getWardLink} />
        </>
      )}
      {panel === 'ward' && !selected && <p>Find a ward to see its forecast and evidence.</p>}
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
                    onClick={() => chooseWard(ward.ward_id)}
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
            <legend>Map overlays</legend>
            {MAP_BASEMAP_ENABLED && (
              <LayerOption swatch="street" checked={showBasemap} onChange={(enabled) => onChangeLayer('boundaries', !enabled)}
                title="Street map" description="Muted street names and landmarks" />
            )}
            <LayerOption swatch="pattern" checked={showPatterns} onChange={(enabled) => onChangeLayer('patterns', enabled)}
              title="Ward patterns" description="Distinguish risk bands by texture" />
            {dataSource === 'model' && (
              <LayerOption swatch="concentration" checked={layers.includes('concentration')}
                onChange={(enabled) => onChangeLayer('concentration', enabled)}
                title="High DataZone concentration" description="Shown with baseline colours" />
            )}
            <LayerOption swatch="premises" checked={showPremises} onChange={(enabled) => onChangeLayer('premises', enabled)}
              title="Sample premises" description={['Illustrative locations', showPremises && premisesStatus].filter(Boolean).join(' · ')} />
            <LayerOption swatch="events" checked={showEvents} onChange={(enabled) => onChangeLayer('events', enabled)}
              disabled={!eventsAvailable} title={EVENTS_API_URL && !EVENTS_DEMO_MODE ? 'Events' : 'Sample events'}
              description={[
                eventAvailability,
                eventsAvailable && `Only events over ${MIN_ATTENDANCE.toLocaleString('en-GB')} expected people`,
                showEvents && eventsStatus,
              ].filter(Boolean).join(' · ')} />
          </fieldset>
        </div>
      )}
    </MapOptionsCard>
  );

  const recovery = (
    <div className="explorer-recovery">
      {modelNotice}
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
    </div>
  );

  return (
    <section
      className="ward-map-explorer"
      data-snap={panel ? snap : 'closed'}
      aria-label="Glasgow ward explorer"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && panel && !event.defaultPrevented && !event.target.closest('.leaflet-popup')) {
          event.preventDefault();
          dismissPanel();
        }
      }}
    >
      <a className="ward-skip-link" href="#find-ward" onClick={(event) => {
        event.preventDefault();
        search.current?.focus();
      }}>Skip to ward search</a>
      <div className="explorer-top">
        {header}
        <WardSearch wards={wards} onChoose={chooseWard} inputRef={search} selectedWardId={selectedWardId} />
        <button className="map-options-opener" ref={optionsButton} type="button" aria-expanded={Boolean(panel)}
          aria-controls={panel ? 'map-options' : undefined}
          aria-label={overlayCount ? `Map options · ${overlayCount} on` : 'Map options'}
          onClick={(event) => panel ? dismissPanel() : openOptions(event)}>
          <span className="map-options-prefix">Map </span>options{overlayCount > 0 && <span> · {overlayCount} on</span>}
        </button>
      </div>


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
        onShowCity={showCity}
        onOpenLayers={(event) => openOptions(event, 'layers')}
        sourceControls={sourceControls}
        options={options}
        recovery={recovery}
      />

    </section>
  );
}
