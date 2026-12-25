/** The reader's saved choice of Night mode, or the system's where none is saved. */
export function storedNightMode() {
  try {
    const stored = window.localStorage.getItem('fireSightNightMode');
    if (stored) return stored === 'true';
  } catch {
    // Storage can be unavailable in restricted browser contexts.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}
