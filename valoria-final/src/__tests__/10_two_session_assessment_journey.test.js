"use strict";

// The taster and the formal VALU assessment are separate instruments.
// The nine taster questions are never included in, seeded into, or subtracted
// from the formal 58-question answer set.

const fs = require("fs");
const path = require("path");

const {
  ASSESSMENT_ORDER,
  OPENING_POSITIONS,
  OPENING_SESSION_LENGTH,
  REMAINING_POSITIONS,
  REMAINING_SESSION_LENGTH,
  TOTAL_QUESTIONS,
  seedAnswersFromOpening,
  nextPlaceToAnswer,
  answeredCount,
  placeForPosition,
} = require("../assessmentJourney");
const { QUESTIONS } = require("../questions");
const { TASTER_QUESTIONS } = require("../valuTaster");

const readSource = relative => fs.readFileSync(path.join(__dirname, "..", relative), "utf8");
const readApi = name => fs.readFileSync(path.join(__dirname, "../../api", name), "utf8");
const gateSource = () => readSource("VALUIndexV4GateNext.jsx");
const fullSource = () => readSource("FullVALUAssessment.jsx");

describe("separate taster and formal assessment contracts", () => {
  test("legacy Taster-first sessions remain recoverable without changing the account-at-entry default", () => {
    const app = readSource("VALUIndexV4App.jsx");
    expect(app).toContain("if (full) return <FullVALUAssessment />;");
    expect(app).toContain("return <VALUIndexV4GateNext />;");
    expect(app).toContain('params.get("journey") === "taster-first"');
    expect(app).toContain('window.localStorage.getItem("valu_taster_first_resume_token")');
    expect(app).toContain("return <VALUIndexTasterFirst onComplete={continueFromLegacyTaster} />;");
  });


  test("the taster contains nine questions and the formal instrument contains 58", () => {
    expect(TASTER_QUESTIONS).toHaveLength(9);
    expect(QUESTIONS).toHaveLength(58);
    expect(TOTAL_QUESTIONS).toBe(58);
  });

  test("all 58 canonical questions belong to the formal assessment from Question 1", () => {
    expect(OPENING_POSITIONS).toEqual([]);
    expect(OPENING_SESSION_LENGTH).toBe(0);
    expect(REMAINING_POSITIONS).toEqual(Array.from({ length: 58 }, (_, index) => index));
    expect(REMAINING_SESSION_LENGTH).toBe(58);
    expect(ASSESSMENT_ORDER).toEqual(Array.from({ length: 58 }, (_, index) => index));
    expect(new Set(ASSESSMENT_ORDER).size).toBe(58);
  });

  test("taster answers can never seed or contribute to formal assessment answers", () => {
    const tasterAnswers = { 0: 2, 1: 1, 2: 0, 3: 3, 4: 2, 5: 1, 6: 0, 7: 3, 8: 2 };
    expect(seedAnswersFromOpening(tasterAnswers)).toEqual({});
    expect(answeredCount(seedAnswersFromOpening(tasterAnswers))).toBe(0);
  });

  test("formal progress starts at Question 1 and counts only formal answers", () => {
    expect(nextPlaceToAnswer({}, 1)).toBe(1);
    const formalAnswers = { 0: 2, 2: 1 };
    expect(answeredCount(formalAnswers)).toBe(2);
    expect(nextPlaceToAnswer(formalAnswers, 1)).toBe(2);
    expect(placeForPosition(ASSESSMENT_ORDER[0])).toBe(1);
    expect(placeForPosition(ASSESSMENT_ORDER[57])).toBe(58);
  });

  test("the next formal question is null only after all 58 are answered", () => {
    const full = Object.fromEntries(ASSESSMENT_ORDER.map(position => [position, 0]));
    expect(answeredCount(full)).toBe(58);
    expect(nextPlaceToAnswer(full, 1)).toBe(null);
  });
});

