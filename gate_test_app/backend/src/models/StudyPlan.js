import mongoose from "mongoose";

/**
 * SDD Collection: STUDY_PLAN
 * Stores spaced-repetition study schedules & daily/weekly completion progress for a student.
 */
const studyTaskSchema = new mongoose.Schema(
  {
    taskId: { type: String, required: true },
    day: { type: Number, required: true },
    scheduledDate: { type: String, default: "" },
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    currentAccuracy: { type: Number, default: 50 },
    avgMarks: { type: Number, default: 0 },
    appearancePct: { type: Number, default: 0 },
    potentialGain: { type: Number, default: 0 },
    activityType: { type: String, default: "CONCEPT_REVIEW" },
    title: { type: String, required: true },
    targetDifficulty: { type: String, default: "Medium" },
    estimatedMinutes: { type: Number, default: 45 },
    recommendedQuestions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    completed: { type: Boolean, default: false },
    completedAt: { type: Date, default: null },
  },
  { _id: false }
);

const studyPlanSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, default: "Personalized Spaced-Repetition GATE Plan" },
    durationDays: { type: Number, default: 14 },
    dailyMinutes: { type: Number, default: 90 },
    estimatedMarksCoverage: { type: Number, default: 0 },
    expectedScoreBoost: { type: Number, default: 0 },
    roadmapPhases: { type: [mongoose.Schema.Types.Mixed], default: [] },
    preferences: { type: mongoose.Schema.Types.Mixed, default: {} },
    weakTopics: { type: [mongoose.Schema.Types.Mixed], default: [] },
    tasks: { type: [studyTaskSchema], default: [] },
    status: { type: String, enum: ["ACTIVE", "ARCHIVED"], default: "ACTIVE" },
  },
  { timestamps: true }
);

studyPlanSchema.index({ userId: 1, status: 1, createdAt: -1 });

export const StudyPlan = mongoose.model("StudyPlan", studyPlanSchema);
