import { useEffect } from 'react';
import { latLngBounds } from 'leaflet';
import { useMap } from 'react-leaflet';

function tileBounds(map, { canonical: { x, y, z }, wrap }) {
  const west = (x + wrap * 2 ** z) * 256;
  const north = y * 256;
  return latLngBounds(
    map.unproject([west, north], z),
    map.unproject([west + 256, north + 256], z),
  );
}

export default function VectorBasemap({ onStatus, nightMode }) {
  const map = useMap();

  useEffect(() => {
    const controller = new AbortController();
    const failedTiles = new Map();
    let layer;
    let renderer;
    let unrecoverableError = false;

    function report() {
      if (controller.signal.aborted || !renderer || layer.getMaplibreMap() !== renderer) return;
      // MapLibre's idle event counts failed tiles as settled. Keep the retry
      // visible if an error still affects the visible street map.
      const bounds = map.getBounds();
      const zoom = Math.floor(renderer.getZoom());
      const failed = unrecoverableError || [...failedTiles.values()].some(
        (tile) => tile.overscaledZ === zoom && bounds.overlaps(tileBounds(map, tile)),
      );
      onStatus(failed ? 'failed' : null);
    }

    function recordFailure({ tile, sourceId }) {
      if (tile?.tileID) {
        failedTiles.set(sourceId + '/' + tile.tileID.key, tile.tileID);
      } else {
        unrecoverableError = true;
      }
      report();
    }

    function recordTile({ tile, coord, sourceId }) {
      if (coord && tile?.state === 'loaded') failedTiles.delete(sourceId + '/' + coord.key);
    }

    import('./loadVectorBasemap').then(async ({ makeVectorBasemap }) => {
      if (controller.signal.aborted) return;
      layer = await makeVectorBasemap(nightMode, controller.signal);
      if (controller.signal.aborted) return;
      layer.addTo(map);
      renderer = layer.getMaplibreMap();
      renderer.on('idle', report);
      renderer.on('error', recordFailure);
      renderer.on('sourcedata', recordTile);
    }).catch(() => {
      if (layer && map.hasLayer(layer)) layer.remove();
      if (!controller.signal.aborted) onStatus('failed');
    });

    return () => {
      controller.abort();
      renderer?.off('idle', report);
      renderer?.off('error', recordFailure);
      renderer?.off('sourcedata', recordTile);
      if (layer && map.hasLayer(layer)) layer.remove();
    };
  }, [map, nightMode, onStatus]);

  return null;
}
