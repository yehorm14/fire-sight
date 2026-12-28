import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../App.css';
import { MAP_BASEMAP_ENABLED } from '../../config';
import { storedNightMode } from '../../storedNightMode';
import { useApiResource } from '../../useApiResource';
import SiteHeader from '../SiteHeader';
import Announcer from './Announcer';
import BlockCard from './BlockCard';
import BlocksPanel from './BlocksPanel';
import MapFallback from './MapFallback';
import MapHelp from './MapHelp';
import PlaceMenu from './PlaceMenu';
import SourceCredits from './credits/SourceCredits';
import { SourcesContext, useSources } from './credits/useSources';
import FiresLegend from './fires/FiresLegend';
import FiresPanel from './fires/FiresPanel';
import WardTable from './fires/WardTable';
import { useFires } from './fires/useFires';
import FloodKey from './flood/FloodKey';
import FloodPanel from './flood/FloodPanel';
import { useFlood } from './flood/useFlood';
import { yearLabel } from './fires/firesLayer';
import { OPENING_CAMERA, PLACES, wardView } from './places';
import DetectorCard from './traffic/DetectorCard';
import TrafficPanel from './traffic/TrafficPanel';
import { useTraffic } from './traffic/useTraffic';
import { useAnnouncer } from './useAnnouncer';
import { formatCamera, parseCamera, readCityLocation, useCityLocation } from './useCityLocation';
import { STACKED, useMedia } from './useMedia';
import { hasWebGL2 } from './webgl';
// Last, so that its breakpoints override the feature styles imported above.
import './CityView.css';

const NOTICES = {
  openmaptiles: 'Streets and names could not load. Everything else works.',
  terrain: 'Terrain could not load, so some ground is drawn flat. Everything else works.',
  contours: 'The height lines could not load. Everything else works.',
  buildings: 'Some 3D buildings could not load. The counts and lists are not affected.',
};
const DATA_FAILED = 'The city data could not load.';
const EXTERNAL = { external: true };

/** What a pick on the map says aloud. The card and the ward select show the rest. */
function describePick(hit, state) {
  if (!hit) return 'Nothing selected.';
  if (hit.kind === 'block') return `Selected a block, ${hit.properties.height} m average height.`;
  if (hit.kind === 'detector') return `Selected a traffic detector, flow ${hit.properties.flow}.`;
  const ward = state?.wards.features.find(({ properties }) => properties.ward_id === hit.wardId);
  return ward ? `Selected ward ${ward.properties.ward_name}.` : '';
}

