import { useRef } from 'react';
import { useLiquidGlass } from '../../glass/liquidGlass';
import { keepFocus } from '../keepFocus';
import { AHEAD } from './outlook';
import { MEASURES } from './ukRisk';

/** The low piece away from the wards' years: whose fires the scores are about, and for how many years ahead. */
export default function RiskStrip({ uk, inGlasgow = false }) {
  const strip = useRef(null);
  useLiquidGlass(strip, { id: 'city-risk-glass', rim: 24, strength: 12, blur: 7, edge: 1.6 });
  const chosen = uk.ahead?.years ?? null;
  return (
    <div className="uk-strip">
      <div ref={strip} className="city-glass uk-strip-glass" />
      <div className="uk-choices" role="group" aria-label="Fires in">
        {MEASURES.map(({ id, label }) => (
          <button key={id} type="button" className="city-button" aria-pressed={uk.measure === id} onClick={() => uk.selectMeasure(id)}>
            {label}
          </button>
        ))}
        {inGlasgow && (
          <button
            type="button" className="city-button" aria-label="Back to the wards"
            onClick={(event) => {
              keepFocus(event.currentTarget, 'main', '#city-controls');
              uk.showInGlasgow(false);
            }}
          >
            Wards
          </button>
        )}
      </div>
      {uk.outlook && (
        <div className="uk-choices uk-years" role="group" aria-label="Years ahead">
          {[null, ...AHEAD].map((years) => (
            <button
              key={years ?? 'now'} type="button" className="city-button" aria-pressed={chosen === years} aria-label={years ? `${years} years ahead` : 'This year'}
              onClick={() => uk.selectAhead(years)}
            >
              {years ? `+${years}` : 'This year'}
            </button>
          ))}
          <span aria-hidden="true">years</span>
        </div>
      )}
    </div>
  );
}
