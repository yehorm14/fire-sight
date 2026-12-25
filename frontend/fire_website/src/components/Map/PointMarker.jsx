import { useCallback, useEffect, useRef, useState } from 'react';
import { Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';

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
  const stopFollowingNotice = useRef(null);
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
  useEffect(() => () => stopFollowingNotice.current?.(), []);

  // Subscribe only while this marker's popup is open.
  function subscribe() {
    const popup = popupRef.current;
    const container = map.getContainer();
    const explorer = container.closest('.ward-map-explorer');
    const header = explorer?.querySelector('.explorer-top');
    if (popup && header) {
      // The page's controls float over the map, so pan the popup clear of them.
      const frame = container.getBoundingClientRect();
      // The side column takes room only where the stylesheet places it over the map.
      const side = explorer.querySelector('.explorer-side');
      const sideWidth = side && getComputedStyle(side).position === 'absolute'
        ? frame.right - side.getBoundingClientRect().left : 0;
      // On a small screen the notices sit under the header, over the map: clear them too.
      const feed = explorer.querySelector('.map-feed-notices');
      const clearTop = () => {
        // The same test as Map.css: the hidden announcements alone leave the area empty.
        const notices = feed?.querySelector('.basemap-status, .event-feed-status, .explorer-recovery > :not(.sr-only)')
          && feed.getBoundingClientRect();
        const noticeEnd = notices && notices.top < frame.top + frame.height / 2 ? notices.bottom : 0;
        return Math.max(header.getBoundingClientRect().bottom, noticeEnd) - frame.top + 8;
      };
      // On a short phone the map tools reach up to the popup's close button: pan clear of them too.
      const tools = explorer.querySelector('.explorer-map-tools');
      const clearRight = (top) => {
        const box = tools?.getBoundingClientRect();
        const reaches = box && box.left > frame.left + frame.width / 2 && box.top - frame.top < top + 24;
        return Math.max(sideWidth + 12, reaches ? frame.right - box.left + 4 : 0);
      };
      const top = clearTop();
      popup.options.autoPanPaddingTopLeft = [12, top];
      popup.options.autoPanPaddingBottomRight = [clearRight(top), 12];
      popup.update();
      // The popup's height follows the notice, so pan again when the notice changes.
      if (feed) {
        const observer = new ResizeObserver(() => {
          const top = clearTop();
          if (top === popup.options.autoPanPaddingTopLeft[1]) return;
          popup.options.autoPanPaddingTopLeft = [12, top];
          popup.options.autoPanPaddingBottomRight = [clearRight(top), 12];
          popup.update();
        });
        observer.observe(feed);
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
          stopFollowingNotice.current();
        };
        map.on('autopanstart', onAutoPan).on('moveend', onMoveEnd).on('movestart', onMoveStart)
          .on('autoframestart', onFrameStart).on('autoframeend', onFrameEnd);
        stopFollowingNotice.current = () => {
          observer.disconnect();
          map.off('autopanstart', onAutoPan).off('moveend', onMoveEnd).off('movestart', onMoveStart)
            .off('autoframestart', onFrameStart).off('autoframeend', onFrameEnd);
        };
      }
    }
    firstLayout.current = updateNearby() > 0;
    map.on('zoomend layeradd layerremove', updateNearby);
    popupRef.current?.getElement()?.addEventListener('keydown', closeWithKeyboard);
    markerRef.current?.getElement()?.addEventListener('keydown', closeWithKeyboard);
    popupRef.current?.getElement()?.addEventListener('click', keepFocusOnClose, true);
  }

  function unsubscribe() {
    stopFollowingNotice.current?.();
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
    wardAction.onChoose(opener);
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
