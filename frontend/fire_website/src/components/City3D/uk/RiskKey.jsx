import ColourKey from '../../glass/ColourKey';
import { bandOf, keyOf } from './ukRisk';

/** What the colours of the areas or the councils mean, with the band of `value` marked. */
export default function RiskKey({ list, value, nightMode, label, caption }) {
  return <ColourKey steps={keyOf(list, nightMode)} chosen={bandOf(list, value)?.id} chosenLabel="the one described" caption={caption} label={label} />;
}
