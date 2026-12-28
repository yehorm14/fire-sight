import { keepFocus } from './keepFocus';

/** Loading and error text for one layer's panel; other states show the children. */
export default function LayerStatus({ status, error, onRetry, loading = 'Loading…', children = null }) {
  // Not a live region: a panel reloads on every ward change, and each would be announced.
  if (status === 'loading') return <p>{loading}</p>;
  if (status !== 'error') return children;
  return (
    <div role="alert">
      <p>{error}</p>
      {onRetry && (
        <button
          type="button"
          className="city-button"
          onClick={(event) => {
            keepFocus(event.currentTarget, 'section, details');
            onRetry();
          }}
        >
          Retry
        </button>
      )}
    </div>
  );
}
