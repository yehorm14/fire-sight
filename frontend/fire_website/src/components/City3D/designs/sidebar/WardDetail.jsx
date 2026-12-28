import { useContext } from 'react';
import BlocksPanel from '../../BlocksPanel';
import { SourcesContext } from '../../credits/useSources';
import { yearLabel } from '../../fires/firesLayer';
import FloodLists from '../../flood/FloodLists';
import YearChart from './YearChart';

export default function WardDetail({ fires, nightMode, onBack, index, wardText, scenario, onShow }) {
  const { ward, year, counts } = fires;
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  return (
    <section className="sb-ward" aria-labelledby="sb-ward-name">
      <button type="button" className="sb-quiet sb-back" onClick={onBack}>
        <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M7 1L1 7l6 6" /></svg>
        All wards
      </button>
      <h2 id="sb-ward-name" tabIndex={-1}>{ward.ward_name}</h2>
      <p className="sb-figure" data-testid="ward-figure">
        <strong>{counts[fires.index]}</strong>
        {' '}dwelling fires {year.forecast ? 'forecast for' : 'observed in'} {yearLabel(year)}
      </p>
      <YearChart fires={fires} nightMode={nightMode} />
      {year.forecast && (
        <p className="city-muted">No uncertainty range is published for this forecast{issued ? ` (issued ${issued})` : ''}.</p>
      )}
      {scenario && (
        <div className="city-flood">
          <h3>{scenario.source_title}, {scenario.likelihood_label.toLowerCase()}</h3>
          <FloodLists scenario={scenario} wardText={wardText} onShow={onShow} />
        </div>
      )}
      <BlocksPanel ward={ward} index={index} wardText={wardText} onShow={onShow} />
    </section>
  );
}
