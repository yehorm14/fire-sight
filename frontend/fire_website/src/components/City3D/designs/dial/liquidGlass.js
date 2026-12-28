// The shared liquidGlass.js, changed to bend any outline, so that the dial and its plate are one piece of glass.
import { useEffect } from 'react';

const NS = 'http://www.w3.org/2000/svg';
const SOLID = '(prefers-reduced-transparency: reduce), (prefers-contrast: more)';

/** Only Chromium draws an SVG filter in backdrop-filter. Everywhere else the blur set in CSS stays. */
const canBend = () => Boolean(navigator.userAgentData?.brands?.some(({ brand }) => brand === 'Chromium'))
  && !window.matchMedia?.(SOLID).matches;

/** How deep a point lies inside a rounded box centred on 0, 0. Negative outside it. */
export function depthInBox(x, y, width, height, radius) {
  const cornerX = Math.abs(x) - (width / 2 - radius);
  const cornerY = Math.abs(y) - (height / 2 - radius);
  return radius - Math.hypot(Math.max(cornerX, 0), Math.max(cornerY, 0)) - Math.min(Math.max(cornerX, cornerY), 0);
}

const pill = (x, y, width, height) => depthInBox(x - width / 2, y - height / 2, width, height, Math.min(width, height) / 2);

// A true quarter round is upright at its edge, where the map would break up into single dots.
const STEEPEST = .95;
const FULL = 1 - Math.sqrt(1 - STEEPEST ** 2);

/** How far each point pushes what lies behind it: red moves x, green moves y, 128 is still. */
function bendMap(width, height, depth, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const x = column + .5;
      const y = row + .5;
      // 1 at the edge and 0 where the glass is flat, over a quarter-round rim.
      const slope = STEEPEST * Math.min(1, Math.max(0, 1 - depth(x, y, width, height) / rim));
      const bend = (1 - Math.sqrt(1 - slope * slope)) / FULL;
      const inX = depth(x + .5, y, width, height) - depth(x - .5, y, width, height);
      const inY = depth(x, y + .5, width, height) - depth(x, y - .5, width, height);
      // Under 1 where two edges meet, so that the bend fades there instead of leaving a seam.
      const length = Math.max(1, Math.hypot(inX, inY));
      const at = (row * width + column) * 4;
      image.data[at] = 128 + (inX / length) * bend * 127;
      image.data[at + 1] = 128 + (inY / length) * bend * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/**
 * Makes the element a thick piece of glass: the map behind it bends within `rim` px of its edge.
 * `id` must be unique on the page. `depth(x, y, width, height)` gives the outline, a pill when left out, and
 * must stay the same function between renders.
 */
export function useLiquidGlass(ref, { id, depth = pill, rim = 18, strength = 50, blur = 1 }) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !canBend()) return undefined;
    let svg;
    const draw = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !height) return;
      svg?.remove();
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', 0);
      svg.setAttribute('height', 0);
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      // The last blur takes the stair steps off lines that the rim stretches.
      svg.innerHTML = `<filter id="${id}" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${bendMap(width, height, depth, rim)}" x="0" y="0" width="${width}" height="${height}" result="bend"/>
        <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>
        <feDisplacementMap in="soft" in2="bend" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/>
        <feGaussianBlur stdDeviation=".7"/></filter>`;
      document.body.append(svg);
      element.style.backdropFilter = `url("#${id}")`;
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => {
      observer.disconnect();
      svg?.remove();
      element.style.backdropFilter = '';
    };
  }, [ref, id, depth, rim, strength, blur]);
}
