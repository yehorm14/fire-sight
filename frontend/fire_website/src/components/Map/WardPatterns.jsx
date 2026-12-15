import { Fragment } from 'react';
import { createPortal } from 'react-dom';
import { patternPaths, patternSize, wardBands, wardFill, wardFillOpacity } from './wardAppearance';

const concentrationSize = 42;

export function TextureStroke({ band }) {
  const path = band.texture ?? patternPaths[band.id];
  return <DualStroke path={path} />;
}

export function ConcentrationMark() {
  return <DualStroke path="M3 2v10m8-10v10M3 7h8" />;
}

function DualStroke({ path }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={path} stroke="#0f172a" strokeWidth="3" />
      <path d={path} stroke="#fff" strokeWidth="1.25" />
    </g>
  );
}

export default function WardPatterns({ svg, patternId, forecast, nightMode, patterned, showConcentration }) {
  if (!svg) return null;
  return createPortal(
    <defs>
      {wardBands(forecast).map((band) => {
        const id = patternId + band.id;
        const color = wardFill(band, nightMode);
        return (
          <Fragment key={band.id}>
            {patterned && (
              <pattern id={id} width={patternSize} height={patternSize} patternUnits="userSpaceOnUse">
                <rect width={patternSize} height={patternSize} fill={color} opacity={wardFillOpacity} />
                <TextureStroke band={band} />
              </pattern>
            )}
            {showConcentration && (
              <pattern id={id + '-concentration'} width={concentrationSize} height={concentrationSize} patternUnits="userSpaceOnUse">
                <rect width={concentrationSize} height={concentrationSize}
                  fill={patterned ? `url(#${id})` : color} opacity={patterned ? 1 : wardFillOpacity} />
                <g transform="translate(14 14)"><ConcentrationMark /></g>
              </pattern>
            )}
          </Fragment>
        );
      })}
    </defs>,
    svg,
  );
}
