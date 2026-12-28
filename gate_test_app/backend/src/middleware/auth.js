import crypto from "crypto";
import jwt from "jsonwebtoken";
import { User } from "../models/User.js";

const KNOWN_WEAK_SECRETS = new Set([
  "gateprep_dev_secret_change_in_production_2027",
  "secret",
  "jwt_secret",
  "changeme",
  "default",
  "test",
]);

const EPHEMERAL_NON_PROD_SECRET = crypto.randomBytes(48).toString("hex");

function validateSecretStrength(secret) {
  if (!secret || secret.length < 32 || KNOWN_WEAK_SECRETS.has(secret)) {
    return false;
  }
  return true;
}

export function assertJwtSecretForProduction() {
  if (process.env.NODE_ENV === "production") {
    const secret = (process.env.JWT_SECRET || "").trim();
    if (!validateSecretStrength(secret)) {
      throw new Error(
        "JWT_SECRET must be explicitly configured to a strong secret (at least 32 characters) in production."
      );
    }
  }
}

const getSecret = () => {
  const secret = (process.env.JWT_SECRET || "").trim();
  if (process.env.NODE_ENV === "production") {
    if (!validateSecretStrength(secret)) {
      throw new Error("Server authentication configuration is invalid for production.");
    }
    return secret;
  }
  if (secret) return secret;
  return EPHEMERAL_NON_PROD_SECRET;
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
    if (user.isActive === false) {
      return res.status(403).json({ error: "This account has been disabled by an administrator." });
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
