import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import authRoutes from "./routes/authRoutes.js";
import questionRoutes from "./routes/questionRoutes.js";
import testRoutes from "./routes/testRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import syllabusProgressRoutes from "./routes/syllabusProgressRoutes.js";
import mistakeRoutes from "./routes/mistakeRoutes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS_DIR = path.resolve(__dirname, "../../assets");
const FRONTEND_DIST = path.resolve(__dirname, "../../frontend/dist");

export function createApp() {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  app.use(
    cors({
      origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",") : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  if (process.env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
  }

  // Serve extracted GATE diagrams and rendered math images
  app.use("/assets", express.static(ASSETS_DIR, { maxAge: "7d" }));

  app.get("/api/health", (req, res) => {
    res.json({ ok: true, service: "GATEPrep API", time: new Date().toISOString() });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/questions", questionRoutes);
  app.use("/api/tests", testRoutes);
  app.use("/api/analytics", analyticsRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/syllabus-progress", syllabusProgressRoutes);
  app.use("/api/mistakes", mistakeRoutes);

  // Serve built React frontend in single-service production deployments
  if (process.env.NODE_ENV === "production" && fs.existsSync(path.join(FRONTEND_DIST, "index.html"))) {
    app.use(express.static(FRONTEND_DIST));
    app.get(/^\/(?!api|assets).*/, (req, res) => {
      res.sendFile(path.join(FRONTEND_DIST, "index.html"));
    });
  }

  // Global error handler
  app.use((err, req, res, next) => {
    console.error("[API Error]", err);
    res.status(err.status || 500).json({ error: err.message || "Internal server error" });
  });

  return app;
}
