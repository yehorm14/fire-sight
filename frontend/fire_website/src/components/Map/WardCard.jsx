import { projectionSummary, shortPeriodLabel } from '../../wardProjection';
import ColourKey from '../glass/ColourKey';
import WardSelect from '../glass/WardSelect';
import { keySteps, wardMeasure } from './wardAppearance';

/** The chosen ward, the number its colour stands for, and the key. Without a ward, the key and how to choose one. */
export default function WardCard({ wards, ward, forecastPeriod, selectedPeriod, dataSource, lead, nightMode, onSelectWard }) {
  const forecast = Boolean(forecastPeriod);
  const measure = ward && wardMeasure(ward, forecast, lead);
  const sample = dataSource === 'mock';
  const score = sample ? 'sample risk score' : 'baseline risk score';
  // A sample estimate has no colour on the map, so it stands under the score that has.
  const estimate = sample && ward && selectedPeriod && projectionSummary(ward.prediction, lead);
  const what = forecast
    ? <>dwelling fires <br /><b>forecast for</b> {shortPeriodLabel(forecastPeriod)}</>
    : <>{score} <br />out of 100</>;

  return (
    <div className="city-facts">
      <WardSelect wards={wards} wardId={ward?.ward_id ?? ''} whole="All Glasgow" onSelectWard={onSelectWard} />
      <p className="city-figure" data-testid="ward-figure">
        {ward ? <strong data-wide={measure.value > 99 || undefined}>{measure.value ?? '–'}</strong>
          : <span className="city-figure-hint">Pick a ward on the map</span>}{' '}
        <span>
          {ward && measure.value == null ? (forecast ? 'estimate unavailable' : 'score unavailable') : what}
          {estimate && <><br />{estimate.step.forecast} {estimate.units}</>}
        </span>
      </p>
      <ColourKey
        steps={keySteps(forecast, nightMode)} chosen={measure?.band.id} caption={forecast ? 'per ward' : 'of 100'}
        label={forecast ? 'Colours: fires per ward, forecast' : `Colours: ${score} out of 100`}
      />
    </div>
  );
}
