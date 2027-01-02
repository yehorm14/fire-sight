import { useId } from 'react';
import { Icon } from '../glass/icons';

/** What was picked on the map, with a `note` of what and where it is. Not a live region: the view announces a pick once, briefly. */
export default function PickCard({ title, note, onClose, children }) {
  const id = useId();
  return (
    <section
      className="city-pick"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="city-pick-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="city-button city-pick-close" onClick={onClose}><Icon name="close" /><span className="city-visually-hidden">Close</span></button>
      </div>
      {note && <p className="city-pick-note city-muted">{note}</p>}
      {children}
    </section>
  );
}
