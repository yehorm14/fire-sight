const MESSAGES = {
  unsupported: ['3D is not available in this browser',
    'This browser or device does not provide WebGL2, which the 3D map needs. Turned off hardware acceleration can cause this.'],
  failed: ['The 3D map could not start', 'Something went wrong while the map was starting.'],
  lost: ['The 3D map stopped', 'The browser took back the graphics memory the map was using.'],
};

export default function MapFallback({ reason, wardId, onReload = () => window.location.reload() }) {
  const [title, text] = MESSAGES[reason];
  return (
    <div className="city-fallback" role={reason === 'unsupported' ? undefined : 'alert'}>
      <h2>{title}</h2>
      <p>{text} The figures and lists on this page still work.</p>
      <p><a href={`/?view=map&ward=${wardId}`}>Open this ward on the ward map</a></p>
      {reason !== 'unsupported' && <button type="button" className="city-button" onClick={onReload}>Reload 3D map</button>}
    </div>
  );
}
