import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../App.css';
import { MAP_BASEMAP_ENABLED } from '../../config';
import { storedNightMode } from '../../storedNightMode';
import { useApiResource } from '../../useApiResource';
// First, so that a piece can shape its own glass.
import './glass/glass.css';
import Announcer from './Announcer';
import CityLayout from './CityLayout';
import { SourcesContext, useSources } from './credits/useSources';
import { useFires } from './fires/useFires';
import { mapRoom } from './glass/mapRoom';
import { useFlood } from './flood/useFlood';
import { yearLabel } from './fires/firesLayer';
import { OPENING_CAMERA, PLACES, wardView } from './places';
import { useTraffic } from './traffic/useTraffic';
import { useAnnouncer } from './useAnnouncer';
import { formatCamera, parseCamera, readCityLocation, useCityLocation } from './useCityLocation';
import { COMPACT, PAGE_SCROLLS, useMedia } from './useMedia';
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
  const compact = useMedia(COMPACT);
  const pageScrolls = useMedia(PAGE_SCROLLS);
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
      room: () => mapRoom(...[container.current, ...['.city-drop', '.city-years'].map((name) => controls.current.querySelector(name))]
        .map((element) => element.getBoundingClientRect())),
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
  return (
    <SourcesContext.Provider value={sources}>
      <CityLayout
        nightMode={nightMode}
        onNightModeChange={changeNightMode}
        compact={compact}
        pageScrolls={pageScrolls}
        // The map: put `mapElement` in the page exactly once. It fills its nearest positioned parent.
        mapElement={<div ref={container} className="city-map" data-map-state={mapStatus} />}
        mapStatus={mapStatus}
        usable={usable}
        hasMap={hasMap}
        fallbackReason={mapStatus === 'unsupported' ? mapStatus : failure}
        dataFailed={dataFailed}
        dataFailedText={DATA_FAILED}
        onRetryData={wardsFile.retry}
        skipMap={skipMap}
        controlsRef={controls}
        panelsRef={panels}
        places={PLACES}
        onFly={flyTo}
        notices={notices}
        onRetryStreets={retryStreets}
        basemapEnabled={MAP_BASEMAP_ENABLED}
        pick={pick}
        detector={detector}
        onClosePick={closePick}
        fires={fires}
        onSelectWard={chooseWard}
        flood={flood}
        traffic={traffic}
        wardText={wardText}
        index={index}
        mapErrors={mapErrors}
        onShow={onShow}
        announcer={<Announcer message={message} />}
      />
    </SourcesContext.Provider>
  );
}
