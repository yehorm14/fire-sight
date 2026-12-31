import WardModel from './ward/WardModel';

const MESSAGES = {
  unsupported: ['The full map is not available in this browser',
    'This browser or device does not provide WebGL2, which the full map needs. Turned off hardware acceleration can cause this.'],
  failed: ['The map could not start', 'Something went wrong while the map was starting.'],
  lost: ['The map stopped', 'The browser took back the graphics memory the map was using.'],
};

/** What stands where the map would be: a plain model of the wards, which every browser can draw. */
export default function MapFallback({ reason, fires, nightMode, onSelectWard, onReload = () => window.location.reload() }) {
  const [title, text] = MESSAGES[reason];
  return (
    <div className="city-fallback" role={reason === 'unsupported' ? undefined : 'alert'}>
      <h2>{title}</h2>
      <p>{text} Choose a ward here instead. The figures and lists still work.</p>
      {reason !== 'unsupported' && <button type="button" className="city-button" onClick={onReload}>Reload the map</button>}
      <WardModel fires={fires} nightMode={nightMode} onSelectWard={onSelectWard} />
    </div>
  );
}