export default function CityView() {
  const [nightMode, setNightMode] = useState(storedNightMode);
  const [supported] = useState(hasWebGL2);
  const [mapStatus, setMapStatus] = useState(supported ? 'loading' : 'unsupported');
  const [failure, setFailure] = useState('failed');
  const [mapErrors, setMapErrors] = useState(() => new Set());
  const [pick, setPick] = useState(null);
  const [message, announce] = useAnnouncer();
  const compact = useMedia(STACKED);
  const container = useRef(null);
  const controls = useRef(null);
  const panels = useRef(null);
  const city = useRef(null);
  // False until there is a map to act on. Its buttons wait for it, so that nothing is announced that did not happen.
  const [hasMap, setHasMap] = useState(false);

  // Set below, once the wards are known.
  const onRestore = useRef(null);
  const { entry, update } = useCityLocation((restored, left) => onRestore.current?.(restored, left));
  const [opening] = useState(() => ({ camera: parseCamera(entry.at), wardId: entry.at ? null : entry.ward }));
  // What was asked for before the map was made, { camera, text }: shown and said once there is one.
  const waiting = useRef(null);
  // Set once the reader has moved the map elsewhere, when saying that it shows the link's ward would be wrong.
  const movedOn = useRef(false);
  const wardsFile = useApiResource('/data/city3d/wards.geojson', DATA_FAILED, EXTERNAL);
  const index = useApiResource('/data/city3d/buildings-index.json', DATA_FAILED, EXTERNAL);
  const wards = wardsFile.data?.years && wardsFile.data.features ? wardsFile.data : null;
  const dataFailed = wardsFile.status === 'error' || (wardsFile.status === 'ready' && !wards);

  const baseFires = useFires({ wards, entry, update });
  const findWard = (data, id) => data?.features.find(({ properties }) => properties.ward_id === id);

  function show(camera, text) {
    movedOn.current = true;
    if (!city.current) {
      waiting.current = { camera, text };
      return;
    }
    city.current.fly(camera);
    announce(text);
  }

  // Choosing a ward in the menu or the table, or going Back to one, shows it. A pick on the map does not move it.
  function showWard(id) {
    const ward = findWard(wards, id);
    if (ward) show(wardView(ward), `Showing ${ward.properties.ward_name} on the map.`);
  }

  // Play, Pause and Next year change the year without moving focus, so say what happened once.
  const fires = {
    ...baseFires,
    togglePlay: () => {
      const { years, index, counts, playing, reducedMotion } = baseFires;
      baseFires.togglePlay();
      if (!years.length) return;
      const at = (position) => `${yearLabel(years[position])}, ${counts[position]} dwelling fires, ${years[position].forecast ? 'forecast' : 'observed'}`;
      if (playing) announce(`Paused at ${at(index)}.`);
      else if (reducedMotion) announce(`${at((index + 1) % years.length)}.`);
      else announce('Playing the years.');
    },
  };
  const wardText = useApiResource(wards ? `/data/city3d/wards/${fires.wardId}.json` : null, DATA_FAILED, EXTERNAL);
  const flood = useFlood({ entry, update, wardText });
  const traffic = useTraffic({ entry, update });
  const sources = useSources();

  // The card shows the detector's current reading, not the one it was picked with. The pick ends with the
  // reading: when traffic goes off, by the toggle or Back, or when the feed no longer holds the detector.
  const detector = pick?.kind === 'detector'
    ? traffic.data?.features.find(({ properties }) => properties.id === pick.properties.id)
    : null;
  if (pick?.kind === 'detector' && !detector) setPick(null);

  const { year, wardId, pickWard } = fires;
  const mapState = useMemo(
    () => (wards && year ? { nightMode, wards, year, wardId, flood: flood.mapState, traffic: traffic.mapState } : null),
    [nightMode, wards, year, wardId, flood.mapState, traffic.mapState],
  );
  const latestState = useRef(mapState);
  const latestPickWard = useRef(pickWard);
  const latestAnnounce = useRef(announce);
  const hasData = mapState !== null;

  useEffect(() => {
    document.title = 'Glasgow in 3D · Fire Sight';
  }, []);

  // A pick's card is at the top of the side column, which may have been scrolled away from it.
  useEffect(() => {
    if (pick) panels.current.scrollTop = 0;
  }, [pick]);

  useEffect(() => {
    latestState.current = mapState;
    latestPickWard.current = pickWard;
    latestAnnounce.current = announce;
    onRestore.current = (restored, left) => {
      if (restored.ward) {
        if (restored.ward !== left.ward) showWard(restored.ward);
      } else if (restored.at) show(parseCamera(restored.at), 'Showing that view again.');
      else show(OPENING_CAMERA, 'Showing the opening view.');
    };
  });
  useEffect(() => {
    if (mapState) city.current?.update(mapState);
  }, [mapState]);

  const onCamera = useCallback((at) => {
    // The opening view needs no camera in the link, and Back to it then shows it again.
    const { ward, at: known } = readCityLocation();
    if (ward || known || at !== formatCamera(OPENING_CAMERA)) update({ at });
  }, [update]);

  useEffect(() => {
    if (!supported || !hasData) return undefined;
    const controller = new AbortController();
    let created;
    const remove = () => {
      if (!created) return;
      if (city.current === created) {
        city.current = null;
        setHasMap(false);
      }
      created.remove();
      created = null;
    };
    const fail = (reason) => {
      setFailure(reason);
      setMapStatus('failed');
    };
    const initial = latestState.current;
    const linked = findWard(initial.wards, opening.wardId);
    import('./cityMap').then(({ createCityMap }) => createCityMap({
      container: container.current,
      state: initial,
      camera: linked ? wardView(linked) : opening.camera ?? OPENING_CAMERA,
      signal: controller.signal,
      onCamera,
      onReady: () => {
        setMapStatus('ready');
        // Once, for a link that opens on its ward.
        if (linked && !movedOn.current) latestAnnounce.current(`Showing ${linked.properties.ward_name} on the map.`);
      },
      onSourceError: (id) => setMapErrors((known) => (known.has(id) ? known : new Set(known).add(id))),
      onContextLost: () => {
        remove();
        fail('lost');
      },
      onPick: (hit) => {
        setPick(hit && hit.kind !== 'ward' ? hit : null);
        if (hit?.wardId) latestPickWard.current(hit.wardId);
        latestAnnounce.current(describePick(hit, latestState.current));
      },
    })).then((result) => {
      created = result;
      if (controller.signal.aborted) {
        remove();
        return;
      }
      city.current = created;
      setHasMap(true);
      if (waiting.current) {
        created.fly(waiting.current.camera);
        latestAnnounce.current(waiting.current.text);
        waiting.current = null;
      }
      // Browser checks set window.cityCheck to inspect the built map.
      if (import.meta.env.DEV || window.cityCheck) window.cityMap = created.map;
      if (latestState.current !== initial) created.update(latestState.current);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      console.warn(error);
      fail('failed');
    });
    return () => {
      controller.abort();
      remove();
    };
  }, [supported, hasData, opening, onCamera]);

  function changeNightMode(enabled) {
    setNightMode(enabled);
    try {
      window.localStorage.setItem('fireSightNightMode', String(enabled));
    } catch {
      // Storage can be unavailable in restricted browser contexts.
    }
  }

  function closePick() {
    setPick(null);
    city.current?.setPicked(null);
    // The card has gone, and with it the focus: the map is where the pick was made.
    container.current?.querySelector('canvas')?.focus();
  }

  function showBlock({ uid, lon, lat, height }) {
    setPick(null);
    movedOn.current = true;
    city.current?.setPicked(uid);
    city.current?.fly({ center: [lon, lat], zoom: 17, pitch: 55 });
    container.current.scrollIntoView?.({ block: 'nearest' });
    announce(`Showing the block ${uid}${height ? `, ${height} m average height` : ''}, on the map.`);
  }

  function chooseWard(id) {
    fires.selectWard(id);
    showWard(id);
  }

  function flyTo({ name, camera }) {
    movedOn.current = true;
    city.current?.fly(camera);
    announce(name === 'Whole city' ? 'Showing the whole city.' : `Moved the map to ${name}.`);
  }

  async function retryStreets() {
    const map = city.current;
    if (!map) return;
    setMapErrors((known) => new Set([...known].filter((id) => id !== 'openmaptiles')));
    // The notice and its button go, and with them the focus: the map is what was asked about.
    container.current.querySelector('canvas')?.focus();
    announce('Loading the streets and names again.');
    if (await map.retryStreets()) announce('Streets and names loaded.');
  }

  function skipMap(event) {
    event.preventDefault();
    controls.current?.focus();
    controls.current?.scrollIntoView?.({ block: 'start' });
  }

  const usable = mapStatus === 'loading' || mapStatus === 'ready';
  const onShow = usable && hasMap ? showBlock : null;
  const notices = Object.entries(NOTICES).filter(([id]) => mapErrors.has(id));
  // Notices and the picked block's card head the side column on a wide screen and sit under the map on a
  // small one. Over the map, a short one squeezed them until they could not be read.
  const messages = (
    <>
      {!MAP_BASEMAP_ENABLED && <p className="city-card" role="status">Streets and names are switched off for this deployment.</p>}
      {notices.map(([id, text]) => (
        <p key={id} className="city-card" role="status">
          {text}
          {id === 'openmaptiles' && hasMap && (
            <button type="button" className="city-button city-notice-retry" onClick={retryStreets}>Retry streets</button>
          )}
        </p>
      ))}
    </>
  );
  const cards = (
    <>
      {pick?.kind === 'block' && <BlockCard block={pick.properties} onClose={closePick} />}
      {detector && <DetectorCard detector={detector.properties} onClose={closePick} />}
    </>
  );

  return (
    <SourcesContext.Provider value={sources}>
      <div className={`app-container city-view${nightMode ? ' night-mode' : ''}`}>
        <SiteHeader overviewHref="/" title="Glasgow in 3D" nightMode={nightMode} onNightModeChange={changeNightMode}>
          <a className="city-header-link" href={`/?view=map&ward=${wardId}`}>Ward map</a>
        </SiteHeader>
        <main className="city-main">
          {dataFailed ? (
            <div className="city-failure" role="alert">
              <p>{DATA_FAILED}</p>
              <button type="button" className="city-button" onClick={wardsFile.retry}>Retry</button>
              <a className="city-header-link" href={`/?view=map&ward=${wardId}`}>Open the ward map</a>
            </div>
          ) : (
            <>
              <div className="city-stage city-map-area">
                {usable && <a className="city-skip" href="#city-controls" onClick={skipMap}>Skip the map</a>}
                <div ref={container} className="city-map" data-map-state={mapStatus} />
                {!usable && <MapFallback reason={mapStatus === 'unsupported' ? mapStatus : failure} wardId={wardId} />}
                {usable && !hasMap && <p className="city-map-loading">Loading the 3D map…</p>}
                {usable && (
                  <>
                    <div className="city-overlay">
                      <PlaceMenu places={PLACES} disabled={!hasMap} onFly={flyTo} />
                    </div>
                    {!compact && <FiresLegend year={year} nightMode={nightMode} />}
                    {/* The full credits are at the end of the side column, so the street map's own stay on the map. */}
                    <p className="city-map-credit">
                      © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>
                      {!compact && <>, © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a></>}
                    </p>
                  </>
                )}
              </div>
              {/* Under a small map, which it would cover a sixth of. */}
              {usable && compact && <FiresLegend year={year} nightMode={nightMode} below />}
              {usable && compact && <div className="city-notes">{cards}</div>}
              {/* Under the map, not on it: a short map has no room for it beside the legend and a card. */}
              {usable && flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
              {/* After the key: a notice must not push the key off a small phone's first screen. */}
              {usable && compact && <div className="city-notes">{messages}</div>}
              <aside ref={panels} className="city-panels" aria-label="Dashboard">
                {usable && !compact && <div className="city-notes">{messages}{cards}</div>}
                <div id="city-controls" ref={controls} tabIndex={-1} className="city-controls">
                  <FiresPanel fires={fires} nightMode={nightMode} onSelectWard={chooseWard} />
                </div>
                <FloodPanel flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />
                <TrafficPanel traffic={traffic} />
                <section className="city-panel city-extras" aria-labelledby="city-extras-title">
                  <h2 id="city-extras-title" className="city-visually-hidden">Lists, help and sources</h2>
                  {fires.ward && fires.year && (
                    <WardTable wards={fires.wards} year={fires.year} wardId={fires.wardId} onSelect={chooseWard} />
                  )}
                  <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
                  {usable && <MapHelp stacked={compact} />}
                  <SourceCredits />
                </section>
              </aside>
            </>
          )}
          {dataFailed && <SourceCredits />}
        </main>
        <Announcer message={message} />
      </div>
    </SourcesContext.Provider>
  );
}
