import jwt from "jsonwebtoken";
import { User } from "../models/User.js";

const DEV_JWT_FALLBACK = "gateprep_dev_secret_change_in_production_2027";

export function assertJwtSecretForProduction() {
  if (process.env.NODE_ENV === "production") {
    const secret = (process.env.JWT_SECRET || "").trim();
    if (!secret || secret === DEV_JWT_FALLBACK) {
      throw new Error("JWT_SECRET environment variable must be set to a strong secret in production.");
    }
  }
}

const getSecret = () => {
  const secret = (process.env.JWT_SECRET || "").trim();
  if (process.env.NODE_ENV === "production") {
    if (!secret || secret === DEV_JWT_FALLBACK) {
      throw new Error("JWT_SECRET is missing or insecure in production.");
    }
    return secret;
  }
  return secret || DEV_JWT_FALLBACK;
};

export function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      role: user.role,
    },
    getSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
}

export async function requireAuth(req, res, next) {
  try {
    const hdr = req.headers.authorization || "";
    const token = hdr.startsWith("Bearer ") ? hdr.slice(7).trim() : "";
    if (!token) {
      return res.status(401).json({ error: "Authentication token missing" });
    }
    const payload = jwt.verify(token, getSecret());
    const user = await User.findById(payload.sub).select("-passwordHash");
    if (!user) {
      return res.status(401).json({ error: "Invalid user session" });
    }
    if (user.targetStream !== "CS") {
      user.targetStream = "CS";
    }
    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== "admin") {
    return res.status(403).json({ error: "Admin privileges required for this action" });
  }
  return next();
}
