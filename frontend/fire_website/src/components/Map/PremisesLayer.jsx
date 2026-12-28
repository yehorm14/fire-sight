import { Pane } from 'react-leaflet';
import { useEffect, useState } from 'react';
import L from 'leaflet';
import ExplanationResult from '../ExplanationResult';
import PointMarker from './PointMarker';
import MapNotice from './MapNotice';
import { keepFocus } from '../City3D/keepFocus';
import { EXPLANATION_TIMEOUT_MS, SERVER_WAKE_HINT, useApiResource } from '../../useApiResource';


const premisesIcon = L.divIcon({
  className: 'premises-marker-icon-root',
  html: `<div class="premises-marker-dot" aria-hidden="true"></div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  popupAnchor: [0, -10]
});

function coordinateNumber(value) {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() ? Number(value) : NaN;
}

const isValidLatLng = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

function PremisesExplanation({ premisesId }) {
  const [requested, setRequested] = useState(false);
  const result = useApiResource(
    requested ? '/api/explain?mode=premises&id=' + encodeURIComponent(premisesId) : null,
    'Could not load the recommended actions.',
    { timeoutMs: EXPLANATION_TIMEOUT_MS },
  );
  const loading = result.status === 'loading';

  return (
    <div className="popup-ai">
      <div className="popup-ai-row">
        {/* aria-disabled, not disabled: a disabled button drops keyboard focus while it loads. */}
        <button
          type="button"
          className="popup-ai-button"
          onClick={() => {
            if (loading) return;
            if (requested) result.retry();
            else setRequested(true);
          }}
          aria-disabled={loading || undefined}
          disabled={!premisesId}
        >
          {loading ? 'Loading guidance…' : result.status === 'error' ? 'Retry guidance' : 'Recommended actions'}
        </button>
      </div>
      <ExplanationResult
        result={result}
        className="popup-ai-text"
        idleText="View the recommended action and future pressure."
      />
    </div>
  );
}

const PremisesLayer = ({ focus = 'city-centre', onStatus, wardNames, onSelectWard, noticeTarget }) => {
  const result = useApiResource(
    '/api/premises?focus=' + encodeURIComponent(focus),
    'Could not load sample premises.',
  );
  const premises = Array.isArray(result.data) ? result.data : [];
  const mappedPremises = premises.flatMap((premise) => {
    const lat = coordinateNumber(premise?.lat);
    const lng = coordinateNumber(premise?.lng);
    return isValidLatLng(lat, lng) ? [{ premise, position: [lat, lng] }] : [];
  });
  const invalidPremises = result.status === 'ready' && !Array.isArray(result.data);
  const error = invalidPremises ? 'The premises list was unreadable.' : result.error;
  const layerStatus = error ? 'Could not load'
    : result.status === 'loading' ? (result.waking ? SERVER_WAKE_HINT : 'Loading…')
      : mappedPremises.length ? 'Available' : 'No sample locations available';

  useEffect(() => {
    onStatus?.(layerStatus);
  }, [layerStatus, onStatus]);

  return (
    <>
      <MapNotice target={noticeTarget}>
        {result.waking && <div className="event-feed-status" role="status">{SERVER_WAKE_HINT}</div>}
      {error && (
        <div className="event-feed-status event-feed-error" role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={(event) => {
              keepFocus(event.currentTarget, '.ward-map-explorer', '.map-options-opener');
              result.retry();
            }}
          >
            Retry
          </button>
        </div>
      )}
      </MapNotice>
      <Pane name="premisesMarkersPane" style={{ zIndex: 520 }}>
        {mappedPremises.map(({ premise: p, position }) => {
          const wardName = wardNames?.get(p.ward_id);
          return (
            <PointMarker
              key={p.id}
              position={position}
              icon={premisesIcon}
              label={'Sample premises: ' + (p.name ?? 'Premises')}
              name={p.name ?? 'Premises'}
              badge={p.inspection_priority ?? 'Priority'}
              wardAction={wardName && onSelectWard ? {
                name: wardName,
                onChoose: (opener) => onSelectWard(p.ward_id, opener),
              } : undefined}
            >
              <div className="event-popup-grid">
                <p>
                  <span>Type</span>
                  <strong>{p.premises_type ?? 'n/a'}</strong>
                </p>
                <p>
                  <span>Risk score</span>
                  <strong>{p.risk_score ?? 'n/a'}</strong>
                </p>
                <p>
                  <span>Primary risk</span>
                  <strong>{p.primary_risk_type ?? 'n/a'}</strong>
                </p>
              </div>

              {Array.isArray(p.drivers) && p.drivers.length > 0 && (
                <p className="event-popup-note">
                  <strong>Drivers:</strong> {p.drivers.join(', ')}
                </p>
              )}

              {p.recommended_intervention && (
                <p className="event-popup-note">
                  <strong>Recommended:</strong> {p.recommended_intervention}
                </p>
              )}

              <p className="event-popup-note">
                <em>Illustrative sample data, not real premises.</em>
              </p>

              <PremisesExplanation premisesId={p.id} />
            </PointMarker>
          );
        })}
      </Pane>
    </>
  );
};

export default PremisesLayer;

