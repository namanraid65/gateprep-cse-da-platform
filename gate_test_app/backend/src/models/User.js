import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    targetStream: { type: String, enum: ["CS", "DA"], default: "CS" },
    role: { type: String, enum: ["student", "admin"], default: "student" },
    bookmarks: [{ type: mongoose.Schema.Types.ObjectId, ref: "Question" }],
  },
  { timestamps: true }
);

export const User = mongoose.model("User", userSchema);
