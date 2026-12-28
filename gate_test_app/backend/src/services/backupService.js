import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { BackupMetadata } from "../models/BackupMetadata.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_BACKUP_DIR = path.resolve(__dirname, "../../backups");

export const BACKUP_COLLECTIONS = [
  "users",
  "questions",
  "testattempts",
  "mistakeentries",
  "syllabusconfigs",
  "syllabusprogresses",
  "studyplans",
  "formulanotes",
  "adminauditlogs",
  "aiinteractions",
  "mlpredictions",
  "recommendations",
];

const EPHEMERAL_DEV_BACKUP_KEY = crypto.randomBytes(32);

function sanitizeErrorMessage(err) {
  return String(err?.message || "Backup operation failed")
    .replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted-db-uri]")
    .slice(0, 400);
}

function resolveEncryptionKey(explicitKey) {
  const raw = String(explicitKey ?? process.env.BACKUP_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("BACKUP_ENCRYPTION_KEY is required in production to encrypt backups safely.");
    }
    return { key: EPHEMERAL_DEV_BACKUP_KEY, ephemeral: true };
  }
  if (raw.length < 16) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be at least 16 characters long.");
  }
  return { key: crypto.createHash("sha256").update(raw).digest(), ephemeral: false };
}

function encryptPayload(plaintextBuf, keyBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: [4B magic "GPB1"][12B IV][16B authTag][ciphertext]
  return Buffer.concat([Buffer.from("GPB1", "ascii"), iv, authTag, encrypted]);
}

function decryptPayload(blobBuf, keyBuf) {
  if (!blobBuf || blobBuf.length < 32 || blobBuf.subarray(0, 4).toString("ascii") !== "GPB1") {
    throw new Error("Backup file header is invalid or corrupted.");
  }
  const iv = blobBuf.subarray(4, 16);
  const authTag = blobBuf.subarray(16, 32);
  const ciphertext = blobBuf.subarray(32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", keyBuf, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function getEjson() {
  return mongoose.mongo.BSON.EJSON;
}

/**
 * Create an atomic, AES-256-GCM encrypted, SHA-256 checksummed backup of all core collections & indexes.
 */
export async function createEncryptedBackup({
  db = mongoose.connection.db,
  outputDir = DEFAULT_BACKUP_DIR,
  encryptionKey,
  recordMetadata = true,
  keepCount = 14,
} = {}) {
  if (!db) throw new Error("Database connection is not ready.");
  const { key: keyBuf } = resolveEncryptionKey(encryptionKey);
  fs.mkdirSync(outputDir, { recursive: true, mode: 0o700 });

  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[:.]/g, "-");
  const backupId = `gp_${stamp}_${crypto.randomBytes(3).toString("hex")}`;
  const fileName = `${backupId}.gpbackup.enc`;
  const tmpPath = path.join(outputDir, `${fileName}.tmp`);
  const finalPath = path.join(outputDir, fileName);

  let metaDoc = null;
  if (recordMetadata) {
    metaDoc = await BackupMetadata.create({
      backupId,
      status: "RUNNING",
      fileName,
      encrypted: true,
      algorithm: "aes-256-gcm",
      startedAt,
    });
  }

  try {
    const existingColls = new Set((await db.listCollections().toArray()).map((c) => c.name));
    const EJSON = getEjson();
    const collectionsData = {};
    const indexesData = {};
    const collectionCounts = {};
    let totalDocuments = 0;

    for (const collName of BACKUP_COLLECTIONS) {
      if (!existingColls.has(collName)) {
        collectionsData[collName] = [];
        indexesData[collName] = [];
        collectionCounts[collName] = 0;
        continue;
      }
      const coll = db.collection(collName);
      const [docs, idxs] = await Promise.all([coll.find({}).toArray(), coll.indexes()]);
      collectionsData[collName] = docs;
      indexesData[collName] = idxs.filter((idx) => idx.name !== "_id_");
      collectionCounts[collName] = docs.length;
      totalDocuments += docs.length;
    }

    const payloadObj = {
      formatVersion: 1,
      backupId,
      createdAt: startedAt.toISOString(),
      collectionCounts,
      indexes: indexesData,
      collections: collectionsData,
    };
    const plaintextBuf = Buffer.from(EJSON.stringify(payloadObj), "utf-8");
    const checksum = crypto.createHash("sha256").update(plaintextBuf).digest("hex");
    const envelopeBuf = encryptPayload(plaintextBuf, keyBuf);

    // Atomic write: write temp file with restricted permissions, then rename only on full success
    fs.writeFileSync(tmpPath, envelopeBuf, { mode: 0o600 });
    fs.renameSync(tmpPath, finalPath);

    const completedAt = new Date();
    if (metaDoc) {
      metaDoc.status = "COMPLETED";
      metaDoc.sha256Checksum = checksum;
      metaDoc.byteSize = envelopeBuf.length;
      metaDoc.collectionCounts = collectionCounts;
      metaDoc.totalDocuments = totalDocuments;
      metaDoc.indexesCaptured = true;
      metaDoc.completedAt = completedAt;
      await metaDoc.save();
    }

    const pruned = keepCount > 0 ? pruneOldBackups(outputDir, keepCount) : 0;
    return {
      backupId,
      fileName,
      filePath: finalPath,
      encrypted: true,
      algorithm: "aes-256-gcm",
      sha256Checksum: checksum,
      byteSize: envelopeBuf.length,
      collectionCounts,
      totalDocuments,
      indexesCaptured: true,
      pruned,
      completedAt,
    };
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {}
    }
    if (metaDoc) {
      metaDoc.status = "FAILED";
      metaDoc.errorMessage = sanitizeErrorMessage(err);
      await metaDoc.save();
    }
    throw err;
  }
}

