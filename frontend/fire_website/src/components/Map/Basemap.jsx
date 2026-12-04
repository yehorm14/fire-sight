import { useRef, useState } from 'react';
import { DomEvent } from 'leaflet';
import { TileLayer } from 'react-leaflet';
import { MAP_TILE_ATTRIBUTION, MAP_TILE_CONFIG_INCOMPLETE, MAP_TILE_URL } from '../../config';
import './Basemap.css';

const standardOsmZoom = { maxZoom: 19, maxNativeZoom: 19 };

function keepMapInteractionOnControls(element) {
  if (element) DomEvent.disableClickPropagation(element);
}

export default function Basemap() {
  const [status, setStatus] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const failedTiles = useRef(new Set());

  function retry() {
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
      {MAP_TILE_URL && (
        <TileLayer
          key={attempt}
          url={MAP_TILE_URL}
          eventHandlers={tileEvents}
          {...(MAP_TILE_ATTRIBUTION ? {} : standardOsmZoom)}
        />
      )}
      {(MAP_TILE_CONFIG_INCOMPLETE || status) && (
        <div className="basemap-status" ref={keepMapInteractionOnControls}>
          <span role="status">
            {MAP_TILE_CONFIG_INCOMPLETE && 'Street map needs a tile URL and attribution.'}
            {status === 'failed' && 'Street map tiles could not fully load.'}
            {status === 'retrying' && 'Retrying street map…'}
          </span>
          {status === 'failed' && <button type="button" onClick={retry}>Retry street map</button>}
        </div>
      )}
    </>
  );
}

export function MapCredits({ showBoundaryCredits, showSampleEvents }) {
  if (!MAP_TILE_URL && !showBoundaryCredits && !showSampleEvents) return null;

  return (
    <div className="map-credits" aria-label="Map credits">
      {MAP_TILE_URL && !MAP_TILE_ATTRIBUTION && (
        <span><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></span>
      )}
      {MAP_TILE_URL && MAP_TILE_ATTRIBUTION && (
        <span dangerouslySetInnerHTML={{ __html: MAP_TILE_ATTRIBUTION }} />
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
