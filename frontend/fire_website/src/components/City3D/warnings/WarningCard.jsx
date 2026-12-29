import PickCard from '../PickCard';
import { changedLabel, levelOf } from './warnings';
import './warnings.css';

/** One warning in force, in the words of the Environment Agency. On a phone they open on a press, so that the area shows. */
export default function WarningCard({ warning, areaFailed = false, compact = false, onClose }) {
  const { name, means } = levelOf(warning.level);
  const changed = changedLabel(warning.changed);
  return (
    <PickCard title={warning.name} onClose={onClose}>
      <p><b>{name}: {means}.</b></p>
      {(warning.water || warning.county) && <p>{[warning.water, warning.county].filter(Boolean).join('. ')}.</p>}
      {warning.message && (
        <details key={warning.code} open={!compact}>
          <summary>The agency’s message</summary>
          <div className="warnings-message">{warning.message}</div>
        </details>
      )}
      <p className="city-muted">From the Environment Agency{changed && `, ${changed}`}. {areaFailed ? 'The outline of where it applies could not load.' : 'The blue area is where it applies.'}</p>
      <p className="warnings-help">
        <a href="https://check-for-flooding.service.gov.uk/" target="_blank" rel="noreferrer">Check for flooding on GOV.UK</a> before
        you act. In an emergency call 999.
      </p>
    </PickCard>
  );
}
