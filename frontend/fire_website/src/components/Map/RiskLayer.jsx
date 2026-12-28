import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { GeoJSON, useMap } from 'react-leaflet';
import { highDataZoneCount } from '../../riskBands';
import WardPatterns from './WardPatterns';
import { wardFill, wardFillOpacity, wardMeasure } from './wardAppearance';

// react-leaflet's <GeoJSON> builds its layers once, so new geometry needs a new key to rebuild
// polygons and their event bindings (for example after the ward request is retried).
const geoDataIds = new WeakMap();
let nextGeoDataId = 0;
function geoDataKey(geoData) {
  if (!geoDataIds.has(geoData)) geoDataIds.set(geoData, nextGeoDataId++);
  return geoDataIds.get(geoData);
}

export default function RiskLayer({
  lead, highlightedBand, forecastMode, geoData, nightMode, patterned, showConcentration, selectedWardId, onSelectWard, frameRevision, framing,
}) {
  const map = useMap();
  const geoJsonRef = useRef(null);
  const framedData = useRef(null);
  const [svg, setSvg] = useState(null);
  const patternId = useId();
  const selectWard = useRef(onSelectWard);

  useEffect(() => {
    selectWard.current = onSelectWard;
  }, [onSelectWard]);

  const styleRegion = useCallback((feature) => {
    const selected = feature.properties.ward_id === selectedWardId;
    const { band } = wardMeasure(feature.properties, forecastMode, lead);
    const concentrated = showConcentration && highDataZoneCount(feature.properties) > 0;
    const usesPattern = patterned || concentrated;
    const stroke = nightMode ? '#faf8f8' : '#2a2022';
    const isBandMatch = highlightedBand === band.id;
    const dimFill = highlightedBand && !isBandMatch && !selected;

    return {
      fillColor: usesPattern ? `url(#${patternId}${band.id}${concentrated ? '-concentration' : ''})` : wardFill(band, nightMode),
      weight: selected ? 4.5 : isBandMatch ? 3.2 : 1.4,
      opacity: 1,
      color: selected ? (nightMode ? '#fff29d' : '#1f1a1b') : stroke,
      dashArray: band.dashed ? '5 4' : null,
      fillOpacity: (usesPattern ? 1 : wardFillOpacity) * (dimFill ? 0.38 : 1),
    };
  }, [forecastMode, highlightedBand, lead, nightMode, patterned, patternId, selectedWardId, showConcentration]);
  const currentStyle = useRef(styleRegion);

  useEffect(() => {
    currentStyle.current = styleRegion;
  }, [styleRegion]);

  useEffect(() => {
    geoJsonRef.current?.eachLayer((layer) => {
      const path = layer.getElement();
      const selected = layer.feature.properties.ward_id === selectedWardId;
      path?.classList.toggle('selected-ward-outline', selected);
      if (path) path.setAttribute('aria-pressed', String(selected));
    });
  }, [geoData, selectedWardId]);

  // Resizing the container (side panel, browser window) only refreshes Leaflet's size. It must not
  // move the viewport, so a user who has panned or zoomed keeps their place.
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false, debounceMoveend: true }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);

  // Framing happens only for intentional changes: new geometry, a ward choice or "Show all Glasgow".
  // New geometry leaves the view alone once the person has moved the map.
  useEffect(() => {
    const regions = geoJsonRef.current;
    if (!regions) return;
    const selected = regions.getLayers().find((layer) => layer.feature.properties.ward_id === selectedWardId);
    selected?.bringToFront();

    map.invalidateSize({ pan: false, debounceMoveend: true });
    // Framing newly arrived wards is the page's own move, which an open popup must tell apart.
    const arrived = framedData.current !== geoData;
    framedData.current = geoData;
    const last = framing?.current;
    const keepView = last?.moved && last.ward === selectedWardId && last.revision === frameRevision;
    const bounds = (selected || regions).getBounds();
    if (!keepView && bounds.isValid()) {
      const container = map.getContainer();
      const explorer = container.closest('.ward-map-explorer');
      const sidebar = explorer?.querySelector('.explorer-side')?.getBoundingClientRect();
      const canvas = container.getBoundingClientRect();
      const rightPadding = sidebar?.width ? Math.max(48, canvas.right - sidebar.left + 16) : 48;
      if (arrived) map.fire('autoframestart');
      map.fitBounds(bounds, {
        paddingTopLeft: [48, 24], paddingBottomRight: [rightPadding, 24],
        maxZoom: selected ? 14 : 12, animate: false,
      });
      if (arrived) map.fire('autoframeend');
      if (last) Object.assign(last, { moved: false, ward: selectedWardId, revision: frameRevision });
    }
  }, [geoData, map, selectedWardId, frameRevision, framing]);

  function onEachFeature(feature, layer) {
    const ward = feature.properties;
    if (!ward?.ward_id) return;

    layer.on({
      add: () => {
        const path = layer.getElement();
        if (!path) return;
        // Search gives keyboard users a shorter route to every ward.
        path.classList.add('ward-map-path');
        setSvg(path.ownerSVGElement);
        path.setAttribute('tabindex', '-1');
        path.setAttribute('role', 'button');
        path.setAttribute('aria-label', 'Select ' + ward.ward_name + ' on map');
        path.onkeydown = (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectWard.current(ward.ward_id, path);
          }
        };
      },
      click: () => selectWard.current(ward.ward_id, layer.getElement()),
      mouseover: () => {
        const style = currentStyle.current(feature);
        layer.setStyle({ ...style, weight: Math.max(style.weight, 2.6) });
      },
      mouseout: () => layer.setStyle(currentStyle.current(feature)),
    });
  }

  const selectedFeature = geoData.features.find((feature) => feature.properties.ward_id === selectedWardId);
  const selectedUnavailable = selectedFeature && wardMeasure(selectedFeature.properties, forecastMode, lead).band.dashed;
  const selectionHalo = {
    className: 'ward-outline-halo',
    color: nightMode ? '#1f1a1b' : '#fff',
    dashArray: selectedUnavailable ? '5 4' : null,
    fill: false,
    interactive: false,
    weight: 7.5,
  };

  return (
    <>
      {selectedFeature && <GeoJSON key={selectedWardId} data={selectedFeature} style={selectionHalo} />}
      <GeoJSON key={geoDataKey(geoData)} ref={geoJsonRef} data={geoData} style={styleRegion} onEachFeature={onEachFeature} />
      {(patterned || showConcentration) && (
        <WardPatterns svg={svg} patternId={patternId} forecast={forecastMode} nightMode={nightMode}
          patterned={patterned} showConcentration={showConcentration} />
      )}
    </>
  );
}
