import mongoose from "mongoose";

export const NOTE_KINDS = ["FORMULA", "CONCEPT", "TRAP", "SHORTCUT"];

const formulaNoteSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    stream: { type: String, enum: ["CS"], default: "CS" },
    subject: { type: String, required: true, trim: true, maxlength: 100 },
    topic: { type: String, default: "", trim: true, maxlength: 150 },
    subtopic: { type: String, default: "", trim: true, maxlength: 180 },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    kind: { type: String, enum: NOTE_KINDS, default: "FORMULA" },
    formulaLatex: { type: String, default: "", maxlength: 1500 },
    content: { type: String, required: true, trim: true, maxlength: 4000 },
    tags: { type: [String], default: [] },
    pinnedForMock: { type: Boolean, default: false },
  },
  { timestamps: true }
);

formulaNoteSchema.index({ userId: 1, subject: 1, updatedAt: -1 });
formulaNoteSchema.index({ userId: 1, pinnedForMock: 1, updatedAt: -1 });
formulaNoteSchema.index({ userId: 1, kind: 1, updatedAt: -1 });

export const FormulaNote = mongoose.model("FormulaNote", formulaNoteSchema);
