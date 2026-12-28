import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { MistakeEntry } from "../src/models/MistakeEntry.js";
import { computeNegativeMarks } from "../src/services/testGeneratorService.js";

let mongod;
let app;
let token;
let qMcq;
let qMsq;
let qNat;
let qSkipped;
let qDaOnly;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();

  [qMcq, qMsq, qNat, qSkipped, qDaOnly] = await Question.insertMany([
    {
      uid: "MN|MCQ1",
      streams: ["CS"],
      sourceType: "PYQ",
      isValidated: true,
      year: 2024,
      subject: "Algorithms",
      topic: "Sorting",
      subtopic: "QuickSort",
      difficulty: "Medium",
      qtype: "MCQ",
      marks: 2,
      negativeMarks: computeNegativeMarks("MCQ", 2),
      stemHtml: "<p>QuickSort worst-case time complexity?</p>",
      options: { A: { html: "O(n)" }, B: { html: "O(n log n)" }, C: { html: "O(n^2)" }, D: { html: "O(1)" } },
      answerKey: "C",
      explanationHtml: "<p>Unbalanced pivot yields O(n^2).</p>",
    },
    {
      uid: "MN|MSQ1",
      streams: ["CS"],
      sourceType: "MANUAL_VERIFIED",
      isValidated: true,
      subject: "Databases",
      topic: "Normalization",
      subtopic: "BCNF",
      difficulty: "Hard",
      qtype: "MSQ",
      marks: 2,
      negativeMarks: 0,
      stemHtml: "<p>Select true normal form properties</p>",
      options: { A: { html: "BCNF is lossless" }, B: { html: "3NF preserves FDs" }, C: { html: "Always dep preserving" }, D: { html: "None" } },
      answerKey: "A; B",
      explanationHtml: "<p>A and B are true.</p>",
    },
    {
      uid: "MN|NAT1",
      streams: ["CS"],
      sourceType: "PYQ",
      isValidated: true,
      year: 2023,
      subject: "Operating System",
      topic: "Deadlocks",
      subtopic: "Resource Allocation",
      difficulty: "Medium",
      qtype: "NAT",
      marks: 1,
      negativeMarks: 0,
      stemHtml: "<p>Minimum resources needed for 3 processes needing 2 each?</p>",
      answerKey: "4",
      natMin: 4,
      natMax: 4,
      explanationHtml: "<p>3*(2-1)+1 = 4.</p>",
    },
    {
      uid: "MN|SKIP1",
      streams: ["CS"],
      sourceType: "PYQ",
      isValidated: true,
      year: 2022,
      subject: "Compiler Design",
      topic: "Parsing",
      subtopic: "SLR(1)",
      difficulty: "Easy",
      qtype: "MCQ",
      marks: 1,
      negativeMarks: computeNegativeMarks("MCQ", 1),
      stemHtml: "<p>Skipped parsing question</p>",
      options: { A: { html: "LALR" }, B: { html: "SLR" }, C: { html: "CLR" }, D: { html: "LL(1)" } },
      answerKey: "C",
      explanationHtml: "<p>CLR is most powerful.</p>",
    },
    {
      uid: "MN|DA1",
      streams: ["DA"],
      sourceType: "MANUAL_VERIFIED",
      isValidated: true,
      subject: "Machine Learning",
      topic: "Regularization",
      subtopic: "Ridge vs Lasso",
      difficulty: "Medium",
      qtype: "MCQ",
      marks: 2,
      negativeMarks: computeNegativeMarks("MCQ", 2),
      stemHtml: "<p>Which penalty produces exact zero weights?</p>",
      options: { A: { html: "L1" }, B: { html: "L2" }, C: { html: "Dropout" }, D: { html: "BatchNorm" } },
      answerKey: "A",
      explanationHtml: "<p>L1 diamond corners induce sparsity.</p>",
    },
  ]);

  const reg = await request(app).post("/api/auth/register").send({
    name: "Mistake Notebook Tester",
    email: "mistake_tester@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  expect(reg.status).toBe(201);
  token = reg.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Complete Mistake Notebook System (Pure CS-Only)", () => {
  it("auto-saves MCQ/MSQ/NAT wrong answers, separates skipped questions, and avoids duplicates while keeping attempt history", async () => {
    const start1 = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "CUSTOM", stream: "CS", questionCount: 4, durationMinutes: 15 });
    expect(start1.status).toBe(201);
    const att1Id = start1.body.attemptId;

    const get1 = await request(app).get(`/api/tests/${att1Id}`).set("Authorization", `Bearer ${token}`);
    for (const it of get1.body.items) {
      const uid = it.question.uid;
      if (uid === "MN|MCQ1") {
        await request(app).put(`/api/tests/${att1Id}/response`).set("Authorization", `Bearer ${token}`)
          .send({ order: it.order, status: "ANSWERED", selectedOption: "A" }); // wrong MCQ
      } else if (uid === "MN|MSQ1") {
        await request(app).put(`/api/tests/${att1Id}/response`).set("Authorization", `Bearer ${token}`)
          .send({ order: it.order, status: "ANSWERED", selectedOptions: ["A"] }); // partial = wrong MSQ
      } else if (uid === "MN|NAT1") {
        await request(app).put(`/api/tests/${att1Id}/response`).set("Authorization", `Bearer ${token}`)
          .send({ order: it.order, status: "ANSWERED", natAnswer: "9" }); // wrong NAT
      }
      // MN|SKIP1 intentionally left unattempted!
    }
    const sub1 = await request(app).post(`/api/tests/${att1Id}/submit`).set("Authorization", `Bearer ${token}`);
    expect(sub1.status).toBe(200);

    // Verify 3 incorrect saved, 0 duplicate docs, skipped handled separately
    const nb1 = await request(app).get("/api/mistakes?stream=CS").set("Authorization", `Bearer ${token}`);
    expect(nb1.status).toBe(200);
    expect(nb1.body.summary.totalMistakes).toBe(3);
    expect(nb1.body.summary.unattemptedCount).toBe(1);
    expect(nb1.body.mistakes.some((m) => m.uid === "MN|SKIP1")).toBe(false);
    expect(nb1.body.unattempted.some((u) => u.uid === "MN|SKIP1")).toBe(true);

    const mcqEntry = nb1.body.mistakes.find((m) => m.uid === "MN|MCQ1");
    expect(mcqEntry.submittedAnswer).toBe("A");
    expect(mcqEntry.correctAnswer).toBe("C");
    expect(mcqEntry.marksLost).toBeCloseTo(2.67, 2);
    expect(mcqEntry.examType).toBe("CUSTOM");
    expect(mcqEntry.attemptHistory.length).toBe(1);
    expect(nb1.body.stats.bySubject.length).toBe(3);
    expect(nb1.body.stats.byTopic.length).toBe(3);

    // Second attempt: get MN|MCQ1 wrong again and MN|NAT1 RIGHT -> NO duplicates, history preserved!
    const start2 = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "SUBJECT", stream: "CS", subjects: ["Algorithms", "Operating System"], questionCount: 2, durationMinutes: 10 });
    const get2 = await request(app).get(`/api/tests/${start2.body.attemptId}`).set("Authorization", `Bearer ${token}`);
    for (const it of get2.body.items) {
      if (it.question.uid === "MN|MCQ1") {
        await request(app).put(`/api/tests/${start2.body.attemptId}/response`).set("Authorization", `Bearer ${token}`)
          .send({ order: it.order, status: "ANSWERED", selectedOption: "B" }); // wrong again
      } else if (it.question.uid === "MN|NAT1") {
        await request(app).put(`/api/tests/${start2.body.attemptId}/response`).set("Authorization", `Bearer ${token}`)
          .send({ order: it.order, status: "ANSWERED", natAnswer: "4" }); // now correct!
      }
    }
    await request(app).post(`/api/tests/${start2.body.attemptId}/submit`).set("Authorization", `Bearer ${token}`);

    const countInDb = await MistakeEntry.countDocuments({ questionId: qMcq._id });
    expect(countInDb).toBe(1); // Zero duplicates!

    const nb2 = await request(app).get("/api/mistakes?stream=CS").set("Authorization", `Bearer ${token}`);
    const mcqUpdated = nb2.body.mistakes.find((m) => m.uid === "MN|MCQ1");
    expect(mcqUpdated.wrongCount).toBe(2);
    expect(mcqUpdated.submittedAnswer).toBe("B");
    expect(mcqUpdated.attemptHistory.length).toBe(2);

    const natUpdated = nb2.body.mistakes.find((m) => m.uid === "MN|NAT1");
    expect(natUpdated.attemptHistory.length).toBe(2);
    expect(natUpdated.attemptHistory[1].isCorrect).toBe(true);
  });

  it("supports categorization, personal notes, resolving, revision scheduling, manual bookmarking, filtering, CS-only lock, and mistake practice tests", async () => {
    const nb = await request(app).get("/api/mistakes?stream=CS").set("Authorization", `Bearer ${token}`);
    const msq = nb.body.mistakes.find((m) => m.uid === "MN|MSQ1");

    // 1. Categorize ("Formula Forgotten"), add personal note, advance revision schedule
    const upd1 = await request(app)
      .patch(`/api/mistakes/${msq._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        errorCategory: "Formula Forgotten",
        notes: "Forgot BCNF dependency preservation caveat",
        markRevised: true,
      });
    expect(upd1.status).toBe(200);
    expect(upd1.body.mistake.errorCategory).toBe("Formula Forgotten");
    expect(upd1.body.mistake.notes).toContain("BCNF");
    expect(upd1.body.mistake.revisionStage).toBe(1);
    expect(upd1.body.mistake.nextRevisionAt).toBeTruthy();

    // 2. Manual bookmark of difficult skipped question
    const bmRes = await request(app)
      .post("/api/mistakes/bookmark")
      .set("Authorization", `Bearer ${token}`)
      .send({ questionId: qSkipped._id.toString(), stream: "CS", errorCategory: "Time Management", notes: "Revisit SLR table size" });
    expect(bmRes.status).toBe(201);
    expect(bmRes.body.mistake.isBookmarked).toBe(true);

    // 3. Filtering by category & unresolved vs resolved
    const catFilterRes = await request(app)
      .get(`/api/mistakes?stream=CS&errorCategory=${encodeURIComponent("Formula Forgotten")}`)
      .set("Authorization", `Bearer ${token}`);
    expect(catFilterRes.body.mistakes.length).toBe(1);
    expect(catFilterRes.body.mistakes[0].uid).toBe("MN|MSQ1");

    await request(app)
      .patch(`/api/mistakes/${msq._id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ stream: "CS", resolved: true });

    const resolvedList = await request(app)
      .get("/api/mistakes?stream=CS&status=resolved")
      .set("Authorization", `Bearer ${token}`);
    expect(resolvedList.body.mistakes.some((x) => x.uid === "MN|MSQ1")).toBe(true);

    // 4. Generate practice test strictly from previously incorrect unresolved questions
    const drillStart = await request(app)
      .post("/api/mistakes/practice-test")
      .set("Authorization", `Bearer ${token}`)
      .send({ stream: "CS", onlyUnresolved: true, count: 5, durationMinutes: 10 });
    expect(drillStart.status).toBe(201);
    expect(drillStart.body.questionCount).toBe(2); // MN|MCQ1 & MN|NAT1 (MSQ1 is resolved, SKIP1 is manual bookmark)

    // 5. Verify pure CS-only lock rejects DA requests & excludes DA-only questions
    const daStart = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "CUSTOM", stream: "DA", subjects: ["Machine Learning"], questionCount: 1, durationMinutes: 5 });
    expect(daStart.status).toBe(400);

    const daNb = await request(app).get("/api/mistakes?stream=DA").set("Authorization", `Bearer ${token}`);
    expect(daNb.status).toBe(400);
    expect(nb.body.mistakes.some((m) => m.uid === "MN|DA1")).toBe(false);
  });
});
