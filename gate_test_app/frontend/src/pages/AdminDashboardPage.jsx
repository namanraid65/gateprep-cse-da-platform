import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  Users,
  Database,
  Activity,
  Upload,
  FileText,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Ban,
  RefreshCw,
  MessageSquarePlus,
} from "lucide-react";
import AppShell from "../components/AppShell";
import AdminFeedbackTab from "../components/AdminFeedbackTab";
import { useAuth } from "../context/AuthContext";
import { apiRequest } from "../utils/api";

const REVIEW_STATUSES = [
  "Pending Verification",
  "Verified",
  "Needs Correction",
  "Ambiguous",
  "Invalid",
  "Unverified Source",
];

const HEALTH_BADGE = {
  online: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  degraded: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  fallback: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  unavailable: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300",
};

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [tab, setTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [qPage, setQPage] = useState(1);
  const [qTotalPages, setQTotalPages] = useState(1);
  const [qSearch, setQSearch] = useState("");
  const [qReviewFilter, setQReviewFilter] = useState("");

  const [students, setStudents] = useState([]);
  const [sSearch, setSSearch] = useState("");
  const [mocks, setMocks] = useState(null);
  const [logs, setLogs] = useState([]);

  const [importJson, setImportJson] = useState("");
  const [importResult, setImportResult] = useState(null);

  const [reviewDraft, setReviewDraft] = useState(null); // { id, uid, reviewStatus, reason, newAnswerKey }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadOverview = async () => {
    setLoading(true);
    setError("");
    try {
      setOverview(await apiRequest("/admin/overview"));
    } catch (err) {
      setError(err.message || "Failed to load admin overview");
    } finally {
      setLoading(false);
    }
  };

  const loadQuestions = async (page = qPage) => {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams({ page: String(page), limit: "20" });
      if (qSearch.trim()) p.set("search", qSearch.trim());
      if (qReviewFilter) p.set("reviewStatus", qReviewFilter);
      const res = await apiRequest(`/admin/questions?${p.toString()}`);
      setQuestions(res.items || []);
      setQPage(res.page || 1);
      setQTotalPages(res.totalPages || 1);
    } catch (err) {
      setError(err.message || "Failed to load questions");
    } finally {
      setLoading(false);
    }
  };

  const loadStudents = async () => {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams({ limit: "30" });
      if (sSearch.trim()) p.set("search", sSearch.trim());
      const res = await apiRequest(`/admin/students?${p.toString()}`);
      setStudents(res.students || []);
    } catch (err) {
      setError(err.message || "Failed to load students");
    } finally {
      setLoading(false);
    }
  };

  const loadMocks = async () => {
    setLoading(true);
    setError("");
    try {
      setMocks(await apiRequest("/admin/mock-monitoring?limit=25"));
    } catch (err) {
      setError(err.message || "Failed to load mock monitoring");
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiRequest("/admin/audit-logs?limit=40");
      setLogs(res.logs || []);
    } catch (err) {
      setError(err.message || "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    if (tab === "overview") loadOverview();
    else if (tab === "questions") loadQuestions(1);
    else if (tab === "students") loadStudents();
    else if (tab === "mocks") loadMocks();
    else if (tab === "logs") loadLogs();
  }, [tab, isAdmin, qReviewFilter]);

  const handleSaveReview = async (e) => {
    e.preventDefault();
    if (!reviewDraft) return;
    setError("");
    setMessage("");
    try {
      await apiRequest(`/questions/${reviewDraft.id}/review`, {
        method: "PATCH",
        body: {
          reviewStatus: reviewDraft.reviewStatus,
          reason: reviewDraft.reason,
          ...(reviewDraft.newAnswerKey?.trim() ? { newAnswerKey: reviewDraft.newAnswerKey.trim() } : {}),
        },
      });
      setMessage(`Updated review status for ${reviewDraft.uid}`);
      setReviewDraft(null);
      await loadQuestions(qPage);
    } catch (err) {
      setError(err.message || "Review update failed");
    }
  };

  const handleArchive = async (q) => {
    setError("");
    setMessage("");
    try {
      await apiRequest(`/admin/questions/${q._id}`, {
        method: "PATCH",
        body: { archived: true, reason: "Archived via Admin Console (record preserved)" },
      });
      setMessage(`Archived ${q.uid} without deleting.`);
      await loadQuestions(qPage);
    } catch (err) {
      setError(err.message || "Archive failed");
    }
  };

  const handleToggleBeta = async (st) => {
    setError("");
    setMessage("");
    const nextBeta = !st.isBetaTester;
    try {
      await apiRequest(`/admin/students/${st._id}/beta`, {
        method: "PATCH",
        body: {
          isBetaTester: nextBeta,
          reason: nextBeta ? "Invited to beta cohort" : "Removed from beta cohort",
        },
      });
      setMessage(`${st.email} ${nextBeta ? "invited to" : "removed from"} beta cohort.`);
      await loadStudents();
    } catch (err) {
      setError(err.message || "Could not update beta access");
    }
  };

  const handleToggleStudent = async (st) => {
    setError("");
    setMessage("");
    const nextActive = !st.isActive;
    try {
      await apiRequest(`/admin/students/${st._id}/status`, {
        method: "PATCH",
        body: {
          isActive: nextActive,
          reason: nextActive ? "Account reactivated by admin" : "Account disabled by admin",
        },
      });
      setMessage(`${st.email} marked ${nextActive ? "active" : "disabled"}.`);
      await loadStudents();
    } catch (err) {
      setError(err.message || "Could not update student status");
    }
  };

  const runBulkImport = async (dryRun) => {
    setError("");
    setMessage("");
    setImportResult(null);
    let parsed;
    try {
      parsed = JSON.parse(importJson);
      if (!Array.isArray(parsed)) throw new Error("JSON root must be an array of question objects.");
    } catch (err) {
      setError(`Invalid JSON: ${err.message}`);
      return;
    }
    try {
      const res = await apiRequest("/admin/questions/import", {
        method: "POST",
        body: { dryRun, questions: parsed },
      });
      setImportResult(res);
      setMessage(dryRun ? "Dry-run preview completed (no changes written)." : `Imported ${res.inserted} question(s).`);
    } catch (err) {
      setError(err.message || "Bulk import failed");
    }
  };

  if (!isAdmin) {
    return (
      <AppShell title="Admin Console">
        <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-8 text-center space-y-2">
          <Ban className="w-8 h-8 text-rose-600 mx-auto" />
          <h2 className="text-base font-bold text-rose-800 dark:text-rose-300">Administrator Access Required</h2>
          <p className="text-xs text-rose-700 dark:text-rose-400">
            Student accounts cannot view or modify administrative data.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Admin Console">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
          {[
            { id: "overview", label: "Overview & Health", icon: ShieldCheck },
            { id: "questions", label: "Questions & Review", icon: Database },
            { id: "import", label: "Bulk JSON Import", icon: Upload },
            { id: "students", label: "Students", icon: Users },
            { id: "feedback", label: "Feedback & Beta", icon: MessageSquarePlus },
            { id: "mocks", label: "Mock Monitoring", icon: Activity },
            { id: "logs", label: "Audit Logs", icon: FileText },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError("");
                setMessage("");
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                tab === id
                  ? "bg-blue-900 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {message && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        {tab === "overview" && (
          <div className="space-y-4">
            {loading && !overview ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading live metrics...</div>
            ) : overview ? (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { k: "Registered Students", v: overview.students.totalRegistered, sub: `${overview.students.activeLast30d} active (30d)` },
                    { k: "CS Eligible Questions", v: overview.questions.eligibleActive, sub: `${overview.questions.ineligiblePreserved} preserved / OOS` },
                    { k: "Pending / Needs Review", v: overview.questions.pendingVerification + overview.questions.needsAcademicReview, sub: `${overview.questions.rejectedInvalid} archived/invalid` },
                    { k: "Completed Mocks", v: overview.tests.completedMocks, sub: `${overview.tests.totalAttempts} total · ${overview.tests.avgAccuracy}% avg acc` },
                  ].map((card) => (
                    <div key={card.k} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <div className="text-[11px] font-semibold text-slate-500">{card.k}</div>
                      <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{card.v}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{card.sub}</div>
                    </div>
                  ))}
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">Platform Health Monitoring</h3>
                    <button type="button" onClick={loadOverview} className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                      <RefreshCw className="w-3 h-3" /> Refresh
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                    {[
                      ["Node Backend", overview.health.backend.status],
                      ["MongoDB", overview.health.mongodb.status],
                      ["ML Service", overview.health.mlService.status],
                      ["RAG Service", overview.health.ragService.status],
                      ["AI Tutor", overview.health.aiTutor.status],
                    ].map(([label, st]) => (
                      <div key={label} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">{label}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${HEALTH_BADGE[st] || HEALTH_BADGE.degraded}`}>
                          {st}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}

        {tab === "questions" && (
          <div className="space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={qSearch}
                  onChange={(e) => setQSearch(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && loadQuestions(1)}
                  placeholder="Search UID or stem text..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <select
                value={qReviewFilter}
                onChange={(e) => setQReviewFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">All Review States</option>
                {REVIEW_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <button type="button" onClick={() => loadQuestions(1)} className="px-3 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-bold">
                Search
              </button>
            </div>

            {reviewDraft && (
              <form onSubmit={handleSaveReview} className="bg-white dark:bg-slate-900 border-2 border-blue-300 dark:border-blue-800 rounded-xl p-4 space-y-2.5 text-xs">
                <div className="font-bold text-slate-900 dark:text-white">Academic Review: {reviewDraft.uid}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={reviewDraft.reviewStatus}
                    onChange={(e) => setReviewDraft({ ...reviewDraft, reviewStatus: e.target.value })}
                    className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {REVIEW_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input
                    type="text"
                    value={reviewDraft.newAnswerKey}
                    onChange={(e) => setReviewDraft({ ...reviewDraft, newAnswerKey: e.target.value })}
                    placeholder="Optional corrected answer key"
                    className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={reviewDraft.reason}
                  onChange={(e) => setReviewDraft({ ...reviewDraft, reason: e.target.value })}
                  placeholder="Required reviewer comment / correction rationale"
                  className="w-full px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
                <div className="flex gap-2">
                  <button type="submit" className="px-3 py-1.5 rounded bg-blue-900 text-white font-bold">Save Review</button>
                  <button type="button" onClick={() => setReviewDraft(null)} className="px-3 py-1.5 rounded border border-slate-300 text-slate-600">Cancel</button>
                </div>
              </form>
            )}

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                  <tr>
                    <th className="p-3">UID</th>
                    <th className="p-3">Subject / Subtopic</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Review</th>
                    <th className="p-3">Ver</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {questions.map((q) => (
                    <tr key={q._id}>
                      <td className="p-3 font-mono font-semibold text-slate-800 dark:text-slate-200">{q.uid}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{q.subject} · {q.subtopic}</td>
                      <td className="p-3">{q.qtype} {q.marks}M</td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${q.isValidated ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {q.reviewStatus || (q.isValidated ? "Verified" : "Pending Verification")}
                        </span>
                      </td>
                      <td className="p-3">v{q.version || 1}</td>
                      <td className="p-3 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setReviewDraft({ id: q._id, uid: q.uid, reviewStatus: q.reviewStatus || "Verified", reason: "", newAnswerKey: "" })}
                          className="px-2 py-1 rounded border border-blue-300 text-blue-800 dark:text-blue-300 font-semibold"
                        >
                          Review
                        </button>
                        <button
                          type="button"
                          onClick={() => handleArchive(q)}
                          className="px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 font-semibold"
                        >
                          Archive
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Page {qPage} / {qTotalPages}</span>
              <div className="flex gap-2">
                <button disabled={qPage <= 1} onClick={() => loadQuestions(qPage - 1)} className="px-3 py-1 rounded border border-slate-300 disabled:opacity-50">Prev</button>
                <button disabled={qPage >= qTotalPages} onClick={() => loadQuestions(qPage + 1)} className="px-3 py-1 rounded border border-slate-300 disabled:opacity-50">Next</button>
              </div>
            </div>
          </div>
        )}

        {tab === "import" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Bulk JSON Import (CS 2027 · Non-Overwriting)</h3>
            <p className="text-slate-500">
              Paste a JSON array matching the question schema (max 200 items). All newly imported records enter as
              <strong> Pending Verification</strong> and never overwrite existing UIDs.
            </p>
            <textarea
              rows={8}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder='[{"uid":"MAN|EX|01","subject":"Algorithms","topic":"Algorithms","subtopic":"Searching, sorting, hashing","qtype":"MCQ","marks":1,"stemHtml":"<p>Question...</p>","options":{"A":{"html":"1"},"B":{"html":"2"},"C":{"html":"3"},"D":{"html":"4"}},"answerKey":"A","explanationHtml":"<p>Explanation...</p>"}]'
              className="w-full p-3 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
            <div className="flex gap-2">
              <button type="button" onClick={() => runBulkImport(true)} className="px-4 py-2 rounded-lg border border-blue-900 text-blue-900 dark:text-blue-300 font-bold">
                Preview (Dry Run)
              </button>
              <button type="button" onClick={() => runBulkImport(false)} className="px-4 py-2 rounded-lg bg-blue-900 text-white font-bold">
                Commit Import
              </button>
            </div>
            {importResult && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="font-bold">
                  Received: {importResult.totalReceived} · Ready: {importResult.readyToInsert} · Inserted: {importResult.inserted} · Skipped Duplicates: {importResult.skippedDuplicates} · Rejected: {importResult.rejected}
                </div>
                {(importResult.errors || []).map((er, i) => (
                  <div key={i} className="text-rose-600 dark:text-rose-400">
                    Row {er.index + 1} ({er.uid || "no-uid"}): {er.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "students" && (
          <div className="space-y-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex gap-2">
              <input
                type="text"
                value={sSearch}
                onChange={(e) => setSSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadStudents()}
                placeholder="Search name or email..."
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <button type="button" onClick={loadStudents} className="px-3 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-bold">Search</button>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                  <tr>
                    <th className="p-3">Student</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Tests</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {students.map((st) => (
                    <tr key={st._id}>
                      <td className="p-3"><div className="font-semibold">{st.name}</div><div className="text-[11px] text-slate-500">{st.email}</div></td>
                      <td className="p-3 uppercase text-[10px] font-bold">{st.role}</td>
                      <td className="p-3">{st.completedAttempts}/{st.totalAttempts}{st.avgAccuracy != null ? ` (${st.avgAccuracy}%)` : ""}</td>
                      <td className="p-3">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${st.isActive ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                          {st.isActive ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                          {st.isActive ? "Active" : "Disabled"}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleBeta(st)}
                            className={`px-2 py-1 rounded border text-[11px] font-semibold ${
                              st.isBetaTester
                                ? "bg-indigo-100 border-indigo-300 text-indigo-800 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-300"
                                : "border-slate-300 dark:border-slate-700"
                            }`}
                          >
                            {st.isBetaTester ? "Beta ✓" : "Invite Beta"}
                          </button>
                          {st._id !== user._id && (
                            <button type="button" onClick={() => handleToggleStudent(st)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold">
                              {st.isActive ? "Disable" : "Reactivate"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "mocks" && mocks && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ["Active", mocks.summary.activeAttempts],
                ["Completed", mocks.summary.completedAttempts],
                ["Auto-Submitted", mocks.summary.autoSubmittedAttempts],
                ["Avg Time (s)", mocks.summary.avgCompletionSeconds],
              ].map(([k, v]) => (
                <div key={k} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
                  <div className="text-slate-500 text-[11px]">{k}</div>
                  <div className="text-xl font-bold mt-0.5">{v}</div>
                </div>
              ))}
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                  <tr>
                    <th className="p-3">Title</th>
                    <th className="p-3">Mode</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {mocks.attempts.map((a) => (
                    <tr key={a._id}>
                      <td className="p-3 font-medium">{a.title}</td>
                      <td className="p-3">{a.mode}</td>
                      <td className="p-3">{a.status}</td>
                      <td className="p-3">{a.summary?.marksObtained ?? 0}/{a.summary?.maxMarks ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "logs" && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto text-xs">
            {logs.length === 0 ? (
              <div className="p-8 text-center text-slate-500">No administrative audit entries logged yet.</div>
            ) : (
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500">
                  <tr>
                    <th className="p-3">Time</th>
                    <th className="p-3">Admin</th>
                    <th className="p-3">Action</th>
                    <th className="p-3">Target</th>
                    <th className="p-3">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {logs.map((l) => (
                    <tr key={l._id}>
                      <td className="p-3 whitespace-nowrap text-slate-500">{new Date(l.createdAt).toLocaleString()}</td>
                      <td className="p-3">{l.adminEmail}</td>
                      <td className="p-3 font-mono font-bold text-[10px]">{l.action}</td>
                      <td className="p-3 font-mono">{l.targetId}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{l.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {tab === "feedback" && <AdminFeedbackTab />}
      </div>
    </AppShell>
  );
}
