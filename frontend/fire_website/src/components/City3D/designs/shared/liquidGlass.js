import { useEffect } from 'react';

const NS = 'http://www.w3.org/2000/svg';
const SOLID = '(prefers-reduced-transparency: reduce), (prefers-contrast: more)';

/** Only Chromium draws an SVG filter in backdrop-filter. Everywhere else the blur set in CSS stays. */
const canBend = () => Boolean(navigator.userAgentData?.brands?.some(({ brand }) => brand === 'Chromium'))
  && !window.matchMedia?.(SOLID).matches;

/** How far each point of a rounded pane pushes what lies behind it: red moves x, green moves y, 128 is still. */
function bendMap(width, height, radius, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x + .5 - width / 2;
      const dy = y + .5 - height / 2;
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
      const slope = Math.max(0, 1 - depth / rim);
      const bend = 1 - Math.sqrt(1 - slope * slope);
      const at = (y * width + x) * 4;
      image.data[at] = 128 - towardsX * bend * 127;
      image.data[at + 1] = 128 - towardsY * bend * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/**
 * Makes the element a thick pane of glass: the map behind it bends at the rim and is blurred by `blur`.
 * `id` must be unique on the page. `radius` is the corner in px, or half the height when left out.
 */
export function useLiquidGlass(ref, { id, radius, rim = 28, strength = 70, blur = 2 }) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !canBend()) return undefined;
    let svg;
    const draw = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (!width || !height) return;
      const corner = Math.min(radius ?? height / 2, width / 2, height / 2);
      svg?.remove();
      svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('width', 0);
      svg.setAttribute('height', 0);
      svg.setAttribute('aria-hidden', 'true');
      svg.style.position = 'absolute';
      svg.innerHTML = `<filter id="${id}" x="0" y="0" width="${width}" height="${height}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${bendMap(width, height, corner, rim)}" x="0" y="0" width="${width}" height="${height}" result="bend"/>
        <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>
        <feDisplacementMap in="soft" in2="bend" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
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
  }, [ref, id, radius, rim, strength, blur]);
}
