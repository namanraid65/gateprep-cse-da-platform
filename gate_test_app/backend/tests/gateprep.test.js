import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { gradeItem } from "../src/services/gradingService.js";
import { computeNegativeMarks } from "../src/services/testGeneratorService.js";

let mongod;
let app;
let token;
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
      sourceType: "PYQ",
      isValidated: true,
      year: 2024,
      subject: "Algorithms",
      topic: "Sorting",
      subtopic: "QuickSort",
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
      sourceType: "PYQ",
      isValidated: true,
      year: 2024,
      subject: "Databases",
      topic: "Normalization",
      subtopic: "BCNF",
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
      streams: ["CS", "DA"],
      sourceType: "MANUAL_VERIFIED",
      isValidated: true,
      subject: "Engineering Mathematics",
      topic: "Linear Algebra",
      subtopic: "Subspaces",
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
      streams: ["CS", "DA"],
      sourceType: "PYQ",
      isValidated: true,
      year: 2023,
      subject: "General Aptitude",
      topic: "Quantitative Aptitude",
      subtopic: "Probability",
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
  it("hides answer keys while in progress, enforces deadline expiration, and blocks duplicate submit", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "CUSTOM", stream: "CS", questionCount: 4, durationMinutes: 30 });
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.attemptId;

    // 1. Fetch active exam -> answerKey & explanationHtml MUST NOT be exposed!
    const getRes = await request(app)
      .get(`/api/tests/${attemptId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.attempt.status).toBe("IN_PROGRESS");
    for (const item of getRes.body.items) {
      expect(item.question.answerKey).toBeUndefined();
      expect(item.question.explanationHtml).toBeUndefined();
    }

    // 2. Autosave response for Q1
    const firstItem = getRes.body.items[0];
    const saveRes = await request(app)
      .put(`/api/tests/${attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        order: firstItem.order,
        status: "ANSWERED",
        selectedOption: "C",
        selectedOptions: ["A", "C"],
        natAnswer: "0.43",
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

  it("requires independent validation before AI-generated questions become test-eligible", async () => {
    const createAi = await request(app)
      .post("/api/questions")
      .set("Authorization", `Bearer ${token}`)
      .send({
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
      });
    expect(createAi.status).toBe(201);
    expect(createAi.body.question.isValidated).toBe(false);
    expect(createAi.body.question.sourceType).toBe("AI_GENERATED");

    const valRes = await request(app)
      .post(`/api/questions/${createAi.body.question._id}/validate`)
      .set("Authorization", `Bearer ${token}`)
      .send({ notes: "Verified formula and distractors" });
    expect(valRes.status).toBe(200);
    expect(valRes.body.question.isValidated).toBe(true);
  });

  it("tracks tab-switch violations on server and auto-submits on the 3rd violation", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "CUSTOM", stream: "CS", questionCount: 4, durationMinutes: 30 });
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

    const v2 = await request(app)
      .post(`/api/tests/${attemptId}/violation`)
      .set("Authorization", `Bearer ${token}`)
      .send({ type: "WINDOW_BLUR", detail: "Switched window #2" });
    expect(v2.status).toBe(200);
    expect(v2.body.tabSwitchCount).toBe(2);
    expect(v2.body.remainingWarnings).toBe(1);
    expect(v2.body.autoSubmitted).toBe(false);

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
