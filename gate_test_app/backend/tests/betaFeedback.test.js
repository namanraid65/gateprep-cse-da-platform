import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { User } from "../src/models/User.js";
import { Question } from "../src/models/Question.js";
import { Feedback } from "../src/models/Feedback.js";
import { QuestionReport } from "../src/models/QuestionReport.js";
import { AdminAuditLog } from "../src/models/AdminAuditLog.js";

let mongod;
let app;
let student1Token;
let student1Id;
let student2Token;
let adminToken;
let sampleQuestion;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  sampleQuestion = await Question.findOne({ isValidated: true, csSyllabusEligible: true }).lean();

  const r1 = await request(app).post("/api/auth/register").send({
    name: "Beta Student One",
    email: "beta1@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  student1Token = r1.body.token;
  student1Id = r1.body.user.id || r1.body.user._id;

  const r2 = await request(app).post("/api/auth/register").send({
    name: "Beta Student Two",
    email: "beta2@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  student2Token = r2.body.token;

  const ra = await request(app).post("/api/auth/register").send({
    name: "Beta Admin",
    email: "beta_admin@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  await User.updateOne({ _id: ra.body.user.id || ra.body.user._id }, { $set: { role: "admin" } });
  const al = await request(app).post("/api/auth/login").send({
    email: "beta_admin@test.com",
    password: "Password123!",
  });
  adminToken = al.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Beta Cohort, Feedback System, Question Reporting, Privacy & Metrics", () => {
  let feedbackId;
  let reportId;

  it("allows students to submit feedback with sanitized pageRef and isolates submissions per student", async () => {
    const res = await request(app)
      .post("/api/feedback")
      .set("Authorization", `Bearer ${student1Token}`)
      .send({
        category: "Timer Problem",
        description: "Countdown looked slightly delayed right after network reconnect.",
        pageRef: "/exam/66aa11bb22cc33dd44ee55ff?token=secret123#frag",
        rating: 4,
      });
    expect(res.status).toBe(201);
    expect(res.body.severity).toBe("P0");
    expect(res.body.pageRef).toBe("/exam/[redacted]");
    expect(res.body.pageRef).not.toContain("secret123");
    feedbackId = res.body.id;

    // Student 2 must NEVER see Student 1's feedback
    const s2List = await request(app)
      .get("/api/feedback/mine")
      .set("Authorization", `Bearer ${student2Token}`);
    expect(s2List.status).toBe(200);
    expect(s2List.body.items).toHaveLength(0);

    // Student 1 sees their own feedback, without internalNotes
    const s1List = await request(app)
      .get("/api/feedback/mine")
      .set("Authorization", `Bearer ${student1Token}`);
    expect(s1List.status).toBe(200);
    expect(s1List.body.items).toHaveLength(1);
    expect(s1List.body.items[0].internalNotes).toBeUndefined();
  });

  it("creates question reports by exact UID, blocks duplicates, preserves original Question, and enforces privacy", async () => {
    const origKey = sampleQuestion.answerKey;
    const r1 = await request(app)
      .post("/api/feedback/question-report")
      .set("Authorization", `Bearer ${student1Token}`)
      .send({
        questionUid: sampleQuestion.uid,
        reason: "Incorrect Answer Key",
        description: "Step 3 derivation gives option B instead of option C.",
      });
    expect(r1.status).toBe(201);
    expect(r1.body.questionUid).toBe(sampleQuestion.uid);
    reportId = r1.body.id;

    // Duplicate open report by same student + UID + reason must be rejected with 409
    const dup = await request(app)
      .post("/api/feedback/question-report")
      .set("Authorization", `Bearer ${student1Token}`)
      .send({
        questionUid: sampleQuestion.uid,
        reason: "Incorrect Answer Key",
        description: "Duplicate click attempt on the exact same question report.",
      });
    expect(dup.status).toBe(409);

    // Original Question answerKey must remain completely unchanged
    const afterQ = await Question.findById(sampleQuestion._id).select("answerKey").lean();
    expect(afterQ.answerKey).toBe(origKey);

    // Student 2 cannot see Student 1's question report
    const s2Reports = await request(app)
      .get("/api/feedback/question-report/mine")
      .set("Authorization", `Bearer ${student2Token}`);
    expect(s2Reports.status).toBe(200);
    expect(s2Reports.body.items).toHaveLength(0);
  });

  it("blocks students from admin feedback, report, beta-access, and beta-metrics routes", async () => {
    expect((await request(app).get("/api/admin/feedback").set("Authorization", `Bearer ${student1Token}`)).status).toBe(403);
    expect((await request(app).patch(`/api/admin/feedback/${feedbackId}`).set("Authorization", `Bearer ${student1Token}`).send({ status: "Resolved" })).status).toBe(403);
    expect((await request(app).get("/api/admin/question-reports").set("Authorization", `Bearer ${student1Token}`)).status).toBe(403);
    expect((await request(app).patch(`/api/admin/students/${student1Id}/beta`).set("Authorization", `Bearer ${student1Token}`).send({ isBetaTester: true })).status).toBe(403);
    expect((await request(app).get("/api/admin/beta-metrics").set("Authorization", `Bearer ${student1Token}`)).status).toBe(403);
  });

  it("allows admins to manage beta cohort, triage feedback & reports with audit trail, and hides internalNotes from students", async () => {
    const betaRes = await request(app)
      .patch(`/api/admin/students/${student1Id}/beta`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isBetaTester: true, reason: "Wave 1 CS beta cohort" });
    expect(betaRes.status).toBe(200);
    expect(betaRes.body.student.isBetaTester).toBe(true);

    const triRes = await request(app)
      .patch(`/api/admin/feedback/${feedbackId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        status: "Resolved",
        severity: "P1",
        assignedTo: "Exam QA Lead",
        internalNotes: "SECRET INTERNAL ENGINEERING NOTE",
        adminResponse: "Fixed timer sync indicator after reconnect.",
      });
    expect(triRes.status).toBe(200);
    expect(triRes.body.item.resolvedAt).toBeTruthy();

    const repRes = await request(app)
      .patch(`/api/admin/question-reports/${reportId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        status: "Under Review",
        assignedTo: "CS Faculty Reviewer",
        internalNotes: "Verify matrix rank step independently.",
        adminResponse: "Queued for academic verification.",
      });
    expect(repRes.status).toBe(200);

    // Student sees adminResponse ONLY — NEVER internalNotes
    const s1List = await request(app)
      .get("/api/feedback/mine")
      .set("Authorization", `Bearer ${student1Token}`);
    expect(s1List.body.items[0].status).toBe("Resolved");
    expect(s1List.body.items[0].adminResponse).toContain("Fixed timer sync");
    expect(s1List.body.items[0].internalNotes).toBeUndefined();

    // Verify audit logs recorded all 3 admin actions
    const actions = await AdminAuditLog.find({
      action: { $in: ["BETA_ACCESS_CHANGE", "FEEDBACK_UPDATE", "QUESTION_REPORT_UPDATE"] },
    }).lean();
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(["BETA_ACCESS_CHANGE", "FEEDBACK_UPDATE", "QUESTION_REPORT_UPDATE"])
    );

    // Real aggregated beta metrics return live counts + explicit definitions
    const mRes = await request(app)
      .get("/api/admin/beta-metrics")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(mRes.status).toBe(200);
    expect(mRes.body.participatingStudents.betaCohortInvited).toBe(1);
    expect(mRes.body.feedback.totalSubmissions).toBe(1);
    expect(mRes.body.feedback.avgSatisfactionRating).toBe(4);
    expect(mRes.body.feedback.totalQuestionReports).toBe(1);
    expect(mRes.body.definitions.weeklyActiveStudents).toBeTruthy();

    // Original counts untouched
    expect(await Feedback.countDocuments()).toBe(1);
    expect(await QuestionReport.countDocuments()).toBe(1);
  });
});
