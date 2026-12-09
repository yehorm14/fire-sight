import { createPortal } from 'react-dom';

export default function MapNotice({ target, children }) {
  if (target === undefined) return children;
  return target ? createPortal(children, target) : null;
}
