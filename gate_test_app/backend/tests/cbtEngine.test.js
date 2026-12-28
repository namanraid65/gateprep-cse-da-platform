import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { checkAndEnforceDeadline } from "../src/services/timerService.js";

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
      .send({ mode: "CUSTOM", stream: "CS", questionCount: 8, durationMinutes: 20 });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    // Invalid option string must be rejected cleanly
    const badSave = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "Z" });
    expect(badSave.status).toBe(400);

    // Save Q1, mark Q2, jump to index 2 (simulating mid-exam work before refresh/close)
    await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "B", timeSpentDelta: 3600, currentQuestionIndex: 2 });

    await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 2, status: "ANSWERED_AND_MARKED", selectedOption: "A", currentQuestionIndex: 2 });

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
    expect(resumed.body.items[0].selectedOption).toBe("B");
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
    expect(liveDash.body.kpis.syllabusCompletionPct).toBeGreaterThan(0);
    expect(liveDash.body.readiness.calibrated).toBe(true);
    expect(liveDash.body.dailyGoal).toBeTruthy();
    expect(liveDash.body.dailyGoal.targetMinutes).toBe(60);
    expect(liveDash.body.upcomingMock).toBeTruthy();
  });
});
