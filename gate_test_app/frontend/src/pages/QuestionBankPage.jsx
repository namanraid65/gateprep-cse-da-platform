import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Database, Plus, CheckCircle, Search, ShieldAlert, Eye, Bookmark, Flag } from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent, { resolveAssetUrl } from "../components/RichContent";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function QuestionBankPage() {
  const { user, refreshUser } = useAuth();
  const isAdmin = user?.role === "admin";
  const stream = "CS";
  const [bookmarkedIds, setBookmarkedIds] = useState(
    () => new Set((user?.bookmarks || []).map((b) => String(b)))
  );
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [subtopicFilter, setSubtopicFilter] = useState("");
  const [syllabus, setSyllabus] = useState([]);
  const [qtypeFilter, setQtypeFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [validatedFilter, setValidatedFilter] = useState("");
  const [includeLegacy, setIncludeLegacy] = useState(false);
  const [showAnswers, setShowAnswers] = useState({});
  const [showAdd, setShowAdd] = useState(false);

  const [form, setForm] = useState({
    streams: ["CS"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Eigenvalues and Eigenvectors",
    difficulty: "Medium",
    qtype: "MCQ",
    marks: 1,
    stemHtml: "",
    optA: "",
    optB: "",
    optC: "",
    optD: "",
    answerKey: "A",
    explanationHtml: "",
  });
  const [msg, setMsg] = useState("");

  const loadQuestions = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), limit: "15", stream });
    if (search.trim()) params.set("search", search.trim());
    if (subjectFilter) params.set("subject", subjectFilter);
    if (subtopicFilter) params.set("subtopic", subtopicFilter);
    if (qtypeFilter) params.set("qtype", qtypeFilter);
    if (difficultyFilter) params.set("difficulty", difficultyFilter);
    if (sourceFilter) params.set("sourceType", sourceFilter);
    if (validatedFilter) params.set("validated", validatedFilter);
    if (includeLegacy) params.set("includeOutOfSyllabus", "true");
    const res = await apiRequest(`/questions?${params.toString()}`);
    setItems(res.items || []);
    setTotal(res.total || 0);
  }, [page, stream, search, subjectFilter, subtopicFilter, qtypeFilter, difficultyFilter, sourceFilter, validatedFilter, includeLegacy]);

  useEffect(() => {
    apiRequest(`/questions/meta/syllabus?stream=${stream}`)
      .then((res) => setSyllabus(res.syllabus || []))
      .catch(() => {});
  }, [stream]);

  useEffect(() => {
    setBookmarkedIds(new Set((user?.bookmarks || []).map((b) => String(b))));
  }, [user?.bookmarks]);

  useEffect(() => {
    loadQuestions().catch(console.error);
  }, [loadQuestions]);

  const handleToggleBookmark = async (id) => {
    try {
      const res = await apiRequest(`/questions/${id}/bookmark`, { method: "POST" });
      if (res.bookmarked) {
        await apiRequest("/mistakes/bookmark", {
          method: "POST",
          body: { questionId: id, stream },
        }).catch(() => {});
      }
      setBookmarkedIds((prev) => {
        const next = new Set(prev);
        if (res.bookmarked) next.add(id);
        else next.delete(id);
        return next;
      });
      refreshUser().catch(() => {});
    } catch (err) {
      setMsg(err.message || "Failed to update bookmark");
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setMsg("");
    try {
      await apiRequest("/questions", {
        method: "POST",
        body: {
          streams: form.streams,
          sourceType: form.sourceType,
          subject: form.subject,
          topic: form.topic,
          subtopic: form.subtopic,
          difficulty: form.difficulty,
          qtype: form.qtype,
          marks: Number(form.marks),
          stemHtml: form.stemHtml,
          options: {
            A: { html: form.optA },
            B: { html: form.optB },
            C: { html: form.optC },
            D: { html: form.optD },
          },
          answerKey: form.answerKey,
          explanationHtml: form.explanationHtml,
        },
      });
      setMsg(
        form.sourceType === "AI_GENERATED"
          ? "AI-generated practice question added in PENDING state — independent validation required before entering live tests."
          : "Manually verified question added to the active bank!"
      );
      setShowAdd(false);
      loadQuestions();
    } catch (err) {
      setMsg(err.message);
    }
  };

  const handleValidate = async (id) => {
    await apiRequest(`/questions/${id}/validate`, { method: "POST", body: { notes: "Verified via Question Bank Manager" } });
    loadQuestions();
  };

  return (
    <AppShell title="Centralized Question Bank (PYQs + Verified Practice)">
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search statement, topic, subtopic, or UID..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              value={subjectFilter}
              onChange={(e) => { setSubjectFilter(e.target.value); setSubtopicFilter(""); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="">All Active Syllabus Subjects</option>
              {syllabus.map((s) => (
                <option key={s.subject} value={s.subject}>{s.subject} ({s.count})</option>
              ))}
            </select>
            <select
              value={subtopicFilter}
              onChange={(e) => { setSubtopicFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold max-w-[260px]"
            >
              <option value="">All Subtopics</option>
              {syllabus
                .filter((s) => !subjectFilter || s.subject === subjectFilter)
                .flatMap((s) =>
                  s.topics.flatMap((t) =>
                    t.subtopics.map((sb) => ({ ...sb, subject: s.subject }))
                  )
                )
                .map((sb) => (
                  <option key={`${sb.subject}-${sb.subtopic}`} value={sb.subtopic}>
                    {subjectFilter ? `${sb.subtopic} (${sb.count})` : `${sb.subject}: ${sb.subtopic} (${sb.count})`}
                  </option>
                ))}
            </select>
            <select
              value={qtypeFilter}
              onChange={(e) => { setQtypeFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="">All Types</option>
              <option value="MCQ">MCQ</option>
              <option value="MSQ">MSQ</option>
              <option value="NAT">NAT</option>
            </select>
            <select
              value={difficultyFilter}
              onChange={(e) => { setDifficultyFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="">All Difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
            <select
              value={sourceFilter}
              onChange={(e) => { setSourceFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="">All Sources</option>
              <option value="PYQ">Official GATE PYQ</option>
              <option value="MANUAL_VERIFIED">Manual Verified Practice</option>
              <option value="AI_GENERATED">AI-Generated Practice</option>
            </select>
            {isAdmin && (
              <select
                value={validatedFilter}
                onChange={(e) => { setValidatedFilter(e.target.value); setPage(1); }}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="true">Validated (Live)</option>
                <option value="false">Pending Validation</option>
                <option value="all">All Validation States</option>
              </select>
            )}
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 cursor-pointer">
              <input
                type="checkbox"
                checked={includeLegacy}
                onChange={(e) => { setIncludeLegacy(e.target.checked); setPage(1); }}
                className="accent-blue-700"
              />
              Include Legacy
            </label>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Add Question
            </button>
          )}
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 text-xs text-blue-800 dark:text-blue-200">
            {msg}
          </div>
        )}

        {showAdd && (
          <form onSubmit={handleCreate} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-700" /> Add Practice Question (LaTeX $...$ Supported)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <select
                value={form.sourceType}
                onChange={(e) => setForm({ ...form, sourceType: e.target.value })}
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="MANUAL_VERIFIED">Manually Added &amp; Verified</option>
                <option value="AI_GENERATED">AI-Generated (Needs Validation)</option>
              </select>
              <input
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="Subject"
                required
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                value={form.topic}
                onChange={(e) => setForm({ ...form, topic: e.target.value })}
                placeholder="Topic"
                required
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                value={form.subtopic}
                onChange={(e) => setForm({ ...form, subtopic: e.target.value })}
                placeholder="Subtopic"
                required
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <select value={form.qtype} onChange={(e) => setForm({ ...form, qtype: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <option value="MCQ">MCQ</option>
                <option value="MSQ">MSQ</option>
                <option value="NAT">NAT</option>
              </select>
              <select value={form.marks} onChange={(e) => setForm({ ...form, marks: Number(e.target.value) })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <option value={1}>1 Mark</option>
                <option value={2}>2 Marks</option>
              </select>
              <select value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })} className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <input
                value={form.answerKey}
                onChange={(e) => setForm({ ...form, answerKey: e.target.value })}
                placeholder="Answer Key (A / A; C / 42)"
                required
                className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <textarea
              rows={3}
              required
              value={form.stemHtml}
              onChange={(e) => setForm({ ...form, stemHtml: e.target.value })}
              placeholder="Question statement (supports $...$ inline or $$...$$ display LaTeX)"
              className="w-full p-3 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />

            {form.qtype !== "NAT" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                {["A", "B", "C", "D"].map((k) => (
                  <input
                    key={k}
                    required
                    value={form[`opt${k}`]}
                    onChange={(e) => setForm({ ...form, [`opt${k}`]: e.target.value })}
                    placeholder={`Option ${k}`}
                    className="px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                ))}
              </div>
            )}

            <textarea
              rows={2}
              required
              value={form.explanationHtml}
              onChange={(e) => setForm({ ...form, explanationHtml: e.target.value })}
              placeholder="Detailed step-by-step explanation"
              className="w-full p-3 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            />

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded border text-xs">Cancel</button>
              <button type="submit" className="px-5 py-2 rounded bg-blue-900 text-white text-xs font-bold">Save Question</button>
            </div>
          </form>
        )}

        <div className="text-xs text-slate-500 font-medium">Showing {items.length} of {total} questions (Page {page})</div>

        <div className="space-y-3">
          {items.map((q) => (
            <div key={q._id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] text-slate-500">{q.uid}</span>
                  <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                    q.sourceType === "PYQ"
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                      : q.sourceType === "AI_GENERATED"
                      ? "bg-purple-100 text-purple-800"
                      : "bg-teal-100 text-teal-800"
                  }`}>
                    {q.sourceType === "PYQ" ? `GATE ${q.year} PYQ` : q.sourceType}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">{q.qtype} · {q.marks}M · {q.difficulty}</span>
                  <span className="text-slate-500">
                    {q.subject}
                    {q.topic && q.topic !== q.subject ? ` / ${q.topic}` : ""}
                    {q.subtopic ? ` / ${q.subtopic}` : ""}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {!q.isValidated ? (
                    isAdmin ? (
                      <button
                        type="button"
                        onClick={() => handleValidate(q._id)}
                        className="px-2.5 py-1 rounded bg-amber-100 text-amber-900 font-bold text-[11px] flex items-center gap-1 hover:bg-amber-200"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" /> Validate &amp; Approve
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700">
                        <ShieldAlert className="w-3.5 h-3.5" /> Pending Verification
                      </span>
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle className="w-3.5 h-3.5" /> Validated
                    </span>
                  )}
                  <Link
                    to={`/feedback?uid=${encodeURIComponent(q.uid)}`}
                    className="px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    title="Report an issue with this question"
                  >
                    <Flag className="w-3 h-3" aria-hidden="true" /> Report
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleToggleBookmark(q._id)}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold flex items-center gap-1 border ${
                      bookmarkedIds.has(String(q._id))
                        ? "bg-amber-100 border-amber-300 text-amber-900"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    <Bookmark className="w-3 h-3" /> {bookmarkedIds.has(String(q._id)) ? "Saved" : "Bookmark"}
                  </button>
                  {q.answerHidden ? (
                    <span
                      className="px-2.5 py-1 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-semibold"
                      title={q.answerHiddenReason}
                    >
                      Key Hidden (Active Test)
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAnswers((p) => ({ ...p, [q._id]: !p[q._id] }))}
                      className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" /> {showAnswers[q._id] ? "Hide Key" : "Show Key"}
                    </button>
                  )}
                </div>
              </div>

              <RichContent html={q.stemHtml} className="text-sm" />
              {q.codeHtml && <RichContent html={q.codeHtml} isCode />}
              {q.tablesHtml?.map((tb, ti) => (
                <RichContent key={ti} html={tb} className="overflow-x-auto" />
              ))}
              {q.stemImg && <img src={resolveAssetUrl(q.stemImg)} alt="Question diagram" loading="lazy" decoding="async" className="max-h-56 max-w-full bg-white p-1.5 rounded border" />}

              {q.qtype !== "NAT" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {["A", "B", "C", "D"].map((k) => {
                    const opt = q.options?.[k];
                    if (!opt?.html && !opt?.img) return null;
                    const isRight =
                      showAnswers[q._id] &&
                      String(q.answerKey || "")
                        .split(/[;,]+|\s+OR\s+/i)
                        .map((x) => x.trim().toUpperCase())
                        .includes(k);
                    return (
                      <div
                        key={k}
                        className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                          isRight
                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400"
                            : "border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30"
                        }`}
                      >
                        <span className="font-bold">({k})</span>
                        <div className="flex-1">
                          {opt?.html && <RichContent html={opt.html} />}
                          {opt?.img && <img src={resolveAssetUrl(opt.img)} alt={`Option ${k}`} loading="lazy" decoding="async" className="max-h-24 max-w-full bg-white p-1 rounded mt-1" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {showAnswers[q._id] && !q.answerHidden && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-[13.5px] space-y-2">
                  <div className="font-bold text-emerald-700 dark:text-emerald-400 text-xs uppercase tracking-wide">
                    Official Answer: {q.answerKey}
                  </div>
                  <RichContent html={q.explanationHtml} />
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 rounded-lg border text-xs font-semibold disabled:opacity-40"
          >
            Previous Page
          </button>
          <span className="text-xs text-slate-500 font-medium">
            Page {page} of {Math.max(1, Math.ceil(total / 15))}
          </span>
          <button
            disabled={page * 15 >= total}
            onClick={() => setPage((p) => p + 1)}
            className="px-4 py-2 rounded-lg border text-xs font-semibold disabled:opacity-40"
          >
            Next Page
          </button>
        </div>
      </div>
    </AppShell>
  );
}
