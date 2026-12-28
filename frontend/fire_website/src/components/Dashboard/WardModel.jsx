import { useMemo, useState } from 'react';
import { describeValue, wardFill } from '../Map/wardAppearance';
import wardPaths from './overviewWardPaths.json';
import { wardShapes } from './wardShapes';

// The outlines come from backend/data/glasgow_wards.geojson (ONS 2024), keyed by ward ID.
const shapes = wardShapes(wardPaths);
const TALLEST = 39;
const west = Math.min(...shapes.map((shape) => shape.west));
const north = Math.min(...shapes.map((shape) => shape.north)) - TALLEST;
const width = Math.max(...shapes.map((shape) => shape.east)) - west;
const height = Math.max(...shapes.map((shape) => shape.south)) - north;

/** Glasgow's wards as a model on a table: the higher the number, the taller and darker the ward. Each one opens. */
export default function WardModel({ rows, annual, nightMode, onExplore }) {
  const [hovered, setHovered] = useState('');
  const [focused, setFocused] = useState('');
  const byId = useMemo(() => new Map(rows.map((row) => [row.ward.ward_id, row])), [rows]);
  const chosen = focused || hovered;
  const named = byId.get(chosen);
  const shape = shapes.find(({ id }) => id === chosen);
  // 40 fires, or a score of 80, stand as tall as the model gets.
  const rise = (value) => 5 + Math.min(1, (value ?? 0) / (annual ? 40 : 80)) * (TALLEST - 5);

  return (
    <figure className="overview-model" aria-label="Glasgow wards">
      <svg viewBox={`${west} ${north} ${width} ${height}`}>
        {shapes.map(({ id, top, wall }) => {
          const row = byId.get(id);
          const missing = row?.value == null;
          const up = rise(row?.value);
          const fill = missing ? undefined : wardFill(row.band, nightMode);
          return (
            <g
              key={id} className={missing ? 'overview-ward-unavailable' : undefined}
              onPointerEnter={(event) => {
                if (row && event.pointerType !== 'touch') setHovered(id);
              }}
              onPointerLeave={() => setHovered('')}
              onClick={row && (() => onExplore(id))}
            >
              <path className="overview-wall" d={wall(up)} style={{ '--ward': fill }} aria-hidden="true" />
              {row ? (
                <path
                  d={top} transform={`translate(0 ${-up})`} fill={fill}
                  className={missing ? 'overview-ward-unavailable' : undefined}
                  role="button" tabIndex={0} aria-label={`${row.ward.ward_name}: ${describeValue(row.value, annual)}. Open ward in explorer`}
                  onFocus={() => setFocused(id)}
                  onBlur={() => setFocused('')}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' && event.key !== ' ') return;
                    event.preventDefault();
                    if (!event.repeat) onExplore(id);
                  }}
                />
              ) : <path d={top} transform={`translate(0 ${-up})`} className="overview-ward-unavailable" aria-hidden="true" />}
            </g>
          );
        })}
        {named && (
          <path className="overview-ward-outline" d={shape.top} transform={`translate(0 ${-rise(named.value)})`} aria-hidden="true" />
        )}
      </svg>
      {named && (
        <p
          className="city-glass overview-ward-name" aria-hidden="true"
          style={{ '--x': ((shape.west + shape.east) / 2 - west) / width, top: `${(shape.north - rise(named.value) - north) / height * 100}%` }}
        >
          <strong>{named.ward.ward_name}</strong> {describeValue(named.value, annual)}
        </p>
      )}
    </figure>
  );
}
