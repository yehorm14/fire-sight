import { useCallback, useEffect, useRef } from 'react';
import { GeoJSON, useMap } from 'react-leaflet';
import { BACKEND_URL } from '../../config';
import { forecastReleaseDescription, projectionSummary } from '../../wardProjection';
import { describeFailure } from '../../apiError';
import { getRiskBand } from '../../riskBands';
import { getForecastBand } from '../../forecastBands';

const safeText = (value) => {
  if (value === null || value === undefined) return '';
  return String(value);
};

function showProjection(popup, prediction, lead, preserveViewport = false) {
  const popupElement = popup?.getElement();
  const container = popupElement?.querySelector('[data-projection]');
  const notes = popupElement?.querySelector('[data-projection-note]');
  if (!container || !notes) return;
  container.replaceChildren();
  notes.replaceChildren();
  const projection = projectionSummary(prediction, lead);
  const isModel = prediction?.period_unit === 'financial_year';

  if (lead) {
    const row = document.createElement('p');
    row.className = 'popup-row';
    if (projection) {
      const { step, period, units, uncertainty } = projection;
      row.textContent = period + ': ' + step.forecast + ' ' + units
        + (uncertainty ? ' · ' + uncertainty : '');
    } else {
      row.textContent = 'Projection unavailable for this period.';
    }
    container.append(row);
  }

  const button = popupElement.querySelector('.popup-ai-button');
  const meta = popupElement.querySelector('[data-ai-meta]');
  const text = popupElement.querySelector('[data-ai-text]');
  if (button && meta && text && button.dataset.lead !== String(lead)) {
    button.dataset.lead = String(lead);
    button.explanationRequest = null;
    button.disabled = false;
    button.textContent = 'AI Actionable Next Steps';
    meta.textContent = '';
    text.textContent = 'Click for AI-powered prevention and capacity planning recommendations.';
  }

  const release = forecastReleaseDescription(prediction);
  if (release || prediction?.note) {
    const note = document.createElement('p');
    note.className = 'popup-row';
    const { first_financial_year: first, last_financial_year: last, years_of_data: years } = prediction;
    note.textContent = release || (isModel && first && last && years
      ? `SFRS dwelling-fire data · ${years} observed years, FY ${first} to ${last}`
      : prediction.note);
    notes.append(note);
  }

  // Added projection rows change the popup's height after Leaflet initially lays it out.
  const autoPan = popup.options.autoPan;
  if (preserveViewport) popup.options.autoPan = false;
  popup.update();
  popup.options.autoPan = autoPan;
}

