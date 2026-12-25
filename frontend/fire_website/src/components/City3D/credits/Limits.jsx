// floods.py puts its own sentence before and after SEPA's words; what follows the second is Fire Sight's.
const SEPA_STARTS = "SEPA's wording on what its flood maps are and are not for follows.";
const SEPA_ENDS = "SEPA's wording ends here.";

const List = ({ items }) => <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

/** The `limits` of a source record, with SEPA's words kept apart from Fire Sight's. */
export default function Limits({ name, limits }) {
  const end = limits.findIndex((limit) => limit.startsWith(SEPA_ENDS));
  return (
    <details>
      <summary>Limits of {name}</summary>
      {end < 0 ? <List items={limits} /> : (
        <>
          <p>SEPA&apos;s words:</p>
          <List items={limits.slice(0, end).filter((limit) => limit !== SEPA_STARTS)} />
          <p>Notes by Fire Sight, not by SEPA:</p>
          <List items={limits.slice(end + 1)} />
        </>
      )}
    </details>
  );
}
