import { useId } from 'react';

/** What was picked on the map. Not a live region: the view announces a pick once, briefly. */
export default function PickCard({ title, onClose, children }) {
  const id = useId();
  return (
    <section
      className="city-card city-pick"
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <div className="city-pick-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="city-button" onClick={onClose}>Close</button>
      </div>
      {children}
    </section>
  );
}
