import mongoose from "mongoose";

const attemptItemSchema = new mongoose.Schema(
  {
    order: { type: Number, required: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true },
    questionVersion: { type: Number, default: 1 },
    sectionName: { type: String, default: "Technical" },
    subject: { type: String, required: true },
    topic: { type: String, required: true },
    subtopic: { type: String, required: true },
    qtype: { type: String, enum: ["MCQ", "MSQ", "NAT"], required: true },
    marks: { type: Number, required: true },
    negativeMarks: { type: Number, required: true },
    difficulty: { type: String, enum: ["Easy", "Medium", "Hard"], default: "Medium" },
    sourceType: { type: String, default: "PYQ" },
    year: { type: Number, default: null },

    status: {
      type: String,
      enum: ["NOT_VISITED", "NOT_ANSWERED", "ANSWERED", "MARKED_FOR_REVIEW", "ANSWERED_AND_MARKED"],
      default: "NOT_VISITED",
    },
    selectedOption: { type: String, default: "" },
    selectedOptions: { type: [String], default: [] },
    natAnswer: { type: String, default: "" },
    timeSpentSeconds: { type: Number, default: 0 },
    lastUpdatedAt: { type: Date, default: null },
    clientSeq: { type: Number, default: 0 },
    checked: { type: Boolean, default: false },
    checkResult: {
      isCorrect: { type: Boolean },
      isAttempted: { type: Boolean },
      isMTA: { type: Boolean },
      marksAwarded: { type: Number },
      negativeDeducted: { type: Number },
      userAnswerDisplay: { type: String },
      correctAnswerDisplay: { type: String },
    },
  },
  { _id: false }
);

const detailedResultSchema = new mongoose.Schema(
  {
    order: { type: Number, required: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true },
    isCorrect: { type: Boolean, required: true },
    isAttempted: { type: Boolean, required: true },
    isMTA: { type: Boolean, default: false },
    marksAwarded: { type: Number, required: true },
    maxMarks: { type: Number, required: true },
    negativeDeducted: { type: Number, default: 0 },
    userAnswerDisplay: { type: String, default: "" },
    correctAnswerDisplay: { type: String, default: "" },
    timeSpentSeconds: { type: Number, default: 0 },
  },
  { _id: false }
);

const testAttemptSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true },
    mode: {
      type: String,
      enum: ["TOPIC", "SUBJECT", "FULL_MOCK", "PYQ_PAPER", "CUSTOM", "ADAPTIVE"],
      required: true,
      index: true,
    },
    stream: { type: String, enum: ["CS"], default: "CS" },
    isPracticeMode: { type: Boolean, default: false },
    config: {
      durationMinutes: { type: Number, required: true },
      totalMarks: { type: Number, required: true },
      questionCount: { type: Number, required: true },
      negativeMarkingEnabled: { type: Boolean, default: true },
      natTolerance: { type: Number, default: 0.005 },
      natToleranceExplicit: { type: Boolean, default: false },
      subjects: { type: [String], default: [] },
      topics: { type: [String], default: [] },
      subtopics: { type: [String], default: [] },
      difficulties: { type: [String], default: [] },
      qtypes: { type: [String], default: [] },
      paperId: { type: String, default: "" },
    },
    status: {
      type: String,
      enum: ["IN_PROGRESS", "SUBMITTED", "AUTO_SUBMITTED"],
      default: "IN_PROGRESS",
      index: true,
    },
    startedAt: { type: Date, required: true },
    deadlineAt: { type: Date, required: true, index: true },
    submittedAt: { type: Date, default: null },
    currentQuestionIndex: { type: Number, default: 0 },

    proctoring: {
      tabSwitchCount: { type: Number, default: 0 },
      maxTabSwitches: { type: Number, default: 3 },
      autoSubmittedReason: { type: String, default: "" },
      events: {
        type: [
          {
            type: { type: String, enum: ["TAB_SWITCH", "WINDOW_BLUR", "FULLSCREEN_EXIT", "COPY_ATTEMPT"] },
            timestamp: { type: Date, default: Date.now },
            detail: { type: String, default: "" },
          },
        ],
        default: [],
      },
    },

    items: { type: [attemptItemSchema], default: [] },
    summary: {
      marksObtained: { type: Number, default: 0 },
      maxMarks: { type: Number, default: 0 },
      percentage: { type: Number, default: 0 },
      correctCount: { type: Number, default: 0 },
      incorrectCount: { type: Number, default: 0 },
      unattemptedCount: { type: Number, default: 0 },
      markedCount: { type: Number, default: 0 },
      accuracy: { type: Number, default: 0 },
      negativeMarksDeducted: { type: Number, default: 0 },
      timeTakenSeconds: { type: Number, default: 0 },
      subjectStats: { type: mongoose.Schema.Types.Mixed, default: [] },
      topicStats: { type: mongoose.Schema.Types.Mixed, default: [] },
      qtypeStats: { type: mongoose.Schema.Types.Mixed, default: [] },
      difficultyStats: { type: mongoose.Schema.Types.Mixed, default: [] },
    },
    detailedResults: { type: [detailedResultSchema], default: [] },
  },
  { timestamps: true }
);

testAttemptSchema.index({ userId: 1, createdAt: -1 });
testAttemptSchema.index({ userId: 1, status: 1, submittedAt: -1 });
testAttemptSchema.index({ status: 1, mode: 1, deadlineAt: 1 });
// Prevent duplicate concurrent active attempts for the same (userId, mode) workflow at the DB level
testAttemptSchema.index(
  { userId: 1, mode: 1 },
  { unique: true, partialFilterExpression: { status: "IN_PROGRESS" } }
);

export const TestAttempt = mongoose.model("TestAttempt", testAttemptSchema);
