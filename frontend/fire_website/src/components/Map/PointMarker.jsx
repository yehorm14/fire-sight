import { useCallback, useEffect, useRef, useState } from 'react';
import { Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { openRoom } from '../glass/mapRoom';

const NEARBY_PIXELS = 36;

// Popup content is focusable only until left, so that a later click on its text behaves as before.
// Switching tab or application also fires blur, but the content then stays the active element.
function dropTabIndexOnLeave({ currentTarget }) {
  if (document.activeElement !== currentTarget) currentTarget.removeAttribute('tabindex');
}

export default function PointMarker({ position, icon, label, name, badge, wardAction, children }) {
  const map = useMap();
  const markerRef = useRef(null);
  const popupRef = useRef(null);
  const firstLayout = useRef(false);
  const stopWatchingMoves = useRef(null);
  const [nearby, setNearby] = useState([]);

  const updateNearby = useCallback(() => {
    const marker = markerRef.current;
    if (!marker?.isPopupOpen()) return;
    const origin = map.latLngToLayerPoint(marker.getLatLng());
    const options = [];
    map.eachLayer((layer) => {
      if (!(layer instanceof L.Marker) || layer === marker || !layer.options.title) return;
      if (origin.distanceTo(map.latLngToLayerPoint(layer.getLatLng())) <= NEARBY_PIXELS) {
        options.push(layer);
      }
    });
    setNearby((previous) =>
      previous.length === options.length && previous.every((layer, index) => layer === options[index])
        ? previous : options
    );
    return options.length;
  }, [map]);

  useEffect(() => {
    const popup = popupRef.current;
    if (!popup?.isOpen()) return;
    const autoPan = popup.options.autoPan;
    popup.options.autoPan = firstLayout.current && autoPan;
    popup.update();
    popup.options.autoPan = autoPan;
    firstLayout.current = false;
  }, [nearby]);

  const closeWithKeyboard = useCallback((event) => {
    const marker = markerRef.current;
    if (event.key !== 'Escape' || !marker?.isPopupOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    marker.closePopup();
    marker.getElement()?.focus({ preventScroll: true });
  }, []);

  // Enter on the close button (a click with no click count) removes the focused button.
  const keepFocusOnClose = useCallback((event) => {
    if (event.detail === 0 && event.target.closest('.leaflet-popup-close-button')) {
      markerRef.current?.getElement()?.focus({ preventScroll: true });
    }
  }, []);

  // Removing a marker drops its popupclose handler before the popup closes.
  useEffect(() => () => stopWatchingMoves.current?.(), []);

  // Subscribe only while this marker's popup is open.
  function subscribe() {
    const popup = popupRef.current;
    if (popup) {
      // The page's glass floats over the map, so the popup is panned clear of it.
      const container = map.getContainer();
      const { top, right, bottom, left } = openRoom(container);
      const frame = container.getBoundingClientRect();
      const tools = container.closest('.city-main')?.querySelector('.city-tools')?.getBoundingClientRect();
      // Beside the map tools too, where they stand lower than the popup's close button.
      const beside = tools && tools.bottom - frame.top > top + 24 ? frame.right - tools.left + 4 : 0;
      popup.options.autoPanPaddingTopLeft = [left, top];
      popup.options.autoPanPaddingBottomRight = [Math.max(right, beside), bottom];
      popup.update();
      // Once the person moves the map, leave it where they put it. The popup announces its own
      // pans, and RiskLayer its framing of newly arrived wards.
      let ownPan = false;
      let framing = false;
      const onAutoPan = () => { ownPan = true; };
      const onMoveEnd = () => { ownPan = false; };
      const onFrameStart = () => { framing = true; };
      const onFrameEnd = () => { framing = false; };
      const onMoveStart = () => {
        if (ownPan || framing) return;
        // react-leaflet updates an open popup on every re-render, so stop it panning too.
        popup.options.autoPan = false;
        stopWatchingMoves.current();
      };
      map.on('autopanstart', onAutoPan).on('moveend', onMoveEnd).on('movestart', onMoveStart)
        .on('autoframestart', onFrameStart).on('autoframeend', onFrameEnd);
      stopWatchingMoves.current = () => {
        map.off('autopanstart', onAutoPan).off('moveend', onMoveEnd).off('movestart', onMoveStart)
          .off('autoframestart', onFrameStart).off('autoframeend', onFrameEnd);
      };
    }
    firstLayout.current = updateNearby() > 0;
    map.on('zoomend layeradd layerremove', updateNearby);
    popupRef.current?.getElement()?.addEventListener('keydown', closeWithKeyboard);
    markerRef.current?.getElement()?.addEventListener('keydown', closeWithKeyboard);
    popupRef.current?.getElement()?.addEventListener('click', keepFocusOnClose, true);
  }

  function unsubscribe() {
    stopWatchingMoves.current?.();
    // The next opening pans again.
    if (popupRef.current) popupRef.current.options.autoPan = true;
    map.off('zoomend layeradd layerremove', updateNearby);
    popupRef.current?.getElement()?.removeEventListener('keydown', closeWithKeyboard);
    markerRef.current?.getElement()?.removeEventListener('keydown', closeWithKeyboard);
    popupRef.current?.getElement()?.removeEventListener('click', keepFocusOnClose, true);
  }

  // Start at the top of the popup, so that Tab goes through its controls in order. This is
  // Leaflet's own element, which exists before a first opening has rendered the children.
  function focusPopup(marker) {
    const content = marker.getPopup()?.getElement()?.querySelector('.leaflet-popup-content');
    if (!content) return;
    content.tabIndex = -1;
    content.setAttribute('role', 'group');
    content.setAttribute('aria-label', marker.options.title);
    content.addEventListener('blur', dropTabIndexOnLeave);
    content.focus({ preventScroll: true });
  }

  function openNearby(marker) {
    marker.openPopup();
    focusPopup(marker);
  }

  // Leaflet has already opened or closed the popup on Enter by the time this runs.
  function focusOnEnter({ target, originalEvent }) {
    if (originalEvent.keyCode !== 13 || !target.isPopupOpen()) return;
    originalEvent.preventDefault();
    focusPopup(target);
  }

  function openWard() {
    const marker = markerRef.current;
    const opener = marker?.getElement();
    marker?.closePopup();
    opener?.focus({ preventScroll: true });
    wardAction.onChoose();
  }

  return (
    <Marker
      ref={markerRef}
      position={position}
      title={label}
      icon={icon}
      bubblingMouseEvents={false}
      eventHandlers={{ popupopen: subscribe, popupclose: unsubscribe, keypress: focusOnEnter }}
    >
      {/* Without a pane, a popup takes its marker's, where other markers are drawn over it. */}
      <Popup ref={popupRef} pane="popupPane" offset={[0, -8]} className="map-point-popup">
        <div className="event-popup" onKeyDownCapture={closeWithKeyboard}>
          <div className="event-popup-header">
            <h3>{name}</h3>
            <span className="event-risk-tag">{badge}</span>
          </div>
          {wardAction && (
            <button className="popup-ward-link" type="button" onClick={openWard}>View {wardAction.name}</button>
          )}
          {nearby.length > 0 && (
            <div className="nearby-map-points">
              <strong>Nearby map points</strong>
              <ul>
                {nearby.map((marker) => (
                  <li key={L.stamp(marker)}>
                    <button type="button" onClick={() => openNearby(marker)}>{marker.options.title}</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {children}
        </div>
      </Popup>
    </Marker>
  );
}
