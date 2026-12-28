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
import { CURATED_QUESTIONS } from "../src/seed/curatedDaAndLinearAlgebra.js";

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
    const csCuratedCount = CURATED_QUESTIONS.filter((q) => q.streams.includes("CS")).length; // 7 shared LA
    const expectedActive = 1925 + csCuratedCount; // 1932

    expect(overviewRes.body.kpis.totalBankQuestions).toBe(expectedActive);
    expect(overviewRes.body.kpis.legacyCount).toBe(60);
    expect(overviewRes.body.kpis.totalAllValidated).toBe(expectedActive + 60);
    expect(syllabusSum).toBe(expectedActive);
    expect(qbActiveRes.body.total).toBe(expectedActive);
    expect(qbAllRes.body.total).toBe(expectedActive + 60);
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
});
