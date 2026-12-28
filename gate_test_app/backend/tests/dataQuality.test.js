import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { Question } from "../src/models/Question.js";
import { User } from "../src/models/User.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { parseNatRanges } from "../src/services/gradingService.js";
import { CURATED_QUESTIONS } from "../src/seed/curatedCsLinearAlgebra.js";
import {
  isOfficialCs2027Entry,
  OUT_OF_SYLLABUS_LA_PYQ_UIDS,
  OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS,
} from "../src/services/cs2027SyllabusAllowlist.js";
import {
  generateFullMockQuestions,
  getMockBlueprint,
  selectQuestionsForTest,
} from "../src/services/testGeneratorService.js";
import { selectAdaptiveQuestions } from "../src/services/mlClientService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, "../..");
const DATA_PATH = path.join(APP_ROOT, "data/questions_web.json");

let mongod;
let app;
let token;
let adminToken;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  app = createApp();
  await ensureSeeded();

  const loginRes = await request(app).post("/api/auth/login").send({
    email: "demo@gateprep.in",
    password: "GatePrep@2027",
  });
  expect(loginRes.status).toBe(200);
  token = loginRes.body.token;

  await User.updateOne({ email: "demo@gateprep.in" }, { $set: { role: "admin" } });
  const adminLogin = await request(app).post("/api/auth/login").send({
    email: "demo@gateprep.in",
    password: "GatePrep@2027",
  });
  adminToken = adminLogin.body.token;
}, 30000);

