import { useRef } from 'react';
import ListPill from '../../glass/ListPill';
import { useLiquidGlass } from '../../glass/liquidGlass';
import { keepFocus } from '../keepFocus';
import { AHEAD } from './outlook';
import { MEASURES } from './ukRisk';

const YEARS = [{ id: '', label: 'This year' }, ...AHEAD.map((years) => ({ id: String(years), label: `+${years} years` }))];

function backToWards(uk) {
  return (event) => {
    keepFocus(event.currentTarget, 'main', '#city-controls');
    uk.showInGlasgow(false);
  };
}

/** The same two choices as two short lists, for the card of a phone. */
export function RiskChoices({ uk, inGlasgow = false }) {
  return (
    <div className="city-card-choices">
      <ListPill label="Fires in" value={uk.measure} options={MEASURES} onChoose={uk.selectMeasure} />
      {uk.outlook && (
        <ListPill label="Years ahead" value={String(uk.ahead?.years ?? '')} options={YEARS} onChoose={(years) => uk.selectAhead(years ? Number(years) : null)} />
      )}
      {inGlasgow && <button type="button" className="city-button" aria-label="Back to the wards" onClick={backToWards(uk)}>Wards</button>}
    </div>
  );
}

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
          <button type="button" className="city-button" aria-label="Back to the wards" onClick={backToWards(uk)}>Wards</button>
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
