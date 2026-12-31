/** Blue signs with a white picture, after British road signs, drawn here so that they need nothing from the street style. */
const BLUE = '#0b57b7';
const SIZE = 64;
const EDGE = 4;

/** On a 24 by 24 grid. */
const PICTURES = {
  fire: { fill: 'M2.5 9.5H14V8a1 1 0 0 1 1-1h3.6a1 1 0 0 1 .9.55l1.9 3.7c.1.2.1.3.1.5V16a1 1 0 0 1-1 1h-.6a2.6 2.6 0 0 0-5 0H9.6a2.6 2.6 0 0 0-5 0H3.5a1 1 0 0 1-1-1zM7.1 15.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM17.4 15.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM2 5.2h10.5v1.3H2zM2 7.4h10.5v1.3H2z', holes: 'M15.6 8.4h2.7l1.4 2.9h-4.1z' },
  hospital: { fill: 'M6 5h3.4v5.3h5.2V5H18v14h-3.4v-5.6H9.4V19H6z' },
  power: { fill: 'M13.8 2.8 5.6 13.4h5.2l-1 7.8 8.6-11h-5.4z' },
};

export const signId = (kind) => `sign-${kind}`;
export const SIGN_IDS = Object.keys(PICTURES).map(signId);

/** The ImageData of a sign, or null for an image that is not one. */
export function signImage(id) {
  const picture = PICTURES[id.replace(/^sign-/, '')];
  return picture && id.startsWith('sign-') ? drawSign(picture) : null;
}

/** A square sign with `picture`, { fill, holes? }: white on blue, or `inverse`, blue on white. */
export function drawSign(picture, { inverse = false } = {}) {
  const [ground, ink] = inverse ? ['#fff', BLUE] : [BLUE, '#fff'];
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const context = canvas.getContext('2d');
  const square = (inset, radius, color) => {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(inset, inset, SIZE - 2 * inset, SIZE - 2 * inset, radius);
    context.fill();
  };
  square(1, 16, ink);
  square(1 + EDGE, 12, ground);
  context.translate(9, 9);
  context.scale(46 / 24, 46 / 24);
  context.fillStyle = ink;
  context.fill(new Path2D(picture.fill));
  if (picture.holes) {
    context.fillStyle = ground;
    context.fill(new Path2D(picture.holes));
  }
  return context.getImageData(0, 0, SIZE, SIZE);
}
