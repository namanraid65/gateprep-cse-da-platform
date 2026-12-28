import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { User } from "../src/models/User.js";
import { Question } from "../src/models/Question.js";
import { AdminAuditLog } from "../src/models/AdminAuditLog.js";

let mongod;
let app;
let studentToken;
let studentId;
let adminToken;
let adminId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const stuReg = await request(app).post("/api/auth/register").send({
    name: "Regular Student",
    email: "reg_student@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  studentToken = stuReg.body.token;
  studentId = stuReg.body.user.id || stuReg.body.user._id;

  const admReg = await request(app).post("/api/auth/register").send({
    name: "Platform Admin",
    email: "platform_admin@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  adminId = admReg.body.user.id || admReg.body.user._id;
  await User.updateOne({ _id: adminId }, { $set: { role: "admin" } });
  const admLogin = await request(app).post("/api/auth/login").send({
    email: "platform_admin@test.com",
    password: "Password123!",
  });
  adminToken = admLogin.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Admin Dashboard, RBAC, Question Versioning, Bulk Import, Student Mgmt & Audit Logs", () => {
  it("blocks students from all admin endpoints and hides internal URLs/secrets in health output", async () => {
    for (const [method, url] of [
      ["get", "/api/admin/overview"],
      ["get", "/api/admin/health"],
      ["get", "/api/admin/questions"],
      ["get", "/api/admin/students"],
      ["get", "/api/admin/mock-monitoring"],
      ["get", "/api/admin/audit-logs"],
      ["post", "/api/admin/questions/import"],
    ]) {
      const res = await request(app)[method](url).set("Authorization", `Bearer ${studentToken}`).send({});
      expect(res.status).toBe(403);
    }

    const ov = await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${adminToken}`);
    expect(ov.status).toBe(200);
    expect(ov.body.questions.eligibleActive).toBe(1924);
    expect(ov.body.questions.ineligiblePreserved).toBe(68);
    expect(ov.body.students.totalRegistered).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(ov.body.health)).not.toMatch(/127\.0\.0\.1|mongodb:\/\/|mongodb\+srv|secret|api_key|password/i);
  });

  it("supports bulk JSON import preview/validation/dedup and question editing, archiving, versioning & self-review blocks", async () => {
    const existing = await Question.findOne({ sourceType: "PYQ", csSyllabusEligible: true }).lean();
    const payload = [
      {
        uid: "IMP|TEST|001",
        subject: "Algorithms",
        topic: "Algorithms",
        subtopic: "Searching, sorting, hashing",
        qtype: "MCQ",
        marks: 1,
        stemHtml: "<p>What is the worst-case lookup time of linear probing?</p>",
        options: { A: { html: "O(1)" }, B: { html: "O(log n)" }, C: { html: "O(n)" }, D: { html: "O(n^2)" } },
        answerKey: "C",
        explanationHtml: "<p>In the worst case, all n keys hash to one cluster.</p>",
      },
      {
        uid: existing.uid, // duplicate UID -> skipped
        subject: "Algorithms",
        topic: "Algorithms",
        subtopic: "Searching, sorting, hashing",
        qtype: "MCQ",
        marks: 1,
        stemHtml: "<p>Duplicate test stem.</p>",
        options: { A: { html: "1" }, B: { html: "2" }, C: { html: "3" }, D: { html: "4" } },
        answerKey: "A",
        explanationHtml: "<p>Duplicate explanation.</p>",
      },
      {
        uid: "IMP|OOS|002",
        subject: "Engineering Mathematics",
        topic: "Linear Algebra",
        subtopic: "Subspaces", // out-of-syllabus -> rejected
        qtype: "MCQ",
        marks: 1,
        stemHtml: "<p>Out of syllabus subspace question.</p>",
        options: { A: { html: "1" }, B: { html: "2" }, C: { html: "3" }, D: { html: "4" } },
        answerKey: "A",
        explanationHtml: "<p>OOS test.</p>",
      },
    ];

    // Dry-run preview writes zero rows
    const dry = await request(app)
      .post("/api/admin/questions/import")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dryRun: true, questions: payload });
    expect(dry.status).toBe(200);
    expect(dry.body.readyToInsert).toBe(1);
    expect(dry.body.skippedDuplicates).toBe(1);
    expect(dry.body.rejected).toBe(1);
    expect(await Question.findOne({ uid: "IMP|TEST|001" })).toBeNull();

    // Commit import inserts strictly 1 pending question
    const commit = await request(app)
      .post("/api/admin/questions/import")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ dryRun: false, questions: payload });
    expect(commit.status).toBe(200);
    expect(commit.body.inserted).toBe(1);
    const imported = await Question.findOne({ uid: "IMP|TEST|001" });
    expect(imported.reviewStatus).toBe("Pending Verification");
    expect(imported.isValidated).toBe(false);

    // Creator cannot alter own question's answer key
    const selfEdit = await request(app)
      .patch(`/api/admin/questions/${imported._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ answerKey: "A", reason: "Trying self key edit" });
    expect(selfEdit.status).toBe(403);

    // Non-answer metadata edit & archive preserve UID/record and bump version
    const arch = await request(app)
      .patch(`/api/admin/questions/${imported._id}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ archived: true, reason: "Archived after internal check" });
    expect(arch.status).toBe(200);
    expect(arch.body.question.version).toBe(2);
    expect(arch.body.question.isValidated).toBe(false);
    expect(arch.body.question.reviewStatus).toBe("Invalid");
  });

  it("manages student accounts securely without exposing secrets, blocks disabled login, and keeps audit logs immutable", async () => {
    const listRes = await request(app)
      .get("/api/admin/students?search=reg_student")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.students.length).toBe(1);
    expect(listRes.body.students[0].passwordHash).toBeUndefined();
    expect(listRes.body.students[0].googleId).toBeUndefined();

    // Self-disable blocked
    const selfDis = await request(app)
      .patch(`/api/admin/students/${adminId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false, reason: "Self test" });
    expect(selfDis.status).toBe(400);

    // Disable student -> blocks both existing JWT and fresh login
    const dis = await request(app)
      .patch(`/api/admin/students/${studentId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false, reason: "Temporary QA hold" });
    expect(dis.status).toBe(200);
    expect(dis.body.student.isActive).toBe(false);

    const blockedMe = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${studentToken}`);
    expect(blockedMe.status).toBe(403);
    const blockedLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: "reg_student@test.com", password: "Password123!" });
    expect(blockedLogin.status).toBe(403);

    // Reactivate student -> works again
    const react = await request(app)
      .patch(`/api/admin/students/${studentId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: true, reason: "Hold lifted" });
    expect(react.status).toBe(200);
    expect((await request(app).get("/api/auth/me").set("Authorization", `Bearer ${studentToken}`)).status).toBe(200);

    // Audit logs recorded & immutable (no DELETE/PATCH routes)
    const logsRes = await request(app).get("/api/admin/audit-logs").set("Authorization", `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    const actions = logsRes.body.logs.map((l) => l.action);
    expect(actions).toContain("BULK_IMPORT");
    expect(actions).toContain("QUESTION_ARCHIVE");
    expect(actions).toContain("STUDENT_STATUS_CHANGE");

    const delAttempt = await request(app)
      .delete(`/api/admin/audit-logs/${logsRes.body.logs[0]._id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(delAttempt.status).toBe(404);
    expect(await AdminAuditLog.countDocuments()).toBeGreaterThanOrEqual(4);
  });
});