export function pruneOldBackups(outputDir = DEFAULT_BACKUP_DIR, keepCount = 14) {
  if (!fs.existsSync(outputDir)) return 0;
  const files = fs
    .readdirSync(outputDir)
    .filter((f) => f.endsWith(".gpbackup.enc"))
    .map((f) => ({ name: f, full: path.join(outputDir, f), mtime: fs.statSync(path.join(outputDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  let removed = 0;
  for (const old of files.slice(keepCount)) {
    fs.unlinkSync(old.full);
    removed += 1;
  }
  return removed;
}

/**
 * Safely decrypt, verify checksum, and restore a backup into `targetDb`.
 * Refuses to overwrite a non-empty database unless `confirmOverwrite === true`.
 */
export async function restoreEncryptedBackup({
  filePath,
  targetDb,
  encryptionKey,
  expectedChecksum = null,
  confirmOverwrite = false,
  recordVerification = true,
} = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error("Backup file does not exist.");
  }
  if (!targetDb) {
    throw new Error("Target database handle is required for restore.");
  }
  const { key: keyBuf } = resolveEncryptionKey(encryptionKey);
  const blobBuf = fs.readFileSync(filePath);
  const plaintextBuf = decryptPayload(blobBuf, keyBuf);
  const actualChecksum = crypto.createHash("sha256").update(plaintextBuf).digest("hex");
  if (expectedChecksum && actualChecksum !== expectedChecksum) {
    throw new Error("Backup integrity checksum mismatch — aborting restore.");
  }

  const EJSON = getEjson();
  const payload = EJSON.parse(plaintextBuf.toString("utf-8"));
  if (!payload?.collections || !payload?.collectionCounts) {
    throw new Error("Invalid backup payload structure.");
  }

  // Guard against accidental overwrite of populated databases
  const existingColls = await targetDb.listCollections().toArray();
  const existingNames = new Set(existingColls.map((c) => c.name));
  if (!confirmOverwrite) {
    for (const collName of Object.keys(payload.collections)) {
      if (!existingNames.has(collName)) continue;
      const cnt = await targetDb.collection(collName).countDocuments();
      if (cnt > 0) {
        throw new Error(
          `Target collection '${collName}' is non-empty (${cnt} docs). Pass confirmOverwrite: true to overwrite safely.`
        );
      }
    }
  }

  const restoredCounts = {};
  let indexesRestored = 0;

  for (const [collName, docs] of Object.entries(payload.collections)) {
    const coll = targetDb.collection(collName);
    if (confirmOverwrite && existingNames.has(collName)) {
      await coll.deleteMany({});
    }
    if (Array.isArray(docs) && docs.length > 0) {
      await coll.insertMany(docs, { ordered: false });
    }
    const idxs = payload.indexes?.[collName] || [];
    for (const idx of idxs) {
      if (!idx?.key) continue;
      const { v, ns, ...opts } = idx;
      try {
        await coll.createIndex(idx.key, opts);
        indexesRestored += 1;
      } catch {
        // Ignore already-matching index name conflicts safely
      }
    }
    restoredCounts[collName] = await coll.countDocuments();
  }

  const mismatches = [];
  for (const [collName, expected] of Object.entries(payload.collectionCounts)) {
    if ((restoredCounts[collName] || 0) !== expected) {
      mismatches.push({ collection: collName, expected, actual: restoredCounts[collName] || 0 });
    }
  }
  if (mismatches.length > 0) {
    throw new Error(`Restore count verification failed for ${mismatches.map((m) => m.collection).join(", ")}.`);
  }

  const verifiedAt = new Date();
  if (recordVerification && payload.backupId && mongoose.connection.readyState === 1) {
    await BackupMetadata.updateOne(
      { backupId: payload.backupId },
      {
        $set: {
          status: "VERIFIED_RESTORE",
          lastRestoreVerifiedAt: verifiedAt,
          restoreVerificationSummary: { restoredCounts, indexesRestored, sha256Checksum: actualChecksum },
        },
      }
    ).catch(() => {});
  }

  return {
    backupId: payload.backupId,
    verified: true,
    sha256Checksum: actualChecksum,
    restoredCounts,
    indexesRestored,
    verifiedAt,
  };
}
