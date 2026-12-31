/**
 * A button that asks again for something has gone by the time the answer arrives. Call this first, so
 * that keyboard focus waits on a heading or control that stays instead of falling back to the top of
 * the page. By default that is the panel's heading.
 */
export function keepFocus(button, within = 'section', selector = 'h2, h3') {
  const target = button.closest(within)?.querySelector(selector);
  if (!target) return;
  // A button is focusable already, and tabindex -1 would take it out of the Tab order.
  if (!target.matches('button')) target.setAttribute('tabindex', '-1');
  target.focus();
}
