import jwt from "jsonwebtoken";
import { User } from "../models/User.js";

const getSecret = () => process.env.JWT_SECRET || "gateprep_dev_secret_change_in_production_2027";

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
