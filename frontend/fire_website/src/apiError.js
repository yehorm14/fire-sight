/** Turns a failed backend response into a message the user can act on. A 503 means that the API has no model to answer from, and it may say why. */
export async function describeFailure(response, fallback) {
  if (response && response.status === 503) {
    let reasons = [];
    try {
      const body = await response.json();
      if (Array.isArray(body?.detail?.reasons)) {
        reasons = body.detail.reasons.filter((reason) => typeof reason === 'string');
      }
    } catch {
      // body is optional
    }
    const why = reasons.length ? ` (${reasons.join('; ')})` : '';
    return `Model data is unavailable${why}. Try again later.`;
  }
  return fallback;
}
