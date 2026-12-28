import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, default: "" },
    googleId: { type: String, unique: true, sparse: true },
    authProvider: { type: String, enum: ["local", "google"], default: "local" },
    avatarUrl: { type: String, default: "" },
    targetStream: { type: String, enum: ["CS"], default: "CS" },
    role: { type: String, enum: ["student", "admin"], default: "student" },
    isBetaTester: { type: Boolean, default: false, index: true },
    betaInvitedAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true, index: true },
    disabledReason: { type: String, default: "", maxlength: 300 },
    disabledAt: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    bookmarks: [{ type: mongoose.Schema.Types.ObjectId, ref: "Question" }],
    completedSubtopics: { type: [String], default: [] },
    mistakeNotes: [
      {
        questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", required: true },
        note: { type: String, default: "", maxlength: 1000 },
        errorTag: {
          type: String,
          enum: ["Conceptual Gap", "Calculation Error", "Formula Forgotten", "Misread Question", "Time Pressure"],
          default: "Conceptual Gap",
        },
        resolved: { type: Boolean, default: false },
        updatedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
