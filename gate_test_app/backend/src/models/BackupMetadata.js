import mongoose from "mongoose";

export const BACKUP_STATUSES = ["RUNNING", "COMPLETED", "FAILED", "VERIFIED_RESTORE"];

const backupMetadataSchema = new mongoose.Schema(
  {
    backupId: { type: String, required: true, unique: true },
    status: { type: String, enum: BACKUP_STATUSES, default: "RUNNING", index: true },
    fileName: { type: String, default: "" },
    encrypted: { type: Boolean, default: true },
    algorithm: { type: String, default: "aes-256-gcm" },
    sha256Checksum: { type: String, default: "" },
    byteSize: { type: Number, default: 0 },
    collectionCounts: { type: mongoose.Schema.Types.Mixed, default: {} },
    totalDocuments: { type: Number, default: 0 },
    indexesCaptured: { type: Boolean, default: false },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    lastRestoreVerifiedAt: { type: Date, default: null },
    restoreVerificationSummary: { type: mongoose.Schema.Types.Mixed, default: null },
    errorMessage: { type: String, default: "", maxlength: 400 },
  },
  { timestamps: true }
);

backupMetadataSchema.index({ createdAt: -1 });

export const BackupMetadata = mongoose.model("BackupMetadata", backupMetadataSchema);
