import { useId, useRef } from 'react';

const TABS = [
  { id: 'ward', label: 'Ward' },
  { id: 'layers', label: 'Layers' },
  { id: 'ranking', label: 'Ranking' },
];
const SNAPS = ['peek', 'half', 'full'];

export default function MapOptionsCard({
  panel, onTab, onClose, closeRef, headingRef, title, summary,
  snap, onSnap, timeline, children,
}) {
  const id = useId();
  const drag = useRef(null);
  const tablist = useRef(null);
  const snapButton = useRef(null);
  const body = useRef(null);
  const snapIndex = SNAPS.indexOf(snap);

  function nextTab(event) {
    const at = TABS.findIndex((tab) => tab.id === panel);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1
      : event.key === 'ArrowRight' ? (at + 1) % TABS.length
        : event.key === 'ArrowLeft' ? (at + TABS.length - 1) % TABS.length : -1;
    if (index === -1) return;
    event.preventDefault();
    const target = TABS[index].id;
    onTab(target);
    tablist.current.querySelectorAll('[role="tab"]')[index]?.focus();
  }

  function changeSnap(next) {
    if (next === 'peek' && body.current.contains(document.activeElement)) snapButton.current?.focus();
    onSnap(next);
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return;
    drag.current = { y: event.clientY, pointer: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function endDrag(event) {
    if (drag.current?.pointer !== event.pointerId) return;
    const distance = drag.current.y - event.clientY;
    drag.current = null;
    if (Math.abs(distance) >= 26) {
      changeSnap(SNAPS[Math.max(0, Math.min(2, snapIndex + Math.sign(distance)))]);
    }
  }

  return (
    <aside className="explorer-panel" data-snap={snap} aria-labelledby={id + '-title'} id="map-options">
      <div className="explorer-panel-header">
        <div className="explorer-sheet-handle" aria-hidden="true" onPointerDown={startDrag} onPointerUp={endDrag}
          onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
          <span />
        </div>
        <h2 id={id + '-title'} ref={headingRef} tabIndex={-1}>
          {/* Let names such as Anderston/City/Yorkhill wrap after a slash, not mid-word. */}
          {title.split('/').flatMap((part, index) => index ? ['/', <wbr key={index} />, part] : [part])}
        </h2>
        <div className="explorer-panel-buttons">
          <button ref={snapButton} className="explorer-snap" type="button" aria-controls={id + '-body'}
            aria-expanded={snap !== 'peek'}
            aria-label={snap === 'full' ? 'Collapse map options to peek' : `Expand map options to ${SNAPS[snapIndex + 1]}`}
            onClick={() => changeSnap(SNAPS[(snapIndex + 1) % SNAPS.length])}>
            <span aria-hidden="true">{snap === 'full' ? '⌄' : '⌃'}</span>
          </button>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close map options" aria-describedby={id + '-title'}>Close</button>
        </div>
        {summary && <p className="explorer-peek-summary">{summary}</p>}
      </div>
      <div ref={body} id={id + '-body'} className="explorer-panel-body">
        {timeline}
        <div ref={tablist} className="explorer-tabs" role="tablist" aria-label="Map options" onKeyDown={nextTab}>
          {TABS.map(({ id: tab, label }) => (
            <button key={tab} id={id + '-tab-' + tab} type="button" role="tab"
              aria-controls={id + '-panel-' + tab} aria-selected={panel === tab}
              tabIndex={panel === tab ? 0 : -1} onClick={() => onTab(tab)}>
              {label}
            </button>
          ))}
        </div>
        {TABS.map(({ id: tab }) => (
          <div key={tab} id={id + '-panel-' + tab} role="tabpanel"
            aria-labelledby={id + '-tab-' + tab} hidden={panel !== tab} tabIndex={0}>
            {panel === tab && children}
          </div>
        ))}
      </div>
    </aside>
  );
}
