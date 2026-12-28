import { assertJwtSecretForProduction } from "../middleware/auth.js";

function normalizeMongoUri(raw) {
  return String(raw || "")
    .trim()
    .replace(/^MONGODB_URI\s*=\s*/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

/**
 * Validates required & optional environment variables without EVER printing secret values.
 * Throws in production when critical configuration is missing or unsafe.
 */
export function validateEnv(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  const isProd = nodeEnv === "production";
  const errors = [];
  const warnings = [];

  if (isProd) {
    try {
      assertJwtSecretForProduction();
    } catch (err) {
      errors.push(err.message);
    }
  }

  const mongoUri = normalizeMongoUri(env.MONGODB_URI);
  if (isProd) {
    if (!mongoUri) {
      errors.push("MONGODB_URI is required in production (external MongoDB Atlas or replica set).");
    } else if (!/^mongodb(?:\+srv)?:\/\//i.test(mongoUri)) {
      errors.push("MONGODB_URI must start with mongodb:// or mongodb+srv://.");
    }
  }

  const clientOrigin = String(env.CLIENT_ORIGIN || "").trim();
  if (clientOrigin.includes("*")) {
    if (isProd) errors.push("CLIENT_ORIGIN must not contain wildcard '*' in production.");
    else warnings.push("CLIENT_ORIGIN contains wildcard '*'; use explicit origins.");
  } else if (isProd && !clientOrigin) {
    warnings.push("CLIENT_ORIGIN is unset (safe only for same-origin single-service Render deployment).");
  }

  const mlUrl = String(env.ML_SERVICE_URL || "").trim();
  if (mlUrl) {
    try {
      const parsed = new URL(mlUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push("ML_SERVICE_URL must use http:// or https://.");
      }
    } catch {
      errors.push("ML_SERVICE_URL is not a valid URL.");
    }
    if (isProd && !String(env.ML_SERVICE_API_KEY || "").trim()) {
      warnings.push("ML_SERVICE_URL is set in production without ML_SERVICE_API_KEY.");
    }
  }

  const backupKey = String(env.BACKUP_ENCRYPTION_KEY || "").trim();
  if (backupKey && backupKey.length < 16) {
    errors.push("BACKUP_ENCRYPTION_KEY must be at least 16 characters long.");
  } else if (isProd && !backupKey) {
    warnings.push("BACKUP_ENCRYPTION_KEY is unset; encrypted backup CLI will refuse to run in production until set.");
  }

  if (errors.length > 0) {
    throw new Error(`Environment validation failed: ${errors.join(" | ")}`);
  }

  return {
    ok: true,
    nodeEnv,
    hasExternalMongo: Boolean(mongoUri),
    hasGoogleAuth: Boolean(String(env.GOOGLE_CLIENT_ID || "").trim()),
    hasMlService: Boolean(mlUrl),
    hasBackupKey: Boolean(backupKey),
    warnings,
  };
}
