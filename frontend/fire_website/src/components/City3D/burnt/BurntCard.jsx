import PickCard from '../PickCard';
import { FOUND_BY, burntTitle, hectaresLabel, monthLabel } from './burnt';

export default function BurntCard({ ground, onClose }) {
  const { by, date, area } = ground;
  return (
    <PickCard title={burntTitle(ground)} onClose={onClose}>
      <p><b>{monthLabel(date)}, {hectaresLabel(area)}</b></p>
      {by === 'hand'
        ? <p>Mapped by NatureScot as a wildfire.</p>
        : <p>A wildfire or a planned burn: the data does not say which. Found by {FOUND_BY[by]}.</p>}
      <p className="city-muted">The date is that of the fire where it is known, otherwise of the first picture after it.</p>
    </PickCard>
  );
}
