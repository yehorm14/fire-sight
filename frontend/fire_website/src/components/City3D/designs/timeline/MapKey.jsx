import FloodKey from '../../flood/FloodKey';
import { keySteps } from './bands';

/** What every colour on the map means: the fires always, the flood map while it is on. */
export default function MapKey({ inert, year, flood, wardText, nightMode }) {
  return (
    <div className="tl-key" inert={inert}>
      <div className="tl-key-fires" role="group" aria-label="Colour key">
        <span>{year?.forecast ? 'Forecast dwelling fires per ward' : 'Dwelling fires per ward'}</span>
        <ul>
          {keySteps(nightMode).map(({ id, label, look }) => (
            <li key={id} className={year?.forecast ? 'tl-striped' : undefined} style={look}>{label}</li>
          ))}
        </ul>
      </div>
      {flood.scenario && <FloodKey scenario={flood.scenario} wardText={wardText} nightMode={nightMode} />}
    </div>
  );
}
