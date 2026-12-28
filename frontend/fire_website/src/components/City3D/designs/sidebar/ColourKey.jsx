import { barStyle, keyBands, striped } from './swatch';

/** The key to the map and to the marks in the list. */
export default function ColourKey({ forecast, nightMode }) {
  return (
    <ul className="sb-key" aria-label="Colours: dwelling fires per ward">
      {keyBands.map((band) => (
        <li key={band.id}>
          <span className={`sb-key-colour${striped(forecast)}`} style={barStyle(band.min, nightMode)} />
          {band.label}
        </li>
      ))}
    </ul>
  );
}
