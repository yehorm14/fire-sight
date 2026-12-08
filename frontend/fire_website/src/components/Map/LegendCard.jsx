import { useId, useState } from 'react';

export default function LegendCard({ sourceControls, summary, dataSource, children }) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="legend-card" data-expanded={expanded} data-source={dataSource}>
      <button className="legend-card-toggle" type="button" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded((value) => !value)}>Legend &amp; source</button>
      {summary && <p className="legend-card-summary">{dataSource === 'mock' ? 'Sample · ' : ''}{summary}</p>}
      <div className="legend-card-content" id={id}>
        {sourceControls}
        {children}
      </div>
    </div>
  );
}
