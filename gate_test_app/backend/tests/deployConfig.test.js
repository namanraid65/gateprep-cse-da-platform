import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { validateEnv } from "../src/config/validateEnv.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");

describe("Deployment Environment Validation & Hygiene", () => {
  const validProd = {
    NODE_ENV: "production",
    JWT_SECRET: "a_very_strong_random_production_jwt_secret_2027_xyz",
    MONGODB_URI: "mongodb+srv://user:pass@cluster0.example.mongodb.net/gateprep",
    CLIENT_ORIGIN: "https://gateprep-platform.onrender.com",
    ML_SERVICE_URL: "https://ml.example.com",
    ML_SERVICE_API_KEY: "ml_shared_secret_key_example",
    BACKUP_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef",
  };

  it("accepts a complete valid production configuration without leaking secrets", () => {
    const prevJwt = process.env.JWT_SECRET;
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    process.env.JWT_SECRET = validProd.JWT_SECRET;
    try {
      const report = validateEnv(validProd);
      expect(report.ok).toBe(true);
      expect(report.hasExternalMongo).toBe(true);
      expect(report.hasMlService).toBe(true);
      expect(report.hasBackupKey).toBe(true);
      const serialized = JSON.stringify(report);
      expect(serialized).not.toContain(validProd.JWT_SECRET);
      expect(serialized).not.toContain(validProd.MONGODB_URI);
      expect(serialized).not.toContain(validProd.BACKUP_ENCRYPTION_KEY);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
    }
  });

  it("rejects missing MONGODB_URI, wildcard CLIENT_ORIGIN, invalid ML URL, and short BACKUP_ENCRYPTION_KEY in production", () => {
    expect(() =>
      validateEnv({ ...validProd, MONGODB_URI: "" })
    ).toThrow(/MONGODB_URI is required/i);

    expect(() =>
      validateEnv({ ...validProd, CLIENT_ORIGIN: "*" })
    ).toThrow(/wildcard/i);

    expect(() =>
      validateEnv({ ...validProd, ML_SERVICE_URL: "ftp://invalid-url" })
    ).toThrow(/http:\/\/ or https:\/\//i);

    expect(() =>
      validateEnv({ ...validProd, BACKUP_ENCRYPTION_KEY: "short" })
    ).toThrow(/at least 16 characters/i);
  });

  it("ensures CI workflow, Render config, and placeholder-only .env.example files exist", () => {
    expect(fs.existsSync(path.join(REPO_ROOT, ".github/workflows/ci.yml"))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, "render.yaml"))).toBe(true);

    for (const rel of [
      "gate_test_app/backend/.env.example",
      "gate_test_app/frontend/.env.example",
      "gate_test_app/ml_service/.env.example",
    ]) {
      const text = fs.readFileSync(path.join(REPO_ROOT, rel), "utf-8");
      expect(text).not.toMatch(/mongodb\+srv:\/\/[^<\s"']+@/i);
    }
  });
});