describe("account-at-entry nine-question Taster and delayed-confirmation bridge", () => {
  test("unconfirmed account Taster handoff is scoped and the formal assessment remains confirmed-email-only", () => {
    const source = gateSource();
    expect(source).toContain("questionBank.length");
    expect(source).toContain("const [questionBank,setQuestionBank]=useState(TASTER_QUESTIONS)");
    expect(source).toContain("p.taster_version");
    expect(source).toContain("legacy.LEGACY_TASTER_QUESTIONS");
    expect(source).toContain("VALUAssessmentJourney stage=\"registration\"");
    expect(source).toContain("exchange-taster-start-handoff");
    expect(source).toContain("payload.identity?.role");
    expect(source).toContain("payload.identity?.experience");
    expect(source).toContain("readOnly={Boolean(tasterStartToken)}");
    expect(source).toContain("VALUAssessmentJourney stage=\"taster\"");
    expect(source).toContain("how you think, make strategic decisions, understand commercial value and work with AI");
    expect(source).not.toContain("how you work, relate and create value");
    expect(source).toContain("YOUR PROGRESS IS SAVED");
    expect(source).toContain("privacy_acknowledged:privacyAcknowledged");
    expect(source).toContain("marketing_consent:marketingConsent");
    expect(source).not.toMatch(/of 9|1 of 9|Question \\{[^}]+\\} of/);
    expect(source).not.toContain("OPENING_SESSION_LENGTH");
    expect(source).not.toContain("TOTAL_QUESTIONS");
  });

  test("taster completion persists the snapshot before email confirmation and dashboard handoff", () => {
    const source = gateSource();
    expect(source).toContain("'/valu/confirm-taster/?taster_id='+encodeURIComponent(tasterId)");
    expect(source).toContain("'/valu/confirm-taster/?taster_id='+encodeURIComponent(tasterId)");
    const submit = readApi("submit-assessment.js");
    const exchangeStart = submit.indexOf("async function exchangeTasterStartHandoff");
    const exchangeEnd = submit.indexOf("async function verifyHandoffRequest", exchangeStart);
    const tasterExchange = submit.slice(exchangeStart, exchangeEnd);
    expect(tasterExchange).not.toContain("user.email_confirmed_at");
    expect(submit).toContain("if (!user.email_confirmed_at) return json(res, 403");
    expect(submit).toContain("if (!user.email_confirmed_at) return json(res, 403, { ok: false, error: 'Confirm your Valoria account email before continuing.' });");
    expect(source).not.toContain("Participants begin with the VALU taster before account setup.");
    expect(source).toContain("After confirmation, continue to your dashboard to begin the separate full VALU Index.");
    expect(source).not.toContain("will not prefill or count toward it");
    expect(source).not.toContain("58 formal questions from Question 1");
    expect(source).not.toContain("remaining 49 questions");
    expect(source).not.toContain("Question 10");
  });

  test("transient resume failures preserve the participant's saved progress token", () => {
    const source = gateSource();
    expect(source).toContain("failure.status=response.status");
    expect(source).toContain("err?.status===401||err?.status===404");
    expect(source).toContain("setPhase('resume-error')");
    expect(source).toContain("Transient network/server failures must never erase the only local");
  });

  test("registration, answer saves and completion remain linked to the same lead", () => {
    const source = gateSource();
    expect(source).toContain("action:'register'");
    expect(source).toContain("action:'save'");
    expect(source).toContain("action:'complete'");
    expect(source).toContain("let tasterId=saved.completed&&saved.taster_id?saved.taster_id:null;");
    expect(source).toContain("await postProgress({action:'complete'");
    expect(source).toContain("'/valu/confirm-taster/?taster_id='+encodeURIComponent(tasterId)");
    expect(source.indexOf("await postProgress({action:'complete'")).toBeLessThan(source.indexOf("'/valu/confirm-taster/?taster_id='"));
    expect(source).not.toContain("action:'identify'");
  });

  test("the taster never computes or presents an official VALU Index", () => {
    const source = gateSource();
    expect(source).not.toContain("computeTasterResult");
    expect(source).not.toContain("YOUR PRIME SNAPSHOT");
    expect(source).not.toContain("OFFICIAL VALU INDEX");
  });
});

describe("independent 58-question formal assessment", () => {
  test("the formal UI starts at Question 1 with a clean answer map", () => {
    const source = fullSource();
    expect(source).toContain("setCurrent(0)");
    expect(source).toContain("nextPlaceToAnswer(restoredAnswers, 1)");
    expect(source).toContain('VALUAssessmentJourney stage="full"');
    expect(source).toContain("const answeredTotal = Object.keys(answers).length");
    expect(source).not.toContain("OPENING_SESSION_LENGTH");
    expect(source).not.toContain("OPENING_POSITIONS");
    expect(source).not.toContain("seedAnswersFromOpening");
  });



  test("formal answers are persisted independently under the 58-question contract", () => {
    const api = readApi("assessment-progress.js");
    expect(api).toContain("totalQuestions !== QUESTIONS.length");
    expect(api).toContain("Invalid formal assessment answer map");
    expect(api).not.toContain("taster_answers");
    expect(api).not.toContain("seedAnswersFromOpening");
    expect(api).toContain("Number(progress.total_questions) !== QUESTIONS.length");
    expect(api).not.toContain("assessment_version");
  });

  test("formal submission requires all 58 answers and never reads taster answer values", () => {
    const api = readApi("submit-assessment.js");
    expect(api).toContain("Complete the full VALU Index before submitting");
    expect(api).toContain("const completeAnswers = answers");
    expect(api).toContain("assessment_version: FULL_ASSESSMENT_VERSION");
    expect(api).not.toContain("taster_answers");
    expect(api).not.toContain("seedAnswersFromOpening");
    expect(api).not.toContain("openingAnswers");
  });

  test("progress restore uses the deployed schema and preserves incompatible legacy progress", () => {
    const api = readApi("assessment-progress.js");
    expect(api).toContain("Number(progress.total_questions) !== QUESTIONS.length");
    expect(api).not.toContain("assessment_version");
  });

  test("the shared journey indicator distinguishes account, Taster, dashboard and full VALU Index", () => {
    const source = readSource("VALUAssessmentJourney.jsx");
    expect(source).toContain("title: 'Account'");
    expect(source).toContain("detail: 'Account registered'");
    expect(source).toContain("ACCOUNT REGISTERED · TASTER NEXT");
    expect(source).not.toContain("Email confirmed");
    expect(source).toContain("title: 'Taster'");
    expect(source).toContain("title: 'Dashboard'");
    expect(source).toContain("title: 'Full VALU Index'");
    expect(source).toContain("YOUR VALU INDEX JOURNEY");
    expect(source).not.toContain("9 questions");
    expect(source).not.toContain("58 questions");
    expect(source).not.toContain("QUESTION ${currentQuestion} OF");
    expect(source).not.toContain("ONE VALU ASSESSMENT");
  });


});
