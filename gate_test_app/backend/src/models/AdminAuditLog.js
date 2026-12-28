import mongoose from "mongoose";

export const ADMIN_ACTIONS = [
  "QUESTION_CREATE",
  "QUESTION_EDIT",
  "QUESTION_ANSWER_CHANGE",
  "QUESTION_REVIEW",
  "QUESTION_VALIDATE",
  "QUESTION_ARCHIVE",
  "BULK_IMPORT",
  "STUDENT_STATUS_CHANGE",
  "BETA_ACCESS_CHANGE",
  "FEEDBACK_UPDATE",
  "QUESTION_REPORT_UPDATE",
  "SYLLABUS_CONFIG_CHANGE",
];

const adminAuditLogSchema = new mongoose.Schema(
  {
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    adminEmail: { type: String, default: "" },
    action: { type: String, enum: ADMIN_ACTIONS, required: true },
    targetType: {
      type: String,
      enum: ["QUESTION", "USER", "BULK_IMPORT", "SYLLABUS", "SYSTEM", "FEEDBACK", "QUESTION_REPORT"],
      required: true,
    },
    targetId: { type: String, default: "" },
    reason: { type: String, default: "", maxlength: 600 },
    beforeSummary: { type: mongoose.Schema.Types.Mixed, default: null },
    afterSummary: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminAuditLogSchema.index({ createdAt: -1 });
adminAuditLogSchema.index({ adminId: 1, createdAt: -1 });
adminAuditLogSchema.index({ action: 1, createdAt: -1 });

export const AdminAuditLog = mongoose.model("AdminAuditLog", adminAuditLogSchema);

export async function recordAdminAuditLog({
  adminUser,
  action,
  targetType,
  targetId = "",
  reason = "",
  beforeSummary = null,
  afterSummary = null,
}) {
  try {
    if (!adminUser?._id) return null;
    return await AdminAuditLog.create({
      adminId: adminUser._id,
      adminEmail: adminUser.email || "",
      action,
      targetType,
      targetId: String(targetId || ""),
      reason: String(reason || "").slice(0, 600),
      beforeSummary,
      afterSummary,
    });
  } catch (err) {
    console.error(JSON.stringify({ level: "error", event: "audit_log_write_failed", action, errorName: err?.name }));
    return null;
  }
}
