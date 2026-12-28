export default function NightToggle({ nightMode, onChange }) {
  return (
    <label className="city-toggle">
      <input type="checkbox" checked={nightMode} onChange={(event) => onChange(event.target.checked)} />
      Night mode
    </label>
  );
}
