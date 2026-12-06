import { useState } from 'react';

export default function WardLink({ getLink }) {
  const [fallback, setFallback] = useState('');
  const [status, setStatus] = useState('');

  async function copyLink() {
    const url = getLink();
    try {
      await navigator.clipboard.writeText(url);
      setFallback('');
      setStatus('Link copied.');
    } catch {
      setFallback(url);
      setStatus('Couldn’t copy the link. Select and copy it below.');
    }
  }

  return (
    <div className="explorer-detail-group">
      <button type="button" onClick={copyLink}>Copy link</button>
      <p role="status" className={status ? 'explorer-note' : 'sr-only'}>{status}</p>
      {fallback && (
        <label>
          Ward link
          <input type="text" readOnly value={fallback} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
