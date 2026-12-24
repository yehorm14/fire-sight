import PickCard from '../PickCard';
import { clock } from './traffic';

export default function DetectorCard({ detector, onClose }) {
  return (
    <PickCard title={`Traffic flow ${detector.flow}`} onClose={onClose}>
      <p>{detector.name}, {clock(detector.time)} (read as UTC: the feed gives no time zone)</p>
      <p className="city-muted">Detector {detector.id}. The feed does not state its unit.
        {detector.flow === 0 && ' Zero can mean no traffic or a faulty detector.'}</p>
    </PickCard>
  );
}
