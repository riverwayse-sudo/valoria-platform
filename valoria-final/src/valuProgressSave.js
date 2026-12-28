/**
 * Full VALU progress persistence protocol.
 *
 * A checkpoint is acknowledged only when the API returns an explicit success
 * envelope, a recognised lifecycle status, and the durable resume token used
 * to authenticate the next write. HTTP 2xx by itself is not sufficient.
 */
export async function saveProgress(payload, { apiBase, fetchImpl = fetch } = {}) {
  if (typeof apiBase !== 'string' || !apiBase) {
    throw new Error('The assessment save service is not configured.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('The assessment save service is unavailable.');
  }

  const maxAttempts = 4;
  let lastError;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await fetchImpl(apiBase + '/api/assessment-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok) {
        const acknowledged = data?.ok === true
          && typeof data.resume_token === 'string'
          && data.resume_token.trim().length > 0
          && ['in_progress', 'completed'].includes(data.status);
        if (!acknowledged) {
          throw new Error(data?.error || 'The server did not confirm that your assessment progress was saved. Please retry.');
        }
        return data;
      }

      const retryable = res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500;
      if (!retryable || attempt === maxAttempts - 1) {
        throw new Error(data.error || `Progress could not be saved (HTTP ${res.status}).`);
      }
      lastError = new Error(data.error || `Temporary save failure (HTTP ${res.status}).`);
    } catch (error) {
      // Authentication, ownership and validation failures are terminal. Only
      // retry transport failures and explicitly transient HTTP responses.
      const transportFailure = error instanceof TypeError
        || /^Failed to fetch$|^NetworkError$|^Load failed$|^fetch failed$/i.test(error?.message || '');
      if (!transportFailure && !/^Temporary save failure/.test(error?.message || '')) throw error;
      lastError = error;
      if (attempt === maxAttempts - 1) break;
    }

    await new Promise(resolve => setTimeout(resolve, 250 * (2 ** attempt)));
  }

  throw lastError || new Error('Progress could not be saved. Please retry.');
}
