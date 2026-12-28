import dotenv from "dotenv";
import { connectDB, disconnectDB } from "../src/utils/db.js";
import { createEncryptedBackup, DEFAULT_BACKUP_DIR } from "../src/services/backupService.js";

dotenv.config();

async function main() {
  const keepCount = Math.max(1, Number.parseInt(process.env.BACKUP_KEEP_COUNT || "14", 10) || 14);
  const outputDir = process.env.BACKUP_OUTPUT_DIR || DEFAULT_BACKUP_DIR;

  await connectDB();
  try {
    const result = await createEncryptedBackup({
      outputDir,
      keepCount,
      recordMetadata: true,
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          backupId: result.backupId,
          fileName: result.fileName,
          encrypted: result.encrypted,
          algorithm: result.algorithm,
          sha256Checksum: result.sha256Checksum,
          byteSize: result.byteSize,
          totalDocuments: result.totalDocuments,
          collectionCounts: result.collectionCounts,
          indexesCaptured: result.indexesCaptured,
          pruned: result.pruned,
          completedAt: result.completedAt,
        },
        null,
        2
      )
    );
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  const safeMsg = String(err?.message || "Backup failed").replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted-db-uri]");
  console.error(JSON.stringify({ ok: false, error: safeMsg }));
  process.exit(1);
});
