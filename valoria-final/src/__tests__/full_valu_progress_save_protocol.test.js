const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '../FullVALUAssessment.jsx'), 'utf8');
const saveProtocol = fs.readFileSync(path.join(__dirname, '../valuProgressSave.js'), 'utf8');
const protocol = fs.readFileSync(path.join(__dirname, '../../docs/FULL_VALU_PROGRESS_SAVE_PROTOCOL.md'), 'utf8');

describe('full VALU progress-save protocol', () => {
  test('routes the main-site assessment through its same-origin proxy', () => {
    expect(source).toContain("window.location.origin + '/valu/assessment'");
    expect(source).toContain("fetch(API_BASE + '/api/assessment-progress'");
  });

  it('serializes writes and injects the latest server resume token at execution time', () => {
    expect(source).toContain('progressSaveQueueRef.current.then(async () =>');
    expect(source).toContain('resumeTokenRef.current ? { resume_token: resumeTokenRef.current }');
    expect(source).toContain('if (data.resume_token) resumeTokenRef.current = data.resume_token');
  });

  it('only confirms saved progress after the server acknowledges the checkpoint', () => {
    expect(source).toContain("setProgressSaveStatus('saved')");
    expect(source).toContain("Your latest responses have been saved to your Valoria account.");
    expect(source).toContain("Your latest responses are not confirmed as saved.");
    expect(source).not.toContain("Your responses are saved automatically.");
    expect(source).toContain("CHECKING YOUR SAVED PROGRESS…");
    expect(saveProtocol).toContain('data?.ok === true');
    expect(saveProtocol).toContain("['in_progress', 'completed'].includes(data.status)");
    expect(saveProtocol).toContain("typeof data.resume_token === 'string'");
  });

  it('retries only transient failures with bounded backoff in the persistence helper', () => {
    expect(saveProtocol).toContain('const maxAttempts = 4');
    expect(saveProtocol).toContain('res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500');
    expect(saveProtocol).toContain('setTimeout(resolve, 250 * (2 ** attempt))');
  });

  it('documents the 58-question scope and keeps the Taster separate', () => {
    expect(protocol).toContain('independent 58-question full VALU Index assessment only');
    expect(protocol).toContain('9-question Taster uses separate persistence');
  });
});
