import RiskKey from './RiskKey';
import { CHANCE_BANDS } from './outlook';
import { COUNCIL_BANDS, countLabel, nationName } from './ukRisk';

/** What UkFigure.jsx says for a year ahead: the chance of being among the riskiest, the fires to expect, and how far to trust them. */
export default function AheadFigure({ uk, nightMode }) {
  const { council, area, nation, measure, near, ahead, outlook } = uk;
  const figures = ahead.council;
  const lead = outlook.nations[council.nation].leads[outlook.ahead.indexOf(ahead.years)];
  return (
    <>
      <p className="city-figure" data-testid="uk-figure">
        {figures ? <strong>{figures.chance}<small>%</small></strong> : <strong aria-hidden="true">…</strong>}{' '}
        <span>of the areas in {council.name} likely in the riskiest tenth of {nationName(council.nation)} in {ahead.year}</span>
      </p>
      {near
        ? <RiskKey list={CHANCE_BANDS} value={area && ahead.of(area.area)?.chance} nightMode={nightMode} label="Colours: an area’s chance to be in the riskiest tenth" caption="chance" />
        : <RiskKey list={COUNCIL_BANDS} value={figures?.chance} nightMode={nightMode} label="Colours: share of a council’s areas likely in the riskiest tenth" caption="of areas" />}
      <div className="uk-words">
        {figures ? (
          <p>
            {countLabel(figures.expected)} {nation.accuracy[measure].what} expected in {ahead.year},
            {' '}likely {countLabel(figures.low)} to {countLabel(figures.high)}.{near && !area && ' Press an area for its own number.'}
          </p>
        ) : <p role="status">Loading the years ahead…</p>}
        <p>
          {lead > outlook.tested_to
            ? <><b>A rough guide:</b> small areas could be tested {outlook.tested_to} years ahead at most, and this is further.</>
            : 'Forecasts this far ahead were tested on past years.'}
          {' '}It does not say that a building will burn.
        </p>
      </div>
    </>
  );
}
