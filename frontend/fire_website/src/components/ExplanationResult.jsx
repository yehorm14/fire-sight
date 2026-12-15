import { SERVER_WAKE_HINT } from '../useApiResource';
import './ExplanationResult.css';

const SOURCE_LABELS = new Map([
  ['fallback', 'Built-in template'],
  ['live', 'AI-generated'],
]);

function textBlocks(text) {
  const blocks = [];
  for (const line of text.split(/\r?\n/)) {
    const [prose, ...bullets] = line.trim().split(/(?:^|\s+)•\s*/);
    if (prose) blocks.push({ prose });
    const items = bullets.filter((item) => item.trim());
    if (!items.length) continue;
    const previous = blocks.at(-1);
    if (previous?.items) previous.items.push(...items);
    else blocks.push({ items });
  }
  return blocks;
}

export default function ExplanationResult({ result, className, idleText }) {
  if (result.status === 'error') {
    return <div className={className}><p className="explanation-error" role="alert">{result.error}</p></div>;
  }
  if (result.status === 'loading' && result.waking) {
    return <p className={className} role="status">{SERVER_WAKE_HINT}</p>;
  }
  if (result.status === 'idle' || result.status === 'loading') {
    return idleText ? <p className={className}>{idleText}</p> : null;
  }

  const text = result.data?.text;
  if (typeof text !== 'string' || !text.trim()) {
    return <p className={className} role="status">No explanation returned.</p>;
  }
  const source = SOURCE_LABELS.get(result.data.source);

  return (
    <div className={className + ' explanation-result'}>
      {source && <p className="explanation-source" role="status">{source}</p>}
      {textBlocks(text).map(({ prose, items }, index) => prose
        ? <p key={index}>{prose}</p>
        : <ul key={index}>{items.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>)}
    </div>
  );
}
