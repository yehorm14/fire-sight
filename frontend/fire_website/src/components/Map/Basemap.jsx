import { Fragment, useRef, useState } from 'react';
import { DomEvent } from 'leaflet';
import { TileLayer } from 'react-leaflet';
import {
  MAP_BASEMAP_ENABLED, MAP_TILE_ATTRIBUTION, MAP_TILE_CONFIG_INCOMPLETE, MAP_TILE_SUBDOMAINS, MAP_TILE_URL,
} from '../../config';
import { parseAttribution } from './attribution';
import VectorBasemap from './VectorBasemap';
import MapNotice from './MapNotice';
import { keepFocus } from '../City3D/keepFocus';
import './Basemap.css';

function keepMapInteractionOnControls(element) {
  if (element) DomEvent.disableClickPropagation(element);
}

export default function Basemap({ nightMode = false, onUseBoundaries, noticeTarget }) {
  const usesVectorStyle = MAP_BASEMAP_ENABLED && (nightMode || !MAP_TILE_URL);
  const [status, setStatus] = useState(usesVectorStyle ? 'loading' : null);
  const [attempt, setAttempt] = useState(0);
  const failedTiles = useRef(new Set());

  function retry(event) {
    keepFocus(event.currentTarget, '.ward-map-explorer', '.map-options-opener');
    failedTiles.current.clear();
    setStatus('retrying');
    setAttempt((previous) => previous + 1);
  }

  const tileEvents = {
    tileerror: ({ tile }) => {
      failedTiles.current.add(tile);
      setStatus('failed');
    },
    tileunload: ({ tile }) => {
      if (failedTiles.current.delete(tile) && failedTiles.current.size === 0) {
        setStatus(null);
      }
    },
    load: () => {
      if (failedTiles.current.size === 0) setStatus(null);
    },
  };

  return (
    <>
      {usesVectorStyle && <VectorBasemap key={attempt} onStatus={setStatus} nightMode={nightMode} />}
      {MAP_TILE_URL && !usesVectorStyle && (
        <TileLayer
          key={attempt}
          url={MAP_TILE_URL}
          {...(MAP_TILE_SUBDOMAINS ? { subdomains: MAP_TILE_SUBDOMAINS } : {})}
          eventHandlers={tileEvents}
        />
      )}
      {(MAP_TILE_CONFIG_INCOMPLETE || status) && (
        <MapNotice target={noticeTarget}>
          <div className="basemap-status" ref={keepMapInteractionOnControls}>
            <span role="status">
              {MAP_TILE_CONFIG_INCOMPLETE && 'Street map needs a tile URL and attribution.'}
              {status === 'failed' && 'Street map tiles could not fully load.'}
              {status === 'loading' && 'Loading street map…'}
              {status === 'retrying' && 'Retrying street map…'}
            </span>
            {status === 'failed' && (
              <>
                <button type="button" onClick={retry}>Retry street map</button>
                {onUseBoundaries && <button type="button" onClick={onUseBoundaries}>Use ward boundaries only</button>}
              </>
            )}
          </div>
        </MapNotice>
      )}
    </>
  );
}

export function MapCredits({ showBoundaryCredits, showSampleEvents, nightMode = false, showBasemap = true, containerRef }) {
  const streetMap = showBasemap && MAP_BASEMAP_ENABLED;
  if (!streetMap && !showBoundaryCredits && !showSampleEvents) return null;

  return (
    <div ref={containerRef} className="map-credits" aria-label="Map credits">
      {streetMap && (nightMode || !MAP_TILE_URL) && (
        <span><a href="https://openfreemap.org/">OpenFreeMap</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>{nightMode && <> · <a href="https://carto.com/">© CARTO</a></>}</span>
      )}
      {streetMap && MAP_TILE_URL && !nightMode && !MAP_TILE_ATTRIBUTION && (
        <span><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></span>
      )}
      {streetMap && MAP_TILE_URL && !nightMode && MAP_TILE_ATTRIBUTION && (
        <span>
          {parseAttribution(MAP_TILE_ATTRIBUTION).map(({ text, href }, index) => (
            href ? <a key={index} href={href} rel="noopener noreferrer">{text}</a> : <Fragment key={index}>{text}</Fragment>
          ))}
        </span>
      )}
      {showSampleEvents && <span>Event markers show illustrative sample data.</span>}
      {showBoundaryCredits && (
        <span>
          Ward boundaries: <a href="https://www.ons.gov.uk/methodology/geography/licences">Office for National Statistics</a>.
          {' '}Contains OS data © Crown copyright and database right 2024.
        </span>
      )}
    </div>
  );
}
