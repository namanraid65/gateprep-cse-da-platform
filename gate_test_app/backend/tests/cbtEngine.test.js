import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { checkAndEnforceDeadline } from "../src/services/timerService.js";
import { gradeItem, hasUserResponse, isValidNatInput } from "../src/services/gradingService.js";

let mongod;
let app;
let token;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const reg = await request(app).post("/api/auth/register").send({
    name: "CBT Edge Tester",
    email: "cbt_edge@test.com",
    password: "Password123",
    targetStream: "CS",
  });
  expect(reg.status).toBe(201);
  token = reg.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("GATE CBT Examination Modes, Edge Cases & Post-Exam Analytics", () => {
  it("generates Topic, Subject, Multi-Subject, and Full CS Mock (65Q/100M) tests, and rejects DA under CS-only lock", async () => {
    const [topicRes, subjRes, multiRes, fullCsRes, daRejectRes] = await Promise.all([
      request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "TOPIC", stream: "CS", subjects: ["Operating System"], subtopics: ["Deadlock"], questionCount: 5, durationMinutes: 15 }),
      request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "SUBJECT", stream: "CS", subjects: ["Databases"], questionCount: 10, durationMinutes: 25 }),
      request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "CUSTOM", stream: "CS", subjects: ["Algorithms", "Compiler Design"], questionCount: 12, durationMinutes: 30 }),
      request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "FULL_MOCK", stream: "CS" }),
      request(app)
        .post("/api/tests/start")
        .set("Authorization", `Bearer ${token}`)
        .send({ mode: "FULL_MOCK", stream: "DA" }),
    ]);

    expect(topicRes.status).toBe(201);
    expect(topicRes.body.questionCount).toBe(5);

    expect(subjRes.status).toBe(201);
    expect(subjRes.body.questionCount).toBe(10);

    expect(multiRes.status).toBe(201);
    expect(multiRes.body.questionCount).toBe(12);

    expect(fullCsRes.status).toBe(201);
    expect(fullCsRes.body.questionCount).toBe(65);
    expect(fullCsRes.body.totalMarks).toBe(100);

    // Verify mock order: GA first (Q1-Q10), then Technical 1-mark (Q11-Q35), then Technical 2-mark (Q36-Q65), with subjects shuffled within groups
    const mockGet = await request(app)
      .get(`/api/tests/${fullCsRes.body.attemptId}`)
      .set("Authorization", `Bearer ${token}`);
    const mockItems = mockGet.body.items;
    const gaSlice = mockItems.slice(0, 10);
    const tech1Slice = mockItems.slice(10, 35);
    const tech2Slice = mockItems.slice(35, 65);
    expect(gaSlice.every((it) => it.subject === "General Aptitude" || it.question?.subject === "General Aptitude")).toBe(true);
    expect(tech1Slice.every((it) => it.marks === 1 && it.question?.subject !== "General Aptitude")).toBe(true);
    expect(tech2Slice.every((it) => it.marks === 2 && it.question?.subject !== "General Aptitude")).toBe(true);
    expect(new Set(tech1Slice.map((it) => it.question?.subject)).size).toBeGreaterThan(3);
    expect(new Set(tech2Slice.map((it) => it.question?.subject)).size).toBeGreaterThan(3);

    expect(daRejectRes.status).toBe(400);
  });

  it("supports resume after browser refresh, clamps timeSpentDelta, rejects invalid responses, prevents duplicate submit, and computes QType & Difficulty analytics", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "CUSTOM", stream: "CS", questionCount: 8, durationMinutes: 20, replacePrevious: true });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    // Invalid option string must be rejected cleanly
    const badSave = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "Z" });
    expect(badSave.status).toBe(400);

    const startGet = await request(app).get(`/api/tests/${attemptId}`).set("Authorization", `Bearer ${token}`);
    const buildAns = (it, optLetter) =>
      it.question?.qtype === "MSQ"
        ? { selectedOptions: [optLetter] }
        : it.question?.qtype === "NAT"
        ? { natAnswer: "42" }
        : { selectedOption: optLetter };

    // Save Q1, mark Q2, jump to index 2 (simulating mid-exam work before refresh/close)
    await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", ...buildAns(startGet.body.items[0], "B"), timeSpentDelta: 3600, currentQuestionIndex: 2 });

    await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 2, status: "ANSWERED_AND_MARKED", ...buildAns(startGet.body.items[1], "A"), currentQuestionIndex: 2 });

    // 1. Resume check via /active & GET /:id (as if user reopened browser)
    const activeRes = await request(app)
      .get("/api/tests/active")
      .set("Authorization", `Bearer ${token}`);
    expect(activeRes.status).toBe(200);
    const foundActive = activeRes.body.activeAttempts.find((a) => a._id === attemptId);
    expect(foundActive).toBeTruthy();
    expect(foundActive.answeredCount).toBe(2);
    expect(foundActive.currentQuestionIndex).toBe(2);

    const resumed = await request(app)
      .get(`/api/tests/${attemptId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.attempt.currentQuestionIndex).toBe(2);
    const q1Type = startGet.body.items[0].question?.qtype;
    if (q1Type === "MSQ") expect(resumed.body.items[0].selectedOptions).toEqual(["B"]);
    else if (q1Type === "NAT") expect(resumed.body.items[0].natAnswer).toBe("42");
    else expect(resumed.body.items[0].selectedOption).toBe("B");
    expect(resumed.body.items[1].status).toBe("ANSWERED_AND_MARKED");
    // Forged 3600s time delta on a <10s-old exam must be clamped by server
    expect(resumed.body.items[0].timeSpentSeconds).toBeLessThan(30);

    // 2. Concurrent duplicate submission race must grade atomically once and return identical summaries
    const [s1, s2, s3] = await Promise.all([
      request(app).post(`/api/tests/${attemptId}/submit`).set("Authorization", `Bearer ${token}`),
      request(app).post(`/api/tests/${attemptId}/submit`).set("Authorization", `Bearer ${token}`),
      request(app).post(`/api/tests/${attemptId}/submit`).set("Authorization", `Bearer ${token}`),
    ]);
    expect(s1.status).toBe(200);
    expect(s2.status).toBe(200);
    expect(s3.status).toBe(200);
    expect(s1.body.summary.marksObtained).toBe(s2.body.summary.marksObtained);
    expect(s2.body.summary.marksObtained).toBe(s3.body.summary.marksObtained);

    // 3. Full post-exam analytics presence
    const sm = s1.body.summary;
    expect(Array.isArray(sm.subjectStats)).toBe(true);
    expect(Array.isArray(sm.topicStats)).toBe(true);
    expect(Array.isArray(sm.qtypeStats)).toBe(true);
    expect(Array.isArray(sm.difficultyStats)).toBe(true);
    expect(sm.qtypeStats.length).toBeGreaterThan(0);
    expect(sm.difficultyStats.length).toBeGreaterThan(0);
    expect(typeof sm.negativeMarksDeducted).toBe("number");
    expect(typeof sm.accuracy).toBe("number");
  });

  it("auto-submits expired strict FULL_MOCK exams on the server even when client browser is closed", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "CS" });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    // Simulate browser closed and server deadline passing
    const expiredDeadline = new Date(Date.now() - 15000);
    const attDoc = await TestAttempt.findByIdAndUpdate(
      attemptId,
      { $set: { deadlineAt: expiredDeadline } },
      { new: true }
    );

    const locked = await checkAndEnforceDeadline(attDoc, new Date());
    expect(locked).toBe(true);

    const lateSave = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "A" });
    expect(lateSave.status).toBe(409);
    expect(lateSave.body.locked).toBe(true);
    expect(lateSave.body.status).toBe("AUTO_SUBMITTED");
  });

  it("supports Practice Mode with instant answer checking, zero proctoring/auto-submit, and records analytics + mistakes", async () => {
    const pracReg = await request(app).post("/api/auth/register").send({
      name: "Practice Student",
      email: "prac_mode@test.com",
      password: "Password123",
      targetStream: "CS",
    });
    expect(pracReg.status).toBe(201);
    const pracToken = pracReg.body.token;

    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${pracToken}`)
      .send({ mode: "TOPIC", stream: "CS", subjects: ["Operating System"], qtypes: ["MCQ"], questionCount: 2, durationMinutes: 5 });
    expect(startRes.status).toBe(201);
    expect(startRes.body.isPracticeMode).toBe(true);
    const pId = startRes.body.attemptId;

    // Deadline expiry & proctoring violations must NOT auto-submit Practice sessions
    const pastDeadline = new Date(Date.now() - 60000);
    const attDoc = await TestAttempt.findByIdAndUpdate(pId, { $set: { deadlineAt: pastDeadline } }, { new: true });
    expect(await checkAndEnforceDeadline(attDoc, new Date())).toBe(false);

    for (let s = 0; s < 4; s++) {
      const vRes = await request(app)
        .post(`/api/tests/${pId}/violation`)
        .set("Authorization", `Bearer ${pracToken}`)
        .send({ type: "TAB_SWITCH", detail: "Allowed in practice" });
      expect(vRes.status).toBe(200);
      expect(vRes.body.autoSubmitted).toBe(false);
      expect(vRes.body.isPracticeMode).toBe(true);
    }

    const fetchRes = await request(app).get(`/api/tests/${pId}`).set("Authorization", `Bearer ${pracToken}`);
    expect(fetchRes.status).toBe(200);
    expect(fetchRes.body.attempt.isPracticeMode).toBe(true);
    expect(fetchRes.body.items[0].question.answerKey).toBeUndefined();

    // Check Q1 with an intentionally wrong option so Mistake Notebook logs it when finished
    const fullQ1 = await Question.findById(fetchRes.body.items[0].questionId).lean();
    const wrongOpt = ["A", "B", "C", "D"].find((c) => c !== fullQ1.answerKey) || "D";
    const checkRes = await request(app)
      .post(`/api/tests/${pId}/check`)
      .set("Authorization", `Bearer ${pracToken}`)
      .send({ order: 1, selectedOption: wrongOpt, timeSpentDelta: 10 });
    expect(checkRes.status).toBe(200);
    expect(checkRes.body.checked).toBe(true);
    expect(checkRes.body.result.isCorrect).toBe(false);
    expect(checkRes.body.result.answerKey).toBe(fullQ1.answerKey);
    expect(checkRes.body.result.explanationHtml).toBeTruthy();

    // Finish Practice -> must record in Analytics and Mistake Notebook
    const finishRes = await request(app).post(`/api/tests/${pId}/submit`).set("Authorization", `Bearer ${pracToken}`);
    expect(finishRes.status).toBe(200);
    expect(finishRes.body.status).toBe("SUBMITTED");

    const [anRes, mkRes] = await Promise.all([
      request(app).get("/api/analytics/overview").set("Authorization", `Bearer ${pracToken}`),
      request(app).get("/api/mistakes").set("Authorization", `Bearer ${pracToken}`),
    ]);
    expect(anRes.status).toBe(200);
    expect(anRes.body.kpis.totalTests).toBe(1);
    expect(mkRes.status).toBe(200);
    expect(mkRes.body.mistakes.length).toBe(1);
    expect(mkRes.body.mistakes[0].uid).toBe(fullQ1.uid);
  });

  it("computes honest zeroed empty states for new users and real syllabus/streak/readiness/dailyGoal metrics after activity", async () => {
    const freshReg = await request(app).post("/api/auth/register").send({
      name: "Fresh Student",
      email: "fresh_dash@test.com",
      password: "Password123",
      targetStream: "CS",
    });
    expect(freshReg.status).toBe(201);
    const freshToken = freshReg.body.token;

    const emptyDash = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${freshToken}`);
    expect(emptyDash.status).toBe(200);
    expect(emptyDash.body.kpis.totalTests).toBe(0);
    expect(emptyDash.body.kpis.syllabusCompletionPct).toBe(0);
    expect(emptyDash.body.kpis.studyStreakDays).toBe(0);
    expect(emptyDash.body.readiness.calibrated).toBe(false);
    expect(emptyDash.body.readiness.projectedScore).toBe(0);
    expect(emptyDash.body.dailyGoal).toBeNull();

    // Now generate a plan and submit 1 real test
    const planRes = await request(app)
      .post("/api/ai/study-plan/generate")
      .set("Authorization", `Bearer ${freshToken}`)
      .send({ days: 7, dailyMinutes: 60 });
    expect(planRes.status).toBe(201);

    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${freshToken}`)
      .send({ mode: "SUBJECT", stream: "CS", subjects: ["Algorithms"], qtypes: ["MCQ"], questionCount: 5, durationMinutes: 15 });
    expect(startRes.status).toBe(201);

    await request(app)
      .put(`/api/tests/${startRes.body.attemptId}/response`)
      .set("Authorization", `Bearer ${freshToken}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "A", timeSpentDelta: 10 });

    await request(app)
      .post(`/api/tests/${startRes.body.attemptId}/submit`)
      .set("Authorization", `Bearer ${freshToken}`);

    const liveDash = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${freshToken}`);
    expect(liveDash.status).toBe(200);
    expect(liveDash.body.kpis.totalTests).toBe(1);
    expect(liveDash.body.kpis.studyStreakDays).toBeGreaterThanOrEqual(1);
    expect(liveDash.body.kpis.syllabusCompletionPct).toBe(liveDash.body.syllabusProgress.completionPct);
    expect(liveDash.body.kpis.learningCount).toBeGreaterThan(0);
    expect(liveDash.body.readiness.calibrated).toBe(false);
    expect(liveDash.body.readiness.band).toBe("Insufficient Data");
    expect(liveDash.body.dailyGoal).toBeTruthy();
    expect(liveDash.body.dailyGoal.targetMinutes).toBe(60);
    expect(liveDash.body.upcomingMock).toBeTruthy();
  });

  it("enforces one active attempt per mode, monotonic clientSeq saves, strict response validation, NAT tolerance precedence & malformed input rejection, and violation deduplication", async () => {
    const reg2 = await request(app).post("/api/auth/register").send({
      name: "Engine Hardening User",
      email: "engine_hardening@test.com",
      password: "Password123",
      targetStream: "CS",
    });
    const tok2 = reg2.body.token;

    // 1. Multiple active attempt prevention for same (userId, mode)
    const [a1, a2] = await Promise.all([
      request(app).post("/api/tests/start").set("Authorization", `Bearer ${tok2}`).send({ mode: "FULL_MOCK", stream: "CS" }),
      request(app).post("/api/tests/start").set("Authorization", `Bearer ${tok2}`).send({ mode: "FULL_MOCK", stream: "CS" }),
    ]);
    const statuses = [a1.status, a2.status].sort();
    expect(statuses).toEqual([201, 409]);
    const activeMockId = a1.status === 201 ? a1.body.attemptId : a2.body.attemptId;

    // 2. Concurrent / stale out-of-order response writes via clientSeq
    const getMock = await request(app).get(`/api/tests/${activeMockId}`).set("Authorization", `Bearer ${tok2}`);
    const firstMcq = getMock.body.items.find((it) => it.question?.qtype === "MCQ");
    const saveNewer = await request(app)
      .put(`/api/tests/${activeMockId}/response`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ order: firstMcq.order, status: "ANSWERED", selectedOption: "B", clientSeq: 10 });
    expect(saveNewer.status).toBe(200);
    const saveStale = await request(app)
      .put(`/api/tests/${activeMockId}/response`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ order: firstMcq.order, status: "ANSWERED", selectedOption: "A", clientSeq: 5 });
    expect(saveStale.status).toBe(200);
    expect(saveStale.body.staleIgnored).toBe(true);
    const afterStale = await request(app).get(`/api/tests/${activeMockId}`).set("Authorization", `Bearer ${tok2}`);
    expect(afterStale.body.items.find((it) => it.order === firstMcq.order).selectedOption).toBe("B");

    // 3. Strict response validation: unexpected fields, conflicting status, cross-type fields, malformed NAT
    const extraField = await request(app)
      .put(`/api/tests/${activeMockId}/response`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ order: firstMcq.order, status: "ANSWERED", selectedOption: "B", forgedScore: 100 });
    expect(extraField.status).toBe(400);

    const conflictStatus = await request(app)
      .put(`/api/tests/${activeMockId}/response`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ order: firstMcq.order, status: "NOT_ANSWERED", selectedOption: "B" });
    expect(conflictStatus.status).toBe(400);

    const crossType = await request(app)
      .put(`/api/tests/${activeMockId}/response`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ order: firstMcq.order, status: "ANSWERED", natAnswer: "42" });
    expect(crossType.status).toBe(400);

    const natItem = getMock.body.items.find((it) => it.question?.qtype === "NAT");
    if (natItem) {
      for (const badNat of [".", "-", "+", "-.", "abc"]) {
        const resBad = await request(app)
          .put(`/api/tests/${activeMockId}/response`)
          .set("Authorization", `Bearer ${tok2}`)
          .send({ order: natItem.order, status: "ANSWERED", natAnswer: badNat });
        expect(resBad.status).toBe(400);
      }
    }

    // 4. Focus-monitoring strike deduplication (paired TAB_SWITCH + WINDOW_BLUR within 2s counts as 1)
    const v1 = await request(app)
      .post(`/api/tests/${activeMockId}/violation`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ type: "TAB_SWITCH", detail: "Tab switch" });
    const v2 = await request(app)
      .post(`/api/tests/${activeMockId}/violation`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ type: "WINDOW_BLUR", detail: "Paired blur" });
    expect(v1.body.tabSwitchCount).toBe(1);
    expect(v2.body.deduplicated).toBe(true);
    expect(v2.body.tabSwitchCount).toBe(1);

    const badViol = await request(app)
      .post(`/api/tests/${activeMockId}/violation`)
      .set("Authorization", `Bearer ${tok2}`)
      .send({ type: "TAB_SWITCH", extra: "bad" });
    expect(badViol.status).toBe(400);

    // 5. Explicit replacePrevious: true safely submits previous active attempt without losing history
    const replaced = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${tok2}`)
      .send({ mode: "FULL_MOCK", stream: "CS", replacePrevious: true });
    expect(replaced.status).toBe(201);
    const oldAttempt = await TestAttempt.findById(activeMockId).lean();
    expect(oldAttempt.status).toBe("SUBMITTED");

    // 6. NAT tolerance precedence & boundary checks + malformed input rejection
    const natQ = { _id: new mongoose.Types.ObjectId(), answerKey: "10.0", natTolerance: 0.01 };
    expect(gradeItem({ order: 1, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "10.05" }, natQ, { natTolerance: 0.05 }).isCorrect).toBe(true);
    expect(gradeItem({ order: 1, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "10.051" }, natQ, { natTolerance: 0.05 }).isCorrect).toBe(false);
    expect(gradeItem({ order: 1, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "10.008" }, natQ, { natTolerance: 0 }).isCorrect).toBe(false);
    expect(gradeItem({ order: 1, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "10.008" }, natQ, {}).isCorrect).toBe(true);
    expect(gradeItem({ order: 1, qtype: "NAT", marks: 2, negativeMarks: 0, natAnswer: "-3.50" }, { _id: natQ._id, answerKey: "-3.5", natTolerance: 0.01 }, {}).isCorrect).toBe(true);
    for (const bad of ["", " ", ".", "-", "+", "-.", "+.", "1e2", "abc"]) {
      expect(isValidNatInput(bad)).toBe(false);
      expect(hasUserResponse({ qtype: "NAT", natAnswer: bad })).toBe(false);
    }
  });
});
