import mongoose from "mongoose";

export const FEEDBACK_CATEGORIES = [
  "Website Usability",
  "Question Quality",
  "Incorrect Answer",
  "Incorrect Explanation",
  "Mock-Test Experience",
  "Timer Problem",
  "AI Tutor",
  "Study Planner",
  "Performance Analytics",
  "Mobile Experience",
  "Technical Error",
  "Feature Request",
];

export const FEEDBACK_STATUSES = [
  "New",
  "Under Review",
  "Planned",
  "In Progress",
  "Resolved",
  "Rejected",
];

export const ISSUE_SEVERITIES = ["P0", "P1", "P2", "P3"];

const feedbackSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    category: { type: String, enum: FEEDBACK_CATEGORIES, required: true, index: true },
    severity: { type: String, enum: ISSUE_SEVERITIES, default: "P2", index: true },
    status: { type: String, enum: FEEDBACK_STATUSES, default: "New", index: true },
    description: { type: String, required: true, trim: true, minlength: 10, maxlength: 2000 },
    pageRef: { type: String, default: "", trim: true, maxlength: 160 },
    reproductionSteps: { type: String, default: "", trim: true, maxlength: 1000 },
    rating: { type: Number, min: 1, max: 5, default: null },
    adminResponse: { type: String, default: "", trim: true, maxlength: 1500 },
    internalNotes: { type: String, default: "", trim: true, maxlength: 1500 },
    assignedTo: { type: String, default: "", trim: true, maxlength: 120 },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

feedbackSchema.index({ createdAt: -1 });
feedbackSchema.index({ status: 1, severity: 1, createdAt: -1 });

export const Feedback = mongoose.model("Feedback", feedbackSchema);
