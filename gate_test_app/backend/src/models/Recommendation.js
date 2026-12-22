import mongoose from "mongoose";

/**
 * SDD Collection: RECOMMENDATION
 * Stores NLP semantic similarity & weak-topic question recommendations generated for a student.
 */
const recommendedQuestionSchema = new mongoose.Schema(
  {
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", default: null },
    uid: { type: String, required: true },
    subject: { type: String, default: "" },
    topic: { type: String, default: "" },
    subtopic: { type: String, default: "" },
    difficulty: { type: String, default: "Medium" },
    qtype: { type: String, default: "MCQ" },
    marks: { type: Number, default: 1 },
    similarityScore: { type: Number, default: 0 },
    reason: { type: String, default: "" },
  },
  { _id: false }
);

const recommendationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    queryText: { type: String, default: "" },
    source: { type: String, enum: ["weak_topic", "semantic_search", "adaptive"], default: "weak_topic" },
    embeddingBackend: { type: String, default: "sentence-transformers" },
    targetTopics: { type: [String], default: [] },
    items: { type: [recommendedQuestionSchema], default: [] },
  },
  { timestamps: true }
);

recommendationSchema.index({ userId: 1, createdAt: -1 });

export const Recommendation = mongoose.model("Recommendation", recommendationSchema);
