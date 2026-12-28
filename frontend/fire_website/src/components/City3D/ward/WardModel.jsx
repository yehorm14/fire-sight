import { useMemo, useState } from 'react';
import { getForecastBand } from '../../../forecastBands';
import { yearProperty } from '../fires/firesLayer';
import { wardFill } from '../fires/wardAppearance';
import wardPaths from './wardPaths.json';
import { wardShapes } from './wardShapes';

// The outlines come from backend/data/glasgow_wards.geojson (ONS 2024), keyed by ward ID.
const shapes = wardShapes(wardPaths);
const TALLEST = 39;
// 40 fires stand as tall as the model gets.
const rise = (count) => 5 + Math.min(1, count / 40) * (TALLEST - 5);
const west = Math.min(...shapes.map((shape) => shape.west));
const north = Math.min(...shapes.map((shape) => shape.north)) - TALLEST;
const width = Math.max(...shapes.map((shape) => shape.east)) - west;
const height = Math.max(...shapes.map((shape) => shape.south)) - north;

/** The wards without WebGL: the more fires in the chosen year, the taller and darker the ward. Each one can be chosen. */
export default function WardModel({ fires, nightMode, onSelectWard }) {
  const { wards, wardId, year } = fires;
  const [near, setNear] = useState('');
  const byId = useMemo(() => new Map(wards.map((ward) => [ward.ward_id, ward])), [wards]);
  if (!year) return null;
  const count = (id) => byId.get(id)?.[yearProperty(year)] ?? 0;
  const outline = (id, name) => {
    const shape = shapes.find((item) => item.id === id);
    return shape && <path className={name} d={shape.top} transform={`translate(0 ${-rise(count(id))})`} aria-hidden="true" />;
  };
  return (
    <figure className="ward-model" aria-label="Glasgow wards">
      <svg viewBox={`${west} ${north} ${width} ${height}`}>
        {shapes.filter(({ id }) => byId.has(id)).map(({ id, top, wall }) => {
          const fill = wardFill(getForecastBand(count(id)), nightMode);
          return (
            <g key={id} onPointerEnter={() => setNear(id)} onPointerLeave={() => setNear('')} onClick={() => onSelectWard(id)}>
              <path className="ward-model-wall" d={wall(rise(count(id)))} style={{ '--ward': fill }} aria-hidden="true" />
              <path
                d={top} transform={`translate(0 ${-rise(count(id))})`} fill={fill}
                role="button" tabIndex={0} aria-pressed={id === wardId}
                aria-label={`${byId.get(id).ward_name}: ${count(id)} dwelling fires`}
                onFocus={() => setNear(id)}
                onBlur={() => setNear('')}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (!event.repeat) onSelectWard(id);
                }}
              />
            </g>
          );
        })}
        {outline(wardId, 'ward-model-chosen')}
        {outline(near, 'ward-model-near')}
      </svg>
    </figure>
  );
}