const RiskLayer = ({ lead = 0, hoveredRiskBand, dataSource, forecastMode, geoData, nightMode, selectedWardId, onSelectWard }) => {
  const geoJsonRef = useRef(null);
  const map = useMap();
  const framedData = useRef(null);
  const selectedLead = useRef(lead);

  useEffect(() => {
    selectedLead.current = lead;
    geoJsonRef.current?.eachLayer((layer) => {
      if (layer.isPopupOpen()) {
        showProjection(layer.getPopup(), layer.feature.properties.prediction, lead, true);
      }
    });
  }, [lead]);

  const styleRegion = useCallback((feature) => {
    const { risk_score: score, ward_id: wardId, prediction } = feature.properties;
    const selected = wardId === selectedWardId;
    const projection = forecastMode ? projectionSummary(prediction, lead) : null;
    const band = forecastMode ? getForecastBand(projection?.step.forecast) : getRiskBand(score);
    const missing = !band || band.dashed;
    const stroke = nightMode ? '#cbd5e1' : '#475569';
    const isBandMatch = selected || !hoveredRiskBand || hoveredRiskBand === band?.id;

    return {
      fillColor: band?.color ?? 'transparent',
      weight: selected ? 3 : 1.2,
      opacity: selected ? 1 : isBandMatch ? 0.75 : 0.25,
      color: selected ? (nightMode ? '#f8e873' : '#075985') : stroke,
      dashArray: missing ? '5 4' : null,
      fillOpacity: selected ? 0.38 : isBandMatch ? 0.29 : 0.08,
    };
  }, [forecastMode, hoveredRiskBand, lead, nightMode, selectedWardId]);
  const currentStyle = useRef(styleRegion);

  useEffect(() => {
    currentStyle.current = styleRegion;
  }, [styleRegion]);

  useEffect(() => {
    const layerGroup = geoJsonRef.current;
    if (layerGroup && framedData.current !== geoData) {
      const bounds = layerGroup.getBounds();
      if (bounds.isValid()) {
        const wideMap = map.getSize().x > 720;
        map.fitBounds(bounds, {
          animate: false,
          paddingTopLeft: [24, wideMap ? 145 : 18],
          paddingBottomRight: [wideMap ? 292 : 24, 24],
        });
      }
      framedData.current = geoData;
    }
    layerGroup?.eachLayer((layer) => {
      if (layer.feature.properties.ward_id === selectedWardId) {
        layer.bringToFront();
        if (!layer.isPopupOpen()) layer.openPopup();
      } else if (layer.isPopupOpen()) {
        layer.closePopup();
      }
    });
  }, [geoData, map, selectedWardId]);

  const onEachFeature = (feature, layer) => {
    if (!feature.properties) return;

    const p = feature.properties;
    const wardId = safeText(p.ward_id ?? p.id ?? '');
    const baseRisk = p.risk_score;
    const band = getRiskBand(baseRisk);
    const drivers = Array.isArray(p.drivers) ? p.drivers : [];
    const isModel = p.data_source === 'model';
    const modelComponents = p.model_components ?? null;

    const componentsBadge = isModel && modelComponents
      ? `<span class="popup-components-badge">${modelComponents}/5 indicators</span>`
      : '';

    const sourceBadge = `<span class="popup-source-badge popup-source-badge--${isModel ? 'model' : 'mock'}">${isModel ? 'Linear model' : 'Mock data'}</span>`;

    const scoreContent = band
      ? `<span class="popup-score-value">${baseRisk}</span>
          <span class="popup-score-label">/ 100 ${isModel ? 'Vulnerability index' : 'Sample score'}</span>
          <div class="popup-risk-band">
            <span class="color-box" style="background-color: ${band.color}" aria-hidden="true"></span>
            ${band.label}
          </div>`
      : 'Score unavailable';

    // Leaflet reuses this node when updating the popup layout.
    const content = document.createElement('div');
    content.innerHTML = `
      <div class="custom-popup" style="min-width: 220px;">
        <div class="popup-header">
          <h3>${p.ward_name ?? p.name ?? 'Unknown area'}</h3>
          ${sourceBadge}
          ${componentsBadge}
        </div>

        <div data-projection></div>
        <div class="popup-score">
          ${scoreContent}
        </div>
        <p class="popup-row"><b>Ward ID:</b> ${p.ward_id ?? 'n/a'}</p>
        <div data-projection-note></div>

        <div class="popup-card">
          <p><b>Primary Drivers:</b><br/> ${drivers.join(', ') || 'Risk drivers unavailable.'}</p>
        </div>

        <p class="popup-row"><a href="#ward-explorer">See ward evidence and comparison</a></p>

        <div class="popup-ai">
          <div class="popup-ai-row">
            <button
              type="button"
              class="popup-ai-button"
              data-mode="ward"
              data-id="${wardId}"
            >
              AI Actionable Next Steps
            </button>
            <span class="popup-ai-meta" data-ai-meta></span>
          </div>
          <div class="popup-ai-text" data-ai-text>
            Click for AI-powered prevention and capacity planning recommendations.
          </div>
        </div>
      </div>
    `;
    layer.bindPopup(content, { maxHeight: 270 });

    if (!layer.__aiExplainWired) {
      layer.__aiExplainWired = true;

      layer.on('popupopen', (event) => {
        onSelectWard(wardId);
        const popupEl = event.popup?.getElement?.();
        if (!popupEl) return;

        showProjection(event.popup, p.prediction, selectedLead.current);
        const btn = popupEl.querySelector('.popup-ai-button');
        const metaEl = popupEl.querySelector('[data-ai-meta]');
        const textEl = popupEl.querySelector('[data-ai-text]');
        if (!btn || !textEl) return;

        if (btn.dataset.wired === 'true') return;
        btn.dataset.wired = 'true';

        btn.addEventListener('click', async () => {
          const mode = btn.dataset.mode;
          const id = btn.dataset.id;
          if (!mode || !id) return;

          const requestedLead = selectedLead.current;
          const request = Symbol();
          btn.explanationRequest = request;
          const isCurrent = () => btn.explanationRequest === request && requestedLead === selectedLead.current;
          btn.disabled = true;
          btn.textContent = 'Generating…';
          if (metaEl) metaEl.textContent = '';
          textEl.textContent = 'Generating AI recommendations…';

          try {
            const response = await fetch(
              `${BACKEND_URL}/api/explain?mode=${encodeURIComponent(mode)}&id=${encodeURIComponent(id)}&source=${encodeURIComponent(dataSource)}&lead=${requestedLead}`
            );
            if (!response.ok) {
              const message = await describeFailure(response, 'Could not load the AI overview right now. Please try again.');
              if (isCurrent()) textEl.textContent = message;
              return;
            }
            const payload = await response.json();
            if (!isCurrent()) return;

            const source = safeText(payload?.source || '');
            const text = safeText(payload?.text || 'No explanation returned.');
            if (metaEl) metaEl.textContent = source ? `Source: ${source}` : '';
            textEl.textContent = text;
          } catch {
            if (!isCurrent()) return;
            textEl.textContent =
              'Could not load the AI overview right now. Please try again.';
          } finally {
            if (isCurrent()) {
              btn.disabled = false;
              btn.textContent = 'AI Actionable Next Steps';
            }
          }
        });
      });
    }

    layer.on({
      mouseover: (event) => {
        const hoveredLayer = event.target;
        const style = currentStyle.current(feature);
        hoveredLayer.setStyle({
          ...style,
          weight: Math.max(style.weight, 2.6),
          opacity: 1,
          fillOpacity: 0.38,
        });
      },
      mouseout: (event) => {
        event.target.setStyle(currentStyle.current(feature));
      }
    });
  };

  return (
    <GeoJSON
      ref={geoJsonRef}
      data={geoData}
      style={styleRegion}
      onEachFeature={onEachFeature}
    />
  );
};

export default RiskLayer;
