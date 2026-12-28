import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { AiInteraction } from "../src/models/AiInteraction.js";
import { StudyPlan } from "../src/models/StudyPlan.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { User } from "../src/models/User.js";
import {
  classifyTopicPerformance,
  computeGateReadiness,
  computeStudyStreak,
  toIsoDay,
} from "../src/routes/analyticsRoutes.js";
import { buildStudentMlProfile } from "../src/services/mlClientService.js";
import { buildDailyStudyOverview } from "../src/services/studyPlanService.js";
import { getMockBlueprint } from "../src/services/testGeneratorService.js";

let mongod;
let app;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Analytics, Readiness, Streak & Daily Overview Integrity", () => {
  it("classifies topic performance cleanly with minimum sample thresholds", () => {
    expect(classifyTopicPerformance({ attempted: 1, accuracy: 100, trendDelta: 0 })).toBe("Insufficient Data");
    expect(classifyTopicPerformance({ attempted: 2, accuracy: 0, trendDelta: 0 })).toBe("Insufficient Data");
    expect(classifyTopicPerformance({ attempted: 4, accuracy: 80, trendDelta: 0 })).toBe("Strong");
    expect(classifyTopicPerformance({ attempted: 4, accuracy: 55, trendDelta: 20 })).toBe("Improving");
    expect(classifyTopicPerformance({ attempted: 4, accuracy: 35, trendDelta: 0 })).toBe("Weak");
    expect(classifyTopicPerformance({ attempted: 5, accuracy: 60, trendDelta: 0 })).toBe("Needs Practice");
  });

  it("computes study streak with deduplication, lastActiveStudyDate, and timezone offset support", () => {
    const now = new Date("2026-12-28T19:30:00.000Z"); // 2026-12-29 01:00 IST (+330)
    expect(toIsoDay(now, 0)).toBe("2026-12-28");
    expect(toIsoDay(now, 330)).toBe("2026-12-29");

    const s = computeStudyStreak(
      ["2026-12-29", "2026-12-29", "2026-12-28", "2026-12-27", "2026-12-25"],
      now,
      330
    );
    expect(s.studyStreakDays).toBe(3);
    expect(s.studiedToday).toBe(true);
    expect(s.activeDaysTotal).toBe(4);
    expect(s.lastActiveStudyDate).toBe("2026-12-29");
  });

  it("returns Insufficient Data readiness for small samples and never emits Top-Rank Ready claims", () => {
    const bp = getMockBlueprint();
    const tinyAgg = new Map([
      ["Algorithms", { subject: "Algorithms", correct: 2, incorrect: 0, marksObtained: 4, maxMarks: 4 }],
    ]);
    const low = computeGateReadiness({
      blueprint: bp,
      subjAgg: tinyAgg,
      totalAttempted: 2,
      fullMockPcts: [],
    });
    expect(low.calibrated).toBe(false);
    expect(low.band).toBe("Insufficient Data");
    expect(low.confidence).toBe("Insufficient");

    const richAgg = new Map(
      bp.sections.map((sec) => [
        sec.subject,
        { subject: sec.subject, correct: 12, incorrect: 3, marksObtained: 15, maxMarks: 20 },
      ])
    );
    const high = computeGateReadiness({
      blueprint: bp,
      subjAgg: richAgg,
      totalAttempted: 165,
      fullMockPcts: [68, 74],
    });
    expect(high.calibrated).toBe(true);
    expect(high.confidence).toBe("High");
    expect(high.actualMockAverage).toBe(71);
    expect(high.band).toBe("Strong Estimate");
    expect(high.band).not.toMatch(/top-rank/i);
  });

  it("excludes AI interactions from streak, separates syllabus completion from coverage, excludes unanswered from response time, and deduplicates daily overview tasks", async () => {
    const reg = await request(app).post("/api/auth/register").send({
      name: "Analytics Student",
      email: "analytics_integrity@test.com",
      password: "Password123",
      targetStream: "CS",
    });
    expect(reg.status).toBe(201);
    const token = reg.body.token;
    const user = await User.findOne({ email: "analytics_integrity@test.com" }).lean();

    // 1. Only an AI Tutor chat exists -> streak MUST remain 0
    await AiInteraction.create({
      userId: user._id,
      stream: "CS",
      prompt: "What is LU decomposition?",
      response: "Factorization A = LU",
      provider: "express_rag",
      model: "test",
    });
    const aiOnlyDash = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(aiOnlyDash.status).toBe(200);
    expect(aiOnlyDash.body.kpis.studyStreakDays).toBe(0);
    expect(aiOnlyDash.body.kpis.lastActiveStudyDate).toBeNull();
    expect(aiOnlyDash.body.kpis.syllabusCompletionPct).toBe(0);
    expect(aiOnlyDash.body.readiness.band).toBe("Insufficient Data");

    // 2. Start & submit a 4-question practice attempt where ONLY 1 question is answered (90s) and 3 are skipped (0s)
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({
        mode: "CUSTOM",
        stream: "CS",
        subjects: ["Algorithms", "Databases"],
        questionCount: 4,
        durationMinutes: 20,
      });
    const attId = startRes.body.attemptId;
    const attGet = await request(app).get(`/api/tests/${attId}`).set("Authorization", `Bearer ${token}`);
    const q1 = attGet.body.items[0];
    const ansPayload =
      q1.question?.qtype === "MSQ"
        ? { selectedOptions: ["A"] }
        : q1.question?.qtype === "NAT"
        ? { natAnswer: "10" }
        : { selectedOption: "A" };
    await TestAttempt.findByIdAndUpdate(attId, {
      $set: {
        startedAt: new Date(Date.now() - 120_000),
      },
    });
    await request(app)
      .put(`/api/tests/${attId}/response`)
      .set("Authorization", `Bearer ${token}`)
      .send({ order: 1, status: "ANSWERED", ...ansPayload, timeSpentDelta: 90 });
    const subRes = await request(app)
      .post(`/api/tests/${attId}/submit`)
      .set("Authorization", `Bearer ${token}`);
    expect(subRes.status).toBe(200);

    // 3. ML profile average response time MUST use attempted Qs only (90s / 1 = 90s, NOT 90s / 4 = 22.5s)
    const prof = await buildStudentMlProfile(user._id);
    expect(prof.avg_response_time).toBe(90);

    // 4. Dashboard matches exact grading result, keeps syllabus completion 0%, coverage > 0%, readiness Insufficient Data
    const dash = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.kpis.studyStreakDays).toBe(1);
    expect(dash.body.kpis.syllabusCompletionPct).toBe(0);
    expect(dash.body.kpis.uniqueQuestionsAttempted).toBe(1);
    expect(dash.body.kpis.uniqueCoveragePct).toBeGreaterThan(0);
    expect(dash.body.readiness.calibrated).toBe(false);
    expect(dash.body.readiness.band).toBe("Insufficient Data");
    expect(dash.body.recentTests[0].summary.marksObtained).toBe(subRes.body.summary.marksObtained);
    expect(dash.body.progression[0].avgTimePerQ).toBe(90);

    // 5. Completed historical plan tasks MUST NOT show as today's tasks & duplicate revision items deduplicate
    await StudyPlan.create({
      userId: user._id,
      stream: "CS",
      title: "Old Completed Plan",
      durationDays: 2,
      dailyMinutes: 60,
      status: "ACTIVE",
      tasks: [
        {
          taskId: "old_done_1",
          day: 1,
          scheduledDate: "2020-01-01",
          subject: "Algorithms",
          topic: "Deadlock",
          activityType: "SPACED_REVISION",
          revisionStage: "DAY_1",
          title: "Completed old task",
          estimatedMinutes: 30,
          completed: true,
          completedAt: new Date("2020-01-01T10:00:00Z"),
        },
        {
          taskId: "dup_rev_1",
          day: 1,
          scheduledDate: "2020-01-01",
          subject: "Operating System",
          topic: "Deadlock",
          activityType: "SPACED_REVISION",
          revisionStage: "DAY_1",
          title: "Revise Deadlock A",
          estimatedMinutes: 30,
          completed: false,
        },
        {
          taskId: "dup_rev_2",
          day: 1,
          scheduledDate: "2020-01-01",
          subject: "Operating System",
          topic: "Deadlock",
          activityType: "SPACED_REVISION",
          revisionStage: "DAY_3",
          title: "Revise Deadlock B",
          estimatedMinutes: 30,
          completed: false,
        },
      ],
    });

    const ov = await buildDailyStudyOverview(user._id, "CS", "2026-12-29");
    expect(ov.todaysStudyPlan.some((t) => t.taskId === "old_done_1")).toBe(false);
    const deadlockPlanRevs = ov.revisionDueToday.filter(
      (r) => r.source === "STUDY_PLAN" && r.topic === "Deadlock"
    );
    expect(deadlockPlanRevs.length).toBe(1);
    expect(ov.overdueTasks.length).toBe(2);
  });
});
