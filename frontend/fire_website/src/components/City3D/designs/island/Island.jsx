import { useRef, useState } from 'react';
import { yearLabel } from '../../fires/firesLayer';
import { Icon, Mark } from './icons';
import { useLiquidGlass } from './liquidGlass';
import Menu from './Menu';
import Wards from './Wards';

const BEND = { id: 'il-island-bend', radius: 34, rim: 24, strength: 80, blur: 5 };

export const Brand = () => (
  <header className="il-brand">
    <a href="/" aria-label="Fire Sight overview"><Mark />Fire Sight</a>
    <h1 className="city-visually-hidden">Glasgow in 3D</h1>
  </header>
);

/** One piece of glass: logo, ward, number and Menu in a row. It grows into the ward list or the menu. */
export default function Island({ open, onOpen, onClose, fires, nightMode, onSelectWard, onFly, onShow, ...menu }) {
  const glass = useRef(null);
  // What was opened last stays in the glass while it shrinks.
  const [view, setView] = useState('menu');
  if (open && open !== view) setView(open);
  useLiquidGlass(glass, BEND);
  const { ward, year, counts, index } = fires;

  // What is about to show on the map lies under the glass, so that shrinks first.
  const thenMap = (action) => action && ((...args) => {
    onClose();
    action(...args);
  });
  const toggle = (name) => ({
    type: 'button', 'aria-expanded': open === name, 'aria-controls': `il-${name}`, onClick: () => onOpen(open === name ? null : name),
  });

  return (
    <div
      className={`il-island${open ? ' il-open' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) onClose();
      }}
    >
      <div ref={glass} className="il-glass" />
      <div className="il-cap">
        <Brand />
        {ward && year ? (
          <div className="il-now">
            <p data-testid="ward-figure">
              <strong>{counts[index]}</strong>{' '}
              <span>dwelling fires {year.forecast ? <b>forecast for</b> : 'observed in'} {yearLabel(year).replace(' ', '\u00a0')}</span>
            </p>
            <button className="il-ward" {...toggle('wards')}>
              <span className="city-visually-hidden">Ward: </span>{ward.ward_name}
            </button>
          </div>
        ) : <p className="il-wait" role="status">Loading the city…</p>}
        <button className="il-toggle" {...toggle('menu')}>
          <Icon name={open === 'menu' ? 'close' : 'menu'} />{open === 'menu' ? 'Close' : 'Menu'}
        </button>
      </div>
      <div className="il-grow" inert={!open}>
        <div>
          <div className="il-scroll">
            <section id="il-wards" aria-label="Wards" hidden={view !== 'wards'}>
              {ward && year && <Wards fires={fires} nightMode={nightMode} onSelect={thenMap(onSelectWard)} open={open === 'wards'} />}
            </section>
            {/* Stays in the page, since the map's keyboard help is in it. */}
            <section id="il-menu" className="il-menu" aria-label="Menu" hidden={view !== 'menu'}>
              <Menu fires={fires} nightMode={nightMode} onFly={thenMap(onFly)} onShow={thenMap(onShow)} {...menu} />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
