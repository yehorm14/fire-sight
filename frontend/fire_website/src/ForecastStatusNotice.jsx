import { keepFocus } from './components/City3D/keepFocus';
import { SERVER_WAKE_HINT } from './useApiResource';

export default function ForecastStatusNotice({ result, className }) {
  if (result.status === 'error') {
    return (
      <p className={className} role="status">
        Couldn’t reach the forecast service.{' '}
        <button
          type="button"
          className="overview-link-button"
          onClick={(event) => {
            // The explorer's heading shows only when focused, and this notice can cover it there.
            keepFocus(event.currentTarget, '.overview, .ward-map-explorer', '.overview h1, .map-options-opener');
            result.retry();
          }}
        >
          Retry
        </button>
      </p>
    );
  }
  return result.waking ? <p className={className} role="status">{SERVER_WAKE_HINT}</p> : null;
}
