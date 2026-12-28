import { useEffect, useRef } from 'react';
import BlocksPanel from '../../BlocksPanel';
import MapHelp from '../../MapHelp';
import PlaceMenu from '../../PlaceMenu';
import SourceCredits from '../../credits/SourceCredits';
import WardTable from '../../fires/WardTable';
import FloodPanel from '../../flood/FloodPanel';
import TrafficPanel from '../../traffic/TrafficPanel';
import Icon from './Icon';

/** The shared lists fold themselves away. In the drawer they have already been asked for, so they stay open. */
function Unfolded({ children }) {
  const box = useRef(null);
  useEffect(() => {
    const details = box.current.querySelector('details');
    if (details) details.open = true;
  });
  return <div ref={box} className="tl-unfolded">{children}</div>;
}

/** One drawer from the right for everything that is not the map or the years. `open` names the part shown, or null. */
export default function Drawer({ open, title, modal, onClose, usable, hasMap, places, onFly, onSelectWard, onShow, fires, flood, traffic, wardText, index, mapErrors }) {
  const heading = useRef(null);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    box.current.scrollTop = 0;
    heading.current.focus();
  }, [open]);
  return (
    <div
      id="tl-drawer" className="tl-drawer" hidden={!open} role="dialog" aria-modal={modal || undefined} aria-labelledby="tl-drawer-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="tl-drawer-head">
        <h2 id="tl-drawer-title" ref={heading} tabIndex={-1}>{title}</h2>
        <button type="button" className="tl-close" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
      </div>
      <div ref={box} className="tl-drawer-body">
        {/* Every part stays in the page: the map's description for screen readers is in the help. */}
        <div hidden={open !== 'map'}>
          {usable && (
            <section className="tl-part">
              <h3>Fly to</h3>
              <PlaceMenu places={places} disabled={!hasMap} onFly={onFly} />
            </section>
          )}
          <a className="tl-link" href={`/?view=map&ward=${fires.wardId}`}>Ward map<Icon name="chevron" /></a>
          <TrafficPanel traffic={traffic} />
          {/* Last of the two layers, because it is the one with the most to say once it is on. */}
          <FloodPanel flood={flood} wardText={wardText} mapErrors={mapErrors} onShow={onShow} />
        </div>
        <div hidden={open !== 'lists'}>
          <section className="tl-part">
            <BlocksPanel ward={fires.ward} index={index} wardText={wardText} onShow={onShow} />
          </section>
          {fires.ward && fires.year && (
            <section className="tl-part">
              <h3>All {fires.wards.length} wards</h3>
              <Unfolded><WardTable wards={fires.wards} year={fires.year} wardId={fires.wardId} onSelect={onSelectWard} /></Unfolded>
            </section>
          )}
        </div>
        <div hidden={open !== 'help'}>
          {usable && (
            <section className="tl-part">
              <h3>How to use the map</h3>
              <Unfolded><MapHelp stacked={modal} /></Unfolded>
            </section>
          )}
          <section className="tl-part">
            <h3>Sources</h3>
            <SourceCredits />
          </section>
        </div>
      </div>
    </div>
  );
}
