import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app.js";
import { ensureSeeded } from "../src/seed/seedDatabase.js";
import { User } from "../src/models/User.js";
import { Question } from "../src/models/Question.js";
import { TestAttempt } from "../src/models/TestAttempt.js";
import { BackupMetadata } from "../src/models/BackupMetadata.js";
import { SyllabusProgress } from "../src/models/SyllabusProgress.js";
import {
  BACKUP_COLLECTIONS,
  createEncryptedBackup,
  restoreEncryptedBackup,
  pruneOldBackups,
} from "../src/services/backupService.js";
import { runDataIntegrityChecks } from "../src/services/integrityService.js";

let sourceServer;
let restoreServer;
let restoreConn;
let tmpDir;
let app;
let studentToken;
let studentId;
let adminToken;
const TEST_KEY = "unit-test-backup-encryption-key-2027-secure";

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gateprep-backup-test-"));
  sourceServer = await MongoMemoryServer.create({ instance: { dbName: "gateprep_src" } });
  restoreServer = await MongoMemoryServer.create({ instance: { dbName: "gateprep_dst" } });

  await mongoose.connect(sourceServer.getUri("gateprep_src"));
  restoreConn = await mongoose.createConnection(restoreServer.getUri("gateprep_dst")).asPromise();
  app = createApp();
  await ensureSeeded();

  const stuReg = await request(app).post("/api/auth/register").send({
    name: "Backup Student",
    email: "backup_student@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  studentToken = stuReg.body.token;
  studentId = stuReg.body.user.id || stuReg.body.user._id;

  const admReg = await request(app).post("/api/auth/register").send({
    name: "Backup Admin",
    email: "backup_admin@test.com",
    password: "Password123!",
    targetStream: "CS",
  });
  const admId = admReg.body.user.id || admReg.body.user._id;
  await User.updateOne({ _id: admId }, { $set: { role: "admin" } });
  const admLogin = await request(app).post("/api/auth/login").send({
    email: "backup_admin@test.com",
    password: "Password123!",
  });
  adminToken = admLogin.body.token;
}, 30000);

