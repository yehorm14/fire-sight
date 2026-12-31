/** A named list to choose one thing from, across the menu. */
export default function Choice({ id, label, value, onChange, disabled, children }) {
  return (
    <div className="city-choice">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{children}</select>
    </div>
  );
}
