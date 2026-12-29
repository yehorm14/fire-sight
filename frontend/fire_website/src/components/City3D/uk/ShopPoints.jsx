import { useId, useState } from 'react';
import { useApiResource } from '../../../useApiResource';
import LayerStatus from '../LayerStatus';
import { LIMITS, signed } from './shopPoints';

const TYPES = '/data/uk-risk/shops-1/types.json';
const FAILED = 'The kinds of shops could not load.';
const EXTERNAL = { external: true };

function Kind({ name, found, points, onChange }) {
  const id = useId();
  return (
    <li>
      <label htmlFor={id}>{name}</label>
      <output htmlFor={id}>{signed(points)}</output>
      <input
        id={id} type="range" min={LIMITS.least} max={LIMITS.most} step="1" value={points} aria-valuetext={`${points} points`}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <small>{found}.</small>
    </li>
  );
}

/** The menu's part where a reader makes areas with certain shops count for more, or for less. */
export default function ShopPoints({ uk }) {
  const { points, setPoints } = uk;
  const [open, setOpen] = useState(false);
  const file = useApiResource(open && points ? TYPES : null, FAILED, EXTERNAL);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Shop points</summary>
      <div className="uk-points">
        <label className="city-toggle">
          <input type="checkbox" checked={Boolean(points)} onChange={(event) => setPoints(event.target.checked)} />
          Count shops in the score
        </label>
        <p>
          Your own points for the commercial score of areas with these shops. They are not part of the model, and a link is no proof that a
          shop causes fires.
        </p>
        {points && (
          <LayerStatus status={file.status === 'ready' ? 'ready' : file.status === 'error' ? 'error' : 'loading'} loading="Loading the kinds of shops…" error={FAILED} onRetry={file.retry}>
            <ul>
              {file.data?.types.map(({ id, name, found }, at) => (
                <Kind key={id} name={name} found={found} points={points[at]} onChange={(value) => setPoints(points.map((before, i) => (i === at ? value : before)))} />
              ))}
            </ul>
            <p>Up to {LIMITS.perType} shops of a kind count, and all points together move a score by {LIMITS.together} at most.</p>
          </LayerStatus>
        )}
      </div>
    </details>
  );
}
