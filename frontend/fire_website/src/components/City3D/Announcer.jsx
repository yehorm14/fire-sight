export default function Announcer({ message }) {
  return <div className="city-visually-hidden" role="status" aria-atomic="true">{message}</div>;
}
