import mongoose from "mongoose";

export const MISTAKE_CATEGORIES = [
  "Conceptual Error",
  "Calculation Error",
  "Silly Mistake",
  "Time Management",
  "Incorrect Guess",
  "Formula Forgotten",
];

const attemptEventSchema = new mongoose.Schema(
  {
    attemptId: { type: mongoose.Schema.Types.ObjectId, ref: "TestAttempt", default: null },
    testTitle: { type: String, default: "" },
    examType: { type: String, default: "CUSTOM" },
    attemptDate: { type: Date, default: Date.now },
    submittedAnswer: { type: String, default: "" },
    isAttempted: { type: Boolean, default: true },
    isCorrect: { type: Boolean, default: false },
    marksAwarded: { type: Number, default: 0 },
    marksLost: { type: Number, default: 0 },
    negativeDeducted: { type: Number, default: 0 },
    timeSpentSeconds: { type: Number, default: 0 },
  },
  { _id: false }
);

const optionSnapSchema = new mongoose.Schema(
  {
    html: { type: String, default: "" },
    img: { type: String, default: null },
  },
  { _id: false }
);

const mistakeEntrySchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true },
    stream: { type: String, enum: ["CS"], required: true, default: "CS" },

    uid: { type: String, default: "" },
    year: { type: Number, default: null },
    sourceType: { type: String, default: "PYQ" },
    qtype: { type: String, enum: ["MCQ", "MSQ", "NAT"], required: true, default: "MCQ" },
    marks: { type: Number, default: 1 },
    subject: { type: String, required: true, index: true },
    topic: { type: String, required: true },
    subtopic: { type: String, default: "" },

    stemHtml: { type: String, default: "" },
    codeHtml: { type: String, default: "" },
    stemImg: { type: String, default: null },
    tablesHtml: { type: [String], default: [] },
    options: {
      A: { type: optionSnapSchema, default: () => ({}) },
      B: { type: optionSnapSchema, default: () => ({}) },
      C: { type: optionSnapSchema, default: () => ({}) },
      D: { type: optionSnapSchema, default: () => ({}) },
    },
    correctAnswer: { type: String, default: "" },
    explanationHtml: { type: String, default: "" },

    entryKind: {
      type: String,
      enum: ["INCORRECT", "MANUAL_BOOKMARK"],
      default: "INCORRECT",
    },
    submittedAnswer: { type: String, default: "" },
    examType: { type: String, default: "CUSTOM" },
    attemptDate: { type: Date, default: Date.now },
    marksLost: { type: Number, default: 0 },
    negativeDeducted: { type: Number, default: 0 },
    lastAttemptId: { type: mongoose.Schema.Types.ObjectId, ref: "TestAttempt", default: null },
    lastTestTitle: { type: String, default: "" },

    errorCategory: {
      type: String,
      enum: MISTAKE_CATEGORIES,
      default: "Conceptual Error",
    },
    notes: { type: String, default: "", maxlength: 1500 },
    isBookmarked: { type: Boolean, default: false },
    resolved: { type: Boolean, default: false },
    resolvedAt: { type: Date, default: null },

    wrongCount: { type: Number, default: 0 },
    attemptCount: { type: Number, default: 0 },

    revisionStage: { type: Number, default: 0 },
    nextRevisionAt: { type: Date, default: null },
    lastRevisedAt: { type: Date, default: null },
    revisionCount: { type: Number, default: 0 },

    attemptHistory: { type: [attemptEventSchema], default: [] },
  },
  { timestamps: true }
);

// Prevent duplicate mistake records for repeated attempts on the same question per stream
mistakeEntrySchema.index({ userId: 1, questionId: 1, stream: 1 }, { unique: true });
mistakeEntrySchema.index({ userId: 1, stream: 1, resolved: 1, nextRevisionAt: 1 });
mistakeEntrySchema.index({ userId: 1, stream: 1, subject: 1, errorCategory: 1 });
mistakeEntrySchema.index({ userId: 1, stream: 1, wrongCount: -1, attemptDate: -1 });

export const MistakeEntry = mongoose.model("MistakeEntry", mistakeEntrySchema);
