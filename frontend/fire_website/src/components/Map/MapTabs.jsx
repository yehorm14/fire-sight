import { useId, useRef } from 'react';

const TABS = [
  { id: 'ward', label: 'Ward' },
  { id: 'layers', label: 'Layers' },
  { id: 'ranking', label: 'Ranking' },
];

export default function MapTabs({ panel, onTab, children }) {
  const id = useId();
  const tablist = useRef(null);

  function nextTab(event) {
    const at = TABS.findIndex((tab) => tab.id === panel);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1
      : event.key === 'ArrowRight' ? (at + 1) % TABS.length
        : event.key === 'ArrowLeft' ? (at + TABS.length - 1) % TABS.length : -1;
    if (index === -1) return;
    event.preventDefault();
    onTab(TABS[index].id);
    tablist.current.querySelectorAll('[role="tab"]')[index]?.focus();
  }

  return (
    <>
      <div ref={tablist} className="city-places" role="tablist" aria-label="Map details" onKeyDown={nextTab}>
        {TABS.map(({ id: tab, label }) => (
          <button
            key={tab} id={`${id}-tab-${tab}`} type="button" role="tab" className="city-button" aria-controls={`${id}-panel`}
            aria-selected={panel === tab} tabIndex={panel === tab ? 0 : -1} onClick={() => onTab(tab)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${panel}`} className="explorer-details" tabIndex={0}>
        {children}
      </div>
    </>
  );
}
