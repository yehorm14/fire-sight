import { Icon } from './icons';

/** The one button in the corner, and the sheet it opens. What is in the sheet stays in the page while closed. */
export default function MenuSheet({ id, open, onOpen, onClose, toggleRef, children }) {
  return (
    <>
      <button
        ref={toggleRef} type="button" className="city-menu-button" aria-expanded={open} aria-controls={id}
        onClick={open ? onClose : onOpen}
      >
        <Icon name={open ? 'close' : 'menu'} />{open ? 'Close' : 'Menu'}
      </button>
      <aside className="city-panels" aria-label="Map details">
        {open && <h2 className="city-menu-title">Menu</h2>}
        <div className="city-panels-scroll">
          <div id={id} className="city-menu" hidden={!open}>{children}</div>
        </div>
      </aside>
    </>
  );
}
