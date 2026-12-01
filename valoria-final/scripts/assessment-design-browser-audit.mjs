import fs from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.STAGING_ASSESSMENT_URL || 'https://assessment-staging.valoriainstitute.com';
const viewports = [
  { name: 'desktop', width: 1440, height: 960 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'laptop-1280', width: 1280, height: 800 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const failures = [];
const results = [];
await fs.mkdir('artifacts/assessment-design-audit', { recursive: true });
const browser = await chromium.launch({ headless: true });

try {
  for (const viewport of viewports) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    let status = null;
    let metrics = null;
    let navigationError = null;
    try {
      const response = await page.goto(base + '/valu/assessment/?journey=account-first', {
        waitUntil: 'domcontentloaded',
        timeout: 45000,
      });
      status = response?.status() ?? null;
      await page.waitForSelector('#root', { state: 'attached', timeout: 15000 });
      await page.waitForTimeout(1200);
      metrics = await page.evaluate(() => {
        const visible = element => element.getClientRects().length > 0;
        const actionButtons = [...document.querySelectorAll(
          '.valu-assessment-page button:not(.valu-option),.valu-assessment-page [role="button"]:not(.valu-option),.valu-assessment-page a[role="button"]'
        )].filter(visible).map(element => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            label: (element.innerText || element.getAttribute('aria-label') || '').trim().slice(0, 80),
            textAlign: style.textAlign,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            labelOverflow: element.scrollWidth > element.clientWidth + 2 || element.scrollHeight > element.clientHeight + 2,
          };
        });
        const answerOptions = [...document.querySelectorAll('.valu-assessment-page .valu-option')]
          .filter(visible).map(element => getComputedStyle(element).textAlign);
        return {
          viewportWidth: window.innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          bodyTextLength: (document.body?.innerText || '').trim().length,
          fontFamily: getComputedStyle(document.body).fontFamily,
          rootTextLength: (document.querySelector('#root')?.innerText || '').trim().length,
          mainLandmarks: document.querySelectorAll('main,[role="main"]').length,
          actionButtons,
          answerOptions,
        };
      });
      await page.screenshot({ path: 'artifacts/assessment-design-audit/' + viewport.name + '.png', fullPage: true });
    } catch (error) {
      navigationError = error.message;
    }
    const errors = [
      ...(status == null || status >= 400 ? ['HTTP ' + status] : []),
      ...(navigationError ? [navigationError] : []),
      ...(metrics && metrics.documentWidth > metrics.viewportWidth + 2 ? ['horizontal overflow'] : []),
      ...(metrics && metrics.bodyTextLength === 0 ? ['blank assessment document'] : []),
      ...(metrics && metrics.rootTextLength === 0 ? ['blank assessment application root'] : []),
      ...(metrics && !/Raleway/i.test(metrics.fontFamily) ? ['unexpected assessment typeface: ' + metrics.fontFamily] : []),
      ...(metrics && metrics.actionButtons.some(control => control.textAlign !== 'center')
        ? ['assessment action button labels are not centred: ' + JSON.stringify(metrics.actionButtons.filter(control => control.textAlign !== 'center'))] : []),
      ...(metrics && metrics.actionButtons.some(control => control.height < 48 || control.width < 44)
        ? ['assessment action target below responsive 48px height / 44px width: ' + JSON.stringify(metrics.actionButtons.filter(control => control.height < 48 || control.width < 44))] : []),
      ...(metrics && metrics.actionButtons.some(control => control.labelOverflow)
        ? ['assessment action label overflows its target: ' + JSON.stringify(metrics.actionButtons.filter(control => control.labelOverflow))] : []),
      ...(metrics && metrics.answerOptions.some(alignment => alignment !== 'left')
        ? ['assessment answer options must remain left-aligned for scanning'] : []),
      ...pageErrors,
    ];
    const result = { viewport, status, metrics, errors };
    results.push(result);
    if (errors.length) failures.push(result);
    await context.close();
  }
} finally {
  await browser.close();
}

await fs.writeFile('artifacts/assessment-design-audit/report.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  environment: 'isolated Cloudflare staging only',
  base,
  results,
  failures,
}, null, 2));

console.log('Assessment design audit completed across ' + viewports.length + ' viewports.');
if (failures.length) {
  console.error('Assessment design audit FAILED: ' + failures.length + ' viewport checks.');
  failures.forEach((failure) => console.error(JSON.stringify(failure)));
  process.exit(1);
}
console.log('Assessment design audit PASSED: desktop, tablet and mobile entry surfaces rendered without overflow or runtime errors.');
