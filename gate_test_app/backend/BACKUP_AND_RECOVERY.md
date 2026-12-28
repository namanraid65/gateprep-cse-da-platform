# GATEPrep Backup, Recovery & Data-Integrity Runbook

Scope: **GATE Computer Science (CS) only** (`gate_test_app/backend`).  
Goal: Zero-cost / low-cost encrypted backups, verified recovery into isolated environments, and non-destructive integrity auditing without exposing credentials or disrupting live exams.

---

## 1. Current Baseline & Audit Gaps Resolved

Before this update:
- **Zero automated backups** existed in the repository.
- **MongoDB Atlas M0 (free tier)** does **not** include continuous point-in-time recovery (PITR) or automatic cloud snapshots.
- `gate_test_app/backend/backups/` and `*.enc` were not git-ignored (now excluded in `.gitignore`).
- `TestAttempt.items[]` did not store `questionVersion` (now snapshotted at attempt creation).
- No non-destructive integrity auditor or recovery drill existed.

---

## 2. Backup Architecture

| Component | Purpose |
|---|---|
| `src/models/BackupMetadata.js` | Tracks every backup lifecycle (`RUNNING` → `COMPLETED` / `FAILED` → `VERIFIED_RESTORE`), SHA-256 checksum, byte size, document counts, and `lastRestoreVerifiedAt`. Never stores keys, URIs, or download URLs. |
| `src/services/backupService.js` | Exports all 12 core collections + secondary indexes using bundled `mongoose.mongo.BSON.EJSON` (lossless `ObjectId` / `Date` types). Encrypts payload with **AES-256-GCM** (`GPB1` envelope: `magic + 12B IV + 16B authTag + ciphertext`). Writes atomically to `.tmp` (`0600`) and renames only on success. |
| `src/services/integrityService.js` | Strictly read-only, non-destructive auditor checking duplicate UIDs, orphaned `TestAttempt` user/question refs, inconsistent marks, invalid bookmarks, orphaned `MistakeEntry`/`FormulaNote`, and non-CS-2027 `SyllabusProgress` entries. |
| `scripts/backup.js` | CLI entry point for manual or scheduled encrypted backups (`npm run backup`). |
| `scripts/restore.js` | Safe restore CLI requiring `--file`, `--target-uri`, `--confirm-overwrite` (for non-empty DBs), and `--i-understand-production` (for remote/production URIs). |
| `scripts/verify-recovery.js` | Non-destructive recovery drill: backs up live/local DB into a temp dir, restores into an ephemeral isolated `MongoMemoryServer`, verifies counts/indexes/links/scores, marks `VERIFIED_RESTORE`, and deletes temp artifacts. |
| `GET /api/admin/backups` | Admin-only read-only status + DB size stats. **No download endpoint is exposed.** |
| `GET /api/admin/integrity` | Admin-only non-destructive integrity report. |

### Collections Backed Up (12)
`users`, `questions`, `testattempts`, `mistakeentries`, `syllabusconfigs`, `syllabusprogresses`, `studyplans`, `formulanotes`, `adminauditlogs`, `aiinteractions`, `mlpredictions`, `recommendations`.

*(Note: `backupmetadatas` tracks the backup catalog itself and is not self-archived inside each payload.)*

---

## 3. Recommended Free / Low-Cost Schedule

- **Target Frequency:** Daily encrypted backup at `02:00 IST` (off-peak exam traffic).
- **Retention Policy:** Keep the latest `14` encrypted backups locally/in storage (`BACKUP_KEEP_COUNT=14`). Oldest `.gpbackup.enc` files are pruned only **after** a new backup completes cleanly.
- **No Paid Add-on Required:**
  - **Option A (Cron / Task Scheduler on a host you control):**
    ```bash
    0 2 * * * cd /path/to/gate_test_app/backend && npm run backup >> /var/log/gateprep-backup.log 2>&1
    ```
  - **Option B (GitHub Actions Scheduled Workflow — Free Tier):** Add a workflow on `schedule: cron: "30 20 * * *"` (02:00 IST) with GitHub Secrets `MONGODB_URI` and `BACKUP_ENCRYPTION_KEY`, run `npm run backup`, and upload `backups/*.gpbackup.enc` as a short-retention private artifact (or encrypted private S3/B2/R2 bucket). **Never commit backup files or keys to Git.**
  - **Render Note:** Render free web services have an ephemeral filesystem, so local files written inside a Render dyno are lost on restart/redeploy. Store scheduled backups off-dyno (GitHub Actions private artifact, encrypted cloud object storage free tier, or an operator machine running `npm run backup`).

