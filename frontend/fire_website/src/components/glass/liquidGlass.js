import { useEffect } from 'react';

const NS = 'http://www.w3.org/2000/svg';
const SOLID = '(prefers-reduced-transparency: reduce), (prefers-contrast: more)';

/** Only Chromium draws an SVG filter in backdrop-filter. Everywhere else the glass set in CSS stays. */
export const canBend = () => Boolean(navigator.userAgentData?.brands?.some(({ brand }) => brand === 'Chromium'))
  && !window.matchMedia?.(SOLID).matches;

const ramp = (value, from, to) => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

/**
 * How far each point of the pane pushes what lies behind it: red moves x, green moves y, 128 is still.
 * Blue is how flat the glass is there, which decides where it is blurred for the text.
 */
function bendMap({ width, height, corners, rim, strength, zoom, lift, base }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  // A magnifying pane needs a longer reach than its rim. Both share the one scale of the filter.
  const wider = 1 - 1 / zoom;
  const taller = 1 - 1 / lift;
  const reach = strength + Math.max((width / 2) * wider, height * Math.max(base, 1 - base) * taller);
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + .5 - width / 2;
      const dy = y + .5 - height / 2;
      const radius = Math.min(dy < 0 ? (dx < 0 ? topLeft : topRight) : (dx < 0 ? bottomLeft : bottomRight), width / 2, height / 2);
      const cornerX = Math.abs(dx) - (width / 2 - radius);
      const cornerY = Math.abs(dy) - (height / 2 - radius);
      const fromCorner = Math.hypot(Math.max(cornerX, 0), Math.max(cornerY, 0));
      const depth = radius - fromCorner - Math.min(Math.max(cornerX, cornerY), 0);
      let towardsX = 0;
      let towardsY = 0;
      if (cornerX > 0 && cornerY > 0) {
        towardsX = (Math.sign(dx) * cornerX) / (fromCorner || 1);
        towardsY = (Math.sign(dy) * cornerY) / (fromCorner || 1);
      } else if (cornerX > cornerY) towardsX = Math.sign(dx);
      else towardsY = Math.sign(dy);
      // 1 at the edge and 0 where the glass is flat, over a quarter-round rim.
      const slope = Math.max(0, 1 - Math.max(depth, 0) / rim);
      // Never folds the picture back on itself while the strength is at most half the rim.
      const bend = slope * slope * strength;
      const moveX = -towardsX * bend - dx * wider;
      const moveY = -towardsY * bend - (y + .5 - base * height) * taller;
      const at = (y * width + x) * 4;
      image.data[at] = 128 + (moveX / reach) * 127;
      image.data[at + 1] = 128 + (moveY / reach) * 127;
      image.data[at + 2] = ramp(depth, rim * .35, rim) * 255;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  // The filter moves by scale * (colour - .5), and 127 of 255 steps are one reach.
  return { href: canvas.toDataURL(), scale: (reach * 255) / 127 };
}

/**
 * Makes the element a thick pane of clear glass, with the corners of its CSS. What is behind it bends at the rim, by
 * up to `strength` px over `rim` px, and is blurred there by `edge` and further in, under the text, by `blur`.
 * `zoom` widens what is behind the pane from its middle, and `lift` heightens it from the height `base` (0 top,
 * 1 bottom). Moving the pane is free; a new size draws a new map.
 */
export function useLiquidGlass(ref, { id, rim = 22, strength = 11, blur = 4, zoom = 1, lift = 1, base = .5, edge = .5 }) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !canBend()) return undefined;
    let svg;
    const draw = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !height) return;
      const style = getComputedStyle(element);
      const corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((corner) => parseFloat(style[`border${corner}Radius`]));
      const { href, scale } = bendMap({ width, height, corners, rim, strength, zoom, lift, base });
      svg?.remove();
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', 0);
      svg.setAttribute('height', 0);
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      svg.innerHTML = `<filter id="${id}" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${href}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" result="map"/>
        <feDisplacementMap in="SourceGraphic" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="bent"/>
        <feGaussianBlur in="bent" stdDeviation="${edge}" result="clear"/>${blur ? `
        <feGaussianBlur in="bent" stdDeviation="${blur}" result="soft"/>
        <feColorMatrix in="map" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 1 0 0" result="flat"/>
        <feComposite in="soft" in2="flat" operator="in" result="middle"/>
        <feMerge><feMergeNode in="clear"/><feMergeNode in="middle"/></feMerge>` : ''}</filter>`;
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
  }, [ref, id, rim, strength, blur, zoom, lift, base, edge]);
}
