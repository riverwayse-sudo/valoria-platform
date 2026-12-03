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
    expect(source).toContain('(existing?.status === "completed" || existing?.completed_at) && action !== "complete"');
    expect(source).toContain('completed_at=is.null&email=not.is.null');
    expect(source).toContain('completed_at=is.null&status=in.(in_progress,abandoned)');
    expect(source).toContain('alreadyCompleted: true');
  });

  test('an existing official assessment is restored instead of restarting the questionnaire', () => {
    const api = read('api/assessment-progress.js');
    const ui = read('src/FullVALUAssessment.jsx');
    expect(api).toContain('completed_assessment:');
    expect(api).toContain('completed_at: "not.is.null"');
    expect(ui).toContain('if (data.completed_assessment)');
    expect(ui).toContain('setResult({');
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
