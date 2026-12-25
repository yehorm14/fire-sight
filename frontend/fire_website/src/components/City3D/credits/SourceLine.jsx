import { useContext } from 'react';
import { dateLabel, SourcesContext } from './useSources';
import './credits.css';

export default function SourceLine({ id }) {
  const source = useContext(SourcesContext)[id];
  if (!source) return <p className="city-muted city-credits-line">Source details are not available.</p>;
  return (
    <p className="city-muted city-credits-line">
      Source: <a href={source.source_url} target="_blank" rel="noreferrer">{source.publisher}</a>.
      {' '}Licence: <a href={source.licence_url} target="_blank" rel="noreferrer">{source.licence}</a>.
      {' '}{dateLabel(id)}: {source.source_date}.
    </p>
  );
}
