import { useCallback, useEffect, useRef } from 'react';
import { GeoJSON, useMap } from 'react-leaflet';
import { projectionSummary } from '../../wardProjection';
import { getRiskBand } from '../../riskBands';
import { getForecastBand } from '../../forecastBands';

export default function RiskLayer({
  lead, hoveredRiskBand, forecastMode, geoData, nightMode, selectedWardId, onSelectWard, frameRevision,
}) {
  const map = useMap();
  const geoJsonRef = useRef(null);
  const selectWard = useRef(onSelectWard);

  useEffect(() => {
    selectWard.current = onSelectWard;
  }, [onSelectWard]);

  const styleRegion = useCallback((feature) => {
    const { risk_score: score, ward_id: wardId, prediction } = feature.properties;
    const selected = wardId === selectedWardId;
    const projection = forecastMode ? projectionSummary(prediction, lead) : null;
    const band = forecastMode ? getForecastBand(projection?.step.forecast) : getRiskBand(score);
    const stroke = nightMode ? '#cbd5e1' : '#475569';
    const isBandMatch = selected || !hoveredRiskBand || hoveredRiskBand === band?.id;

    return {
      fillColor: band?.color ?? 'transparent',
      weight: selected ? 3.5 : 1.2,
      opacity: selected ? 1 : isBandMatch ? 0.75 : 0.25,
      color: selected ? (nightMode ? '#f8e873' : '#075985') : stroke,
      dashArray: !band || band.dashed ? '5 4' : null,
      fillOpacity: selected ? 0.44 : isBandMatch ? 0.31 : 0.08,
    };
  }, [forecastMode, hoveredRiskBand, lead, nightMode, selectedWardId]);
  const currentStyle = useRef(styleRegion);

  useEffect(() => {
    currentStyle.current = styleRegion;
  }, [styleRegion]);

  useEffect(() => {
    geoJsonRef.current?.eachLayer((layer) => {
      const element = layer.getElement();
      element?.setAttribute('aria-pressed', String(layer.feature.properties.ward_id === selectedWardId));
    });
  }, [geoData, selectedWardId]);

  useEffect(() => {
    const regions = geoJsonRef.current;
    if (!regions) return;
    const selected = regions.getLayers().find((layer) => layer.feature.properties.ward_id === selectedWardId);
    selected?.bringToFront();

    function frame() {
      map.invalidateSize({ pan: false, debounceMoveend: true });
      const bounds = (selected || regions).getBounds();
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [48, 24], maxZoom: selected ? 14 : 12, animate: false });
      }
    }

    frame();
    const observer = new ResizeObserver(frame);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [geoData, map, selectedWardId, frameRevision]);

  function onEachFeature(feature, layer) {
    const ward = feature.properties;
    if (!ward?.ward_id) return;

    layer.on({
      add: () => {
        const path = layer.getElement();
        if (!path) return;
        // Search gives keyboard users a shorter route to every ward.
        path.classList.add('ward-map-path');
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
        layer.setStyle({ ...style, weight: Math.max(style.weight, 2.6), opacity: 1, fillOpacity: 0.44 });
      },
      mouseout: () => layer.setStyle(currentStyle.current(feature)),
    });
  }

  return <GeoJSON ref={geoJsonRef} data={geoData} style={styleRegion} onEachFeature={onEachFeature} />;
}
