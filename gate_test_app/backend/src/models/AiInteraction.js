import mongoose from "mongoose";

/**
 * SDD Collection: AI_INTERACTION
 * Stores student doubts, RAG-retrieved GATE CSE citations, LLM provider metadata, and responses.
 */
const aiInteractionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    stream: { type: String, enum: ["CS", "DA"], default: "CS" },
    mode: { type: String, default: "explain" },
    subject: { type: String, default: "" },
    topic: { type: String, default: "" },
    prompt: { type: String, required: true },
    response: { type: String, required: true },
    provider: { type: String, default: "local_rag" },
    model: { type: String, default: "grounded-rag-synthesizer" },
    embeddingBackend: { type: String, default: "sentence-transformers" },
    retrievedContext: { type: [mongoose.Schema.Types.Mixed], default: [] },
    helpfulRating: { type: Number, enum: [1, 2, 3, 4, 5, null], default: null },
    reportedIncorrect: { type: Boolean, default: false, index: true },
    reportReason: { type: String, default: "" },
    reportNotes: { type: String, default: "" },
    reportedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

aiInteractionSchema.index({ userId: 1, createdAt: -1 });

export const AiInteraction = mongoose.model("AiInteraction", aiInteractionSchema);
