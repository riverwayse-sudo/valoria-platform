const { saveProgress } = require('../valuProgressSave.js');

function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const payload = { action: 'save', session_id: 'test-session' };
const options = { apiBase: 'https://assessment.example.test' };

describe('Full VALU save acknowledgement behaviour', () => {
  test('accepts only an explicit successful persistence acknowledgement', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, {
      ok: true,
      status: 'in_progress',
      resume_token: 'server-issued-resume-token',
    }));

    await expect(saveProgress(payload, { ...options, fetchImpl })).resolves.toMatchObject({
      ok: true,
      status: 'in_progress',
      resume_token: 'server-issued-resume-token',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['empty response body', {}],
    ['false success flag', { ok: false, status: 'in_progress', resume_token: 'token' }],
    ['missing resume token', { ok: true, status: 'in_progress', resume_token: '' }],
    ['unknown lifecycle status', { ok: true, status: 'queued', resume_token: 'token' }],
  ])('rejects HTTP 200 without a valid acknowledgement: %s', async (_label, body) => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, body));
    await expect(saveProgress(payload, { ...options, fetchImpl })).rejects.toThrow(/did not confirm/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('retries a transient server failure and accepts the subsequent acknowledgement', async () => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(response(503, { error: 'temporary outage' }))
      .mockResolvedValueOnce(response(200, {
        ok: true,
        status: 'in_progress',
        resume_token: 'server-issued-resume-token',
      }));

    await expect(saveProgress(payload, { ...options, fetchImpl })).resolves.toMatchObject({
      resume_token: 'server-issued-resume-token',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('retries a fetch transport failure before accepting a durable acknowledgement', async () => {
    const fetchImpl = jest.fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(response(200, {
        ok: true,
        status: 'in_progress',
        resume_token: 'server-issued-resume-token',
      }));

    await expect(saveProgress(payload, { ...options, fetchImpl })).resolves.toMatchObject({
      resume_token: 'server-issued-resume-token',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('does not retry terminal validation or authorization failures', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(403, { error: 'Forbidden' }));
    await expect(saveProgress(payload, { ...options, fetchImpl })).rejects.toThrow('Forbidden');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });


  test('accepts a completed lifecycle acknowledgement with a durable token', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, {
      ok: true,
      status: 'completed',
      resume_token: 'completed-resume-token',
    }));
    await expect(saveProgress(payload, { ...options, fetchImpl })).resolves.toMatchObject({
      status: 'completed',
      resume_token: 'completed-resume-token',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test('rejects a whitespace-only resume token', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, {
      ok: true,
      status: 'in_progress',
      resume_token: '   ',
    }));
    await expect(saveProgress(payload, { ...options, fetchImpl })).rejects.toThrow(/did not confirm/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });


  test.each([408, 425, 429])('retries transient HTTP %s before accepting the save', async status => {
    const fetchImpl = jest.fn()
      .mockResolvedValueOnce(response(status, { error: 'temporary throttling' }))
      .mockResolvedValueOnce(response(200, {
        ok: true,
        status: 'in_progress',
        resume_token: 'server-issued-resume-token',
      }));

    await expect(saveProgress(payload, { ...options, fetchImpl })).resolves.toMatchObject({
      resume_token: 'server-issued-resume-token',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test('does not retry a malformed successful response', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(200, {
      ok: true,
      status: 'in_progress',
      resume_token: '   ',
    }));
    await expect(saveProgress(payload, { ...options, fetchImpl })).rejects.toThrow(/did not confirm/i);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });


  test('stops after the bounded retry budget for repeated transient server failures', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(response(503, { error: 'temporary outage' }));
    await expect(saveProgress(payload, { ...options, fetchImpl })).rejects.toThrow(/temporary outage/i);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

});
