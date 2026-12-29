import { useRef } from 'react';
import { useLiquidGlass } from '../../glass/liquidGlass';
import HourControl from '../hour/HourControl';
import './arrivals.css';

/** The low piece while the map follows the hour and not the year. */
export default function HourStrip({ hours }) {
  const strip = useRef(null);
  useLiquidGlass(strip, { id: 'city-hours-glass', rim: 24, strength: 12, blur: 7, edge: 1.6 });
  return (
    <div className="reach-strip">
      <div ref={strip} className="city-glass reach-strip-glass" />
      <HourControl hours={hours} />
    </div>
  );
}
