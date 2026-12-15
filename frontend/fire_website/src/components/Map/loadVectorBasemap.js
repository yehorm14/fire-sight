import { MaplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { DomUtil, Util } from 'leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';

setWorkerUrl(workerUrl);

// The adapter appends its canvas container before constructing the WebGL map.
const StreetLayer = MaplibreGL.extend({
  _transitionEnd() {
    const map = this._map;
    const renderer = this.getMaplibreMap();
    if (!map || !renderer) return;
    // The adapter uses a frame for resize and zoom transitions, which may
    // outlive the Leaflet layer when navigation removes it.
    Util.cancelAnimFrame(this.transitionFrame);
    this.transitionFrame = Util.requestAnimFrame(() => {
      this.transitionFrame = undefined;
      if (this._map !== map || this.getMaplibreMap() !== renderer) return;
      const zoom = map.getZoom();
      const center = map.getCenter();
      const offset = map.latLngToContainerPoint(map.getBounds().getNorthWest());
      this._resizeContainer();
      DomUtil.setTransform(renderer._actualCanvas, offset, 1);
      if (this.finishTransition) renderer.off('moveend', this.finishTransition);
      this.finishTransition = () => {
        this.finishTransition = undefined;
        if (this._map === map && this.getMaplibreMap() === renderer) this._zoomEnd();
      };
      renderer.once('moveend', this.finishTransition);
      renderer.jumpTo({ center, zoom: zoom - 1 });
    });
  },

  onRemove(map) {
    Util.cancelAnimFrame(this.transitionFrame);
    this.transitionFrame = undefined;

    const renderer = this.getMaplibreMap();
    if (renderer) {
      if (this.finishTransition) renderer.off('moveend', this.finishTransition);
      this.finishTransition = undefined;
      MaplibreGL.prototype.onRemove.call(this, map);
    } else {
      this.getContainer()?.remove();
    }
  },
});

const styleBase = 'https://tiles.openfreemap.org/styles/';

function darkPaint(layer) {
  const paint = layer.paint;
  if (layer.id === 'water') return { ...paint, 'fill-color': '#21435a' };
  if (layer['source-layer'] === 'waterway' && layer.type === 'line') {
    return { ...paint, 'line-color': '#477b9b' };
  }
  if (layer.type === 'symbol' && paint?.['text-color']) {
    return {
      ...paint,
      'text-color': layer.id === 'water_name' ? '#c3e5ff' : '#f2f6fc',
      'text-halo-color': '#0c1017',
      'text-halo-width': 1,
    };
  }
  return paint;
}

export async function makeVectorBasemap(nightMode, signal) {
  let style = styleBase + 'liberty';
  if (nightMode) {
    const response = await fetch(styleBase + 'dark', { signal });
    if (!response.ok) throw new Error('Night basemap style could not load.');
    style = await response.json();
    style.layers = style.layers.map((layer) => ({ ...layer, paint: darkPaint(layer) }));
    const waterLabels = style.layers.find((layer) => layer.id === 'water_name');
    if (waterLabels) {
      style.layers.push({
        id: 'river-labels',
        type: 'symbol',
        source: waterLabels.source,
        'source-layer': 'waterway',
        minzoom: 11,
        filter: ['all', ['==', ['get', 'class'], 'river'], ['has', 'name']],
        layout: waterLabels.layout,
        paint: waterLabels.paint,
      });
    }
  }

  return new StreetLayer({ style, interactive: false, attributionControl: false });
}
