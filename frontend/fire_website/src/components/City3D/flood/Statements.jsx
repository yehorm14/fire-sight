/**
 * SEPA's attribution statements for the source on the map, word for word, and the link to SEPA's own document,
 * hosted here as SEPA asks. SEPA asks for them next to its data.
 */
export default function Statements({ statements }) {
  if (!statements?.entries?.length) return null;
  const { title, document, document_date: date, url, required, entries } = statements;
  const name = document.replace(/\.pdf$/, '');
  return (
    <>
      {url && (
        <p className="city-flood-credit city-flood-document">
          <a href={url} target="_blank" rel="noreferrer">SEPA&apos;s {name}, {date} (PDF)</a>
        </p>
      )}
      <details className="city-muted city-flood-credit">
        <summary>SEPA&apos;s attribution statements for {title.toLowerCase()}</summary>
        <p>From SEPA&apos;s {name}, {date}.</p>
        <p>{required}</p>
        <ul>
          {entries.map(({ holder, pages, text }) => (
            <li key={holder}>
              <strong>{holder}</strong> (PDF page {pages.join(' to ')}): {text.join(' ')}
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}
