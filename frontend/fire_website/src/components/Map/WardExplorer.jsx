import { useLayoutEffect, useRef, useState } from 'react';
import { SERVER_WAKE_HINT } from '../../useApiResource';
import { shortPeriodLabel } from '../../wardProjection';
import MenuSheet from '../glass/MenuSheet';
import NightToggle from '../glass/NightToggle';
import PeriodStrip from '../glass/PeriodStrip';
import { useLiquidGlass } from '../glass/liquidGlass';
import { COMPACT, useMedia } from '../glass/useMedia';
import '../Dashboard/WardPanels.css';
import { BoundaryCredits, StreetCredits } from './Basemap';
import MapLayers from './MapLayers';
import MapLegend from './MapLegend';
import MapTabs from './MapTabs';
import RiskMap from './RiskMap';
import WardCard from './WardCard';
import WardForecastDetails from './WardForecastDetails';
import WardLink from './WardLink';
import WardRanking from './WardRanking';
import { wardMeasure } from './wardAppearance';
import './WardExplorer.css';

const MENU = 'ward-menu';
const SAMPLE_NOTE = 'sample-note';

/** The colours a person points at or presses in the key. A new measure or data source starts afresh. */
function useBandHighlight(scope) {
  const [highlight, setHighlight] = useState({ scope, pressed: null, preview: null });
  if (highlight.scope !== scope) setHighlight({ scope, pressed: null, preview: null });
  return {
    pressed: highlight.pressed,
    active: highlight.pressed ?? highlight.preview,
    preview: (band) => setHighlight((now) => (now.pressed || now.preview === band ? now : { ...now, preview: band })),
    toggle: (band) => setHighlight((now) => ({ ...now, pressed: now.pressed === band ? null : band, preview: null })),
  };
}

/**
 * The flat ward map, in the layout of the 3D view: the map fills the window, a glass drop holds the ward, its number
 * and the key, a strip holds the years, and one button opens the rest. `activePanel` is the open tab, '' when closed.
 */
