import { createPortal } from 'react-dom';
import { patternPaths, patternSize, wardBands, wardFill, wardFillOpacity } from './wardAppearance';

export function TextureStroke({ band }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={band.texture ?? patternPaths[band.id]} stroke="#0f172a" strokeWidth="3" />
      <path d={band.texture ?? patternPaths[band.id]} stroke="#fff" strokeWidth="1.25" />
    </g>
  );
}

export default function WardPatterns({ svg, patternId, forecast, nightMode }) {
  if (!svg) return null;
  return createPortal(
    <defs>
      {wardBands(forecast).map((band) => (
        <pattern key={band.id} id={patternId + band.id} width={patternSize} height={patternSize} patternUnits="userSpaceOnUse">
          <rect width={patternSize} height={patternSize} fill={wardFill(band, nightMode)} opacity={wardFillOpacity} />
          <TextureStroke band={band} />
        </pattern>
      ))}
    </defs>,
    svg,
  );
}
