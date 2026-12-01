import fs from 'node:fs';
import path from 'node:path';

describe('VALU assessment completion handoff', () => {
  const read = file => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

  test('profile linking copies the canonical assessment expiry', () => {
    const source = read('api/link-assessment-to-taster.js');
    expect(source).toContain('completed_at,expires_at,identity_hash');
    expect(source).toContain('assessment_expires_at:assessment.expires_at');
  });

  test('completed progress cannot be downgraded by a delayed autosave', () => {
    const source = read('api/assessment-progress.js');
    expect(source).toContain('existing?.status === "completed" && action !== "complete"');
    expect(source).toContain('alreadyCompleted: true');
  });

  test('the official result is rendered before report generation starts', () => {
    const source = read('src/FullVALUAssessment.jsx');
    const resultIndex = source.indexOf('setResult(scoreData.results)');
    const reportIndex = source.indexOf("fetch(API_BASE + '/api/generate-and-send-report'");
    expect(resultIndex).toBeGreaterThan(-1);
    expect(reportIndex).toBeGreaterThan(resultIndex);
    expect(source).toContain('reportData.reportReady');
  });
});
