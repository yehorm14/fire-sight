import { useState } from 'react';
import { hundredths, number, sharesOf } from './record';

const ACROSS = 3;
const place = (at) => (at === 9 ? 'the riskiest tenth' : at === 0 ? 'the tenth ranked lowest' : `tenth ${at + 1} of 10, counted from the lowest`);

/** The dots of one tenth of areas: forecast and happened, happened beyond the forecast, and forecast but happened elsewhere. */
function Dots({ happened, forecast }) {
  return Array.from({ length: Math.max(happened, forecast) }, (_, dot) => (
    <i key={dot} className={dot >= happened ? 'record-missing' : dot >= forecast ? 'record-extra' : undefined} />
  ));
}

/** A hundred dots, one for each hundredth of a year's fires, in the tenth of areas where they happened, against where they were forecast. */
export default function HundredFires({ line, what, year }) {
  const [over, setOver] = useState(9);
  const happened = hundredths(line.tenths_fires);
  const dealt = hundredths(line.tenths_forecast);
  const forecast = sharesOf(line.tenths_forecast);
  const real = sharesOf(line.tenths_fires);
  const rows = Math.ceil(Math.max(...happened, ...dealt) / ACROSS);
  return (
    <figure className="record-hundred">
      <figcaption>Of every 100 {what} in {year}, where they happened</figcaption>
      <div className="record-dots" style={{ '--rows': rows }} aria-hidden="true">
        {happened.map((dots, at) => (
          <div key={at} className={`record-column${at === 9 ? ' record-top' : ''}${at === over ? ' record-over' : ''}`} onPointerEnter={() => setOver(at)}>
            <div className="record-stack"><Dots happened={dots} forecast={dealt[at]} /></div>
            <span>{dots}</span>
          </div>
        ))}
      </div>
      <div className="record-ends" aria-hidden="true"><span>Tenth of areas ranked lowest</span><span>Riskiest tenth</span></div>
      <ul className="record-key" aria-hidden="true">
        <li><i className="record-key-dot" /><i className="record-key-dot record-fire" />as forecast</li>
        <li><i className="record-key-dot record-extra" />more than forecast</li>
        <li><i className="record-key-dot record-missing" />forecast here, happened elsewhere</li>
      </ul>
      <p className="record-readout" aria-hidden="true">
        In {place(over)}: {number(line.tenths_fires[over])} {what}, {real[over].toFixed(1)}% of all. Forecast: {forecast[over].toFixed(1)}%.
      </p>
      <details>
        <summary>The numbers as a table</summary>
        <table>
          <thead><tr><th scope="col">Tenth of areas</th><th scope="col">Forecast</th><th scope="col">Happened</th></tr></thead>
          <tbody>
            {real.map((share, at) => (
              <tr key={at}><th scope="row">{at === 0 ? '1, ranked lowest' : at === 9 ? '10, riskiest' : at + 1}</th><td>{forecast[at].toFixed(1)}%</td><td>{share.toFixed(1)}%</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
