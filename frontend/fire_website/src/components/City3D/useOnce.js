import { useState } from 'react';

/** True from the first time that `wanted` is: for a file that is worth waiting with and worth keeping. */
export function useOnce(wanted) {
  const [asked, setAsked] = useState(wanted);
  if (wanted && !asked) setAsked(true);
  return asked || wanted;
}
