import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { MLPrediction, ML_PREDICTION_TTL_DAYS } from "../src/models/MLPrediction.js";
import { Recommendation, RECOMMENDATION_TTL_DAYS } from "../src/models/Recommendation.js";
import { AiInteraction, AI_INTERACTION_TTL_DAYS } from "../src/models/AiInteraction.js";
import { MistakeEntry } from "../src/models/MistakeEntry.js";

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
    name: "DB Perf Tester",
    email: "dbperf_tester@test.com",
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

describe("Database Architecture, Indexes, TTL Retention, Idempotent Sync & Pagination", () => {
  it("exposes compound indexes and TTL policies strictly on temporary collections while preserving historical attempts", async () => {
    await Promise.all([
      Question.init(),
      TestAttempt.init(),
      MLPrediction.init(),
      Recommendation.init(),
      AiInteraction.init(),
      MistakeEntry.init(),
    ]);

    const mlIndexes = await MLPrediction.collection.indexes();
    const recIndexes = await Recommendation.collection.indexes();
    const aiIndexes = await AiInteraction.collection.indexes();
    const attemptIndexes = await TestAttempt.collection.indexes();
    const qIndexes = await Question.collection.indexes();

    expect(mlIndexes.some((i) => i.expireAfterSeconds === ML_PREDICTION_TTL_DAYS * 86400)).toBe(true);
    expect(recIndexes.some((i) => i.expireAfterSeconds === RECOMMENDATION_TTL_DAYS * 86400)).toBe(true);
    expect(
      aiIndexes.some(
        (i) =>
          i.expireAfterSeconds === AI_INTERACTION_TTL_DAYS * 86400 &&
          i.partialFilterExpression?.reportedIncorrect === false &&
          i.partialFilterExpression?.helpfulRating === null
      )
    ).toBe(true);

    // Historical attempts MUST NEVER carry a TTL expiration index
    expect(attemptIndexes.every((i) => i.expireAfterSeconds === undefined)).toBe(true);
    expect(
      attemptIndexes.some((i) => i.key?.userId === 1 && i.key?.status === 1 && i.key?.submittedAt === -1)
    ).toBe(true);
    expect(
      attemptIndexes.some((i) => i.key?.status === 1 && i.key?.mode === 1 && i.key?.deadlineAt === 1)
    ).toBe(true);
    expect(qIndexes.some((i) => i.key?.uid === 1 && i.unique === true)).toBe(true);
    expect(
      qIndexes.some(
        (i) =>
          i.key?.isValidated === 1 &&
          i.key?.streams === 1 &&
          i.key?.csSyllabusEligible === 1 &&
          i.key?.subject === 1
      )
    ).toBe(true);
  });

  it("synchronizes missing raw PYQs idempotently and skips admin-edited records without duplicating questions", async () => {
    const initialCount = await Question.countDocuments();
    const victim = await Question.findOne({ sourceType: "PYQ", csSyllabusEligible: true }).lean();
    const adminItem = await Question.findOne({
      sourceType: "PYQ",
      csSyllabusEligible: true,
      uid: { $ne: victim.uid },
    });

    // Simulate missing raw PYQ and an administrator-edited PYQ
    await Question.deleteOne({ _id: victim._id });
    adminItem.explanationHtml = "<p>Admin custom explanation</p>";
    adminItem.adminEdited = true;
    await adminItem.save();

    const sync1 = await ensureSeeded();
    expect(sync1.inserted).toBe(1);
    expect(sync1.skippedAdmin).toBeGreaterThanOrEqual(1);
    expect(await Question.countDocuments()).toBe(initialCount);

    // Admin edit must remain intact unless forceSync: true
    const afterSync = await Question.findOne({ uid: adminItem.uid }).lean();
    expect(afterSync.explanationHtml).toBe("<p>Admin custom explanation</p>");

    // Second run is a clean no-op with zero duplicates
    const sync2 = await ensureSeeded();
    expect(sync2.inserted).toBe(0);
    expect(sync2.updated).toBe(0);
    expect(await Question.countDocuments()).toBe(initialCount);
  });

  it("validates pagination limits, returns metadata, handles invalid ObjectIds safely, and exposes DB-aware health", async () => {
    // Health endpoint reports live DB connectivity without leaking secrets
    const health = await request(app).get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);
    expect(health.body.dbConnected).toBe(true);
    expect(JSON.stringify(health.body)).not.toMatch(/mongo|secret|jwt|env/i);

    // Bookmark 3 questions and verify paginated bookmark endpoint + atomic toggle
    const sampleQs = await Question.find({ isValidated: true, csSyllabusEligible: true }).limit(3).select("_id").lean();
    await Promise.all(
      sampleQs.map((q) =>
        request(app).post(`/api/questions/${q._id}/bookmark`).set("Authorization", `Bearer ${token}`)
      )
    );
    const bmRes = await request(app)
      .get("/api/questions/bookmarks/list?page=1&limit=2")
      .set("Authorization", `Bearer ${token}`);
    expect(bmRes.status).toBe(200);
    expect(bmRes.body.bookmarks.length).toBe(2);
    expect(bmRes.body.total).toBe(3);
    expect(bmRes.body.limit).toBe(2);
    expect(bmRes.body.totalPages).toBe(2);

    // Oversized limit is clamped safely (never returns entire collection)
    const qRes = await request(app)
      .get("/api/questions?page=1&limit=999")
      .set("Authorization", `Bearer ${token}`);
    expect(qRes.status).toBe(200);
    expect(qRes.body.limit).toBe(50);
    expect(qRes.body.items.length).toBeLessThanOrEqual(50);

    // Paginated tutor history & recommendation history
    const thRes = await request(app)
      .get("/api/ai/tutor/history?page=1&limit=5")
      .set("Authorization", `Bearer ${token}`);
    expect(thRes.status).toBe(200);
    expect(thRes.body.limit).toBe(5);
    expect(typeof thRes.body.totalPages).toBe("number");

    const rhRes = await request(app)
      .get("/api/ai/recommendations/history?page=1&limit=5")
      .set("Authorization", `Bearer ${token}`);
    expect(rhRes.status).toBe(200);
    expect(rhRes.body.limit).toBe(5);
    expect(typeof rhRes.body.totalPages).toBe("number");

    // Paginated mistakes endpoint
    const mRes = await request(app)
      .get("/api/mistakes?stream=CS&page=1&limit=10")
      .set("Authorization", `Bearer ${token}`);
    expect(mRes.status).toBe(200);
    expect(mRes.body.limit).toBe(10);
    expect(typeof mRes.body.totalPages).toBe("number");

    // Invalid ObjectIds return clean HTTP 400 (no raw CastError stack trace)
    const badId = await request(app)
      .get("/api/tests/not-a-valid-object-id")
      .set("Authorization", `Bearer ${token}`);
    expect(badId.status).toBe(400);
    expect(badId.body.error).toMatch(/invalid/i);

    const badBm = await request(app)
      .post("/api/questions/bad-id-123/bookmark")
      .set("Authorization", `Bearer ${token}`);
    expect(badBm.status).toBe(400);

    // Analytics overview remains accurate and succeeds with deduplicated queries
    const ovRes = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.plannerOverview).toBeTruthy();
  });
});
