import { getForecastBand } from '../../../../forecastBands';
import { wardBands, wardFill } from '../../../Map/wardAppearance';

export const keyBands = wardBands(true).filter(({ dashed }) => !dashed);
/** The ward colour of a count on the map, for `style`. */
export const barStyle = (count, nightMode) => ({ '--bar': wardFill(getForecastBand(count), nightMode) });
/** Forecasts are striped everywhere. */
export const striped = (forecast) => (forecast ? ' sb-striped' : '');
