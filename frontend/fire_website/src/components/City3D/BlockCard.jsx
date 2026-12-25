import PickCard from './PickCard';

export default function BlockCard({ block, onClose }) {
  return (
    <PickCard title={`${block.height} m average height`} onClose={onClose}>
      <p>{block.estimated ? 'Estimated: this building has no measured height.'
        : `Measured by aerial laser scan, 2020 to 2021. Its highest point is ${block.highest} m.`}</p>
      <p className="city-muted">Footprint {block.uid}. One footprint can cover a whole block.</p>
    </PickCard>
  );
}
