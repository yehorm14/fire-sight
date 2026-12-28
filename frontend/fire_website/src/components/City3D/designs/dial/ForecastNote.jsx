import { useContext } from 'react';
import { SourcesContext } from '../../credits/useSources';

export default function ForecastNote({ year }) {
  const issued = useContext(SourcesContext).fires?.release?.issue_date;
  return year?.forecast
    ? <p>Forecast{issued && ` issued ${issued}`}, no uncertainty range.</p>
    : null;
}