afterAll(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("Question Bank Data-Quality & Syllabus Integrity", () => {
  it("verifies questions_web.json metadata, unique UIDs, image assets, standardized MTA keys, and difficulty labels", () => {
    const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
    const questions = raw.questions || [];
    expect(questions.length).toBe(1985);
    expect(raw.papers.length).toBe(30);

    const uids = new Set();
    const imgRx = /src=["']\/?assets\/([^"']+)["']/g;
    let legacyCount = 0;

    for (const q of questions) {
      expect(uids.has(q.uid)).toBe(false);
      uids.add(q.uid);

      expect(["Easy", "Medium", "Hard"]).toContain(q.difficulty);
      expect(["MCQ", "MSQ", "NAT"]).toContain(q.qtype);
      expect([1, 2]).toContain(q.marks);
      expect(typeof q.year).toBe("number");
      expect(String(q.explanation_html || "").trim().length).toBeGreaterThan(50);

      // Standardized MTA & valid answer keys
      const ak = String(q.answer_key || "").trim();
      expect(ak).not.toBe("Marks to All");
      if (/mta|marks\s*to\s*all/i.test(ak)) {
        expect(ak).toBe("Marks to All (MTA)");
      } else if (q.qtype === "MCQ") {
        expect(ak).toMatch(/^[A-D](\s+OR\s+[A-D])*$/i);
      } else if (q.qtype === "MSQ") {
        expect(ak).toMatch(/^[A-D](\s*[;,]\s*[A-D])*$/i);
      } else {
        expect(parseNatRanges(ak).ranges.length).toBeGreaterThan(0);
      }

      if (/legacy|out of gate/i.test(q.subject)) {
        legacyCount += 1;
      }

      // Verify image references exist on disk
      const blobs = [q.stem_html, q.code_html, ...(q.tables_html || []), q.explanation_html];
      for (const opt of Object.values(q.options || {})) {
        if (opt?.html) blobs.push(opt.html);
        if (opt?.img) {
          const rel = String(opt.img).replace(/^\/?assets\//, "");
          expect(fs.existsSync(path.join(APP_ROOT, "assets", rel))).toBe(true);
        }
      }
      if (q.stem_img) {
        const rel = String(q.stem_img).replace(/^\/?assets\//, "");
        expect(fs.existsSync(path.join(APP_ROOT, "assets", rel))).toBe(true);
      }
      for (const b of blobs) {
        for (const m of String(b || "").matchAll(imgRx)) {
          expect(fs.existsSync(path.join(APP_ROOT, "assets", m[1]))).toBe(true);
        }
      }
    }

    // Token-Ring questions properly categorized as Legacy
    const tok1 = questions.find((q) => q.uid === "2007_CS|66");
    const tok2 = questions.find((q) => q.uid === "2014_CS1|36");
    expect(tok1.subject).toMatch(/Legacy/i);
    expect(tok2.subject).toMatch(/Legacy/i);
    expect(legacyCount).toBe(60);
    expect(questions.length - legacyCount).toBe(1925);
  });

  it("keeps official PYQs distinct from curated practice items and matches frontend/backend counts exactly", async () => {
    const pyqDbCount = await Question.countDocuments({ sourceType: "PYQ" });
    const curatedDbCount = await Question.countDocuments({ sourceType: "MANUAL_VERIFIED" });
    expect(pyqDbCount).toBe(1985);
    expect(curatedDbCount).toBe(CURATED_QUESTIONS.length);

    const [overviewRes, syllabusRes, qbActiveRes, qbAllRes] = await Promise.all([
      request(app).get("/api/analytics/overview").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions/meta/syllabus?stream=CS").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions?includeOutOfSyllabus=true").set("Authorization", `Bearer ${token}`),
    ]);

    expect(overviewRes.status).toBe(200);
    expect(syllabusRes.status).toBe(200);
    expect(qbActiveRes.status).toBe(200);
    expect(qbAllRes.status).toBe(200);

    const syllabusSum = syllabusRes.body.syllabus.reduce((acc, s) => acc + s.count, 0);
    const eligibleCuratedCount = CURATED_QUESTIONS.filter((q) => q.csSyllabusEligible !== false).length; // 1 (LU Decomposition)
    const ineligibleCuratedCount = CURATED_QUESTIONS.length - eligibleCuratedCount; // 6 (Subspaces/Span/Basis)
    const expectedActive =
      1925 -
      OUT_OF_SYLLABUS_LA_PYQ_UIDS.size -
      OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS.size +
      eligibleCuratedCount; // 1920
    const expectedIneligible =
      60 +
      OUT_OF_SYLLABUS_LA_PYQ_UIDS.size +
      OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS.size +
      ineligibleCuratedCount; // 72

    expect(overviewRes.body.kpis.totalBankQuestions).toBe(expectedActive);
    expect(overviewRes.body.kpis.legacyCount).toBe(expectedIneligible);
    expect(overviewRes.body.kpis.totalAllValidated).toBe(expectedActive + expectedIneligible);
    expect(syllabusSum).toBe(expectedActive);
    expect(qbActiveRes.body.total).toBe(expectedActive);
    expect(qbAllRes.body.total).toBe(expectedActive + expectedIneligible);
  });

  it("enforces pure CS-only stream lock, excludes DA-only subjects from CS syllabus, and rejects non-CS streams/invalid keys", async () => {
    const [csSylRes, daSylRes, daCountRes] = await Promise.all([
      request(app).get("/api/questions/meta/syllabus?stream=CS").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions/meta/syllabus?stream=DA").set("Authorization", `Bearer ${token}`),
      request(app).get("/api/questions/meta/count?stream=DA").set("Authorization", `Bearer ${token}`),
    ]);
    expect(csSylRes.status).toBe(200);
    expect(daSylRes.status).toBe(400);
    expect(daCountRes.status).toBe(400);

    const csSubjects = new Set(csSylRes.body.syllabus.map((s) => s.subject));
    expect(csSubjects.has("Machine Learning")).toBe(false);
    expect(csSubjects.has("Artificial Intelligence")).toBe(false);
    expect(csSubjects.has("General Aptitude")).toBe(true);
    expect(csSubjects.has("Operating System")).toBe(true);
    expect(csSubjects.has("Computer Networks")).toBe(true);
    expect(csSubjects.has("Compiler Design")).toBe(true);

    const daReg = await request(app).post("/api/auth/register").send({
      name: "Blocked DA Stream",
      email: "blocked_da@test.com",
      password: "Password123",
      targetStream: "DA",
    });
    expect(daReg.status).toBe(400);

    const badStream = await request(app).post("/api/auth/register").send({
      name: "Bad Stream",
      email: "bad_stream@test.com",
      password: "Password123",
      targetStream: "ME",
    });
    expect(badStream.status).toBe(400);

    const daTestStream = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "DA" });
    expect(daTestStream.status).toBe(400);

    const badTestStream = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${token}`)
      .send({ mode: "FULL_MOCK", stream: "EE" });
    expect(badTestStream.status).toBe(400);

    const badMcq = await request(app)
      .post("/api/questions")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        streams: ["CS"],
        sourceType: "MANUAL_VERIFIED",
        subject: "Algorithms",
        topic: "Algorithms",
        subtopic: "Searching, sorting, hashing",
        qtype: "MCQ",
        marks: 1,
        stemHtml: "<p>Valid question statement here?</p>",
        options: { A: { html: "1" }, B: { html: "2" }, C: { html: "3" }, D: { html: "4" } },
        answerKey: "Z",
        explanationHtml: "<p>Explanation here.</p>",
      });
    expect(badMcq.status).toBe(400);

    const badMsq = await request(app)
      .post("/api/questions")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        streams: ["CS"],
        sourceType: "MANUAL_VERIFIED",
        subject: "Algorithms",
        topic: "Algorithms",
        subtopic: "Searching, sorting, hashing",
        qtype: "MSQ",
        marks: 2,
        stemHtml: "<p>Valid MSQ statement here?</p>",
        options: { A: { html: "1" }, B: { html: "2" }, C: { html: "3" }, D: { html: "4" } },
        answerKey: "A; E",
        explanationHtml: "<p>Explanation here.</p>",
      });
    expect(badMsq.status).toBe(400);
  });

  it("enforces official GATE 2027 CS allowlist, Linear Algebra reclassification, 15/13/72 mock blueprint, all test pathways, and idempotent seeding", async () => {
    // 1. Official allowlist checks
    expect(isOfficialCs2027Entry("Engineering Mathematics", "Linear Algebra", "LU Decomposition")).toBe(true);
    expect(isOfficialCs2027Entry("Engineering Mathematics", "Linear Algebra", "Subspaces")).toBe(false);
    expect(isOfficialCs2027Entry("Engineering Mathematics", "Linear Algebra", "Span")).toBe(false);
    expect(isOfficialCs2027Entry("Engineering Mathematics", "Linear Algebra", "Basis and Dimension")).toBe(false);
    expect(isOfficialCs2027Entry("Algorithms", "Algorithms", "Unknown Future Topic")).toBe(false);

    // 2. Preserved out-of-syllabus Linear Algebra questions (zero deletions)
    const oosCuratedUids = [
      "CURATED|LA|SUB|01",
      "CURATED|LA|SUB|02",
      "CURATED|LA|SPAN|01",
      "CURATED|LA|SPAN|02",
      "CURATED|LA|BASIS|01",
      "CURATED|LA|BASIS|02",
    ];
    const oosDocs = await Question.find({
      uid: {
        $in: [
          ...oosCuratedUids,
          ...OUT_OF_SYLLABUS_LA_PYQ_UIDS,
          ...OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS,
        ],
      },
    }).lean();
    expect(oosDocs.length).toBe(12);
    for (const d of oosDocs) {
      expect(d.csSyllabusEligible).toBe(false);
      expect(d.streams).toEqual([]);
    }
    const luDoc = await Question.findOne({ uid: "CURATED|LA|LU|01" }).lean();
    expect(luDoc.csSyllabusEligible).toBe(true);
    expect(luDoc.streams).toEqual(["CS"]);

    // 3. Official GATE 2027 CS blueprint marks: GA 15M, EM 13M, Remaining 9 CS 72M = 100M / 65 Qs
    const bp = getMockBlueprint();
    expect(bp.totalQuestions).toBe(65);
    expect(bp.totalMarks).toBe(100);
    const gaSec = bp.sections.find((s) => s.subject === "General Aptitude");
    const emSec = bp.sections.find((s) => s.subject === "Engineering Mathematics");
    const coreSecs = bp.sections.filter((s) => s.subject !== "General Aptitude" && s.subject !== "Engineering Mathematics");
    expect(gaSec.marks).toBe(15);
    expect(gaSec.totalQs).toBe(10);
    expect(emSec.marks).toBe(13);
    expect(emSec.totalQs).toBe(9);
    expect(coreSecs.reduce((a, s) => a + s.marks, 0)).toBe(72);
    expect(coreSecs.reduce((a, s) => a + s.totalQs, 0)).toBe(46);
    expect(bp.gaBreakdown.every((g) => g.isEstimated === true)).toBe(true);
    expect(bp.emTopicWeights.every((t) => t.isEstimated === true)).toBe(true);

    // 4. Generated full mock: exact 65 Qs, 100 Marks, GA=15, EM=13, Core CS=72, ZERO ineligible questions
    const mockQs = await generateFullMockQuestions({ stream: "CS" });
    expect(mockQs.length).toBe(65);
    expect(mockQs.reduce((a, q) => a + q.marks, 0)).toBe(100);
    expect(mockQs.filter((q) => q.subject === "General Aptitude").reduce((a, q) => a + q.marks, 0)).toBe(15);
    expect(mockQs.filter((q) => q.subject === "Engineering Mathematics").reduce((a, q) => a + q.marks, 0)).toBe(13);
    expect(
      mockQs
        .filter((q) => q.subject !== "General Aptitude" && q.subject !== "Engineering Mathematics")
        .reduce((a, q) => a + q.marks, 0)
    ).toBe(72);
    expect(mockQs.every((q) => q.csSyllabusEligible !== false && isOfficialCs2027Entry(q.subject, q.topic, q.subtopic))).toBe(true);
    expect(mockQs.some((q) => OUT_OF_SYLLABUS_LA_PYQ_UIDS.has(q.uid) || oosCuratedUids.includes(q.uid))).toBe(false);

    // 5. All other test selection pathways block out-of-syllabus & unknown topics
    const demoUser = await User.findOne({ email: "demo@gateprep.in" }).lean();
    const oosTopicPick = await selectQuestionsForTest({
      mode: "TOPIC",
      stream: "CS",
      subjects: ["Engineering Mathematics"],
      subtopics: ["Subspaces", "Span", "Basis and Dimension"],
      questionCount: 10,
    });
    expect(oosTopicPick.length).toBe(0);

    const unknownCustomPick = await selectQuestionsForTest({
      mode: "CUSTOM",
      stream: "CS",
      subjects: ["Algorithms"],
      subtopics: ["Unknown Future Topic"],
      questionCount: 10,
    });
    expect(unknownCustomPick.length).toBe(0);

    const subjectLaPick = await selectQuestionsForTest({
      mode: "SUBJECT",
      stream: "CS",
      subjects: ["Engineering Mathematics"],
      questionCount: 60,
    });
    expect(subjectLaPick.length).toBeGreaterThan(0);
    expect(subjectLaPick.every((q) => q.csSyllabusEligible !== false && !OUT_OF_SYLLABUS_LA_PYQ_UIDS.has(q.uid))).toBe(true);

    const adaptivePick = await selectAdaptiveQuestions({
      userId: demoUser._id,
      subjects: ["Engineering Mathematics"],
      subtopics: ["Subspaces", "Basis and Dimension"],
      count: 10,
    });
    expect(adaptivePick.items.length).toBe(0);

    // 6. Idempotent seeding: calling ensureSeeded() again preserves exact count and eligibility
    const reseedRes = await ensureSeeded();
    expect(reseedRes.count).toBe(1992);
    expect(await Question.countDocuments({ csSyllabusEligible: true, streams: "CS" })).toBe(1920);
    expect(await Question.countDocuments({ csSyllabusEligible: false })).toBe(72);
  });

  it("enforces academic review workflow, traceable version trail, creator self-review block, and excludes non-Verified questions from mocks", async () => {
    const adminUser = await User.findOne({ email: "demo@gateprep.in" }).lean();

    // 1. Admin audit summary endpoint returns counts cleanly
    const sumRes = await request(app)
      .get("/api/questions/meta/audit-summary")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.eligibleActiveCount).toBe(1920);
    expect(sumRes.body.ineligiblePreservedCount).toBe(72);
    expect(sumRes.body.byDifficultySource.Estimated).toBe(1992);

    // 2. Creator cannot independently review/approve their own question
    const ownQ = await Question.create({
      uid: "AUDIT_SELF_REVIEW_TEST",
      streams: ["CS"],
      sourceType: "AI_GENERATED",
      isValidated: false,
      reviewStatus: "Pending Verification",
      subject: "Algorithms",
      topic: "Algorithms",
      subtopic: "Searching, sorting, hashing",
      qtype: "MCQ",
      marks: 1,
      stemHtml: "<p>Sample academic audit stem for self-review block.</p>",
      options: { A: { html: "1" }, B: { html: "2" }, C: { html: "3" }, D: { html: "4" } },
      answerKey: "A",
      explanationHtml: "<p>Sample explanation for testing self-review block.</p>",
      createdBy: adminUser._id,
    });
    const selfReview = await request(app)
      .patch(`/api/questions/${ownQ._id}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reviewStatus: "Verified", reason: "Attempting self approval" });
    expect(selfReview.status).toBe(403);

    // 3. Independent reviewer flags a question as Needs Correction -> bumps version, logs history, removes from mock pool
    const targetQ = await Question.findOne({
      sourceType: "PYQ",
      csSyllabusEligible: true,
      subject: "Algorithms",
    });
    const origKey = targetQ.answerKey;
    const revRes = await request(app)
      .patch(`/api/questions/${targetQ._id}/review`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        reviewStatus: "Needs Correction",
        reason: "Flagged during academic spot-check for manual key verification",
      });
    expect(revRes.status).toBe(200);
    expect(revRes.body.question.version).toBe(2);
    expect(revRes.body.question.isValidated).toBe(false);
    expect(revRes.body.question.correctionHistory.length).toBe(1);
    expect(revRes.body.question.correctionHistory[0].previousAnswerKey).toBe(origKey);

    const mockQs = await generateFullMockQuestions({ stream: "CS" });
    expect(mockQs.some((q) => q.uid === targetQ.uid)).toBe(false);
    const topicPick = await selectQuestionsForTest({
      mode: "TOPIC",
      stream: "CS",
      subjects: ["Algorithms"],
      subtopics: [targetQ.subtopic],
      questionCount: 100,
    });
    expect(topicPick.some((q) => q.uid === targetQ.uid)).toBe(false);

    // Restore original clean fixture state
    await Question.deleteOne({ _id: ownQ._id });
    await Question.updateOne(
      { _id: targetQ._id },
      { $set: { reviewStatus: "Verified", isValidated: true, version: 1, reviewReason: "", adminEdited: false, correctionHistory: [] } }
    );
  });
});
