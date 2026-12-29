/** The yellow plate with a black H that stands beside a British hydrant, drawn here so that it needs no street style. */
export const HYDRANT_SIGN = 'hydrant-plate';
const [WIDTH, HEIGHT] = [44, 52];

export function hydrantImage(id) {
  if (id !== HYDRANT_SIGN) return null;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  const plate = (inset, radius, color) => {
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(inset, inset, WIDTH - 2 * inset, HEIGHT - 2 * inset, radius);
    context.fill();
  };
  plate(1, 8, '#1a1a1a');
  plate(4, 5, '#ffd500');
  context.fillStyle = '#1a1a1a';
  context.fillRect(12, 12, 6, 28);
  context.fillRect(26, 12, 6, 28);
  context.fillRect(12, 23, 20, 6);
  return context.getImageData(0, 0, WIDTH, HEIGHT);
}
