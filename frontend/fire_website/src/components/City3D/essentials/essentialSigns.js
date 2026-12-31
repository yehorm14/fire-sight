import { drawSign } from '../sites/signs';

/** On a 24 by 24 grid. White with a blue picture, the other way round from fire stations, which must stand out. */
const PICTURES = {
  care: { fill: 'M12 2.8 2 11.2h2.8V21h14.4v-9.8H22z', holes: 'M12 18.6l-4-3.9a2.4 2.4 0 0 1 4-2.7 2.4 2.4 0 0 1 4 2.7z' },
  school: { fill: 'M12 4.5 1 9.8l11 5.3 11-5.3zM5.6 13.4v4.2c0 1.4 2.9 2.6 6.4 2.6s6.4-1.2 6.4-2.6v-4.2L12 16.6zM20.6 11.6h1.6v6h-1.6z' },
  ambulance: {
    fill: 'M1.5 6.5a1 1 0 0 1 1-1H14a1 1 0 0 1 1 1V9h3.6a1 1 0 0 1 .8.4l2.9 3.8c.1.2.2.4.2.6V17a1 1 0 0 1-1 1h-.6a2.6 2.6 0 0 0-5 0H9.1a2.6 2.6 0 0 0-5 0H2.5a1 1 0 0 1-1-1zM6.6 16.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18.4 16.6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
    holes: 'M7.2 7.3h2.2v2.2h2.2v2.2H9.4v2.2H7.2v-2.2H5V9.5h2.2zM16.3 10.5h1.9l1.9 2.6h-3.8z',
  },
  fuel: {
    fill: 'M4 5a2 2 0 0 1 2-2h6.5a2 2 0 0 1 2 2v14h1V21H3v-2h1zM15.5 11h.8a2 2 0 0 1 2 2v3.5a.7.7 0 0 0 1.4 0V10l-2.7-2.7 1.2-1.2 2.9 2.9c.3.3.4.6.4 1v6.5a2.5 2.5 0 0 1-5 0V13h-1z',
    holes: 'M6.2 5.4h6v4.8h-6z',
  },
  battery: { fill: 'M8.8 2.5h6.4v2H17a1.8 1.8 0 0 1 1.8 1.8v13.4a1.8 1.8 0 0 1-1.8 1.8H7a1.8 1.8 0 0 1-1.8-1.8V6.3A1.8 1.8 0 0 1 7 4.5h1.8z', holes: 'M13.4 7 8 13.8h3.4l-.8 5.2 5.4-7h-3.5z' },
  flats: { fill: 'M6 2.5h12a1 1 0 0 1 1 1V21.5H5V3.5a1 1 0 0 1 1-1z', holes: 'M7.8 5h2.6v2.6H7.8zM13.6 5h2.6v2.6h-2.6zM7.8 9.6h2.6v2.6H7.8zM13.6 9.6h2.6v2.6h-2.6zM7.8 14.2h2.6v2.6H7.8zM13.6 14.2h2.6v2.6h-2.6zM10.7 18.4h2.6v3.1h-2.6z' },
};
const START = 'essential-';

export const ESSENTIAL_SIGNS = Object.keys(PICTURES).map((kind) => START + kind);

/** The ImageData of a sign, or null for an image that is not one of these. */
export function essentialImage(id) {
  const picture = id.startsWith(START) ? PICTURES[id.slice(START.length)] : null;
  return picture ? drawSign(picture, { inverse: true }) : null;
}
