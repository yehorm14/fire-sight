import { useCallback, useEffect, useRef, useState } from 'react';

const LOCATION_KEYS = ['view', 'ward', 'fy', 'source', 'layers', 'pin'];
const PANELS = ['', 'ward', 'layers', 'ranking'];

function readLocation(allowedLayers, restoreFocus = 'history') {
  const query = new URLSearchParams(window.location.search);
  const view = query.get('view') === 'map' ? 'explorer' : 'overview';
  const ward = view === 'explorer' ? query.get('ward') || '' : '';
  const rawLead = query.get('fy');
  const source = query.get('source');
  const panel = window.history.state?.fireSightPanel;

  return {
    view,
    ward,
    pin: query.get('pin') || '',
    lead: /^\d+$/.test(rawLead ?? '') && Number.isSafeInteger(Number(rawLead)) ? Number(rawLead) : null,
    source: source === 'model' || source === 'mock' ? source : null,
    layers: allowedLayers.filter((layer) => query.get('layers')?.split(',').includes(layer)),
    panel: view === 'explorer' && PANELS.includes(panel) ? panel : ward ? 'ward' : '',
    restoreFocus,
  };
}

export function locationUrl(entry) {
  const url = new URL(window.location.href);
  const values = [
    entry.view === 'explorer' ? 'map' : null,
    entry.ward,
    entry.lead,
    entry.source,
    entry.layers.join(','),
    entry.pin,
  ];

  for (const key of LOCATION_KEYS) url.searchParams.delete(key);
  for (const [index, key] of LOCATION_KEYS.entries()) {
    const value = values[index];
    if (value !== '' && value !== null) url.searchParams.set(key, value);
  }

  return url;
}

function writeLocation(entry, method, returnTo) {
  const url = locationUrl(entry);
  const state = window.history.state;
  if (url.href === window.location.href && state?.fireSightPanel === entry.panel) return;
  window.history[method]({
    ...state,
    fireSightPanel: entry.panel,
    ...(method === 'pushState' ? { fireSightReturnTo: returnTo } : {}),
  }, '', url);
}

export function useAppLocation(allowedLayers) {
  const [entry, setEntry] = useState(() => readLocation(allowedLayers, 'initial'));
  const current = useRef(entry);
  const closingSheet = useRef(null);

  useEffect(() => {
    function restore() {
      const restored = readLocation(allowedLayers);
      const closing = closingSheet.current;
      closingSheet.current = null;
      // Closing a sheet can consume an entry created over the same ward or city view.
      // Keep its map tweaks on the entry we return to.
      if (closing && restored.view === closing.view && restored.ward === closing.ward && restored.panel === '') {
        restored.lead = closing.lead;
        restored.source = closing.source;
        restored.layers = closing.layers;
        restored.pin = closing.pin;
        restored.restoreFocus = false;
        writeLocation(restored, 'replaceState');
      }
      current.current = restored;
      setEntry(restored);
    }

    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [allowedLayers]);

  const update = useCallback((changes, push = false, expected = current.current) => {
    if (expected !== current.current) return;
    const next = { ...expected, ...changes };
    next.layers = allowedLayers.filter((layer) => next.layers.includes(layer));
    const moved = next.view !== expected.view || next.ward !== expected.ward || next.panel !== expected.panel;
    if (moved) next.restoreFocus = false;

    const returnTo = expected.view === next.view && expected.ward === next.ward && expected.panel === ''
      ? { view: expected.view, ward: expected.ward }
      : null;
    writeLocation(next, moved && push ? 'pushState' : 'replaceState', returnTo);
    if (moved || next.lead !== expected.lead || next.source !== expected.source
        || next.pin !== expected.pin || next.layers.join(',') !== expected.layers.join(',')) {
      current.current = next;
      setEntry(next);
    }
  }, [allowedLayers]);

  function dismissPanel() {
    if (closingSheet.current) return;
    const currentEntry = current.current;
    const returnTo = window.history.state?.fireSightReturnTo;
    if (returnTo?.view === currentEntry.view && returnTo.ward === currentEntry.ward) {
      closingSheet.current = currentEntry;
      window.history.back();
    } else {
      update({ panel: '' });
    }
  }

  return { entry, update, dismissPanel };
}
