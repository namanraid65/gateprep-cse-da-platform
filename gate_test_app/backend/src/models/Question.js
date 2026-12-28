import mongoose from "mongoose";

export const REVIEW_STATUSES = [
  "Pending Verification",
  "Verified",
  "Needs Correction",
  "Ambiguous",
  "Invalid",
  "Unverified Source",
];

export const NON_TESTABLE_REVIEW_STATUSES = REVIEW_STATUSES.filter((s) => s !== "Verified");

const correctionRecordSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    previousStatus: { type: String, default: "" },
    newStatus: { type: String, required: true },
    previousAnswerKey: { type: String, default: "" },
    newAnswerKey: { type: String, default: "" },
    reason: { type: String, default: "", maxlength: 600 },
    reviewedBy: { type: String, default: "" },
    reviewedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const optionSchema = new mongoose.Schema(
  {
    html: { type: String, default: "" },
    img: { type: String, default: null },
  },
  { _id: false }
);

const questionSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true, unique: true },
    streams: { type: [String], enum: ["CS"], default: ["CS"], index: true },
    sourceType: {
      type: String,
      enum: ["PYQ", "MANUAL_VERIFIED", "AI_GENERATED"],
      default: "PYQ",
      index: true,
    },
    isValidated: { type: Boolean, default: true, index: true },
    reviewStatus: { type: String, enum: REVIEW_STATUSES, default: "Verified", index: true },
    reviewReason: { type: String, default: "", maxlength: 600 },
    reviewedAt: { type: Date, default: null },
    version: { type: Number, default: 1, min: 1 },
    correctionHistory: { type: [correctionRecordSchema], default: [] },
    csSyllabusEligible: { type: Boolean, default: true, index: true },
    eligibilityNote: { type: String, default: "" },
    validatedBy: { type: String, default: "Official GATE Key & Audit" },
    validationNotes: { type: String, default: "" },

    year: { type: Number, default: null, index: true },
    session: { type: String, default: "" },
    paperId: { type: String, default: "", index: true },
    qnum: { type: String, default: "" },
    qOrder: { type: Number, default: 0 },

    subject: { type: String, required: true, index: true },
    topic: { type: String, required: true, index: true },
    subtopic: { type: String, required: true, index: true },
    difficulty: { type: String, enum: ["Easy", "Medium", "Hard"], default: "Medium", index: true },
    difficultySource: { type: String, enum: ["Estimated", "Measured"], default: "Estimated" },

    qtype: { type: String, enum: ["MCQ", "MSQ", "NAT"], required: true, index: true },
    marks: { type: Number, enum: [1, 2], required: true },
    negativeMarks: { type: Number, default: 0 },

    stemHtml: { type: String, required: true },
    codeHtml: { type: String, default: "" },
    tablesHtml: { type: [String], default: [] },
    stemImg: { type: String, default: null },

    options: {
      A: { type: optionSchema, default: () => ({ html: "", img: null }) },
      B: { type: optionSchema, default: () => ({ html: "", img: null }) },
      C: { type: optionSchema, default: () => ({ html: "", img: null }) },
      D: { type: optionSchema, default: () => ({ html: "", img: null }) },
    },

    answerKey: { type: String, required: true },
    natMin: { type: Number, default: null },
    natMax: { type: Number, default: null },
    natTolerance: { type: Number, default: 0.01 },
    explanationHtml: { type: String, required: true },
    distractorNotes: { type: String, default: "" },
    adminEdited: { type: Boolean, default: false },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

questionSchema.index({ subject: 1, topic: 1, subtopic: 1 });
questionSchema.index({ isValidated: 1, streams: 1, csSyllabusEligible: 1, subject: 1, topic: 1, subtopic: 1 });
questionSchema.index({ isValidated: 1, streams: 1, csSyllabusEligible: 1, year: -1 });
questionSchema.index({ sourceType: 1, isValidated: 1, streams: 1, paperId: 1, year: -1 });
questionSchema.index({ stemHtml: "text", subject: "text", topic: "text", subtopic: "text" });

export const Question = mongoose.model("Question", questionSchema);
