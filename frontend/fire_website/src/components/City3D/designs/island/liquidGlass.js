import { useEffect } from 'react';

// From ../shared/liquidGlass.js, cut into nine parts like a stretchable button: the corners and the four edges
// are drawn once, and a new size only moves and stretches them. So a pane can grow without a new bend map.

const NS = 'http://www.w3.org/2000/svg';
const SOLID = '(prefers-reduced-transparency: reduce), (prefers-contrast: more)';

/** Only Chromium draws an SVG filter in backdrop-filter. Everywhere else the blur set in CSS stays. */
const canBend = () => Boolean(navigator.userAgentData?.brands?.some(({ brand }) => brand === 'Chromium'))
  && !window.matchMedia?.(SOLID).matches;

/** One part of the rim as a picture: red pushes along x, green along y, 128 is still. */
function part(width, height, sideX, sideY, corner, radius, rim) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      // How far in from the pane's own two edges this point is. An edge part has only one.
      const inX = sideX < 0 ? x + .5 : sideX > 0 ? width - x - .5 : corner;
      const inY = sideY < 0 ? y + .5 : sideY > 0 ? height - y - .5 : corner;
      const pastX = radius - inX;
      const pastY = radius - inY;
      const round = pastX > 0 && pastY > 0;
      const reach = Math.hypot(pastX, pastY);
      const depth = round ? radius - reach : Math.min(inX, inY);
      const slope = Math.min(1, Math.max(0, 1 - depth / rim));
      const bend = 1 - Math.sqrt(1 - slope * slope);
      const towardsX = round ? pastX / (reach || 1) : Number(inX < inY);
      const towardsY = round ? pastY / (reach || 1) : Number(inX >= inY);
      const at = (y * width + x) * 4;
      image.data[at] = 128 - sideX * towardsX * bend * 127;
      image.data[at + 1] = 128 - sideY * towardsY * bend * 127;
      image.data[at + 2] = 128;
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

const SIDES = [-1, 0, 1];
const PARTS = SIDES.flatMap((y) => SIDES.map((x) => [x, y])).filter(([x, y]) => x || y);

/**
 * Makes an empty element a thick pane of glass: what lies behind it bends at the rim and is blurred by `blur`.
 * `id` must be unique on the page. The element may change size at any time.
 */
export function useLiquidGlass(ref, { id, radius, rim, strength, blur }) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !canBend()) return undefined;
    const corner = Math.ceil(Math.max(radius, rim));
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', 0);
    svg.setAttribute('height', 0);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.innerHTML = `<filter id="${id}" x="0" y="0" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feFlood flood-color="rgb(128,128,128)" result="flat"/>
      ${PARTS.map(([x, y], at) => `<feImage result="p${at}" preserveAspectRatio="none" href="${part(x ? corner : 1, y ? corner : 1, x, y, corner, radius, rim)}"/>`).join('')}
      <feMerge result="bend"><feMergeNode in="flat"/>${PARTS.map((_, at) => `<feMergeNode in="p${at}"/>`).join('')}</feMerge>
      <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" result="soft"/>
      <feDisplacementMap in="soft" in2="bend" scale="${strength}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
    const filter = svg.firstChild;
    const images = [...svg.querySelectorAll('feImage')];
    document.body.append(svg);
    const place = () => {
      const size = [element.offsetWidth, element.offsetHeight];
      if (size.some((length) => length < corner * 2)) return;
      const spot = (side, length) => (side < 0 ? [0, corner] : side > 0 ? [length - corner, corner] : [corner, length - corner * 2]);
      const set = (node, names, values) => names.forEach((name, at) => node.setAttribute(name, values[at]));
      set(filter, ['width', 'height'], size);
      PARTS.forEach(([x, y], at) => {
        set(images[at], ['x', 'width'], spot(x, size[0]));
        set(images[at], ['y', 'height'], spot(y, size[1]));
      });
    };
    place();
    element.style.backdropFilter = `url("#${id}")`;
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => {
      observer.disconnect();
      svg.remove();
      element.style.backdropFilter = '';
    };
  }, [ref, id, radius, rim, strength, blur]);
}
