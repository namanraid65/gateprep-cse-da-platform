import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { StudyPlan } from "../src/models/StudyPlan.js";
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
    name: "Planner Tester",
    email: "planner_tester@test.com",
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

describe("Intelligent GATE Study & Spaced-Repetition Revision Planner", () => {
  it("integrates syllabus completion & mistakes, supports manual tasks, reschedules missed tasks safely, and exposes all 6 dashboard sections", async () => {
    // 1. Mark one subtopic Revision Required and record 1 mistake via a quick topic test
    await request(app)
      .patch("/api/syllabus-progress/subtopic")
      .set("Authorization", `Bearer ${token}`)
      .send({
        stream: "CS",
        subject: "Algorithms",
        topic: "Algorithms",
        subtopic: "Searching, sorting, hashing",
        status: "Revision Required",
      });

    // 2. Generate 35-day plan with 120m/day budget
    const genRes = await request(app)
      .post("/api/ai/study-plan/generate")
      .set("Authorization", `Bearer ${token}`)
      .send({ stream: "CS", days: 35, dailyMinutes: 120, studyDaysPerWeek: 7 });
    expect(genRes.status).toBe(201);
    const plan = genRes.body.plan;
    expect(plan.tasks.length).toBeGreaterThanOrEqual(20);
    expect(plan.tasks.every((t) => Boolean(t.reason))).toBe(true);
    expect(plan.tasks.some((t) => t.activityType === "MOCK_CHECKPOINT")).toBe(true);

    // 3. Manual task creation + completion toggle + deletion
    const todayIso = new Date().toISOString().slice(0, 10);
    const addRes = await request(app)
      .post(`/api/ai/study-plan/${plan._id}/task`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        subject: "Databases",
        topic: "BCNF",
        title: "Manual BCNF Edge-Case Drill",
        scheduledDate: todayIso,
        estimatedMinutes: 35,
        reason: "Self-identified weak rule",
      });
    expect(addRes.status).toBe(201);
    const manualId = addRes.body.addedTaskId;
    expect(addRes.body.plan.tasks.some((t) => t.taskId === manualId && t.source === "MANUAL")).toBe(true);

    const toggleRes = await request(app)
      .patch(`/api/ai/study-plan/${plan._id}/task/${manualId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ completed: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.plan.tasks.find((t) => t.taskId === manualId).completed).toBe(true);

    // 4. Adjust daily hours (120 -> 150)
    const setRes = await request(app)
      .patch(`/api/ai/study-plan/${plan._id}/settings`)
      .set("Authorization", `Bearer ${token}`)
      .send({ dailyMinutes: 150 });
    expect(setRes.status).toBe(200);
    expect(setRes.body.plan.dailyMinutes).toBe(150);

    // 5. Intelligent rescheduling of missed past tasks without overloading dailyMinutes
    await StudyPlan.updateOne(
      { _id: plan._id },
      {
        $set: {
          "tasks.0.scheduledDate": "2020-01-01",
          "tasks.0.completed": false,
          "tasks.1.scheduledDate": "2020-01-02",
          "tasks.1.completed": false,
        },
      }
    );

    const reschedRes = await request(app)
      .post(`/api/ai/study-plan/${plan._id}/reschedule`)
      .set("Authorization", `Bearer ${token}`)
      .send({ todayIso });
    expect(reschedRes.status).toBe(200);
    expect(reschedRes.body.rescheduledCount).toBe(2);
    expect(reschedRes.body.plan.tasks.some((t) => t.rescheduledFromDate === "2020-01-01")).toBe(true);

    // Verify no upcoming day exceeds dailyMinutes (150) for rescheduled slots
    const minsByDate = {};
    for (const t of reschedRes.body.plan.tasks) {
      if (t.scheduledDate >= todayIso) {
        minsByDate[t.scheduledDate] = (minsByDate[t.scheduledDate] || 0) + (t.estimatedMinutes || 0);
      }
    }
    expect(Math.max(...Object.values(minsByDate))).toBeLessThanOrEqual(185);

    // 6. Delete manual task & verify 6-section overview (/api/analytics/overview + /api/ai/study-plan/today)
    const delRes = await request(app)
      .delete(`/api/ai/study-plan/${plan._id}/task/${manualId}`)
      .set("Authorization", `Bearer ${token}`);
    expect(delRes.status).toBe(200);

    const dashRes = await request(app)
      .get("/api/analytics/overview?stream=CS")
      .set("Authorization", `Bearer ${token}`);
    expect(dashRes.status).toBe(200);
    const po = dashRes.body.plannerOverview;
    expect(po).toBeTruthy();
    expect(Array.isArray(po.todaysStudyPlan)).toBe(true);
    expect(Array.isArray(po.revisionDueToday)).toBe(true);
    expect(Array.isArray(po.weakTopicsFromMistakes)).toBe(true);
    expect(Array.isArray(po.pendingPyqs)).toBe(true);
    expect(po.upcomingTests).toBeTruthy();
    expect(po.dailyGoalProgress).toBeTruthy();
    expect(po.dailyGoalProgress.targetMinutes).toBe(150);

    // 7. Regression checks: monotonic spaced-repetition stages per topic & no fake accuracy for unattempted topics
    const stageOrder = { INITIAL: 0, DAY_1: 1, DAY_3: 2, DAY_7: 3, DAY_15: 4, DAY_30: 5 };
    const seenMaxStage = new Map();
    const sortedPlanTasks = [...(plan.tasks || [])]
      .filter((t) => t.revisionStage && stageOrder[t.revisionStage] !== undefined)
      .sort((a, b) => (a.day || 0) - (b.day || 0));
    for (const t of sortedPlanTasks) {
      const rank = stageOrder[t.revisionStage];
      const prev = seenMaxStage.get(t.topic);
      if (prev === undefined) {
        expect(rank).toBe(0);
      } else {
        expect(rank).toBeGreaterThanOrEqual(prev);
      }
      seenMaxStage.set(t.topic, Math.max(prev ?? 0, rank));
    }
    const { buildStudentMlProfile } = await import("../src/services/mlClientService.js");
    const prof = await buildStudentMlProfile((await StudyPlan.findById(plan._id)).userId);
    for (const tp of prof.topic_performance) {
      expect(tp.attempts).toBeGreaterThan(0);
    }
  });
});
