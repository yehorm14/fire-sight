/**
 * A button that asks again for something has gone by the time the answer arrives. Call this first, so
 * that keyboard focus stays on the panel's heading instead of falling back to the top of the page.
 */
export function keepFocus(button) {
  const heading = button.closest('section')?.querySelector('h2');
  if (!heading) return;
  heading.setAttribute('tabindex', '-1');
  heading.focus();
}
