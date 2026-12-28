import { useRef } from 'react';
import { useLiquidGlass } from '../../glass/liquidGlass';
import { MEASURES } from './ukRisk';

/** The low piece away from the wards' years: whose fires the scores are about. */
export default function RiskStrip({ uk }) {
  const strip = useRef(null);
  useLiquidGlass(strip, { id: 'city-risk-glass', rim: 24, strength: 12, blur: 7, edge: 1.6 });
  return (
    <div className="uk-strip" role="group" aria-label="Fires in">
      <div ref={strip} className="city-glass uk-strip-glass" />
      {MEASURES.map(({ id, label }) => (
        <button key={id} type="button" className="city-button" aria-pressed={uk.measure === id} onClick={() => uk.selectMeasure(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
