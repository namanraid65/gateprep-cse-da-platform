import mongoose from "mongoose";

const optionSchema = new mongoose.Schema(
  {
    html: { type: String, default: "" },
    img: { type: String, default: null },
  },
  { _id: false }
);

const questionSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true, unique: true, index: true },
    streams: { type: [String], enum: ["CS", "DA"], default: ["CS"], index: true },
    sourceType: {
      type: String,
      enum: ["PYQ", "MANUAL_VERIFIED", "AI_GENERATED"],
      default: "PYQ",
      index: true,
    },
    isValidated: { type: Boolean, default: true, index: true },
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
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

questionSchema.index({ subject: 1, topic: 1, subtopic: 1 });
questionSchema.index({ stemHtml: "text", subject: "text", topic: "text", subtopic: "text" });

export const Question = mongoose.model("Question", questionSchema);
