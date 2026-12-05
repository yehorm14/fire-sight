import { Pane } from 'react-leaflet';
import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import PointMarker from './PointMarker';
import { BACKEND_URL } from '../../config';


const premisesIcon = L.divIcon({
  className: 'premises-marker-icon-root',
  html: `<div class="premises-marker-dot" aria-hidden="true"></div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  popupAnchor: [0, -10]
});

const isValidLatLng = (lat, lng) =>
  Number.isFinite(lat) &&
  Number.isFinite(lng) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lng) <= 180;

const PremisesLayer = ({ focus = 'city-centre', onStatus }) => {
  const [loadStatus, setLoadStatus] = useState('loading');
  const [premises, setPremises] = useState([]);
  const [aiById, setAiById] = useState({});
  const [aiLoadingById, setAiLoadingById] = useState({});

  useEffect(() => {
    let cancelled = false;

    const fetchPremises = async () => {
      setLoadStatus('loading');
      try {
        const response = await fetch(
          `${BACKEND_URL}/api/premises?focus=${encodeURIComponent(focus)}`
        );
        if (!response.ok) throw new Error('Failed to fetch premises');
        const payload = await response.json();
        if (!Array.isArray(payload)) throw new Error('Unexpected premises payload');
        if (!cancelled) {
          setPremises(payload);
          setLoadStatus('ready');
        }
      } catch {
        if (!cancelled) {
          setPremises([]);
          setLoadStatus('error');
        }
      }
    };

    fetchPremises();
    return () => {
      cancelled = true;
    };
  }, [focus]);

  const mappedPremises = useMemo(() => premises.filter((p) =>
    p?.lat != null && p.lng != null && p.lat !== '' && p.lng !== ''
      && isValidLatLng(Number(p.lat), Number(p.lng))
  ), [premises]);

  useEffect(() => {
    onStatus?.(loadStatus === 'error' ? 'Could not load' : loadStatus === 'loading' ? 'Loading…'
      : mappedPremises.length ? 'Available' : 'No sample locations available');
  }, [loadStatus, mappedPremises.length, onStatus]);

  const explainPremises = async (premisesId) => {
    if (!premisesId) return;

    setAiLoadingById((prev) => ({ ...prev, [premisesId]: true }));
    setAiById((prev) => ({
      ...prev,
      [premisesId]: {
        ...(prev[premisesId] ?? {}),
        error: null
      }
    }));

    try {
      const response = await fetch(
        `${BACKEND_URL}/api/explain?mode=premises&id=${encodeURIComponent(premisesId)}`
      );
      if (!response.ok) throw new Error('Explain request failed');
      const payload = await response.json();
      setAiById((prev) => ({
        ...prev,
        [premisesId]: {
          source: payload?.source ?? '',
          text: payload?.text ?? ''
        }
      }));
    } catch {
      setAiById((prev) => ({
        ...prev,
        [premisesId]: {
          source: '',
          text: '',
          error: 'Could not load the AI overview right now. Please try again.'
        }
      }));
    } finally {
      setAiLoadingById((prev) => ({ ...prev, [premisesId]: false }));
    }
  };

  return (
    <Pane name="premisesMarkersPane" style={{ zIndex: 520 }}>
      {mappedPremises.map((p) => (
        <PointMarker
          key={p.id}
          position={[Number(p.lat), Number(p.lng)]}
          icon={premisesIcon}
          label={'Sample premises: ' + (p.name ?? 'Premises')}
          name={p.name ?? 'Premises'}
          badge={p.inspection_priority ?? 'Priority'}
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

          <div className="popup-ai">
            <div className="popup-ai-row">
              <button
                type="button"
                className="popup-ai-button"
                onClick={() => explainPremises(p.id)}
                disabled={!!aiLoadingById[p.id]}
              >
                {aiLoadingById[p.id] ? 'Generating…' : 'AI Actionable Next Steps'}
              </button>
              <span className="popup-ai-meta">
                {aiById[p.id]?.source ? `Source: ${aiById[p.id].source}` : ''}
              </span>
            </div>

            <div className="popup-ai-text">
              {aiById[p.id]?.error
                ? aiById[p.id].error
                : aiById[p.id]?.text
                  ? aiById[p.id].text
                  : 'Click for AI-powered protection and capacity planning recommendations.'}
            </div>
          </div>
        </PointMarker>
      ))}
    </Pane>
  );
};

export default PremisesLayer;

