import ColourKey from '../../glass/ColourKey';
import { keySteps } from '../../Map/wardAppearance';

/** What the map's colours mean, with the chosen ward's step (`band`) marked. Striped for a forecast year, as the map is. */
export default function FiresLegend({ year, band, nightMode }) {
  return (
    <ColourKey
      steps={keySteps(true, nightMode)} chosen={band.id} striped={year.forecast} caption="per ward"
      label={`Colours: fires per ward${year.forecast ? ', forecast' : ''}`}
    />
  );
}
