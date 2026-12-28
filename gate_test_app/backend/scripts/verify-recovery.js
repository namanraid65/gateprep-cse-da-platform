import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { connectDB, disconnectDB } from "../src/utils/db.js";
import { createEncryptedBackup, restoreEncryptedBackup } from "../src/services/backupService.js";

dotenv.config();

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "gateprep-recovery-drill-"));
  const drillKey =
    (process.env.BACKUP_ENCRYPTION_KEY || "").trim().length >= 16
      ? process.env.BACKUP_ENCRYPTION_KEY.trim()
      : crypto.randomBytes(32).toString("hex");

  let isolatedServer = null;
  let restoreConn = null;

  try {
    await connectDB();

    // 1. Create encrypted backup from source DB
    const backup = await createEncryptedBackup({
      db: mongoose.connection.db,
      outputDir: tmpDir,
      encryptionKey: drillKey,
      recordMetadata: true,
      keepCount: 0,
    });

    // 2. Restore into a completely isolated ephemeral MongoDB instance (never touches source DB)
    isolatedServer = await MongoMemoryServer.create({
      instance: { dbName: "gateprep_recovery_drill" },
    });
    restoreConn = await mongoose
      .createConnection(isolatedServer.getUri("gateprep_recovery_drill"))
      .asPromise();

    const restore = await restoreEncryptedBackup({
      filePath: backup.filePath,
      targetDb: restoreConn.db,
      encryptionKey: drillKey,
      expectedChecksum: backup.sha256Checksum,
      confirmOverwrite: false,
      recordVerification: true,
    });

    // 3. Verify collection counts, critical indexes, and cross-collection relationships
    const checks = {};
    for (const [collName, expected] of Object.entries(backup.collectionCounts)) {
      const actual = await restoreConn.db.collection(collName).countDocuments();
      if (actual !== expected) {
        throw new Error(`Count mismatch in ${collName}: expected ${expected}, got ${actual}`);
      }
    }
    checks.countsMatch = true;

    const userIndexes = await restoreConn.db.collection("users").indexes().catch(() => []);
    const questionIndexes = await restoreConn.db.collection("questions").indexes().catch(() => []);
    checks.usersEmailUniqueIndex = userIndexes.some((i) => i.key?.email === 1 && i.unique === true);
    checks.questionsUidUniqueIndex = questionIndexes.some((i) => i.key?.uid === 1 && i.unique === true);

    const restoredUsers = new Set(
      (await restoreConn.db.collection("users").find({}, { projection: { _id: 1 } }).toArray()).map((u) => String(u._id))
    );
    const restoredAttempts = await restoreConn.db.collection("testattempts").find({}).toArray();
    let linkedAttempts = 0;
    let scoreMismatches = 0;
    for (const att of restoredAttempts) {
      if (restoredUsers.has(String(att.userId))) linkedAttempts += 1;
      if (
        (att.status === "SUBMITTED" || att.status === "AUTO_SUBMITTED") &&
        Array.isArray(att.detailedResults) &&
        att.detailedResults.length > 0
      ) {
        const detSum = att.detailedResults.reduce((acc, r) => acc + Number(r.marksAwarded || 0), 0);
        if (Math.abs(detSum - Number(att.summary?.marksObtained || 0)) > 0.05) {
          scoreMismatches += 1;
        }
      }
    }
    checks.userAttemptLinks = { total: restoredAttempts.length, linked: linkedAttempts };
    checks.historicalScoreMismatches = scoreMismatches;

    console.log(
      JSON.stringify(
        {
          ok: true,
          drillMode: "isolated-ephemeral-mongodb",
          backupId: backup.backupId,
          sha256Checksum: backup.sha256Checksum,
          totalDocuments: backup.totalDocuments,
          indexesRestored: restore.indexesRestored,
          checks,
          verifiedAt: restore.verifiedAt,
        },
        null,
        2
      )
    );
  } finally {
    if (restoreConn) await restoreConn.close().catch(() => {});
    if (isolatedServer) await isolatedServer.stop().catch(() => {});
    await disconnectDB().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  const safeMsg = String(err?.message || "Recovery drill failed").replace(
    /mongodb(?:\+srv)?:\/\/\S+/gi,
    "[redacted-db-uri]"
  );
  console.error(JSON.stringify({ ok: false, error: safeMsg }));
  process.exit(1);
});