---

## 4. Encryption, Key Custody & Access Control

- **Algorithm:** `AES-256-GCM` with random 12-byte IV per backup and 16-byte authentication tag.
- **Integrity:** Plaintext `SHA-256` checksum recorded in `BackupMetadata` and verified during restore before writing to target collections.
- **Key Variable:** `BACKUP_ENCRYPTION_KEY` (minimum 16 chars; generate 32 random bytes hex via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
- **Production Enforcement:** `NODE_ENV=production` refuses to create or restore backups if `BACKUP_ENCRYPTION_KEY` is missing.
- **Key Custody:** Keep `BACKUP_ENCRYPTION_KEY` in a separate password manager / secret store (NOT solely inside Render env vars or GitHub). **If this key is lost, encrypted backups cannot be decrypted.**
- **File Permissions:** Backup directory uses mode `0700`; backup files use mode `0600`.
- **Zero Public Exposure:** There is intentionally **no** HTTP endpoint to download backup archives or read `MONGODB_URI`.

---

## 5. Step-by-Step Recovery Workflow

### Always test in an isolated database first

1. **Verify integrity against a local/isolated database:**
   ```bash
   cd gate_test_app/backend
   npm run verify-recovery
   ```
   This confirms encryption, decryption, checksum, document counts, unique indexes, user↔attempt links, and historical score sums without modifying your real DB.

2. **Restore a specific backup archive into a separate test DB:**
   ```bash
   cd gate_test_app/backend
   node scripts/restore.js \
     --file ./backups/<backupId>.gpbackup.enc \
     --target-uri mongodb://127.0.0.1:27017 \
     --db-name gateprep_restore_test \
     --checksum <sha256Checksum-from-admin-api>
   ```
   *(If the target DB is already populated, the script aborts unless `--confirm-overwrite` is explicitly passed.)*

3. **Run manual verification on the restored DB:**
   - Check collection counts match `BackupMetadata.collectionCounts`.
   - Confirm unique indexes (`users.email`, `questions.uid`, active attempt partial index).
   - Start a local backend pointing to `gateprep_restore_test` and inspect historical submitted attempts & explanations.

4. **Emergency Production Restore (last resort, explicit authorization only):**
   - Put app in maintenance mode / pause writes.
   - Take a final emergency snapshot of the current state (even if degraded) for forensics.
   - Run `scripts/restore.js` with `--confirm-overwrite` **and** `--i-understand-production`.
   - Immediately hit `GET /api/admin/integrity` (as admin) and verify `GET /api/health`.
   - Resume traffic and log the incident in your operational record.

---

## 6. MongoDB Topology & Transaction Note

- Standalone local MongoDB and some low-cost dev setups do not support multi-document ACID transactions (replica sets are required).
- GATEPrep preserves write safety on **both** standalone and replica-set deployments via:
  - Conditional atomic `findOneAndUpdate` guards for answer saving (`clientSeq`) and test submission (`status: "IN_PROGRESS"`).
  - Partial unique index `{ userId: 1, mode: 1 }` for concurrent active attempts.
  - Atomic `.tmp` → `renameSync` writes for backups (partial failures never become `COMPLETED`).

---

## 7. Historical Examination Protection

- `TestAttempt.items[].questionVersion` snapshots `Question.version` at test-start time.
- Editing a question increments `Question.version` and logs `correctionHistory[]`, leaving submitted `TestAttempt` scores, `detailedResults`, and `questionVersion` untouched.
- `runDataIntegrityChecks()` reports discrepancies for human review and **never auto-deletes** suspicious or orphaned records.

---

## 8. Manual Operational Setup Required by Owner

1. Generate and securely store `BACKUP_ENCRYPTION_KEY` in both your secret store/password manager and backup runner environment.
2. Enable the scheduled backup job (local cron or GitHub Actions private workflow) so backups run off Render's ephemeral disk.
3. Run `npm run verify-recovery` monthly (or before major migrations) to keep `lastRestoreVerifiedAt` current.
4. *(Optional paid upgrade)* If student volume grows, upgrade MongoDB Atlas from M0 to M10+ for managed continuous PITR backups in addition to these encrypted logical exports.
