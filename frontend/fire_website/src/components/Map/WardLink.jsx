import { useState } from 'react';

export default function WardLink({ getLink }) {
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState('');

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(getLink());
      setFailed(false);
      setStatus('Link copied.');
    } catch {
      setFailed(true);
      setStatus('Couldn’t copy the link. Select and copy it below.');
    }
  }

  return (
    <div className="explorer-detail-group">
      <button type="button" onClick={copyLink}>Copy link</button>
      <p role="status" className={status ? 'explorer-note' : 'sr-only'}>{status}</p>
      {failed && (
        <label>
          Ward link
          <input type="text" readOnly value={getLink()} onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
