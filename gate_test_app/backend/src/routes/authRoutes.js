import express from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { OAuth2Client } from "google-auth-library";
import { User } from "../models/User.js";
import { requireAuth, signToken } from "../middleware/auth.js";

const router = express.Router();

let customGoogleVerifier = null;

/**
 * Allows automated tests to plug in a deterministic Google ID-token verifier.
 */
export function setGoogleTokenVerifier(fn) {
  customGoogleVerifier = fn;
}

function getGoogleClientId() {
  return (process.env.GOOGLE_CLIENT_ID || "").trim();
}

async function verifyGoogleIdToken(credential, clientId) {
  if (customGoogleVerifier) {
    return customGoogleVerifier(credential, clientId);
  }
  const client = new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({
    idToken: credential,
    audience: clientId,
  });
  return ticket.getPayload();
}

function formatUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    targetStream: "CS",
    role: user.role,
    bookmarks: user.bookmarks,
    completedSubtopics: user.completedSubtopics || [],
    authProvider: user.authProvider || "local",
    avatarUrl: user.avatarUrl || "",
  };
}

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(100),
  targetStream: z.enum(["CS"]).optional().default("CS"),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const googleLoginSchema = z.object({
  credential: z.string().min(10, "Invalid Google credential"),
  targetStream: z.enum(["CS"]).optional().default("CS"),
});

router.get("/google/config", (req, res) => {
  const clientId = getGoogleClientId();
  res.json({
    enabled: Boolean(clientId),
    clientId,
  });
});

router.post("/google", async (req, res, next) => {
  try {
    const clientId = getGoogleClientId();
    if (!clientId) {
      return res.status(503).json({
        error: "Google Sign-In is not configured on this server (missing GOOGLE_CLIENT_ID).",
      });
    }

    const parsed = googleLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid Google sign-in request" });
    }

    let payload;
    try {
      payload = await verifyGoogleIdToken(parsed.data.credential, clientId);
    } catch {
      return res.status(401).json({ error: "Google token verification failed. Please try signing in again." });
    }

    if (!payload?.email || !payload?.email_verified || !payload?.sub) {
      return res.status(401).json({ error: "Your Google account must have a verified email address." });
    }

    const normalizedEmail = payload.email.toLowerCase().trim();
    const googleId = String(payload.sub);
    const displayName = (payload.name || normalizedEmail.split("@")[0] || "Student").trim().slice(0, 80);
    const avatarUrl = typeof payload.picture === "string" ? payload.picture : "";

    let user = await User.findOne({ $or: [{ googleId }, { email: normalizedEmail }] });
    if (user) {
      let changed = false;
      if (!user.googleId) {
        user.googleId = googleId;
        changed = true;
      }
      if (avatarUrl && user.avatarUrl !== avatarUrl) {
        user.avatarUrl = avatarUrl;
        changed = true;
      }
      if (changed) {
        await user.save();
      }
      if (user.isActive === false) {
        return res.status(403).json({ error: "This account has been disabled by an administrator." });
      }
      user.lastLoginAt = new Date();
      await user.save();
    } else {
      user = await User.create({
        name: displayName,
        email: normalizedEmail,
        googleId,
        authProvider: "google",
        avatarUrl,
        targetStream: "CS",
      });
    }

    const token = signToken(user);
    res.json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/register", async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid input" });
    }
    const { name, email, password, targetStream } = parsed.data;
    const exists = await User.findOne({ email: email.toLowerCase() });
    if (exists) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      passwordHash,
      authProvider: "local",
      targetStream: "CS",
    });
    const token = signToken(user);
    res.status(201).json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Valid email and password required" });
    }
    const { email, password } = parsed.data;
    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (!user.passwordHash) {
      return res.status(401).json({
        error: "This account uses Google Sign-In. Please click Continue with Google to sign in.",
      });
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: "This account has been disabled by an administrator." });
    }
    user.lastLoginAt = new Date();
    await user.save();
    const token = signToken(user);
    res.json({
      token,
      user: formatUser(user),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, async (req, res) => {
  res.json({
    user: formatUser(req.user),
  });
});

router.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    const { name, targetStream } = req.body || {};
    if (name && typeof name === "string" && name.trim().length >= 2) {
      req.user.name = name.trim().slice(0, 80);
    }
    if (targetStream !== undefined && targetStream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    req.user.targetStream = "CS";
    await req.user.save();
    res.json({
      user: formatUser(req.user),
    });
  } catch (err) {
    next(err);
  }
});

// Personal student syllabus progress tracking (per-subtopic mark studied/completed)
router.patch("/syllabus-progress", requireAuth, async (req, res, next) => {
  try {
    const { keys, completed } = req.body || {};
    if (!Array.isArray(keys) || keys.length === 0 || typeof completed !== "boolean") {
      return res.status(400).json({ error: "keys (non-empty array) and completed (boolean) are required" });
    }
    const cleanKeys = keys
      .filter((k) => typeof k === "string" && k.trim().length > 0 && k.length <= 250)
      .slice(0, 120);

    const existing = new Set(req.user.completedSubtopics || []);
    for (const k of cleanKeys) {
      if (completed) existing.add(k);
      else existing.delete(k);
    }
    req.user.completedSubtopics = [...existing];
    await req.user.save();
    res.json({ completedSubtopics: req.user.completedSubtopics, user: formatUser(req.user) });
  } catch (err) {
    next(err);
  }
});

export default router;
