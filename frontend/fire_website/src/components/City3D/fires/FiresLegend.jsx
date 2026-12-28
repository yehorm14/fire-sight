import { wardBands, wardFill } from '../../Map/wardAppearance';

const STEPS = wardBands(true).filter(({ dashed }) => !dashed).reverse();

/** What the map's colours mean, highest on top, with the chosen ward's step (`band`) marked. */
export default function FiresLegend({ year, band, nightMode }) {
  return (
    <div className="city-legend">
      <ul aria-label={`Colours: fires per ward${year.forecast ? ', forecast' : ''}`}>
        {STEPS.map((step) => {
          const chosen = step.id === band.id;
          return (
            <li
              key={step.id} style={{ '--step': wardFill(step, nightMode) }}
              className={`city-step-${step.id}${year.forecast ? ' city-striped' : ''}${chosen ? ' city-legend-on' : ''}`}
            >
              <span>
                {step.label.replace(' or more', '')}
                {step.id === 'more' && <><span aria-hidden="true">+</span><span className="city-visually-hidden"> or more</span></>}
              </span>
              {chosen && <span className="city-visually-hidden"> (the chosen ward)</span>}
            </li>
          );
        })}
      </ul>
      <p className="city-small" aria-hidden="true">per ward</p>
    </div>
  );
}