export default function WardExplorer({
  result, dataSource, lead, periods, onSelectLead, overlayMonths, overlayUntil, nightMode, onNightModeChange,
  brand, sourceControls, modelNotice,
  selectedWardId, onSelectWard, pinnedWardId, onPin,
  activePanel: panel, onChangePanel, layers = [], onChangeLayer, getWardLink,
}) {
  const [premisesStatus, setPremisesStatus] = useState('');
  const [eventsStatus, setEventsStatus] = useState('');
  const [frameRevision, setFrameRevision] = useState(0);
  // Notices from inside the map show in the drop, over the figures.
  const [notices, setNotices] = useState(null);
  const compact = useMedia(COMPACT);
  const drop = useRef(null);
  const menuButton = useRef(null);
  const retrying = useRef(false);
  const retryButton = useRef(null);
  useLiquidGlass(drop, { id: 'ward-drop-glass', rim: 26, strength: 13, blur: 7, edge: 1.6 });

  const wards = (result.data?.features ?? [])
    .map(({ properties }) => properties)
    .filter((ward) => ward?.ward_id && ward.ward_name)
    .sort((a, b) => a.ward_name.localeCompare(b.ward_name));
  const selected = wards.find((ward) => ward.ward_id === selectedWardId);
  const pinned = wards.find((ward) => ward.ward_id === pinnedWardId);
  const selectedPeriod = periods.find((period) => period.lead === lead);
  const model = dataSource === 'model';
  const forecastPeriod = model && layers.includes('forecast') ? selectedPeriod : null;
  const forecast = Boolean(forecastPeriod);
  const showConcentration = model && !forecast && layers.includes('concentration');
  const showBasemap = !layers.includes('boundaries');
  const patterned = layers.includes('patterns');
  const highlight = useBandHighlight(`${dataSource}:${forecast}`);
  const open = Boolean(panel);
  // On a small screen the menu covers the map.
  const covering = open && compact;

  useLayoutEffect(() => {
    if (!retrying.current || result.status === 'loading') return;
    retrying.current = false;
    if (document.activeElement === document.body) (retryButton.current ?? menuButton.current)?.focus();
  }, [result.status]);

  function closeMenu() {
    onChangePanel('');
    menuButton.current?.focus({ preventScroll: true });
  }

  // From the ranking: beside the map its details open, over the map the menu makes way.
  function chooseRanked(id) {
    onSelectWard(id, compact ? '' : 'ward');
    menuButton.current?.focus({ preventScroll: true });
  }

  function showCity() {
    onSelectWard('');
    setFrameRevision((revision) => revision + 1);
  }

  const measure = selected && wardMeasure(selected, forecast, lead);
  const announcement = selected && `${selected.ward_name}, ${measure.value == null ? 'unavailable'
    : forecast ? `${measure.value} dwelling fires forecast for ${shortPeriodLabel(forecastPeriod)}`
      : `${measure.value} out of 100`}.`;
  const wardStatus = result.status === 'loading' ? (result.waking ? SERVER_WAKE_HINT : 'Loading Glasgow wards…')
    : result.status === 'ready' && !wards.length ? 'No wards are available.' : '';

  return (
    <main
      className={`city-main ward-map-explorer${open ? ' city-menu-open' : ''}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open || event.defaultPrevented || event.target.closest('.leaflet-popup')) return;
        event.preventDefault();
        closeMenu();
      }}
    >
      <div className="city-stage" inert={covering}>
        <a className="city-skip" href="#city-ward" onClick={(event) => {
          event.preventDefault();
          document.getElementById('city-ward')?.focus();
        }}>Skip the map</a>
        <RiskMap
          lead={lead}
          forecastPeriod={forecastPeriod}
          overlayMonths={overlayMonths}
          overlayUntil={overlayUntil}
          dataSource={dataSource}
          nightMode={nightMode}
          patterned={patterned}
          showConcentration={showConcentration}
          showBasemap={showBasemap}
          onUseBoundaries={() => {
            onChangeLayer('boundaries', true);
            menuButton.current?.focus({ preventScroll: true });
          }}
          showPremises={layers.includes('premises')}
          showEvents={layers.includes('events')}
          geoData={result.data}
          activeBand={highlight.active}
          selectedWardId={selectedWardId}
          onSelectWard={onSelectWard}
          frameRevision={frameRevision}
          onPremisesStatus={setPremisesStatus}
          onEventsStatus={setEventsStatus}
          onShowCity={showCity}
          noticeTarget={notices}
        />
        {showBasemap && <StreetCredits nightMode={nightMode} />}
      </div>
      {brand(covering)}
      <section className={`city-pieces${compact ? ' city-pieces-low' : ''}`} inert={covering} aria-label="Ward figures">
        <div ref={drop} className="city-glass city-drop">
          <div ref={setNotices} className="city-notes">
            {dataSource === 'mock' && <p id={SAMPLE_NOTE} role="note">Sample data for demonstration. The map shows sample baseline scores.</p>}
            {modelNotice}
            {result.status === 'error' && (
              <div className="city-notice">
                <span role="alert">{result.error}</span>
                <button ref={retryButton} type="button" className="city-button" onClick={() => {
                  retrying.current = true;
                  result.retry();
                }}>Retry wards</button>
              </div>
            )}
            {wardStatus && <p role="status">{wardStatus}</p>}
          </div>
          {wards.length > 0 && (
            <WardCard
              wards={wards} ward={selected} forecastPeriod={forecastPeriod} selectedPeriod={selectedPeriod} dataSource={dataSource}
              lead={lead} nightMode={nightMode} onSelectWard={onSelectWard}
            />
          )}
          <p className="city-visually-hidden" role="status">{announcement}</p>
        </div>
        <PeriodStrip
          dataSource={dataSource} periods={periods} activeLead={forecast || !model ? lead : 0} onSelectLead={onSelectLead}
          describedBy={dataSource === 'mock' ? SAMPLE_NOTE : undefined}
        />
      </section>
      <MenuSheet
        id={MENU} open={open} toggleRef={menuButton} onClose={closeMenu} onOpen={() => onChangePanel(selected ? 'ward' : 'layers')}
      >
        {open && (
          <MapTabs panel={panel} onTab={onChangePanel}>
            {panel === 'ward' && !selected && <p>Choose a ward on the map to see its forecast and evidence.</p>}
            {panel === 'ward' && selected && (
              <>
                <h3>{selected.ward_name}</h3>
                <WardForecastDetails
                  key={selected.ward_id} ward={selected} dataSource={dataSource} lead={lead} periods={periods}
                  selectedPeriod={selectedPeriod} pinned={pinned} nightMode={nightMode} onPin={onPin}
                />
                <WardLink key={'link-' + selected.ward_id} getLink={getWardLink} />
              </>
            )}
            {panel === 'ranking' && (
              <WardRanking
                wards={wards} selectedWardId={selectedWardId} dataSource={dataSource} forecast={forecast} lead={lead}
                nightMode={nightMode} onSelectWard={chooseRanked}
              />
            )}
            {panel === 'layers' && (
              <>
                <MapLayers
                  layers={layers} onChange={onChangeLayer} model={model} premisesStatus={premisesStatus} eventsStatus={eventsStatus}
                />
                <MapLegend
                  selectedWardId={selectedWardId} features={result.data?.features} forecastPeriod={forecastPeriod} lead={lead}
                  patterned={patterned} showConcentration={showConcentration} nightMode={nightMode}
                  activeBand={highlight.active} pressedBand={highlight.pressed} onPreviewBand={highlight.preview} onToggleBand={highlight.toggle}
                />
              </>
            )}
          </MapTabs>
        )}
        <div className="city-group">
          <NightToggle nightMode={nightMode} onChange={onNightModeChange} />
          {sourceControls}
          <a className="city-menu-link" href={`/?view=3d${selectedWardId && `&ward=${selectedWardId}`}`}>Glasgow in 3D</a>
        </div>
        <BoundaryCredits />
      </MenuSheet>
    </main>
  );
}
