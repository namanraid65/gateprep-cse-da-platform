import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import {
  MODEL_FEATURE_COLUMNS,
  buildOnlinePredictionFeatures,
  buildStudentMlProfile,
  generateStudyPlanFromMl,
  selectAdaptiveQuestions,
} from "../src/services/mlClientService.js";
import { isQuestionEligibleForCs2027 } from "../src/services/cs2027SyllabusAllowlist.js";

let mongod;
let app;
let token;
let userId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const reg = await request(app).post("/api/auth/register").send({
    name: "AI ML Tester",
    email: "aiml_tester@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  expect(reg.status).toBe(201);
  token = reg.body.token;
  userId = reg.body.user.id || reg.body.user._id;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("AI/ML Feature Parity, Adaptive Selection, RAG Guard, Recommendations & Planner Fallback", () => {
  it("matches Python 8-feature contract and computes attempted-only response time with composite topic keys", async () => {
    expect(MODEL_FEATURE_COLUMNS).toEqual([
      "prev_accuracy",
      "topic_accuracy",
      "avg_response_time",
      "difficulty_code",
      "num_attempts",
      "recent_accuracy_trend",
      "qtype_code",
      "marks",
    ]);

    const qDocs = await Question.find({
      isValidated: true,
      streams: "CS",
      csSyllabusEligible: { $ne: false },
    })
      .limit(3)
      .lean();
    expect(qDocs.length).toBe(3);

    await TestAttempt.create({
      userId,
      title: "Feature Test Attempt",
      mode: "TOPIC",
      status: "SUBMITTED",
      startedAt: new Date(Date.now() - 600000),
      deadlineAt: new Date(Date.now() + 600000),
      submittedAt: new Date(),
      config: {
        durationMinutes: 15,
        totalMarks: qDocs.reduce((a, q) => a + (q.marks || 1), 0),
        questionCount: 3,
      },
      items: [
        { order: 1, questionId: qDocs[0]._id, subject: qDocs[0].subject, topic: qDocs[0].topic, subtopic: qDocs[0].subtopic, qtype: qDocs[0].qtype, marks: qDocs[0].marks, negativeMarks: qDocs[0].qtype === "MCQ" ? qDocs[0].marks / 3 : 0, difficulty: qDocs[0].difficulty, status: "ANSWERED", timeSpentSeconds: 40 },
        { order: 2, questionId: qDocs[1]._id, subject: qDocs[1].subject, topic: qDocs[1].topic, subtopic: qDocs[1].subtopic, qtype: qDocs[1].qtype, marks: qDocs[1].marks, negativeMarks: qDocs[1].qtype === "MCQ" ? qDocs[1].marks / 3 : 0, difficulty: qDocs[1].difficulty, status: "ANSWERED", timeSpentSeconds: 80 },
        // Unanswered item with huge time spent MUST be excluded from avg_response_time!
        { order: 3, questionId: qDocs[2]._id, subject: qDocs[2].subject, topic: qDocs[2].topic, subtopic: qDocs[2].subtopic, qtype: qDocs[2].qtype, marks: qDocs[2].marks, negativeMarks: qDocs[2].qtype === "MCQ" ? qDocs[2].marks / 3 : 0, difficulty: qDocs[2].difficulty, status: "NOT_ANSWERED", timeSpentSeconds: 999 },
      ],
      detailedResults: [
        { order: 1, questionId: qDocs[0]._id, isAttempted: true, isCorrect: true, marksAwarded: qDocs[0].marks, maxMarks: qDocs[0].marks },
        { order: 2, questionId: qDocs[1]._id, isAttempted: true, isCorrect: false, marksAwarded: 0, maxMarks: qDocs[1].marks },
        { order: 3, questionId: qDocs[2]._id, isAttempted: false, isCorrect: false, marksAwarded: 0, maxMarks: qDocs[2].marks },
      ],
      summary: {
        correctCount: 1,
        incorrectCount: 1,
        unattemptedCount: 1,
        accuracy: 50,
        topicStats: [
          { subject: "Algorithms", topic: "Sorting", correct: 1, incorrect: 0, timeSpentSeconds: 40 },
          { subject: "Databases", topic: "Sorting", correct: 0, incorrect: 1, timeSpentSeconds: 80 },
        ],
        subjectStats: [
          { subject: "Algorithms", correct: 1, incorrect: 0 },
          { subject: "Databases", correct: 0, incorrect: 1 },
        ],
      },
    });

    const profile = await buildStudentMlProfile(userId);
    expect(profile.avg_response_time).toBe(60); // (40 + 80) / 2, excluding 999s unanswered!
    expect(profile.attempted_timing_count).toBe(2);
    // Composite keys prevent collision across different subjects sharing a topic label
    expect(profile.topic_stats["Algorithms::Sorting"].accuracy).toBe(100);
    expect(profile.topic_stats["Databases::Sorting"].accuracy).toBe(0);

    const fDb = buildOnlinePredictionFeatures(profile, {
      subject: "Databases",
      topic: "Sorting",
      difficulty: "Hard",
      qtype: "MSQ",
      marks: 2,
    });
    expect(fDb.topic_accuracy).toBe(0);
    expect(fDb.difficulty_code).toBe(2);
    expect(fDb.qtype_code).toBe(2);
    expect(fDb.marks).toBe(2);

    // Adaptive selection boosts incorrect question qDocs[1], skips already-correct qDocs[0], enforces CS 2027 allowlist
    const adaptive = await selectAdaptiveQuestions({ userId, count: 10 });
    expect(adaptive.items.length).toBeGreaterThan(0);
    const pickedUids = adaptive.items.map((x) => x.question.uid);
    expect(pickedUids).not.toContain(qDocs[0].uid);
    expect(pickedUids).toContain(qDocs[1].uid);
    expect(adaptive.items.every((x) => isQuestionEligibleForCs2027(x.question))).toBe(true);
    expect(adaptive.experimental).toBe(true);
  });

  it("returns actionable non-duplicate recommendations and handles low-confidence RAG & fallback planner parity", async () => {
    const recRes = await request(app)
      .get("/api/ai/recommendations?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(recRes.status).toBe(200);
    expect(Array.isArray(recRes.body.actionItems)).toBe(true);
    for (const item of recRes.body.actionItems) {
      expect(item.subject).toBeTruthy();
      expect(item.topic).toBeTruthy();
      expect(item.reason).toBeTruthy();
      expect(item.nextAction).toBeTruthy();
      expect(item.nextAction.toLowerCase()).not.toBe("practice more");
    }
    expect(["online", "offline_fallback"]).toContain(recRes.body.mlStatus);

    // Semantic search excludes out-of-syllabus Linear Algebra PYQs
    const searchRes = await request(app)
      .post("/api/ai/recommendations/search")
      .set("Authorization", `Bearer ${token}`)
      .send({ query: "subspaces span basis vector space dimension", stream: "CS", topK: 10 });
    expect(searchRes.status).toBe(200);
    const sUids = (searchRes.body.results || []).map((r) => r.uid);
    expect(sUids).not.toContain("2014_CS3|15");
    expect(sUids).not.toContain("2007_CS|27");

    // Low-confidence tutor query requests clarification safely
    const lowTutor = await request(app)
      .post("/api/ai/tutor/ask")
      .set("Authorization", `Bearer ${token}`)
      .send({ question: "xzqvk mnpwrty flibberish", mode: "explain", stream: "CS" });
    expect(lowTutor.status).toBe(200);
    expect(lowTutor.body.low_confidence).toBe(true);
    expect(lowTutor.body.explanation_origin).toBe("low_confidence_guard");

    // Mark a syllabus subtopic Completed and verify Node fallback planner excludes it
    await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: "General Aptitude",
        topic: "General Aptitude",
        subtopic: "Quantitative Aptitude",
        status: "Completed",
      });

    const plan = await generateStudyPlanFromMl({
      userId,
      stream: "CS",
      days: 14,
      dailyMinutes: 90,
      studyDaysPerWeek: 6,
      prioritySubjects: ["Databases"],
    });
    expect(plan.weak_topics.every((w) => w.topic !== "Quantitative Aptitude")).toBe(true);
    expect(plan.tasks.every((t) => t.topic !== "Quantitative Aptitude")).toBe(true);
    expect(plan.tasks.every((t) => t.topic !== "Subspaces")).toBe(true);
    const restDayTasks = plan.tasks.filter((t) => t.day === 7 || t.day === 14);
    expect(restDayTasks.length).toBe(0);

    // Regression: latest mock recommendation reads summary.marksObtained (never undefined summary.score)
    const qAny = await Question.findOne({ isValidated: true, csSyllabusEligible: true }).lean();
    await TestAttempt.create({
      userId,
      title: "Regression Full Mock",
      mode: "FULL_MOCK",
      status: "SUBMITTED",
      startedAt: new Date(Date.now() - 3600000),
      deadlineAt: new Date(Date.now() + 3600000),
      submittedAt: new Date(),
      config: { durationMinutes: 180, totalMarks: 100, questionCount: 1 },
      items: [
        { order: 1, questionId: qAny._id, subject: qAny.subject, topic: qAny.topic, subtopic: qAny.subtopic, qtype: qAny.qtype, marks: 1, negativeMarks: 0.33, difficulty: qAny.difficulty, status: "ANSWERED", timeSpentSeconds: 30 },
      ],
      detailedResults: [
        { order: 1, questionId: qAny._id, isAttempted: true, isCorrect: true, marksAwarded: 0.67, maxMarks: 1 },
      ],
      summary: { marksObtained: 0.67, maxMarks: 100, accuracy: 50, correctCount: 1, incorrectCount: 1, unattemptedCount: 0, negativeMarksDeducted: 0.33 },
    });
    const recAfterMock = await request(app)
      .get("/api/ai/recommendations?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(recAfterMock.status).toBe(200);
    const mockRec = (recAfterMock.body.actionItems || []).find((a) => a.category === "mock_review");
    expect(mockRec).toBeTruthy();
    expect(mockRec.reason).toContain("0.67/100");
  });
});
