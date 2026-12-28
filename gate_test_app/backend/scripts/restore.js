import dotenv from "dotenv";
import mongoose from "mongoose";
import { restoreEncryptedBackup } from "../src/services/backupService.js";

dotenv.config();

function parseArgs(argv) {
  const args = {
    file: "",
    targetUri: "",
    dbName: "gateprep",
    checksum: null,
    confirmOverwrite: false,
    allowProduction: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file" && argv[i + 1]) args.file = argv[++i];
    else if (a === "--target-uri" && argv[i + 1]) args.targetUri = argv[++i];
    else if (a === "--db-name" && argv[i + 1]) args.dbName = argv[++i];
    else if (a === "--checksum" && argv[i + 1]) args.checksum = argv[++i];
    else if (a === "--confirm-overwrite") args.confirmOverwrite = true;
    else if (a === "--i-understand-production") args.allowProduction = true;
  }
  return args;
}

function redactUri(uri) {
  return String(uri || "").replace(/\/\/.*@/, "//***@");
}

function normalizeUri(uri) {
  return String(uri || "")
    .trim()
    .replace(/^MONGODB_URI\s*=\s*/i, "")
    .replace(/^["']|["']$/g, "")
    .replace(/\/+$/, "");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.file || !args.targetUri) {
    console.error(
      JSON.stringify({
        ok: false,
        error:
          "Usage: node scripts/restore.js --file <backup.gpbackup.enc> --target-uri <mongodb-uri> [--db-name gateprep] [--checksum <sha256>] [--confirm-overwrite] [--i-understand-production]",
      })
    );
    process.exit(1);
  }

  const targetUri = normalizeUri(args.targetUri);
  const envProdUri = normalizeUri(process.env.MONGODB_URI);
  const looksLikeRemoteProd =
    /^mongodb\+srv:\/\//i.test(targetUri) || (envProdUri && targetUri === envProdUri);

  if (looksLikeRemoteProd && !args.allowProduction) {
    console.error(
      JSON.stringify({
        ok: false,
        error:
          "Refusing to restore into a remote/production MongoDB URI without explicit --i-understand-production flag. Restore into an isolated test database first.",
        target: redactUri(targetUri),
      })
    );
    process.exit(1);
  }

  const conn = await mongoose
    .createConnection(targetUri, {
      dbName: args.dbName,
      serverSelectionTimeoutMS: 8000,
    })
    .asPromise();

  try {
    const result = await restoreEncryptedBackup({
      filePath: args.file,
      targetDb: conn.db,
      expectedChecksum: args.checksum,
      confirmOverwrite: args.confirmOverwrite,
      recordVerification: false,
    });
    console.log(
      JSON.stringify(
        {
          ok: true,
          target: redactUri(targetUri),
          dbName: args.dbName,
          backupId: result.backupId,
          verified: result.verified,
          sha256Checksum: result.sha256Checksum,
          indexesRestored: result.indexesRestored,
          restoredCounts: result.restoredCounts,
          verifiedAt: result.verifiedAt,
        },
        null,
        2
      )
    );
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  const safeMsg = String(err?.message || "Restore failed").replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "[redacted-db-uri]");
  console.error(JSON.stringify({ ok: false, error: safeMsg }));
  process.exit(1);
});
