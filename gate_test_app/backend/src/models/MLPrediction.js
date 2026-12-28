import mongoose from "mongoose";

/**
 * SDD Collection: ML_PREDICTION
 * Stores ML readiness & probability-of-correct-answer predictions per user/attempt/question.
 */
const mlPredictionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    questionId: { type: mongoose.Schema.Types.ObjectId, ref: "Question", default: null },
    attemptId: { type: mongoose.Schema.Types.ObjectId, ref: "TestAttempt", default: null },
    subject: { type: String, default: "" },
    topic: { type: String, default: "" },
    modelUsed: { type: String, enum: ["random_forest", "logistic_regression", "heuristic_fallback"], default: "random_forest" },
    features: {
      prevAccuracy: { type: Number, default: 0.55 },
      topicAccuracy: { type: Number, default: 0.55 },
      avgResponseTime: { type: Number, default: 60 },
      difficulty: { type: String, default: "Medium" },
      numAttempts: { type: Number, default: 0 },
      recentAccuracyTrend: { type: Number, default: 0 },
      qtype: { type: String, default: "MCQ" },
      marks: { type: Number, default: 1 },
    },
    predictedSuccessProb: { type: Number, required: true },
    rfProbability: { type: Number, default: null },
    lrProbability: { type: Number, default: null },
    readinessBand: { type: String, default: "Optimal Challenge" },
  },
  { timestamps: true }
);

export const ML_PREDICTION_TTL_DAYS = 90;
mlPredictionSchema.index({ userId: 1, createdAt: -1 });
mlPredictionSchema.index({ userId: 1, subject: 1, topic: 1, createdAt: -1 });
// Temporary prediction logs expire automatically after 90 days (never affects TestAttempt history/scores)
mlPredictionSchema.index({ createdAt: 1 }, { expireAfterSeconds: ML_PREDICTION_TTL_DAYS * 86400 });

export const MLPrediction = mongoose.model("MLPrediction", mlPredictionSchema);
