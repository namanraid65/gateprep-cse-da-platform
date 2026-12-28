import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { computeTopicMastery } from "../src/routes/analyticsRoutes.js";
import { Question } from "../src/models/Question.js";
import { isQuestionEligibleForCs2027 } from "../src/services/cs2027SyllabusAllowlist.js";

let mongod;
let app;
let tokenA;
let tokenB;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const regA = await request(app).post("/api/auth/register").send({
    name: "Student A",
    email: "learn_a@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  const regB = await request(app).post("/api/auth/register").send({
    name: "Student B",
    email: "learn_b@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  tokenA = regA.body.token;
  tokenB = regB.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Student Learning Experience: Formula Book, Privacy, Daily Challenge & Topic Mastery", () => {
  it("enforces CRUD, CS-only subjects, search, pinning, and strict student privacy on Formula & Notes Book", async () => {
    // Reject non-CS subject
    const badSubj = await request(app)
      .post("/api/notes")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ subject: "Data Science", title: "Bad", content: "Not allowed in CS mode" });
    expect(badSubj.status).toBe(400);

    // Create private note for Student A
    const createRes = await request(app)
      .post("/api/notes")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        subject: "Algorithms",
        topic: "Master Theorem",
        title: "Master Theorem Cases",
        kind: "FORMULA",
        formulaLatex: "$T(n) = aT(n/b) + f(n)$",
        content: "Compare f(n) with n^{log_b a}. Watch Case 2 extra log factor.",
        tags: ["recurrence", "asymptotics"],
        pinnedForMock: true,
      });
    expect(createRes.status).toBe(201);
    const noteId = createRes.body.note._id;

    // Student A can read & search it
    const listA = await request(app)
      .get("/api/notes?pinned=true&search=Master")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(listA.status).toBe(200);
    expect(listA.body.notes.length).toBe(1);
    expect(listA.body.pinnedCount).toBe(1);

    // Privacy: Student B CANNOT see, edit, or delete Student A's note
    const listB = await request(app).get("/api/notes").set("Authorization", `Bearer ${tokenB}`);
    expect(listB.status).toBe(200);
    expect(listB.body.notes.length).toBe(0);

    const patchB = await request(app)
      .patch(`/api/notes/${noteId}`)
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ title: "Hijacked" });
    expect(patchB.status).toBe(404);

    const delB = await request(app)
      .delete(`/api/notes/${noteId}`)
      .set("Authorization", `Bearer ${tokenB}`);
    expect(delB.status).toBe(404);

    // Student A updates and deletes own note
    const patchA = await request(app)
      .patch(`/api/notes/${noteId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ pinnedForMock: false });
    expect(patchA.status).toBe(200);
    expect(patchA.body.note.pinnedForMock).toBe(false);

    const delA = await request(app)
      .delete(`/api/notes/${noteId}`)
      .set("Authorization", `Bearer ${tokenA}`);
    expect(delA.status).toBe(200);

    // Reference CS formulas endpoint exposes no answer keys
    const refRes = await request(app)
      .get("/api/notes/reference?subject=Engineering%20Mathematics")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(refRes.status).toBe(200);
    expect(refRes.body.referenceNotes.length).toBeGreaterThan(0);
    expect(refRes.body.referenceNotes.every((n) => n.answerKey === undefined)).toBe(true);
  });

  it("generates an eligible CS-only 5-question Daily Challenge without exposing answer keys and launches practice mode", async () => {
    const res = await request(app)
      .get("/api/daily-challenge")
      .set("Authorization", `Bearer ${tokenA}`);
    expect(res.status).toBe(200);
    expect(res.body.questionCount).toBe(5);
    expect(res.body.preview.every((p) => p.answerKey === undefined && p.explanationHtml === undefined)).toBe(true);

    // Verify all preview questions are CS 2027 eligible
    const qDocs = await Question.find({ uid: { $in: res.body.preview.map((p) => p.uid) } }).lean();
    expect(qDocs.length).toBe(5);
    expect(qDocs.every((q) => isQuestionEligibleForCs2027(q))).toBe(true);

    // Launch into untimed instant-check Practice Mode
    const startRes = await request(app)
      .post("/api/daily-challenge/start")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({});
    expect(startRes.status).toBe(201);
    expect(startRes.body.isPracticeMode).toBe(true);
    expect(startRes.body.questionCount).toBe(5);

    // Calling start again resumes same active daily challenge (no duplicates)
    const resumeRes = await request(app)
      .post("/api/daily-challenge/start")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({});
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.resumed).toBe(true);
    expect(resumeRes.body.attemptId).toBe(startRes.body.attemptId);
  });

  it("computes multi-factor Topic Mastery honestly without marking tiny easy samples as Mastered", () => {
    const tiny = computeTopicMastery({
      attempted: 2,
      accuracy: 100,
      marksObtained: 2,
      maxMarks: 2,
      recentAccuracy: 100,
      trendDelta: 0,
      sessionsCount: 1,
    });
    expect(tiny.masteryLevel).toBe("Insufficient Data");
    expect(tiny.masteryScore).toBeNull();

    const singleSessionHigh = computeTopicMastery({
      attempted: 10,
      accuracy: 100,
      marksObtained: 15,
      maxMarks: 15,
      recentAccuracy: 100,
      trendDelta: 0,
      sessionsCount: 1,
    });
    expect(singleSessionHigh.masteryScore).toBeLessThanOrEqual(84);
    expect(singleSessionHigh.masteryLevel).not.toBe("Mastered");

    const trueMastered = computeTopicMastery({
      attempted: 16,
      accuracy: 93.8,
      marksObtained: 24,
      maxMarks: 25,
      recentAccuracy: 95,
      trendDelta: 8,
      sessionsCount: 3,
    });
    expect(trueMastered.masteryLevel).toBe("Mastered");
    expect(trueMastered.masteryScore).toBeGreaterThanOrEqual(82);
  });
});
