import { useContext } from 'react';
import Limits from './Limits';
import { dateLabel, SourcesContext } from './useSources';
import './credits.css';

// Every layer of the view. One without a source record is named as such, never left out.
const LAYERS = [
  ['buildings', 'Buildings'],
  ['terrain', 'Terrain'],
  ['contours', 'Height lines'],
  ['fires', 'Fires and ward shapes'],
  ['uk_risk', 'Risk across the UK'],
  ['london_buildings', 'Single buildings in London'],
  ['floods', 'Flood extents'],
  ['flood_zones', 'Flood zones of England and Wales'],
  ['flood_warnings', 'Live flood warnings in England'],
  ['burnt_ground', 'Burnt ground in Scotland'],
  ['wards_text', 'Ward text (block lists and street names)'],
  ['sites', 'Fire stations and key sites'],
  ['water', 'Open water'],
  ['hydrants', 'Hydrants'],
  ['places', 'Care homes, schools and other key places'],
  ['residents', 'People living in a block in Glasgow'],
  ['residents_ew', 'People living in a building in England and Wales'],
  ['openstreetmap', 'Streets, river and names'],
  ['openmaptiles', 'Street tile schema'],
  ['openfreemap', 'Street tile service'],
  ['traffic_flow', 'Moving traffic in Glasgow'],
  ['uk_cars', 'Moving traffic across the UK'],
  ['people_flow', 'People walking in Glasgow'],
  ['uk_people', 'People walking in other cities'],
  ['arrivals', 'How soon fire engines arrive'],
  ['engines', 'Fire engine simulation'],
  ['hours', 'Fires by hour of the day'],
  ['traffic', 'Live council traffic readings'],
];
const Link = ({ href, children }) => <a href={href} target="_blank" rel="noreferrer">{children}</a>;

/** A record that combines sources lists each one's licence; the others have the one. */
function Licences({ source }) {
  if (!source.licences?.length) return <>Licence: <Link href={source.licence_url}>{source.licence}</Link>.</>;
  return (
    <>
      Licences:{' '}
      {source.licences.map((item, at) => (
        <span key={item.for}>{at > 0 && '; '}{item.for} <Link href={item.url}>{item.name}</Link></span>
      ))}.
    </>
  );
}

export default function SourceCredits() {
  const sources = useContext(SourcesContext);
  // Credit lines a licence asks for, shown without opening anything.
  const credits = [...new Set(Object.values(sources).flatMap(({ licences }) => licences ?? []).map(({ credit }) => credit).filter(Boolean))];
  return (
    <div className="city-credits">
      <p className="city-muted">
        © <Link href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Link>,
        {' '}© <Link href="https://openmaptiles.org/">OpenMapTiles</Link>, served by <Link href="https://openfreemap.org/">OpenFreeMap</Link>.
        {' '}Also University of Glasgow, Scottish Government, SFRS, ONS, SEPA, Glasgow City Council, NRS, MHCLG, NISRA, VOA, FSA, mySociety, DESNZ, London Fire Brigade, Overture Maps, UKCEH, Department for Transport, Greater London Authority, Transport for London, National Highways, City of Edinburgh Council, Lambeth Council, the Environment Agency, Natural Resources Wales, NatureScot and the European Forest Fire Information System.
        {credits.map((credit) => ` ${credit}.`)}
      </p>
      <p className="city-muted">
        When you leave, this page reports how fast it ran and what failed. It does not say who you are or where you looked.
      </p>
      <details>
        <summary>All sources, licences and limits</summary>
        <div className="city-credits-all">
          <ul>
            {LAYERS.map(([id, name, missing]) => {
              const source = sources[id];
              return (
                <li key={id}>
                  <strong>{name}</strong>:{' '}
                  {source ? (
                    <>
                      <Link href={source.source_url}>{source.title}</Link>. {source.attribution.replace(/\.?$/, '.')}
                      {' '}<Licences source={source} /> {dateLabel(id)}: {source.source_date}.
                      {source.documents?.map((item) => <span key={item.url}>{' '}<Link href={item.url}>{item.name}</Link>.</span>)}
                      {source.limits?.length > 0 && <Limits name={name.toLowerCase()} limits={source.limits} />}
                    </>
                  ) : `no source record is available in this version, so its source, licence and date cannot be shown.${missing ?? ''}`}
                </li>
              );
            })}
          </ul>
        </div>
      </details>
    </div>
  );
}
