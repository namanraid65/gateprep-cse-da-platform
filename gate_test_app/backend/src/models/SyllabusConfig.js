import mongoose from "mongoose";

const subtopicEntrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
  },
  { _id: false }
);

const topicEntrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    subtopics: { type: [subtopicEntrySchema], default: [] },
  },
  { _id: false }
);

const subjectEntrySchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    order: { type: Number, default: 99 },
    m1: { type: Number, default: 0, min: 0, max: 30 },
    m2: { type: Number, default: 0, min: 0, max: 30 },
    topics: { type: [topicEntrySchema], default: [] },
  },
  { _id: false }
);

const syllabusConfigSchema = new mongoose.Schema(
  {
    stream: { type: String, enum: ["CS", "DA"], default: "CS", unique: true, index: true },
    examYear: { type: Number, default: 2027, min: 2000, max: 2100 },
    title: { type: String, default: "GATE CSE 2027" },
    subjects: { type: [subjectEntrySchema], default: [] },
    updatedBy: { type: String, default: "System Default" },
  },
  { timestamps: true }
);

export const SyllabusConfig = mongoose.model("SyllabusConfig", syllabusConfigSchema);
