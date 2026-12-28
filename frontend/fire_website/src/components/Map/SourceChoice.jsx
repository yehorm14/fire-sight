/** Sample or model data. Model is off, with the reason as its title, where there is none to show. */
export default function SourceChoice({ dataSource, modelLoaded, modelTitle, onSelect }) {
  return (
    <>
      <div className="explorer-source">
        <span id="data-source">Data source</span>
        <div className="city-places" role="group" aria-labelledby="data-source">
          <button type="button" className="city-button" aria-pressed={dataSource === 'mock'} onClick={() => onSelect('mock')}>Sample</button>
          <button
            type="button" className="city-button" aria-pressed={dataSource === 'model'} disabled={!modelLoaded} title={modelTitle}
            onClick={() => onSelect('model')}
          >
            Model
          </button>
        </div>
      </div>
      <p className="city-muted">
        {dataSource === 'model' ? 'Fire Sight forecasts use SFRS observations. Baseline scores use SIMD 2020.'
          : dataSource === 'mock' ? 'Sample figures are made up for demonstration.' : 'Checking forecast availability…'}
      </p>
    </>
  );
}
