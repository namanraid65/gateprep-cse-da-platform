import mongoose from "mongoose";
import { FEEDBACK_STATUSES, ISSUE_SEVERITIES } from "./Feedback.js";

export const QUESTION_REPORT_REASONS = [
  "Incorrect Answer Key",
  "Incorrect Explanation",
  "Ambiguous Question",
  "Missing Options",
  "Formatting Issue",
  "Incorrect Topic Classification",
  "Duplicate Question",
  "Other Academic Issue",
];

const questionReportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true, index: true },
    questionUid: { type: String, required: true, trim: true, index: true },
    reason: { type: String, enum: QUESTION_REPORT_REASONS, required: true, index: true },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    severity: { type: String, enum: ISSUE_SEVERITIES, default: "P1", index: true },
    status: { type: String, enum: FEEDBACK_STATUSES, default: "New", index: true },
    adminResponse: { type: String, default: "", trim: true, maxlength: 1500 },
    internalNotes: { type: String, default: "", trim: true, maxlength: 1500 },
    assignedTo: { type: String, default: "", trim: true, maxlength: 120 },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Prevent accidental duplicate OPEN reports by the same student for the same question & reason
questionReportSchema.index(
  { reporterId: 1, questionUid: 1, reason: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["New", "Under Review", "Planned", "In Progress"] },
    },
  }
);
questionReportSchema.index({ status: 1, severity: 1, createdAt: -1 });

export const QuestionReport = mongoose.model("QuestionReport", questionReportSchema);
