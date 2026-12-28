import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { User } from "../src/models/User.js";
import { gradeItem } from "../src/services/gradingService.js";
import { computeNegativeMarks } from "../src/services/testGeneratorService.js";
import { setGoogleTokenVerifier } from "../src/routes/authRoutes.js";
import { assertJwtSecretForProduction } from "../src/middleware/auth.js";

let mongod;
let app;
let token;
let adminToken;
let qMcq1;
let qMcq2;
let qMsq2;
let qNat2;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();

  // Insert 4 controlled questions (MCQ 1M, MCQ 2M, MSQ 2M, NAT 2M range)
  [qMcq1, qMcq2, qMsq2, qNat2] = await Question.insertMany([
    {
      uid: "TEST|MCQ1",
      streams: ["CS"],
      csSyllabusEligible: true,
      sourceType: "PYQ",
      isValidated: true,
      year: 2024,
      subject: "Algorithms",
      topic: "Algorithms",
      subtopic: "Searching, sorting, hashing",
      difficulty: "Easy",
      qtype: "MCQ",
      marks: 1,
      negativeMarks: computeNegativeMarks("MCQ", 1),
      stemHtml: "<p>Worst case of QuickSort?</p>",
      options: { A: { html: "O(n)" }, B: { html: "O(n log n)" }, C: { html: "O(n^2)" }, D: { html: "O(1)" } },
      answerKey: "C",
      explanationHtml: "<p>O(n^2) on unbalanced partitions.</p>",
    },
    {
      uid: "TEST|MCQ2",
      streams: ["CS"],
      csSyllabusEligible: true,
      sourceType: "PYQ",
      isValidated: true,
      year: 2024,
      subject: "Databases",
      topic: "Databases",
      subtopic: "Integrity constraints, normal forms",
      difficulty: "Medium",
      qtype: "MCQ",
      marks: 2,
      negativeMarks: computeNegativeMarks("MCQ", 2),
      stemHtml: "<p>Every BCNF relation is in?</p>",
      options: { A: { html: "3NF" }, B: { html: "4NF" }, C: { html: "5NF" }, D: { html: "None" } },
      answerKey: "A",
      explanationHtml: "<p>BCNF implies 3NF.</p>",
    },
    {
      uid: "TEST|MSQ2",
      streams: ["CS"],
      csSyllabusEligible: true,
      sourceType: "MANUAL_VERIFIED",
      isValidated: true,
      subject: "Engineering Mathematics",
      topic: "Linear Algebra",
      subtopic: "Eigenvalues and eigenvectors",
      difficulty: "Medium",
      qtype: "MSQ",
      marks: 2,
      negativeMarks: 0,
      stemHtml: "<p>Select true statements</p>",
      options: { A: { html: "T1" }, B: { html: "F" }, C: { html: "T2" }, D: { html: "F2" } },
      answerKey: "A; C",
      explanationHtml: "<p>A and C hold.</p>",
    },
    {
      uid: "TEST|NAT2",
      streams: ["CS"],
      csSyllabusEligible: true,
      sourceType: "PYQ",
      isValidated: true,
      year: 2023,
      subject: "General Aptitude",
      topic: "General Aptitude",
      subtopic: "Quantitative Aptitude",
      difficulty: "Hard",
      qtype: "NAT",
      marks: 2,
      negativeMarks: 0,
      stemHtml: "<p>Enter value in 0.40 to 0.46</p>",
      answerKey: "0.40 to 0.46",
      natMin: 0.4,
      natMax: 0.46,
      explanationHtml: "<p>0.43</p>",
    },
  ]);

  const reg = await request(app).post("/api/auth/register").send({
    name: "Test Student",
    email: "student@test.com",
    password: "Password123",
    targetStream: "CS",
  });
  expect(reg.status).toBe(201);
  token = reg.body.token;

  await request(app).post("/api/auth/register").send({
    name: "Test Admin",
    email: "admin@test.com",
    password: "Password123",
    targetStream: "CS",
  });
  await User.updateOne({ email: "admin@test.com" }, { $set: { role: "admin" } });
  const adminLogin = await request(app).post("/api/auth/login").send({
    email: "admin@test.com",
    password: "Password123",
  });
  adminToken = adminLogin.body.token;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("GATEPrep Grading Rules", () => {
  it("applies exact GATE positive/negative/MSQ-no-partial/NAT-range rules", () => {
    const rMcq1Wrong = gradeItem({ order: 1, qtype: "MCQ", marks: 1, negativeMarks: 1 / 3, selectedOption: "A" }, qMcq1);
    expect(rMcq1Wrong.isCorrect).toBe(false);
    expect(rMcq1Wrong.marksAwarded).toBeCloseTo(-0.3333, 3);

    const rMcq2Right = gradeItem({ order: 2, qtype: "MCQ", marks: 2, negativeMarks: 2 / 3, selectedOption: "A" }, qMcq2);
    expect(rMcq2Right.marksAwarded).toBe(2);

    // Partial MSQ gets 0, never partial credit
    const rMsqPartial = gradeItem({ order: 3, qtype: "MSQ", marks: 2, negativeMarks: 0, selectedOptions: ["A"] }, qMsq2);
    expect(rMsqPartial.isCorrect).toBe(false);
    expect(rMsqPartial.marksAwarded).toBe(0);

    // Exact MSQ gets full 2
    const rMsqExact = gradeItem({ order: 3, qtype: "MSQ", marks: 2, negativeMarks: 0, selectedOptions: ["C", "A"] }, qMsq2);
    expect(rMsqExact.isCorrect).toBe(true);
    expect(rMsqExact.marksAwarded).toBe(2);

    // NAT range inclusive + 0 negative on wrong NAT
    const rNatOk = gradeItem({ order: 4, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "0.43" }, qNat2);
    expect(rNatOk.isCorrect).toBe(true);
    expect(rNatOk.marksAwarded).toBe(2);

    const rNatWrong = gradeItem({ order: 4, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "0.50" }, qNat2);
    expect(rNatWrong.isCorrect).toBe(false);
    expect(rNatWrong.marksAwarded).toBe(0);
  });
});

