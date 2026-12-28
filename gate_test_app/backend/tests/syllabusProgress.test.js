import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";

let mongod;
let app;
let token;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const reg = await request(app).post("/api/auth/register").send({
    name: "Syllabus Tracker Student",
    email: "syllabus_tracker@test.com",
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

describe("Comprehensive GATE Syllabus Tracking System (Pure CS-Only)", () => {
  it("loads official CS syllabus, blocks DA under CS-only lock, and excludes legacy/out-of-syllabus topics", async () => {
    const [csRes, daRes] = await Promise.all([
      request(app).get("/api/syllabus-progress?stream=CS").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/syllabus-progress?stream=DA").set("Authorization", `Bearer ${token}`),
    ]);

    expect(csRes.status).toBe(200);
    expect(daRes.status).toBe(400);
    expect(csRes.body.subjects.length).toBeGreaterThanOrEqual(10);
    expect(csRes.body.subjects.some((s) => s.subject === "Machine Learning")).toBe(false);
    expect(csRes.body.subjects.some((s) => s.subject === "Operating System")).toBe(true);
    expect(csRes.body.outOfSyllabusExcludedCount).toBeGreaterThan(0);
    expect(csRes.body.overall.completed).toBe(0);
    expect(csRes.body.overall.completionPct).toBe(0);

    // Reject out-of-syllabus subtopic updates so legacy topics are never counted
    const legacyReject = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: "Out of GATE 2027 Syllabus (Legacy Topics)",
        topic: "Legacy",
        subtopic: "Token Ring",
        conceptCompleted: true,
      });
    expect(legacyReject.status).toBe(400);
  });

  it("enforces lecture-never-completes rule, separate milestones, target dates, revision status, and configurable completion rules", async () => {
    const csInit = await request(app)
      .get("/api/syllabus-progress?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    const firstSubj = csInit.body.subjects.find((s) => s.subject === "Algorithms");
    const firstTopic = firstSubj.topics[0];
    const sb1 = firstTopic.subtopics[0];
    const sb2 = firstTopic.subtopics[1];

    // 1. Watching a lecture alone MUST move status to Learning — NEVER Completed
    const lecRes = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb1.subject,
        topic: sb1.topic,
        subtopic: sb1.subtopic,
        lectureWatched: true,
      });
    expect(lecRes.status).toBe(200);
    const sb1AfterLec = lecRes.body.subjects
      .find((s) => s.subject === "Algorithms")
      .topics[0].subtopics.find((x) => x.subtopic === sb1.subtopic);
    expect(sb1AfterLec.status).toBe("Learning");
    expect(lecRes.body.overall.completed).toBe(0);

    // 2. Record Concept + PYQ -> still Learning under default ALL_THREE rule
    const partialRes = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb1.subject,
        topic: sb1.topic,
        subtopic: sb1.subtopic,
        conceptCompleted: true,
        pyqPracticed: true,
        targetDate: "2020-01-01", // past target date checks overdue flag
      });
    expect(partialRes.status).toBe(200);
    const sb1Partial = partialRes.body.subjects
      .find((s) => s.subject === "Algorithms")
      .topics[0].subtopics.find((x) => x.subtopic === sb1.subtopic);
    expect(sb1Partial.status).toBe("Learning");
    expect(sb1Partial.isOverdue).toBe(true);

    // 3. Complete Topic Test -> promotes to Completed, updates subject & overall % & Dashboard
    const doneRes = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb1.subject,
        topic: sb1.topic,
        subtopic: sb1.subtopic,
        topicTestCompleted: true,
      });
    expect(doneRes.status).toBe(200);
    expect(doneRes.body.overall.completed).toBe(1);
    expect(doneRes.body.overall.completionPct).toBeGreaterThan(0);

    const dashSync = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(dashSync.status).toBe(200);
    expect(dashSync.body.kpis.completedSubtopics).toBeGreaterThanOrEqual(1);
    expect(dashSync.body.kpis.syllabusCompletionPct).toBeGreaterThan(0);

    // 4. Flag Revision Required then Mark Revised
    const revFlag = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb1.subject,
        topic: sb1.topic,
        subtopic: sb1.subtopic,
        status: "Revision Required",
      });
    expect(revFlag.body.overall.revisionRequired).toBe(1);
    expect(revFlag.body.views.revisionDue.some((x) => x.subtopic === sb1.subtopic)).toBe(true);

    const revCleared = await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb1.subject,
        topic: sb1.topic,
        subtopic: sb1.subtopic,
        markRevisedNow: true,
      });
    expect(revCleared.body.overall.revisionRequired).toBe(0);
    expect(revCleared.body.overall.completed).toBe(1);

    // 5. Configurable Completion Rule: record Concept + PYQ on sb2, then relax rule to CONCEPT_AND_PYQ
    await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: sb2.subject,
        topic: sb2.topic,
        subtopic: sb2.subtopic,
        conceptCompleted: true,
        pyqPracticed: true,
      });

    const ruleRes = await request(app)
      .put("/api/syllabus-progress/settings")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        overallTargetDate: "2027-01-15",
        subjectTarget: { subject: "Algorithms", targetDate: "2026-11-30" },
        completionRule: { requireConcept: true, requirePyq: true, requireTopicTest: false },
      });
    expect(ruleRes.status).toBe(200);
    expect(ruleRes.body.completionRule.preset).toBe("CONCEPT_AND_PYQ");
    expect(ruleRes.body.overall.completed).toBe(2);
    expect(ruleRes.body.overallTargetDate).toBeTruthy();
  });

  it("auto-syncs PYQ practice and topic-test activity from submitted TestAttempts", async () => {
    const csRes = await request(app)
      .get("/api/syllabus-progress?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    const osSubj = csRes.body.subjects.find((s) => s.subject === "Operating System");
    const sb = osSubj.topics[0].subtopics[0];

    const start = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({
        mode: "TOPIC",
        stream: "CS",
        subjects: ["Operating System"],
        subtopics: [sb.subtopic],
        qtypes: ["MCQ"],
        questionCount: 3,
        durationMinutes: 10,
      });
    expect(start.status).toBe(201);

    await request(app)
      .put(`/api/tests/${start.body.attemptId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", selectedOption: "A", timeSpentDelta: 12 });

    await request(app)
      .post(`/api/tests/${start.body.attemptId}/submit`)
      .set("Authorization", `Bearer ${token}`);

    const afterCs = await request(app)
      .get("/api/syllabus-progress?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    const sbAfter = afterCs.body.subjects
      .find((s) => s.subject === "Operating System")
      .topics[0].subtopics.find((x) => x.subtopic === sb.subtopic);

    expect(sbAfter.autoStats.questionsAttempted).toBeGreaterThanOrEqual(1);
    expect(sbAfter.autoStats.topicTestsCount).toBe(1);
    expect(sbAfter.effectiveTopicTest).toBe(true);
    expect(sbAfter.status).toBe("Learning");
  });
});
