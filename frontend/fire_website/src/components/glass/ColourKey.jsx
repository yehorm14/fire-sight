// Dark ink or white, whichever reads on the colour. From WCAG's relative luminance.
function isDark(color) {
  const [r, g, b] = [1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255) ** 2.2);
  return .2126 * r + .7152 * g + .0722 * b < .2;
}

/** What the map's colours mean, highest on top. `steps` run from high to low, and `chosen` is the ward's own step. */
export default function ColourKey({ steps, chosen, chosenLabel = 'the chosen ward', striped = false, label, caption }) {
  return (
    <div className="city-legend">
      <ul aria-label={label}>
        {steps.map(({ id, label: name, color }, at) => (
          <li
            key={id} style={{ '--step': color, '--at': at }}
            className={['city-step', `city-step-${id}`, isDark(color) && 'city-step-dark', striped && 'city-striped',
              chosen === id && 'city-legend-on'].filter(Boolean).join(' ')}
          >
            <span>
              {name.replace(' or more', '')}
              {name.endsWith(' or more') && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}
            </span>
            {chosen === id && <span className="city-visually-hidden"> ({chosenLabel})</span>}
          </li>
        ))}
      </ul>
      <p className="city-small" aria-hidden="true">{caption}</p>
    </div>
  );
}