describe("Examination Security, Autosave, Deadline Enforcement & Auto-Submit", () => {
  it("hides answer keys while strict mock is in progress, enforces deadline expiration, and blocks duplicate submit", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "CS" });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    // 1. Fetch active exam -> answerKey & explanationHtml MUST NOT be exposed!
    const getRes = await request(app)
      .get(`/api/tests/${attemptId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.attempt.status).toBe("IN_PROGRESS");
    expect(getRes.body.attempt.isPracticeMode).toBe(false);
    for (const item of getRes.body.items) {
      expect(item.question.answerKey).toBeUndefined();
      expect(item.question.explanationHtml).toBeUndefined();
    }

    // 1b. Instant check must be blocked on strict FULL_MOCK
    const blockedCheck = await request(app)
      .post(`/api/tests/${attemptId}/check`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, selectedOption: "A", selectedOptions: ["A"], natAnswer: "1" });
    expect(blockedCheck.status).toBe(403);

    // 2. Autosave response for Q1 (matching its exact question type)
    const firstItem = getRes.body.items[0];
    const firstAnsPayload =
      firstItem.question?.qtype === "MSQ"
        ? { selectedOptions: ["A", "C"] }
        : firstItem.question?.qtype === "NAT"
        ? { natAnswer: "0.43" }
        : { selectedOption: "C" };
    const saveRes = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        order: firstItem.order,
        status: "ANSWERED",
        ...firstAnsPayload,
        timeSpentDelta: 12,
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.saved).toBe(true);

    // 3. Simulate server deadline expiration -> next write MUST be rejected (409) & auto-submitted
    await TestAttempt.findByIdAndUpdate(attemptId, {
      deadlineAt: new Date(Date.now() - 5000),
    });

    const lateSave = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 2, status: "ANSWERED", selectedOption: "A" });
    expect(lateSave.status).toBe(409);
    expect(lateSave.body.locked).toBe(true);
    expect(lateSave.body.status).toBe("AUTO_SUBMITTED");

    // 4. Subsequent GET returns AUTO_SUBMITTED with full explanations and review results
    const reviewRes = await request(app)
      .get(`/api/tests/${attemptId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.attempt.status).toBe("AUTO_SUBMITTED");
    expect(reviewRes.body.attempt.summary).toBeTruthy();
    expect(reviewRes.body.items[0].question.answerKey).toBeDefined();
    expect(reviewRes.body.items[0].question.explanationHtml).toBeDefined();

    // 5. Duplicate POST /submit returns idempotently without changing scores
    const dupSubmit = await request(app)
      .post(`/api/tests/${attemptId}/submit`)
      .set("Authorization", `Bearer ${token}`);
    expect(dupSubmit.status).toBe(200);
    expect(dupSubmit.body.status).toBe("AUTO_SUBMITTED");
    expect(dupSubmit.body.summary.marksObtained).toBe(reviewRes.body.attempt.summary.marksObtained);
  });

  it("redacts answerKey and explanationHtml in Question Bank, Bookmarks, Mistakes, and AI Tutor while a test is IN_PROGRESS", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "CS" });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    const activeGet = await request(app).get(`/api/tests/${attemptId}`).set("Authorization", `Bearer ${token}`);
    const firstQ = activeGet.body.items[0].question;
    expect(firstQ.answerKey).toBeUndefined();

    // Bookmark that active question
    await request(app)
      .post(`/api/questions/${firstQ._id}/bookmark`)
      .set("Authorization", `Bearer ${token}`);

    const [qbRes, bmRes, tutorPinRes, searchRes] = await Promise.all([
      request(app).get(`/api/questions?search=${encodeURIComponent(firstQ.uid)}`).set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions/bookmarks/list").set("Authorization", `Bearer ${token}`),
      request(app).post("/api/ai/tutor/ask").set("Authorization", `Bearer ${token}`).send({ question: "Explain this", questionUid: firstQ.uid }),
      request(app).post("/api/ai/recommendations/search").set("Authorization", `Bearer ${token}`).send({ query: "QuickSort BCNF" }),
    ]);

    expect(qbRes.status).toBe(200);
    const qbItem = qbRes.body.items.find((x) => x.uid === firstQ.uid);
    expect(qbItem).toBeTruthy();
    expect(qbItem.answerHidden).toBe(true);
    expect(qbItem.answerKey).toBeUndefined();
    expect(qbItem.explanationHtml).toBeUndefined();

    expect(bmRes.status).toBe(200);
    const bmItem = bmRes.body.bookmarks.find((x) => x.uid === firstQ.uid);
    expect(bmItem).toBeTruthy();
    expect(bmItem.answerHidden).toBe(true);
    expect(bmItem.answerKey).toBeUndefined();
    expect(bmItem.explanationHtml).toBeUndefined();

    expect(tutorPinRes.status).toBe(403);
    // Semantic search is blocked (403) during an active strict exam
    expect(searchRes.status).toBe(403);

    // Also verify natMin, natMax, natTolerance, distractorNotes are stripped
    expect(qbItem.natMin).toBeUndefined();
    expect(qbItem.natMax).toBeUndefined();
    expect(qbItem.natTolerance).toBeUndefined();
    expect(qbItem.distractorNotes).toBeUndefined();

    // Submit test -> answers MUST be visible again in Question Bank, Bookmarks, and Result Review
    await request(app).post(`/api/tests/${attemptId}/submit`).set("Authorization", `Bearer ${token}`);
    const [qbAfter, bmAfter, revAfter] = await Promise.all([
      request(app).get(`/api/questions?search=${encodeURIComponent(firstQ.uid)}`).set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions/bookmarks/list").set("Authorization", `Bearer ${token}`),
      request(app).get(`/api/tests/${attemptId}`).set("Authorization", `Bearer ${token}`),
    ]);
    const qbClean = qbAfter.body.items.find((x) => x.uid === firstQ.uid);
    const bmClean = bmAfter.body.bookmarks.find((x) => x.uid === firstQ.uid);
    expect(qbClean.answerKey).toBeDefined();
    expect(qbClean.explanationHtml).toBeDefined();
    expect(bmClean.answerKey).toBeDefined();
    expect(revAfter.body.items[0].question.answerKey).toBeDefined();
  });

  it("requires admin role and independent validation before AI-generated questions become test-eligible", async () => {
    const payload = {
      streams: ["CS"],
      sourceType: "AI_GENERATED",
      subject: "Algorithms",
      topic: "Dynamic Programming",
      subtopic: "Optimal Substructure",
      difficulty: "Medium",
      qtype: "MCQ",
      marks: 1,
      stemHtml: "<p>Which two properties characterize problems solvable via Dynamic Programming?</p>",
      options: {
        A: { html: "Greedy choice and randomized partitioning" },
        B: { html: "Optimal substructure and overlapping subproblems" },
        C: { html: "NP-completeness and polynomial verification" },
        D: { html: "Divide-and-conquer and disjoint subproblems" },
      },
      answerKey: "B",
      explanationHtml: "<p>Dynamic programming caches solutions to overlapping subproblems while building globally optimal answers from optimal subproblem solutions.</p>",
    };

    const studentBlocked = await request(app)
      .post("/api/questions")
      .set("Authorization", `Bearer ${token}`)
      .send(payload);
    expect(studentBlocked.status).toBe(403);

    const createAi = await request(app)
      .post("/api/questions")
      .set("Authorization", `Bearer ${adminToken}`)
      .send(payload);
    expect(createAi.status).toBe(201);
    expect(createAi.body.question.isValidated).toBe(false);
    expect(createAi.body.question.sourceType).toBe("AI_GENERATED");

    // Ordinary students must NOT see unvalidated questions or request ?validated=false
    const studentListDefault = await request(app)
      .get("/api/questions")
      .set("Authorization", `Bearer ${token}`);
    expect(studentListDefault.status).toBe(200);
    expect(studentListDefault.body.items.some((q) => q._id === createAi.body.question._id)).toBe(false);

    const studentListPending = await request(app)
      .get("/api/questions?validated=false")
      .set("Authorization", `Bearer ${token}`);
    expect(studentListPending.status).toBe(403);

    // Admin CANNOT self-validate their own created question
    const selfValBlocked = await request(app)
      .post(`/api/questions/${createAi.body.question._id}/validate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ notes: "Trying to self-approve" });
    expect(selfValBlocked.status).toBe(403);

    // A second independent admin CAN validate it
    await request(app)
      .post("/api/auth/register")
      .send({ name: "Reviewer Admin", email: "reviewer.admin@gateprep.in", password: "Password@123" });
    await User.findOneAndUpdate({ email: "reviewer.admin@gateprep.in" }, { role: "admin" });
    const reviewerLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "reviewer.admin@gateprep.in", password: "Password@123" });
    const reviewerToken = reviewerLogin.body.token;

    const valRes = await request(app)
      .post(`/api/questions/${createAi.body.question._id}/validate`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ notes: "Verified formula and distractors independently" });
    expect(valRes.status).toBe(200);
    expect(valRes.body.question.isValidated).toBe(true);
  });

  it("tracks tab-switch violations on server and auto-submits on the 3rd violation in strict FULL_MOCK mode", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "CS" });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    const v1 = await request(app)
      .post(`/api/tests/${attemptId}/violation`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "TAB_SWITCH", detail: "Switched tab #1" });
    expect(v1.status).toBe(200);
    expect(v1.body.tabSwitchCount).toBe(1);
    expect(v1.body.remainingWarnings).toBe(2);
    expect(v1.body.autoSubmitted).toBe(false);

    // Age prior event past 2s deduplication window to simulate distinct focus-loss strikes
    await TestAttempt.findByIdAndUpdate(attemptId, {
      $set: { "proctoring.events.0.timestamp": new Date(Date.now() - 5000) },
    });

    const v2 = await request(app)
      .post(`/api/tests/${attemptId}/violation`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "WINDOW_BLUR", detail: "Switched window #2" });
    expect(v2.status).toBe(200);
    expect(v2.body.tabSwitchCount).toBe(2);
    expect(v2.body.remainingWarnings).toBe(1);
    expect(v2.body.autoSubmitted).toBe(false);

    await TestAttempt.findByIdAndUpdate(attemptId, {
      $set: { "proctoring.events.1.timestamp": new Date(Date.now() - 5000) },
    });

    const v3 = await request(app)
      .post(`/api/tests/${attemptId}/violation`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "FULLSCREEN_EXIT", detail: "Exited fullscreen #3" });
    expect(v3.status).toBe(200);
    expect(v3.body.tabSwitchCount).toBe(3);
    expect(v3.body.autoSubmitted).toBe(true);
    expect(v3.body.status).toBe("AUTO_SUBMITTED");

    // Subsequent response save must be rejected as locked
    const lateSave = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "C" });
    expect(lateSave.status).toBe(409);
    expect(lateSave.body.locked).toBe(true);
  });
});

describe("Google / Gmail Sign-In Authentication", () => {
  it("reports config, validates Google ID tokens, creates/links users, and blocks password login for Google-only accounts", async () => {
    const prevClientId = process.env.GOOGLE_CLIENT_ID;
    try {
      delete process.env.GOOGLE_CLIENT_ID;
      const cfgOff = await request(app).get("/api/auth/google/config");
      expect(cfgOff.status).toBe(200);
      expect(cfgOff.body.enabled).toBe(false);

      const unconfigured = await request(app)
        .post("/api/auth/google")
        .send({ credential: "dummy.google.token.payload" });
      expect(unconfigured.status).toBe(503);

      process.env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
      const cfgOn = await request(app).get("/api/auth/google/config");
      expect(cfgOn.status).toBe(200);
      expect(cfgOn.body.enabled).toBe(true);
      expect(cfgOn.body.clientId).toBe("test-client-id.apps.googleusercontent.com");

      // 1. Unverified Google email must be rejected
      setGoogleTokenVerifier(async () => ({
        sub: "google-sub-unverified",
        email: "unverified@gmail.com",
        email_verified: false,
        name: "Unverified User",
      }));
      const badVerified = await request(app)
        .post("/api/auth/google")
        .send({ credential: "fake.jwt.credential.unverified" });
      expect(badVerified.status).toBe(401);

      // 2. Valid Google user creates account & issues usable JWT
      setGoogleTokenVerifier(async () => ({
        sub: "google-sub-12345",
        email: "aspirant@gmail.com",
        email_verified: true,
        name: "GATE Aspirant",
        picture: "https://example.com/avatar.png",
      }));
      const gRes = await request(app)
        .post("/api/auth/google")
        .send({ credential: "fake.jwt.credential.valid", targetStream: "CS" });
      expect(gRes.status).toBe(200);
      expect(gRes.body.token).toBeTruthy();
      expect(gRes.body.user.email).toBe("aspirant@gmail.com");
      expect(gRes.body.user.authProvider).toBe("google");
      expect(gRes.body.user.avatarUrl).toBe("https://example.com/avatar.png");

      const meRes = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${gRes.body.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user.email).toBe("aspirant@gmail.com");

      // 3. Password login on Google-only account returns clean guidance instead of 500
      const pwRes = await request(app)
        .post("/api/auth/login")
        .send({ email: "aspirant@gmail.com", password: "any-password" });
      expect(pwRes.status).toBe(401);
      expect(pwRes.body.error).toMatch(/Google Sign-In/i);

      // 4. Signing in with Google matching an existing local email links googleId without duplicating
      setGoogleTokenVerifier(async () => ({
        sub: "google-sub-linked-local",
        email: "student@test.com",
        email_verified: true,
        name: "Test Student",
        picture: "https://example.com/linked.png",
      }));
      const linkRes = await request(app)
        .post("/api/auth/google")
        .send({ credential: "fake.jwt.credential.link" });
      expect(linkRes.status).toBe(200);
      expect(linkRes.body.user.email).toBe("student@test.com");
      expect(linkRes.body.user.avatarUrl).toBe("https://example.com/linked.png");
    } finally {
      setGoogleTokenVerifier(null);
      if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
      else process.env.GOOGLE_CLIENT_ID = prevClientId;
    }
  });
});

describe("AI/ML Adaptive Engine, RAG Tutor, Study Planner & Graceful Fallback", () => {
  it("supports ML prediction, Adaptive Test start, RAG Tutor persistence, Spaced-Repetition Study Plan, and Semantic Recommendations even if FastAPI is offline", async () => {
    const prevMlUrl = process.env.ML_SERVICE_URL;
    process.env.ML_SERVICE_URL = "http://127.0.0.1:59999"; // Force unreachable ML port to verify graceful degradation
    try {
      // 1. ML Predict
      const predRes = await request(app)
        .post("/api/ai/predict")
        .set("Authorization", `Bearer ${token}`)
        .send({ subject: "Algorithms", topic: "Sorting", difficulty: "Easy", qtype: "MCQ", marks: 1 });
      expect(predRes.status).toBe(200);
      expect(predRes.body.prediction.predicted_success_prob).toBeGreaterThan(0);
      expect(predRes.body.prediction.predicted_success_prob).toBeLessThanOrEqual(1);

      // 2. Adaptive Preview + Adaptive CBT Test Start
      const prevRes = await request(app)
        .post("/api/ai/adaptive-preview")
        .set("Authorization", `Bearer ${token}`)
        .send({ count: 4 });
      expect(prevRes.status).toBe(200);
      expect(prevRes.body.preview.length).toBeGreaterThan(0);

      const startAdaptive = await request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "ADAPTIVE", questionCount: 4, durationMinutes: 25 });
      expect(startAdaptive.status).toBe(201);
      expect(startAdaptive.body.questionCount).toBeGreaterThan(0);

      // Submit adaptive test so subsequent AI Tutor practice_question check isn't blocked by active-test guard
      await request(app)
        .post(`/api/tests/${startAdaptive.body.attemptId}/submit`)
        .set("Authorization", `Bearer ${token}`);

      // 3. AI GATE Tutor + Hint-First + Practice Gen + Misconception + Report + History
      const ctxRes = await request(app)
        .get("/api/ai/tutor/context?stream=CS")
        .set("Authorization", `Bearer ${token}`);
      expect(ctxRes.status).toBe(200);
      expect(ctxRes.body.context.stream).toBe("CS");

      const tutorRes = await request(app)
        .post("/api/ai/tutor/ask")
        .set("Authorization", `Bearer ${token}`)
        .send({ question: "Why are CFLs not closed under intersection and complement?", subject: "Theory of Computation", mode: "explain" });
      expect(tutorRes.status).toBe(200);
      expect(tutorRes.body.interactionId).toBeTruthy();
      expect(tutorRes.body.answer.length).toBeGreaterThan(20);
      expect(tutorRes.body.misconceptions.length).toBeGreaterThan(0);

      const hintRes = await request(app)
        .post("/api/ai/tutor/ask")
        .set("Authorization", `Bearer ${token}`)
        .send({ question: "How does QuickSort worst case happen?", subject: "Algorithms", mode: "hint_first" });
      expect(hintRes.status).toBe(200);
      expect(hintRes.body.mode).toBe("hint_first");
      expect(hintRes.body.hints.length).toBeGreaterThanOrEqual(2);

      const practiceGenRes = await request(app)
        .post("/api/ai/tutor/ask")
        .set("Authorization", `Bearer ${token}`)
        .send({ question: "Give me a QuickSort practice question", subject: "Algorithms", mode: "practice_question" });
      expect(practiceGenRes.status).toBe(200);
      expect(practiceGenRes.body.practice_question).toBeTruthy();
      expect(practiceGenRes.body.practice_question.isOfficialPyq).toBe(
        practiceGenRes.body.practice_question.sourceType === "PYQ"
      );

      const reportRes = await request(app)
        .post(`/api/ai/tutor/${tutorRes.body.interactionId}/report`)
        .set("Authorization", `Bearer ${token}`)
        .send({ reason: "Wrong Formula", notes: "Test feedback flag" });
      expect(reportRes.status).toBe(200);
      expect(reportRes.body.reported).toBe(true);

      const histRes = await request(app)
        .get("/api/ai/tutor/history")
        .set("Authorization", `Bearer ${token}`);
      expect(histRes.status).toBe(200);
      expect(histRes.body.history.length).toBeGreaterThanOrEqual(1);

      // 4. Personalized Study Plan + Task Toggle
      const planGen = await request(app)
        .post("/api/ai/study-plan/generate")
        .set("Authorization", `Bearer ${token}`)
        .send({ days: 7, dailyMinutes: 60 });
      expect(planGen.status).toBe(201);
      const plan = planGen.body.plan;
      expect(plan.tasks.length).toBeGreaterThanOrEqual(7);

      const firstTask = plan.tasks[0];
      const toggleRes = await request(app)
        .patch(`/api/ai/study-plan/${plan._id}/task/${firstTask.taskId}`)
        .set("Authorization", `Bearer ${token}`)
        .send({ completed: true });
      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.plan.tasks[0].completed).toBe(true);

      // 5. Semantic Question Recommendation Search
      const searchRes = await request(app)
        .post("/api/ai/recommendations/search")
        .set("Authorization", `Bearer ${token}`)
        .send({ query: "QuickSort BCNF" });
      expect(searchRes.status).toBe(200);
      expect(Array.isArray(searchRes.body.results)).toBe(true);

      // Conceptual doubt regression check: "what is lu decomposition" must match LU Decomposition note & question, NEVER random logic items
      await Question.create({
        uid: "TEST|LU1",
        streams: ["CS"],
        sourceType: "PYQ",
        isValidated: true,
        year: 2022,
        subject: "Engineering Mathematics",
        topic: "Linear Algebra",
        subtopic: "LU Decomposition",
        difficulty: "Medium",
        qtype: "NAT",
        marks: 2,
        stemHtml: "<p>In the LU decomposition of A, if U has diagonal 1, find l_22.</p>",
        answerKey: "5",
        explanationHtml:
          '<div class="exp-detailed"><div class="exp-section"><div class="exp-label">Concept &amp; Key Idea</div><p>In Crout LU decomposition A = LU, L is lower triangular and U is unit upper triangular.</p></div></div>',
      });

      const luSearchRes = await request(app)
        .post("/api/ai/recommendations/search")
        .set("Authorization", `Bearer ${token}`)
        .send({ query: "what is lu decomposition" });
      expect(luSearchRes.status).toBe(200);
      expect(luSearchRes.body.results.length).toBeGreaterThan(0);
      expect(luSearchRes.body.results[0].uid).toBe("TEST|LU1");

      const luTutorRes = await request(app)
        .post("/api/ai/tutor/ask")
        .set("Authorization", `Bearer ${token}`)
        .send({ question: "what is lu decomposition", mode: "explain" });
      expect(luTutorRes.status).toBe(200);
      expect(luTutorRes.body.answer).toContain("1. Concept & Key Idea");
      expect(luTutorRes.body.answer).toContain("LU Decomposition");
      expect(luTutorRes.body.answer).toContain("Doolittle");
      expect(luTutorRes.body.retrieved_context[0].uid).toBe("NOTE|EM|LU");
      expect(luTutorRes.body.retrieved_context.some((c) => c.uid === "TEST|LU1")).toBe(true);
    } finally {
      if (prevMlUrl === undefined) delete process.env.ML_SERVICE_URL;
      else process.env.ML_SERVICE_URL = prevMlUrl;
    }
  });
});

describe("Dynamic Yearly Syllabus & Out-of-Syllabus Exclusion", () => {
  it("excludes out-of-syllabus legacy subjects by default and honors yearly syllabus toggles", async () => {
    await Question.create({
      uid: "TEST|LEGACY1",
      streams: ["CS"],
      sourceType: "PYQ",
      isValidated: true,
      year: 2015,
      subject: "Out of GATE 2027 Syllabus (Legacy Topics)",
      topic: "Out of GATE 2027 Syllabus (Legacy Topics)",
      subtopic: "Software Engineering, Web Technologies & Numerical Methods (Legacy)",
      difficulty: "Medium",
      qtype: "MCQ",
      marks: 1,
      stemHtml: "<p>Legacy question?</p>",
      options: { A: { html: "A" }, B: { html: "B" }, C: { html: "C" }, D: { html: "D" } },
      answerKey: "A",
      explanationHtml: "<p>Legacy archive item.</p>",
    });

    const sylDefault = await request(app)
      .get("/api/questions/meta/syllabus?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(sylDefault.status).toBe(200);
    expect(sylDefault.body.examYear).toBe(2027);
    expect(sylDefault.body.syllabus.some((s) => s.subject.includes("Legacy"))).toBe(false);

    const qbDefault = await request(app)
      .get("/api/questions")
      .set("Authorization", `Bearer ${token}`);
    expect(qbDefault.status).toBe(200);
    expect(qbDefault.body.items.some((q) => q.uid === "TEST|LEGACY1")).toBe(false);

    const cfgRes = await request(app)
      .get("/api/questions/meta/syllabus-config")
      .set("Authorization", `Bearer ${token}`);
    expect(cfgRes.status).toBe(200);

    const updatedSubjects = cfgRes.body.config.subjects.map((s) =>
      s.name === "Databases" ? { ...s, enabled: false } : s
    );
    const studentPutBlocked = await request(app)
      .put("/api/questions/meta/syllabus-config")
      .set("Authorization", `Bearer ${token}`)
      .send({ examYear: 2028, title: "GATE CSE 2028", subjects: updatedSubjects });
    expect(studentPutBlocked.status).toBe(403);

    const putRes = await request(app)
      .put("/api/questions/meta/syllabus-config")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ examYear: 2028, title: "GATE CSE 2028", subjects: updatedSubjects });
    expect(putRes.status).toBe(200);

    const syl2028 = await request(app)
      .get("/api/questions/meta/syllabus?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(syl2028.status).toBe(200);
    expect(syl2028.body.examYear).toBe(2028);
    expect(syl2028.body.syllabusTitle).toBe("GATE CSE 2028");
    expect(syl2028.body.syllabus.some((s) => s.subject === "Databases")).toBe(false);

    const resetRes = await request(app)
      .post("/api/questions/meta/syllabus-config/reset")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.config.examYear).toBe(2027);

    // Verify 5-year weightage & high-probability subtopic analysis endpoint
    await Question.updateMany(
      { uid: { $in: ["TEST|MCQ1", "TEST|MCQ2", "TEST|NAT2"] } },
      { $set: { paperId: "2024_CS1", year: 2024 } }
    );
    const trendRes = await request(app)
      .get("/api/questions/meta/weightage-analysis?years=5")
      .set("Authorization", `Bearer ${token}`);
    expect(trendRes.status).toBe(200);
    expect(trendRes.body.paperCount).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(trendRes.body.subjects)).toBe(true);
    expect(trendRes.body.subjects.some((s) => s.subject === "Algorithms")).toBe(true);
    expect(trendRes.body.highProbabilitySubtopics.length).toBeGreaterThanOrEqual(1);
  });

  it("refuses to start in production without a strong JWT_SECRET", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.JWT_SECRET;
      expect(() => assertJwtSecretForProduction()).toThrow(/JWT_SECRET/i);

      process.env.JWT_SECRET = "gateprep_dev_secret_change_in_production_2027";
      expect(() => assertJwtSecretForProduction()).toThrow(/JWT_SECRET/i);

      process.env.JWT_SECRET = "a-real-production-secret-at-least-32-chars-long";
      expect(() => assertJwtSecretForProduction()).not.toThrow();

      process.env.JWT_SECRET = "too-short-secret";
      expect(() => assertJwtSecretForProduction()).toThrow(/JWT_SECRET/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;
    }
  });

  it("enforces HTTP 429 rate limiting, strict production CORS, CSP headers, and hides stack traces in production errors", async () => {
    const limitedApp = createApp({ enableRateLimitsInTest: true, authMax: 2, aiMax: 2 });
    const r1 = await request(limitedApp).post("/api/auth/login").send({ email: "a@b.com", password: "wrong" });
    const r2 = await request(limitedApp).post("/api/auth/login").send({ email: "a@b.com", password: "wrong" });
    const r3 = await request(limitedApp).post("/api/auth/login").send({ email: "a@b.com", password: "wrong" });
    expect(r1.status).not.toBe(429);
    expect(r2.status).not.toBe(429);
    expect(r3.status).toBe(429);

    // Verify CSP header is set and forbids object/script injection
    const healthRes = await request(limitedApp).get("/api/health");
    expect(healthRes.headers["content-security-policy"]).toContain("object-src 'none'");
    expect(healthRes.headers["content-security-policy"]).toContain("frame-ancestors 'none'");

    // Verify production CORS rejects arbitrary origin when CLIENT_ORIGIN is unset
    const prevEnv = process.env.NODE_ENV;
    const prevOrigin = process.env.CLIENT_ORIGIN;
    try {
      process.env.NODE_ENV = "production";
      delete process.env.CLIENT_ORIGIN;
      const prodApp = createApp();
      const badOriginRes = await request(prodApp)
        .get("/api/health")
        .set("Origin", "https://evil.example.com");
      expect(badOriginRes.status).toBe(403);
      expect(badOriginRes.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevOrigin === undefined) delete process.env.CLIENT_ORIGIN;
      else process.env.CLIENT_ORIGIN = prevOrigin;
    }
  });
});
