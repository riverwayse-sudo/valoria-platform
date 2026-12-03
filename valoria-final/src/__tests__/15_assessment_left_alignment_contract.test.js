"use strict";

const fs = require("fs");
const path = require("path");

const read = relative => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");
const readRoot = relative => fs.readFileSync(path.join(__dirname, "..", "..", relative), "utf8");

describe("VALU assessment left-alignment contract", () => {
  test("the shared assessment stylesheet is loaded by the application entry point", () => {
    expect(read("main.jsx")).toContain("import './assessment.css'");
    expect(read("main.jsx")).toContain("import './assessment-motion.css'");
  });

  test("participant-facing report and waitlist copy use VALU Index as the product name", () => {
    const report = readRoot("run-report.js");
    const sendEmail = readRoot("api/send-email.js");
    const generatedReport = readRoot("api/generate-and-send-report.js");
    const waitlist = readRoot("public/Waitlist.html");
    const reportPrompt = read("PRIMEAssessment.jsx");
    expect([report, sendEmail, generatedReport, waitlist].join("\\n")).not.toMatch(/VALU\s+Index\s+assessment/i);
    expect(sendEmail).toContain("Your VALU Index is complete.");
    expect(waitlist).toContain("begin the VALU Index.");
    expect(reportPrompt).not.toContain("VALU Index assessment");
    expect(reportPrompt).toContain("just completed the VALU Index");
  });

  test("the full assessment shell receives the same page class as the taster", () => {
    const full = read("FullVALUAssessment.jsx");
    expect(full).toContain('className="valu-assessment-page valu-assessment-full"');
    expect(full).toContain('className="valu-assessment-shell"');
  });

  test("all full and taster assessment copy is left aligned, including inline-styled controls", () => {
    const css = read("assessment.css");
    expect(css).toMatch(/\.valu-assessment-page,\s*\.valu-assessment-page\s*\*\s*\{\s*text-align:\s*left\s*!important;/);
  });

  test("assessment typography is loaded once from the shared stylesheet", () => {
    const css = read("assessment.css");
    const legacyPrime = read("PRIMEAssessment.jsx");
    expect((css.match(/fonts\.googleapis\.com/g) || []).length).toBe(1);
    expect(legacyPrime).not.toContain("fonts.googleapis.com");
  });

  test("both assessment stages expose a keyboard skip link to the main region", () => {
    const navigation = read("AssessmentNavigation.jsx");
    const full = read("FullVALUAssessment.jsx");
    const taster = read("VALUIndexV4GateNext.jsx");
    const css = read("assessment.css");
    expect(navigation).toContain('href="#main-content"');
    expect(full).toContain('id="main-content" tabIndex={-1}');
    expect(taster).toContain('id="main-content" tabIndex={-1}');
    expect(css).toContain(".assessment-skip-link");
  });

  test("participant-facing assessment navigation and stages use VALU Index naming", () => {
    const navigation = read("AssessmentNavigation.jsx");
    const full = read("FullVALUAssessment.jsx");
    const taster = read("VALUIndexV4GateNext.jsx");
    expect(navigation).toContain("label = 'VALU INDEX'");
    expect(full).not.toContain("VALU ASSESSMENT");
    expect(full).toContain("SUBMIT VALU INDEX");
    expect(taster).toContain("VALU INDEX TASTER");
    expect(taster).not.toContain("VALU TASTER");
  });

  test("assessment screens respect reduced-motion preferences", () => {
    const motion = read("assessment-motion.css");
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)");
    expect(motion).toContain("animation-duration: .01ms !important");
  });

  test("assessment journey status and progress labels use the shared left-aligned component contract", () => {
    const journey = read("VALUAssessmentJourney.jsx");
    const tokens = read("design-tokens.css");
    expect(journey).toContain('className="valu-journey"');
    expect(journey).toContain('className="valu-journey__heading"');
    expect(tokens).toMatch(/\.valu-journey\s*\{[^}]*text-align:\s*left/s);
    expect(tokens).toMatch(/\.valu-journey__heading\s*\{[^}]*justify-items:\s*start/s);
    expect(tokens).toContain("grid-template-columns: repeat(5,minmax(0,1fr))");
  });

  test("journey stages reflect account, Taster, email confirmation, dashboard and Full VALU without exposing question counts", () => {
    const journey = read("VALUAssessmentJourney.jsx");
    expect(journey).toContain("stage === 'registration' ? 'taster'");
    expect(journey).toContain("stage === 'account' ? 'confirmation'");
    expect(journey).toContain("title: 'Confirm email'");
    expect(journey).toContain('TASTER COMPLETE · CONFIRM EMAIL TO CONTINUE');
    expect(journey).toContain("CONTINUE YOUR FULL VALU INDEX");
    expect(journey).toContain("YOUR PROGRESS IS SAVED");
    expect(journey).not.toMatch(/of 9|of 58|1 of 9|1 of 58|Question \\{[^}]+\\} of/);
    expect(journey).toContain('aria-current={active ? \'step\' : undefined}');
  });

  test("Full VALU submission morphs in place and exposes its pending state accessibly", () => {
    const full = read("FullVALUAssessment.jsx");
    const motion = read("assessment-motion.css");
    expect(full).toContain('className="vi-submit-morph"');
    expect(full).toContain("data-state={saving ? 'loading' : 'idle'}");
    expect(full).toContain("aria-busy={saving}");
    expect(read("design-tokens.css")).toContain('.vi-submit-morph[data-state="loading"]::before');
    expect(motion).toContain("@keyframes vi-submit-spin");
    expect(motion).toContain("@media (prefers-reduced-motion: reduce)");
  });

  test("account registration and Taster continuation keep their submit control during saving", () => {
    const gate = read("VALUIndexV4GateNext.jsx");
    expect(gate).toContain('className="vi-submit-morph"');
    expect(gate).toContain("data-state={saving ? 'loading' : 'idle'}");
    expect(gate).toContain("aria-busy={saving}");
    expect(gate).toContain("SAVING YOUR REGISTRATION…");
    expect(gate).toContain("SAVING YOUR TASTER…");
  });

  test("Taster answer selection is exposed semantically and receives immediate motion feedback", () => {
    const gate = read("VALUIndexV4GateNext.jsx");
    const css = read("assessment.css");
    const motion = read("assessment-motion.css");
    expect(gate).toContain("aria-pressed={selected===i||answers[current]===i}");
    expect(css).toContain('button.valu-option[aria-pressed="true"]');
    expect(motion).toContain("transform: translate3d(0,1px,0)");
    expect(motion).toContain("transition: none !important");
  });

  test("the completion state has one primary profile action and does not mislabel a Full assessment as Basic", () => {
    const full = read("FullVALUAssessment.jsx");
    expect(full).toContain("Your VALU Index is complete.");
    expect(full).toContain("Your Full VALU Index is complete.");
    expect(full).toContain("COMPLETE MY PROFILE");
    expect(full).toContain("RETURN TO DASHBOARD");
    expect(full).not.toContain("Basic · Incomplete");
    expect(full).not.toContain("current + 1} / TOTAL_QUESTIONS");
  });

  test("the legacy taster no longer queries public profiles with an anonymous key", () => {
    const legacyGate = read("VALUIndexV4Gate.jsx");
    const activeApp = read("VALUIndexV4App.jsx");
    expect(activeApp).toContain("VALUIndexV4GateNext");
    expect(legacyGate).not.toContain("SUPABASE_ANON_KEY");
    expect(legacyGate).not.toContain("professional_profiles?\u0024{params}");
    expect(legacyGate).not.toContain("AssessmentProof");
  });

  test("assessment navigation title begins at the left edge of its own grid cell", () => {
    const css = read("assessment.css");
    expect(css).toContain(".assessment-nav-center {");
    expect(css).toContain("justify-content: flex-start;");
    expect(css).toContain("text-align: left;");
  });

  test("assessment layouts use a restrained content width and consistent compact spacing", () => {
    const css = read("assessment.css");
    expect(css).toContain("max-width: 760px");
    expect(css).toContain("min-height: 52px !important");
    expect(css).toContain("gap: 10px !important");
    expect(css).toContain("font-size: clamp(25px, 2.7vw, 34px) !important");
    expect(css).toContain(".valu-intro-benefits small");
    expect(css).toContain("display: none");
  });
  test("shared interactive target token meets the 48px steering-law standard", () => {
    const tokens = read("design-tokens.css");
    expect(tokens).toContain("--vi-target-min: 48px;");
    expect(tokens).toContain("--vi-control-height: 48px;");
  });


  test("assessment action buttons are centred while answer options retain readable left alignment", () => {
    const css = read("assessment.css");
    expect(css).toMatch(/\.valu-assessment-page button:not\(\.valu-option\)[\s\S]*?text-align:\s*center\s*!important/);
    expect(css).toMatch(/\.valu-assessment-page button:not\(\.valu-option\)[\s\S]*?justify-content:\s*center\s*!important/);
    expect(css).toContain(".valu-assessment-page *");
    expect(css).toContain("text-align: left !important;");
  });

  test("account and assessment action targets retain 48px minimum dimensions while answer options stay separate", () => {
    const css = read("assessment.css");
    expect(css).toMatch(/#root button:not\(\.valu-option\)[\s\S]*?min-height:\s*48px/);
    expect(css).toMatch(/\.valu-assessment-page \.valu-assessment-back\s*\{[^}]*min-height:\s*48px/s);
    expect(css).toContain(".valu-assessment-page .valu-option");
    expect(css).toContain("min-height: 50px !important");
    const entry = read("VALUIndexV4GateNext.jsx");
    expect(entry).toMatch(/input:\{[^}]*minHeight:48/);
    expect(entry).toMatch(/primary:\{[^}]*minHeight:48/);
    expect(entry).toContain('className="valu-account-entry-primary"');
    expect(entry).toContain("width:'fit-content'");
    expect(css).toMatch(/#root \.valu-account-entry-primary[\s\S]*?width:\s*100%\s*!important/);
  });

});
