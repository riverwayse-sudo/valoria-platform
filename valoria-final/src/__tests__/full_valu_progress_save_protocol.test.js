import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.resolve(here, '../src/FullVALUAssessment.jsx'), 'utf8');
const protocol = fs.readFileSync(path.resolve(here, '../docs/FULL_VALU_PROGRESS_SAVE_PROTOCOL.md'), 'utf8');

describe('full VALU progress-save protocol', () => {
  it('routes the main-site assessment through its same-origin proxy', () => {
    expect(source).toContain("window.location.origin + '/valu/assessment'");
    expect(source).toContain("fetch(API_BASE + '/api/assessment-progress'");
  });

  it('serializes writes and injects the latest server resume token at execution time', () => {
    expect(source).toContain('progressSaveQueueRef.current.then(async () =>');
    expect(source).toContain('resumeTokenRef.current ? { resume_token: resumeTokenRef.current }');
    expect(source).toContain('if (data.resume_token) resumeTokenRef.current = data.resume_token');
  });

  it('retries only transient failures with bounded backoff', () => {
    expect(source).toContain('const maxAttempts = 4');
    expect(source).toContain('res.status === 408 || res.status === 425 || res.status === 429 || res.status >= 500');
    expect(source).toContain('setTimeout(resolve, 250 * (2 ** attempt))');
  });

  it('documents the 58-question scope and keeps the Taster separate', () => {
    expect(protocol).toContain('independent 58-question full VALU Index assessment only');
    expect(protocol).toContain('9-question Taster uses separate persistence');
  });
});
