import express from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User } from "../models/User.js";
import { requireAuth, signToken } from "../middleware/auth.js";

const router = express.Router();

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(100),
  targetStream: z.enum(["CS", "DA"]).optional().default("CS"),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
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
      targetStream,
    });
    const token = signToken(user);
    res.status(201).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        targetStream: user.targetStream,
        role: user.role,
        bookmarks: user.bookmarks,
      },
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
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        targetStream: user.targetStream,
        role: user.role,
        bookmarks: user.bookmarks,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, async (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      targetStream: req.user.targetStream,
      role: req.user.role,
      bookmarks: req.user.bookmarks,
    },
  });
});

router.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    const { name, targetStream } = req.body || {};
    if (name && typeof name === "string" && name.trim().length >= 2) {
      req.user.name = name.trim().slice(0, 80);
    }
    if (targetStream === "CS" || targetStream === "DA") {
      req.user.targetStream = targetStream;
    }
    await req.user.save();
    res.json({
      user: {
        id: req.user._id,
        name: req.user.name,
        email: req.user.email,
        targetStream: req.user.targetStream,
        role: req.user.role,
        bookmarks: req.user.bookmarks,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
