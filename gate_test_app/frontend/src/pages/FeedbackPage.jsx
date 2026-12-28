import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { MessageSquarePlus, Flag, CheckCircle2, AlertCircle, Send, Clock } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

const STATUS_BADGE = {
  New: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  "Under Review": "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
  Planned: "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300",
  "In Progress": "bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300",
  Resolved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
  Rejected: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

export default function FeedbackPage() {
  const [searchParams] = useSearchParams();
  const initialUid = searchParams.get("uid") || "";
  const [tab, setTab] = useState(initialUid ? "report" : "feedback");

  const [meta, setMeta] = useState({
    categories: [],
    reportReasons: [],
    isBetaTester: false,
  });

  // Feedback form state
  const [category, setCategory] = useState("Website Usability");
  const [description, setDescription] = useState("");
  const [pageRef, setPageRef] = useState("");
  const [reproductionSteps, setReproductionSteps] = useState("");
  const [rating, setRating] = useState("");

  // Question report state
  const [questionUid, setQuestionUid] = useState(initialUid);
  const [reason, setReason] = useState("Incorrect Answer Key");
  const [reportDesc, setReportDesc] = useState("");

  // My submissions state
  const [myFeedback, setMyFeedback] = useState([]);
  const [myReports, setMyReports] = useState([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadMine = async () => {
    try {
      const [fb, rp] = await Promise.all([
        apiRequest("/feedback/mine"),
        apiRequest("/feedback/question-report/mine"),
      ]);
      setMyFeedback(fb.items || []);
      setMyReports(rp.items || []);
    } catch {
      // Keep current list on transient failure
    }
  };

  useEffect(() => {
    apiRequest("/feedback/meta")
      .then((res) => {
        setMeta(res);
        if (res.categories?.length) setCategory(res.categories[0]);
        if (res.reportReasons?.length) setReason(res.reportReasons[0]);
      })
      .catch(() => {});
    loadMine();
  }, []);

  const handleFeedbackSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      await apiRequest("/feedback", {
        method: "POST",
        body: {
          category,
          description,
          pageRef: pageRef.trim(),
          reproductionSteps: reproductionSteps.trim(),
          rating: rating ? Number(rating) : null,
        },
      });
      setDescription("");
      setPageRef("");
      setReproductionSteps("");
      setRating("");
      setSuccess("Feedback submitted. Thank you for helping improve GATEPrep CSE 2027!");
      await loadMine();
    } catch (err) {
      setError(err.message || "Could not submit feedback. Your draft has been preserved.");
    } finally {
      setBusy(false);
    }
  };

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      await apiRequest("/feedback/question-report", {
        method: "POST",
        body: {
          questionUid: questionUid.trim(),
          reason,
          description: reportDesc,
        },
      });
      setReportDesc("");
      setSuccess(`Question report submitted for ${questionUid.trim()}. The original question stays intact until reviewed.`);
      await loadMine();
    } catch (err) {
      setError(err.message || "Could not submit question report.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell title="Beta Feedback & Question Reporting">
      <div className="space-y-5 max-w-4xl">
        <div className="rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold uppercase tracking-wider">
                Beta
              </span>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                GATEPrep CSE 2027 Student Feedback Channel
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              Report bugs, confusing flows, or incorrect questions without interrupting any active exam. No personal credentials or exam tokens are attached automatically.
            </p>
          </div>
          {meta.isBetaTester && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
              Invited Beta Tester
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-2" role="tablist">
          {[
            { id: "feedback", label: "Submit Feedback", icon: MessageSquarePlus },
            { id: "report", label: "Report a Question", icon: Flag },
            { id: "mine", label: `My Submissions (${myFeedback.length + myReports.length})`, icon: Clock },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setError("");
                setSuccess("");
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
                tab === id
                  ? "bg-blue-900 text-white"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50"
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div role="status" className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{success}</span>
          </div>
        )}

        {tab === "feedback" && (
          <form onSubmit={handleFeedbackSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="fb-category" className="block text-xs font-semibold mb-1">Category</label>
                <select
                  id="fb-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {meta.categories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="fb-rating" className="block text-xs font-semibold mb-1">Overall Satisfaction (optional)</label>
                <select
                  id="fb-rating"
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="">No rating</option>
                  <option value="5">5 — Very helpful</option>
                  <option value="4">4 — Good</option>
                  <option value="3">3 — Okay</option>
                  <option value="2">2 — Needs work</option>
                  <option value="1">1 — Blocking / poor</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="fb-description" className="block text-xs font-semibold mb-1">Description *</label>
              <textarea
                id="fb-description"
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what happened, what felt confusing, or what would help your GATE CSE preparation..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="fb-page" className="block text-xs font-semibold mb-1">Affected Page (optional)</label>
                <input
                  id="fb-page"
                  type="text"
                  maxLength={160}
                  value={pageRef}
                  onChange={(e) => setPageRef(e.target.value)}
                  placeholder="e.g. /mock-tests or /analytics"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
              <div>
                <label htmlFor="fb-steps" className="block text-xs font-semibold mb-1">Steps to Reproduce (optional)</label>
                <input
                  id="fb-steps"
                  type="text"
                  maxLength={1000}
                  value={reproductionSteps}
                  onChange={(e) => setReproductionSteps(e.target.value)}
                  placeholder="e.g. Opened mobile menu -> tapped Practice"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              {busy ? "Submitting..." : "Submit Feedback"}
            </button>
          </form>
        )}

        {tab === "report" && (
          <form onSubmit={handleReportSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="qr-uid" className="block text-xs font-semibold mb-1">Exact Question UID *</label>
                <input
                  id="qr-uid"
                  type="text"
                  required
                  value={questionUid}
                  onChange={(e) => setQuestionUid(e.target.value)}
                  placeholder="e.g. 2023_CS|12"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-sm"
                />
              </div>
              <div>
                <label htmlFor="qr-reason" className="block text-xs font-semibold mb-1">Issue Reason</label>
                <select
                  id="qr-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  {meta.reportReasons.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="qr-desc" className="block text-xs font-semibold mb-1">Evidence / Explanation *</label>
              <textarea
                id="qr-desc"
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                value={reportDesc}
                onChange={(e) => setReportDesc(e.target.value)}
                placeholder="Explain what seems incorrect, missing, ambiguous, or misclassified..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-rose-700 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60"
            >
              <Flag className="w-3.5 h-3.5" aria-hidden="true" />
              {busy ? "Submitting..." : "Submit Question Report"}
            </button>
          </form>
        )}

        {tab === "mine" && (
          <div className="space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold">My Platform Feedback ({myFeedback.length})</h3>
              {myFeedback.length === 0 ? (
                <p className="text-xs text-slate-500">No feedback submitted yet.</p>
              ) : (
                myFeedback.map((fb) => (
                  <div key={fb._id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold">{fb.category}</span>
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${STATUS_BADGE[fb.status] || STATUS_BADGE.New}`}>
                        {fb.status}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{fb.description}</p>
                    {fb.adminResponse && (
                      <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300">
                        <strong>Team response:</strong> {fb.adminResponse}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <h3 className="text-sm font-bold">My Question Reports ({myReports.length})</h3>
              {myReports.length === 0 ? (
                <p className="text-xs text-slate-500">No question reports submitted yet.</p>
              ) : (
                myReports.map((rp) => (
                  <div key={rp._id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-blue-800 dark:text-blue-300">
                        {rp.questionUid} · {rp.reason}
                      </span>
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${STATUS_BADGE[rp.status] || STATUS_BADGE.New}`}>
                        {rp.status}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">{rp.description}</p>
                    {rp.adminResponse && (
                      <div className="p-2 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300">
                        <strong>Reviewer note:</strong> {rp.adminResponse}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
