/**
 * Run in the page: keeps what the view's live region says from now on in `window.cityAnnounced`.
 * The region clears after a few seconds, so reading it once a flight has ended depends on how fast
 * the machine is; the record does not.
 */
export function recordAnnouncements() {
  window.cityAnnounced = [];
  const region = document.querySelector('[role="status"][aria-atomic="true"]');
  new MutationObserver(() => {
    if (region.textContent) window.cityAnnounced.push(region.textContent);
  }).observe(region, { subtree: true, childList: true, characterData: true });
}