afterAll(async () => {
  if (restoreConn) await restoreConn.close();
  await mongoose.disconnect();
  if (sourceServer) await sourceServer.stop();
  if (restoreServer) await restoreServer.stop();
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("Backup, Recovery, Historical Versioning & Data-Integrity Controls", () => {
  let createdBackup;
  let sampleAttemptId;
  let sampleQuestionId;

  it("snapshots questionVersion inside TestAttempt.items[] and preserves it after question edits", async () => {
    const startRes = await request(app)
      .post("/api/tests/start")
      .set("Authorization", `Bearer ${studentToken}`)
      .send({
        mode: "CUSTOM",
        title: "Version Snapshot Check",
        subjects: ["Algorithms"],
        questionCount: 2,
        durationMinutes: 15,
      });
    expect(startRes.status).toBe(201);
    sampleAttemptId = startRes.body.attemptId;

    const beforeAttempt = await TestAttempt.findById(sampleAttemptId).lean();
    expect(beforeAttempt.items.length).toBeGreaterThan(0);
    sampleQuestionId = beforeAttempt.items[0].questionId;
    const origVersion = beforeAttempt.items[0].questionVersion;
    expect(origVersion).toBe(1);

    // Edit question version in catalog
    await Question.updateOne({ _id: sampleQuestionId }, { $inc: { version: 1 } });
    const updatedQ = await Question.findById(sampleQuestionId).select("version").lean();
    expect(updatedQ.version).toBe(2);

    // Historical attempt still records original snapshot version
    const afterAttempt = await TestAttempt.findById(sampleAttemptId).lean();
    expect(afterAttempt.items[0].questionVersion).toBe(1);

    // Submit attempt so we also verify historical score preservation after restore
    const submitRes = await request(app)
      .post(`/api/tests/${sampleAttemptId}/submit`)
      .set("Authorization", `Bearer ${studentToken}`)
      .send({});
    expect(submitRes.status).toBe(200);
  });

  it("creates an AES-256-GCM encrypted backup with checksum, metadata, and all 12 core collections", async () => {
    createdBackup = await createEncryptedBackup({
      db: mongoose.connection.db,
      outputDir: tmpDir,
      encryptionKey: TEST_KEY,
      recordMetadata: true,
      keepCount: 14,
    });

    expect(createdBackup.encrypted).toBe(true);
    expect(createdBackup.algorithm).toBe("aes-256-gcm");
    expect(createdBackup.sha256Checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(createdBackup.indexesCaptured).toBe(true);
    expect(fs.existsSync(createdBackup.filePath)).toBe(true);
    expect(fs.existsSync(`${createdBackup.filePath}.tmp`)).toBe(false);
    expect(Object.keys(createdBackup.collectionCounts)).toEqual(BACKUP_COLLECTIONS);

    // Confirm raw file is encrypted (not readable plaintext JSON)
    const rawBlob = fs.readFileSync(createdBackup.filePath);
    expect(rawBlob.subarray(0, 4).toString("ascii")).toBe("GPB1");
    expect(rawBlob.toString("utf-8")).not.toContain("backup_student@test.com");

    const meta = await BackupMetadata.findOne({ backupId: createdBackup.backupId }).lean();
    expect(meta).toBeTruthy();
    expect(meta.status).toBe("COMPLETED");
    expect(meta.totalDocuments).toBe(createdBackup.totalDocuments);
  });

  it("requires BACKUP_ENCRYPTION_KEY when NODE_ENV is production", async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.BACKUP_ENCRYPTION_KEY;
    process.env.NODE_ENV = "production";
    delete process.env.BACKUP_ENCRYPTION_KEY;
    try {
      await expect(
        createEncryptedBackup({
          db: mongoose.connection.db,
          outputDir: tmpDir,
          recordMetadata: false,
        })
      ).rejects.toThrow(/BACKUP_ENCRYPTION_KEY is required/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevKey !== undefined) process.env.BACKUP_ENCRYPTION_KEY = prevKey;
    }
  });

  it("rejects wrong encryption keys and tampered ciphertexts cleanly", async () => {
    await expect(
      restoreEncryptedBackup({
        filePath: createdBackup.filePath,
        targetDb: restoreConn.db,
        encryptionKey: "wrong-decryption-key-1234567890",
        recordVerification: false,
      })
    ).rejects.toThrow();

    const tamperedPath = path.join(tmpDir, "tampered.gpbackup.enc");
    const buf = Buffer.from(fs.readFileSync(createdBackup.filePath));
    buf[buf.length - 1] ^= 0xff;
    fs.writeFileSync(tamperedPath, buf);

    await expect(
      restoreEncryptedBackup({
        filePath: tamperedPath,
        targetDb: restoreConn.db,
        encryptionKey: TEST_KEY,
        recordVerification: false,
      })
    ).rejects.toThrow();
    fs.unlinkSync(tamperedPath);
  });

  it("restores into an isolated DB, verifies counts/indexes/links/scores, and blocks accidental overwrite", async () => {
    const restoreRes = await restoreEncryptedBackup({
      filePath: createdBackup.filePath,
      targetDb: restoreConn.db,
      encryptionKey: TEST_KEY,
      expectedChecksum: createdBackup.sha256Checksum,
      confirmOverwrite: false,
      recordVerification: true,
    });

    expect(restoreRes.verified).toBe(true);
    expect(restoreRes.sha256Checksum).toBe(createdBackup.sha256Checksum);
    expect(restoreRes.indexesRestored).toBeGreaterThan(0);

    for (const [collName, expected] of Object.entries(createdBackup.collectionCounts)) {
      const actual = await restoreConn.db.collection(collName).countDocuments();
      expect(actual).toBe(expected);
    }

    const qIdxs = await restoreConn.db.collection("questions").indexes();
    const uIdxs = await restoreConn.db.collection("users").indexes();
    expect(qIdxs.some((i) => i.key?.uid === 1 && i.unique === true)).toBe(true);
    expect(uIdxs.some((i) => i.key?.email === 1 && i.unique === true)).toBe(true);

    // Verify restored historical attempt links to restored student and preserves snapshot version
    const origAttempt = await TestAttempt.findById(sampleAttemptId).lean();
    const restoredAttempt = await restoreConn.db
      .collection("testattempts")
      .findOne({ _id: new mongoose.Types.ObjectId(sampleAttemptId) });
    expect(restoredAttempt).toBeTruthy();
    expect(restoredAttempt.summary.marksObtained).toBe(origAttempt.summary.marksObtained);
    expect(restoredAttempt.items[0].questionVersion).toBe(1);
    const restoredOwner = await restoreConn.db.collection("users").findOne({ _id: restoredAttempt.userId });
    expect(restoredOwner?.email).toBe("backup_student@test.com");

    // Metadata transitions to VERIFIED_RESTORE
    const meta = await BackupMetadata.findOne({ backupId: createdBackup.backupId }).lean();
    expect(meta.status).toBe("VERIFIED_RESTORE");
    expect(meta.lastRestoreVerifiedAt).toBeTruthy();

    // Non-empty DB overwrite guard rejects restore without confirmOverwrite: true
    await expect(
      restoreEncryptedBackup({
        filePath: createdBackup.filePath,
        targetDb: restoreConn.db,
        encryptionKey: TEST_KEY,
        confirmOverwrite: false,
        recordVerification: false,
      })
    ).rejects.toThrow(/non-empty/i);
  });

  it("prunes only excess backups according to keepCount", () => {
    const pruneDir = path.join(tmpDir, "prune_test");
    fs.mkdirSync(pruneDir, { recursive: true });
    for (let i = 0; i < 4; i++) {
      const f = path.join(pruneDir, `b${i}.gpbackup.enc`);
      fs.writeFileSync(f, "test");
      const ts = new Date(Date.now() - (10 - i) * 60_000);
      fs.utimesSync(f, ts, ts);
    }
    const removed = pruneOldBackups(pruneDir, 2);
    expect(removed).toBe(2);
    expect(fs.readdirSync(pruneDir).length).toBe(2);
  });

  it("runs non-destructive integrity checks catching orphans, invalid bookmarks, score drift & non-CS topics", async () => {
    const fakeUserId = new mongoose.Types.ObjectId();
    const fakeQuestionId = new mongoose.Types.ObjectId();

    const orphanAttempt = await TestAttempt.create({
      userId: fakeUserId,
      title: "Orphan Integrity Fixture",
      mode: "TOPIC",
      stream: "CS",
      config: { durationMinutes: 10, totalMarks: 1, questionCount: 1 },
      status: "SUBMITTED",
      startedAt: new Date(),
      deadlineAt: new Date(Date.now() + 600_000),
      submittedAt: new Date(),
      items: [
        {
          order: 1,
          questionId: fakeQuestionId,
          subject: "Algorithms",
          topic: "Sorting",
          subtopic: "Merge Sort",
          qtype: "MCQ",
          marks: 1,
          negativeMarks: 0.33,
        },
      ],
      summary: { marksObtained: 99, maxMarks: 1, correctCount: 1, incorrectCount: 0, unattemptedCount: 0 },
      detailedResults: [
        {
          order: 1,
          questionId: fakeQuestionId,
          isCorrect: true,
          isAttempted: true,
          marksAwarded: 1,
          maxMarks: 1,
        },
      ],
    });

    await User.updateOne({ _id: studentId }, { $push: { bookmarks: fakeQuestionId } });
    await SyllabusProgress.create({
      userId: studentId,
      stream: "CS",
      entries: [
        {
          key: "Engineering Mathematics::Linear Algebra::Vector spaces and subspaces",
          subject: "Engineering Mathematics",
          topic: "Linear Algebra",
          subtopic: "Vector spaces and subspaces",
          status: "Learning",
        },
      ],
    });

    const report = await runDataIntegrityChecks();
    expect(report.healthy).toBe(false);
    expect(report.nonDestructive).toBe(true);
    expect(report.counts.orphanedAttemptUsers).toBeGreaterThanOrEqual(1);
    expect(report.counts.orphanedAttemptQuestions).toBeGreaterThanOrEqual(1);
    expect(report.counts.inconsistentScores).toBeGreaterThanOrEqual(1);
    expect(report.counts.invalidBookmarks).toBeGreaterThanOrEqual(1);
    expect(report.counts.invalidSyllabusEntries).toBeGreaterThanOrEqual(1);

    // Non-destructive proof: suspicious record is still intact
    const stillExists = await TestAttempt.findById(orphanAttempt._id).lean();
    expect(stillExists).toBeTruthy();
  });

  it("enforces admin RBAC on monitoring routes and exposes NO public backup download endpoint", async () => {
    expect((await request(app).get("/api/admin/backups").set("Authorization", `Bearer ${studentToken}`)).status).toBe(403);
    expect((await request(app).get("/api/admin/integrity").set("Authorization", `Bearer ${studentToken}`)).status).toBe(403);
    expect((await request(app).get("/api/backups")).status).toBe(404);
    expect((await request(app).get("/api/admin/backups/download").set("Authorization", `Bearer ${adminToken}`)).status).toBe(404);

    const bRes = await request(app).get("/api/admin/backups").set("Authorization", `Bearer ${adminToken}`);
    expect(bRes.status).toBe(200);
    expect(bRes.body.coverage.hasVerifiedRestore).toBe(true);
    expect(bRes.body.coverage.downloadEndpointExposed).toBe(false);
    const serialized = JSON.stringify(bRes.body);
    expect(serialized).not.toMatch(/mongodb(?:\+srv)?:\/\//i);
    expect(serialized).not.toContain(TEST_KEY);
    expect(serialized).not.toContain("filePath");

    const iRes = await request(app).get("/api/admin/integrity").set("Authorization", `Bearer ${adminToken}`);
    expect(iRes.status).toBe(200);
    expect(iRes.body.nonDestructive).toBe(true);
    expect(iRes.body.issueCount).toBeGreaterThan(0);
  });
});
