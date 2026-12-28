import { getWardRiskBand, highDataZoneSummary } from '../../riskBands';
import { topBaselineWards } from '../../wardRanking';
import { wardFill, wardMeasure } from './wardAppearance';

/** The five highest baseline scores, and under them what the map shows for every ward. */
export default function WardRanking({ wards, selectedWardId, dataSource, forecast, lead, nightMode, onSelectWard }) {
  const ranked = topBaselineWards(wards);
  const model = dataSource === 'model';
  return (
    <>
      <p className="explorer-note">{model ? 'Top five by baseline vulnerability index' : 'Top five by baseline sample score'}</p>
      {ranked.length === 0 && <p>Ward scores are unavailable.</p>}
      <ol className="explorer-ranking">
        {ranked.map((ward) => {
          const band = getWardRiskBand(ward.risk_score);
          return (
            <li key={ward.ward_id}>
              <button
                type="button"
                aria-current={ward.ward_id === selectedWardId ? 'true' : undefined}
                aria-label={ward.ward_name + ', ' + ward.risk_score + ' out of 100, score band ' + band.label}
                aria-describedby={model ? `explorer-high-zones-${ward.ward_id}` : undefined}
                onClick={() => onSelectWard(ward.ward_id)}
              >
                <span className="explorer-swatch" style={{ backgroundColor: wardFill(band, nightMode) }} aria-hidden="true" />
                <span>
                  {ward.ward_name}
                  {model && <small className="explorer-note" id={`explorer-high-zones-${ward.ward_id}`}>{highDataZoneSummary(ward)}</small>}
                </span>
                <strong>{ward.risk_score}</strong>
              </button>
            </li>
          );
        })}
      </ol>
      {model && <p className="explorer-note">Scores are out of 100. A High DataZone scores 75 or more.</p>}
      <details>
        <summary>All wards in the current map view</summary>
        <ul className="explorer-ranking" aria-label="Ward map values">
          {wards.map((ward) => {
            const { band, value } = wardMeasure(ward, forecast, lead);
            return (
              <li key={ward.ward_id}>
                <strong>{ward.ward_name}</strong>
                <div>{value == null ? 'Unavailable' : forecast
                  ? `${value} dwelling fires · ${band.label}` : `${value}/100 · score band ${band.label}`}</div>
                {model && <small className="explorer-note">{highDataZoneSummary(ward)}</small>}
              </li>
            );
          })}
        </ul>
      </details>
    </>
  );
}
