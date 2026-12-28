import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";

import authRoutes from "./routes/authRoutes.js";
import questionRoutes from "./routes/questionRoutes.js";
import testRoutes from "./routes/testRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import syllabusProgressRoutes from "./routes/syllabusProgressRoutes.js";
import mistakeRoutes from "./routes/mistakeRoutes.js";
import formulaNoteRoutes from "./routes/formulaNoteRoutes.js";
import dailyChallengeRoutes from "./routes/dailyChallengeRoutes.js";
import feedbackRoutes from "./routes/feedbackRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../assets");
const FRONTEND_DIST = path.resolve(__dirname, "../../frontend/dist");

export function createApp(options = {}) {
  const app = express();
  const isProd = process.env.NODE_ENV === "production";
  const isTest = process.env.NODE_ENV === "test";
  const skipLimiters = isTest && !options.enableRateLimitsInTest;

  if (isProd) {
    app.set("trust proxy", 1);
  }

  const makeLimiter = ({ windowMs, max, message }) =>
    rateLimit({
      windowMs,
      max,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => skipLimiters,
      message: { error: message },
    });

  const authLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: options.authMax ?? 30,
    message: "Too many authentication attempts. Please try again in a few minutes.",
  });
  const aiLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: options.aiMax ?? 20,
    message: "Too many AI Tutor / ML requests. Please wait a moment and try again.",
  });
  const examActionLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: options.examActionMax ?? 20,
    message: "Too many test start or submission requests. Please slow down and try again.",
  });
  const practiceCheckLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: options.practiceCheckMax ?? 60,
    message: "Too many answer checks in a minute. Please pause briefly and try again.",
  });
  const violationLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: options.violationMax ?? 30,
    message: "Too many proctoring violation reports. Please wait briefly.",
  });
  const questionReadLimiter = makeLimiter({
    windowMs: 60 * 1000,
    max: options.questionReadMax ?? 120,
    message: "Too many question bank requests. Please wait a moment and try again.",
  });
  const feedbackLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: options.feedbackMax ?? 25,
    message: "Too many feedback submissions. Please wait a few minutes and try again.",
  });

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://accounts.google.com"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://accounts.google.com"],
          fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: ["'self'", "https://accounts.google.com"],
          frameSrc: ["https://accounts.google.com"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: "cross-origin" },
      // Required by Google Identity Services popup flow so Google can postMessage the ID token back
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    })
  );

  const configuredOrigins = (process.env.CLIENT_ORIGIN || "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter((o) => o && o !== "*");
  const devOrigins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5000",
    "http://127.0.0.1:5000",
  ];
  const allowedOrigins = new Set(isProd ? configuredOrigins : [...configuredOrigins, ...devOrigins]);

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      // Allow non-browser / no-Origin requests
      if (!origin) return callback(null, { origin: true, credentials: true });
      const normalized = origin.trim().replace(/\/+$/, "");
      // Allow explicit allowlist origins
      if (allowedOrigins.has(normalized)) {
        return callback(null, { origin: true, credentials: true });
      }
      // Allow exact same-origin requests (e.g. ES module <script crossorigin> and single-service Render deploys)
      const reqHost = String(req.get("host") || "").trim().toLowerCase();
      if (reqHost) {
        try {
          const parsedOrigin = new URL(normalized);
          if (parsedOrigin.host.toLowerCase() === reqHost) {
            return callback(null, { origin: true, credentials: true });
          }
        } catch {
          // Malformed Origin header falls through to reject
        }
      }
      const err = new Error("Origin not allowed by CORS policy");
      err.status = 403;
      return callback(err, { origin: false });
    })
  );
  app.use(express.json({ limit: "2mb" }));
  if (!isTest) {
    app.use(morgan("dev"));
  }

  // Serve extracted GATE diagrams and rendered math images
  app.use("/assets", express.static(ASSETS_DIR, { maxAge: "7d" }));

  app.get("/api/health", (req, res) => {
    const dbReady = mongoose.connection.readyState === 1;
    const statusCode = dbReady ? 200 : 503;
    res.status(statusCode).json({
      ok: dbReady,
      service: "GATEPrep API",
      dbConnected: dbReady,
      time: new Date().toISOString(),
    });
  });

  app.use("/api/auth/login", authLimiter);
  app.use("/api/auth/register", authLimiter);
  app.use("/api/auth/google", authLimiter);
  app.use("/api/auth", authRoutes);

  app.use("/api/questions", questionReadLimiter, questionRoutes);

  app.use("/api/tests/start", examActionLimiter);
  app.use("/api/tests/:id/submit", examActionLimiter);
  app.use("/api/tests/:id/check", practiceCheckLimiter);
  app.use("/api/tests/:id/violation", violationLimiter);
  app.use("/api/tests", testRoutes);

  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/ai", aiLimiter, aiRoutes);
  app.use("/api/syllabus-progress", syllabusProgressRoutes);
  app.use("/api/mistakes/practice-test", examActionLimiter);
  app.use("/api/mistakes", mistakeRoutes);
  app.use("/api/notes", formulaNoteRoutes);
  app.use("/api/daily-challenge/start", examActionLimiter);
  app.use("/api/daily-challenge", dailyChallengeRoutes);
  app.use("/api/feedback", feedbackLimiter, feedbackRoutes);
  app.use("/api/admin", adminRoutes);

  // Serve built React frontend in single-service production deployments
  if (isProd && fs.existsSync(path.join(FRONTEND_DIST, "index.html"))) {
    app.use(express.static(FRONTEND_DIST));
    app.get(/^\/(?!api|assets).*/, (req, res) => {
      res.sendFile(path.join(FRONTEND_DIST, "index.html"));
    });
  }

  // Global error handler — consistent API responses; never leak stack traces, DB errors, or internal paths in production
  app.use((err, req, res, next) => {
    if (err?.name === "CastError") {
      return res.status(400).json({ error: "Invalid resource identifier" });
    }
    if (err?.name === "ValidationError") {
      return res.status(400).json({ error: "Request data failed validation" });
    }
    if (err?.code === 11000) {
      return res.status(409).json({ error: "Duplicate record conflict" });
    }
    const status = Number(err?.status) || 500;
    const logEntry = {
      level: status >= 500 ? "error" : "warn",
      event: "api_error",
      method: req.method,
      path: req.originalUrl?.split("?")[0] || "",
      status,
      errorName: err?.name || "Error",
      ...(isProd ? {} : { detail: err?.message }),
      time: new Date().toISOString(),
    };
    console.error(JSON.stringify(logEntry));
    if (status >= 500) {
      return res.status(500).json({
        error: isProd ? "Internal server error" : err?.message || "Internal server error",
      });
    }
    return res.status(status).json({ error: err?.message || "Request rejected" });
  });

  return app;
}
