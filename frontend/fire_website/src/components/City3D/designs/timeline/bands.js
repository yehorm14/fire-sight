import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';

// The two darkest steps take white text, the two palest dark text, day and night.
const DARK = new Set(['middle', 'more']);

const look = (band, nightMode) => ({
  '--bar': wardFill(band, nightMode),
  '--on-bar': DARK.has(band.id) ? '#fff' : '#23211f',
  '--bar-shade': DARK.has(band.id) ? '#000' : '#fff',
});

/** The colours of a count: the ward's own colour on the map, and text that reads on it. */
export const countLook = (count, nightMode) => look(getForecastBand(count), nightMode);

/** The steps of the colour key, pale to dark. */
export const keySteps = (nightMode) => wardBands(true).filter(({ dashed }) => !dashed)
  .map((band) => ({ id: band.id, label: band.label, look: look(band, nightMode) }));

/** "FY 2025/26" without the FY, for where the years stand side by side. */
export const shortYear = ({ year }) => `${year.slice(0, 5)}${year.slice(7)}`;
