import mongoose from "mongoose";

export const SYLLABUS_STATUSES = [
  "Not Started",
  "Learning",
  "Completed",
  "Revision Required",
];

const subtopicProgressSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // `${subject}::${topic}::${subtopic}`
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    subtopic: { type: String, required: true },
    lectureWatched: { type: Boolean, default: false },
    conceptCompleted: { type: Boolean, default: false },
    pyqPracticed: { type: Boolean, default: false },
    topicTestCompleted: { type: Boolean, default: false },
    status: { type: String, enum: SYLLABUS_STATUSES, default: "Not Started" },
    revisionRequired: { type: Boolean, default: false },
    targetDate: { type: Date, default: null },
    revisionDueAt: { type: Date, default: null },
    lastRevisedAt: { type: Date, default: null },
    notes: { type: String, default: "", maxlength: 400 },
    updatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const completionRuleSchema = new mongoose.Schema(
  {
    preset: {
      type: String,
      enum: ["ALL_THREE", "CONCEPT_AND_PYQ", "PYQ_AND_TEST", "CUSTOM"],
      default: "ALL_THREE",
    },
    requireConcept: { type: Boolean, default: true },
    requirePyq: { type: Boolean, default: true },
    requireTopicTest: { type: Boolean, default: true },
    minPyqsRequired: { type: Number, default: 1, min: 1, max: 50 },
    minTestAccuracy: { type: Number, default: 0, min: 0, max: 100 },
  },
  { _id: false }
);

const syllabusProgressSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    stream: { type: String, enum: ["CS", "DA"], required: true, default: "CS" },
    overallTargetDate: { type: Date, default: null },
    subjectTargets: { type: Map, of: Date, default: {} },
    completionRule: { type: completionRuleSchema, default: () => ({}) },
    entries: { type: [subtopicProgressSchema], default: [] },
  },
  { timestamps: true }
);

syllabusProgressSchema.index({ userId: 1, stream: 1 }, { unique: true });

export const SyllabusProgress = mongoose.model("SyllabusProgress", syllabusProgressSchema);
