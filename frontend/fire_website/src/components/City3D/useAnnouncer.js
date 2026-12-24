import { useCallback, useEffect, useRef, useState } from 'react';

const CLEAR_MS = 6_000;

/**
 * One polite live region for the whole view, for what happens on the map without a control to say
 * so: a pick, a flight. Controls with their own state (select, slider, radios) speak for themselves.
 */
export function useAnnouncer() {
  const [message, setMessage] = useState('');
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const announce = useCallback((text) => {
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = setTimeout(() => setMessage(''), CLEAR_MS);
  }, []);
  return [message, announce];
}
