import { depthInBox } from './liquidGlass';

export const START = 220; // Degrees clockwise from the top. The ring is open at the bottom, like a gauge.
export const SWEEP = 280;
const LAP = 14; // How far the plate reaches into the round glass.
const NECK = 16; // The radius of the curve where they join.
const PLATE_CORNER = 26;

/** A round lens with the ward's plate melted into its foot: every measure in px, and one outline for both. */
export function dialShape({ size, plate, plateHeight, pupil, inner, outer }) {
  const radius = size / 2;
  const width = Math.max(size, plate);
  const middle = width / 2;
  const plateTop = size - LAP;
  const height = plateTop + plateHeight;
  // The neck is a small circle that touches the lens and the top of the plate from outside.
  const down = plateTop - NECK - radius;
  const across = Math.sqrt((radius + NECK) ** 2 - down ** 2);
  const touchX = (across * radius) / (radius + NECK);
  const touchY = radius + (down * radius) / (radius + NECK);
  const side = plate / 2;
  const c = PLATE_CORNER;
  const path = `M${middle - touchX} ${touchY}A${radius} ${radius} 0 1 1 ${middle + touchX} ${touchY}`
    + `A${NECK} ${NECK} 0 0 0 ${middle + across} ${plateTop}H${middle + side - c}a${c} ${c} 0 0 1 ${c} ${c}`
    + `V${height - c}a${c} ${c} 0 0 1 ${-c} ${c}H${middle - side + c}a${c} ${c} 0 0 1 ${-c} ${-c}`
    + `V${plateTop + c}a${c} ${c} 0 0 1 ${c} ${-c}H${middle - across}A${NECK} ${NECK} 0 0 0 ${middle - touchX} ${touchY}Z`;
  const depth = (x, y) => {
    const lens = radius - Math.hypot(x - middle, y - radius);
    const foot = depthInBox(x - middle, y - plateTop - plateHeight / 2, plate, plateHeight, c);
    const mix = Math.max(NECK - Math.abs(lens - foot), 0) / NECK;
    return Math.max(lens, foot) + (mix * mix * NECK) / 4;
  };
  // Everything but the shape, so that the shadow is not seen through the glass.
  const around = `M-60-60H${width + 60}V${height + 60}H-60Z${path}`;
  return { radius, width, middle, plateTop, height, plate, plateHeight, pupil, inner, outer, path, around, depth };
}

export function pointAt({ middle, radius }, degrees, distance) {
  const turn = (degrees * Math.PI) / 180;
  return [middle + distance * Math.sin(turn), radius - distance * Math.cos(turn)];
}

/** A piece of the ring, as a closed path. `pad` is taken off each side in px, so that gaps have even sides. */
export function ringPiece(shape, from, to, inner, outer, pad = 0) {
  const trim = (distance) => (pad / distance) * (180 / Math.PI);
  const point = (degrees, distance) => pointAt(shape, degrees, distance).map((value) => value.toFixed(2)).join(' ');
  const large = to - from > 180 ? 1 : 0;
  return `M${point(from + trim(outer), outer)}A${outer} ${outer} 0 ${large} 1 ${point(to - trim(outer), outer)}`
    + `L${point(to - trim(inner), inner)}A${inner} ${inner} 0 ${large} 0 ${point(from + trim(inner), inner)}Z`;
}

/** Which of `count` steps lies under a point given from the middle of the ring, or null in the gap at its foot. */
export function stepUnder(x, y, count) {
  const along = ((Math.atan2(x, -y) * 180) / Math.PI - START + 720) % 360;
  return along > SWEEP ? null : Math.min(count - 1, Math.floor((along / SWEEP) * count));
}
