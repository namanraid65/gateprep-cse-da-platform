import React, { useEffect, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import {
  Bot,
  Send,
  Sparkles,
  BookOpen,
  Clock,
  Eye,
  Lightbulb,
  AlertTriangle,
  Flag,
  Target,
  CheckCircle2,
} from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent from "../components/RichContent";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

const SUBJECTS_CS = [
  "",
  "Engineering Mathematics",
  "Digital Logic",
  "Computer Organization and Architecture",
  "Programming and Data Structures",
  "Algorithms",
  "Theory of Computation",
  "Compiler Design",
  "Operating System",
  "Databases",
  "Computer Networks",
  "General Aptitude",
];

const MODES = [
  { id: "explain", label: "Full Faculty Explanation" },
  { id: "hint_first", label: "Hint First (Before Solution)" },
  { id: "pyq_walkthrough", label: "PYQ Deep-Dive" },
  { id: "practice_question", label: "Generate Topic Practice Q" },
  { id: "diagnose_mistake", label: "Diagnose Misconception" },
];

const STARTER_DOUBTS_CS = [
  { subject: "Databases", q: "Compare BCNF and 3NF for lossless join and dependency preservation." },
  { subject: "Algorithms", q: "When does Bellman-Ford detect a negative weight cycle vs Dijkstra?" },
  { subject: "Operating System", q: "How do you compute TLB Effective Access Time with multi-level paging?" },
  { subject: "Compiler Design", q: "Why can LALR(1) introduce reduce-reduce conflicts compared to CLR(1)?" },
];

const PROMPT_TEMPLATES = [
  {
    label: "Step-by-Step + Common Mistakes",
    mode: "explain",
    text: "Explain this GATE question step-by-step and tell me the common mistakes students make:\n[Paste question]",
  },
  {
    label: "Why My Option Was Wrong",
    mode: "diagnose_mistake",
    text: "I got this question wrong. My answer was [option]. Explain why I was wrong and how to approach it correctly.\n[Paste question]",
  },
  {
    label: "Short 10-Year Pattern Revision",
    mode: "explain",
    text: "Give me a short revision of [Topic] focused only on what is asked in GATE (last 10 years pattern).",
  },
  {
    label: "5-Q Practice Set (MCQ/MSQ/NAT)",
    mode: "practice_question",
    text: "Generate 5 high-quality GATE CSE style questions on [Topic] (mix of 1-mark and 2-mark, MCQ/MSQ/NAT, Medium to Hard, with options and Concept -> Steps -> Option analysis -> Final answer).",
  },
  {
    label: "3 Similar Variants of a PYQ",
    mode: "practice_question",
    text: "Create 3 similar questions to this GATE PYQ, slightly varying the numbers/data but keeping the same concept.\nAlso provide explanations.\n[Paste original question]",
  },
  {
    label: "Rewrite Explanation (Student-Friendly)",
    mode: "explain",
    text: "Rewrite the explanation of this GATE question to make it more student-friendly and exam-oriented.\n\nStructure:\n- Concept & Key Idea\n- Step-by-step solution\n- Why each wrong option is incorrect\n- Common trap students fall into\n- Final answer\n\nQuestion:\n[Paste question + current explanation]",
  },
  {
    label: "7-Day Weak-Topic Sprint Plan",
    mode: "explain",
    templateKind: "sprint",
    text: "Based on these weak topics of a student: [list topics] and accuracy levels, create a 7-day focused study plan with daily micro-drills (number of questions + difficulty mix).",
  },
  {
    label: "15-Q Adaptive Drill (5E/6M/4H)",
    mode: "practice_question",
    templateKind: "adaptive15",
    text: "Generate a 15-question adaptive drill targeting these weak areas: [topics].\nDifficulty distribution: 5 Easy, 6 Medium, 4 Hard. Prefer recent year style questions.",
  },
];

function formatMarkdownLiteToHtml(text) {
  if (!text) return "";
  // Protect LaTeX $$...$$ and $...$ spans BEFORE escaping/markdown parsing so `*` or `_` inside math never get mangled
  const mathTokens = [];
  let protectedStr = String(text).replace(/\$\$[\s\S]+?\$\$|\$(?:\\.|[^$\\<\n])+?\$/g, (m) => {
    const tok = `@@GATEMATH${mathTokens.length}@@`;
    mathTokens.push(m);
    return tok;
  });

  const safe = protectedStr.replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escaped = safe
    .replace(/^####\s+(.*)$/gm, '<h4 class="font-bold text-sm text-blue-900 dark:text-blue-300 mt-3 mb-1">$1</h4>')
    .replace(/^###\s+(.*)$/gm, '<h3 class="font-bold text-base text-slate-900 dark:text-white mt-2 mb-2">$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n\s](?:[^*\n]*?[^*\n\s])?)\*(?=[\s.,;:!?)]|$)/g, "$1<em>$2</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^- (.*)$/gm, "<li>$1</li>");

  const withLists = escaped.replace(/(<li>[\s\S]*?<\/li>\n?)+/g, (m) => `<ul class="list-disc pl-5 my-1.5 space-y-1">${m}</ul>`);
  const html = withLists
    .replace(/(<\/h[34]>)\n/g, "$1\n\n")
    .replace(/(\n)?(<ul\b)/g, "\n\n$2")
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return "";
      if (/^<(?:h[34]|ul)\b/i.test(trimmed)) return trimmed;
      return `<p>${trimmed.replace(/\n/g, "<br/>")}</p>`;
    })
    .join("");

  return html.replace(/@@GATEMATH(\d+)@@/g, (_, idx) => mathTokens[Number(idx)] ?? "");
}

export default function AiTutorPage() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const stream = "CS";
  const subjectsList = SUBJECTS_CS;
  const starterDoubts = STARTER_DOUBTS_CS;

  const [question, setQuestion] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [mode, setMode] = useState("explain");
  const [pinnedUid, setPinnedUid] = useState("");
  const [userWrongAns, setUserWrongAns] = useState("");
  const [studentCtx, setStudentCtx] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [expandedCtx, setExpandedCtx] = useState({});
  const [showPracticeSolution, setShowPracticeSolution] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Wrong Formula");
  const [reportNotes, setReportNotes] = useState("");
  const [reportMsg, setReportMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/ai/tutor/history")
      .then((res) => setHistory(res.history || []))
      .catch(() => {});
    apiRequest(`/ai/tutor/context?stream=${stream}`)
      .then((res) => setStudentCtx(res.context || null))
      .catch(() => {});
  }, [stream]);

  const askTutor = async (customQ = null, customSubj = null, customMode = null, extra = {}) => {
    const qText = (customQ ?? question).trim();
    const sText = customSubj !== null ? customSubj : subject;
    const mText = customMode || mode;
    if (qText.length < 3) {
      setError("Please enter a GATE question or concept doubt (at least 3 characters).");
      return;
    }
    setError("");
    setReportMsg("");
    setReportOpen(false);
    setShowPracticeSolution(false);
    setLoading(true);
    try {
      const res = await apiRequest("/ai/tutor/ask", {
        method: "POST",
        body: {
          question: qText,
          subject: sText || null,
          topic: topic.trim() || null,
          mode: mText,
          stream,
          questionUid: extra.questionUid ?? (pinnedUid || null),
          userWrongAnswer: extra.userWrongAnswer ?? (userWrongAns || null),
          topK: 5,
        },
      });
      setResult({ ...res, askedQuestion: qText });
      const histRes = await apiRequest("/ai/tutor/history");
      setHistory(histRes.history || []);
    } catch (err) {
      setError(err.message || "AI Tutor failed to generate an answer");
    } finally {
      setLoading(false);
    }
  };

  // Support deep-linking directly from ResultReviewPage ("Ask AI Tutor Why")
  useEffect(() => {
    const uid = searchParams.get("uid");
    const wrong = searchParams.get("wrong") || "";
    const subj = searchParams.get("subject") || "";
    const top = searchParams.get("topic") || "";
    if (uid) {
      setPinnedUid(uid);
      setUserWrongAns(wrong);
      if (subj) setSubject(subj);
      if (top) setTopic(top);
      const qPrompt = wrong && wrong !== "Unattempted"
        ? `Why is "${wrong}" incorrect for ${uid} (${top || subj}), and what is the step-by-step solution?`
        : `Explain ${uid} (${top || subj}) step-by-step with formula and why distractors are wrong.`;
      setQuestion(qPrompt);
      setMode("diagnose_mistake");
      askTutor(qPrompt, subj, "diagnose_mistake", { questionUid: uid, userWrongAnswer: wrong });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const submitReport = async (e) => {
    e.preventDefault();
    if (!result?.interactionId) return;
    try {
      await apiRequest(`/ai/tutor/${result.interactionId}/report`, {
        method: "POST",
        body: { reason: reportReason, notes: reportNotes },
      });
      setReportMsg("Thank you! Report logged for faculty review.");
      setReportOpen(false);
      setReportNotes("");
    } catch (err) {
      setError(err.message || "Failed to report answer");
    }
  };

  return (
    <AppShell title={`AI GATE ${stream} Faculty Tutor (RAG + Personalization)`}>
      <div className="space-y-6">
        {/* Student Personalization Strip */}
        {studentCtx && (
          <div className="bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-bold text-indigo-900 dark:text-indigo-300 flex items-center gap-1.5">
                <Target className="w-4 h-4" /> Personalized to Your GATE {stream} Profile (Accuracy: {studentCtx.overall_accuracy}%)
              </div>
              <div className="text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                <span>
                  <strong>Weak Topics:</strong>{" "}
                  {(studentCtx.weak_topics || []).slice(0, 3).map((w) => `${w.topic} (${w.accuracy}%)`).join(", ") || "Attempt a test to calibrate"}
                </span>
                {studentCtx.completed_topics?.length > 0 && (
                  <span>
                    <strong>Strong/Completed:</strong> {studentCtx.completed_topics.slice(0, 3).join(", ")}
                  </span>
                )}
              </div>
            </div>
            {studentCtx.recent_mistakes?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">Recent Mistake:</span>
                {studentCtx.recent_mistakes.slice(0, 2).map((m) => (
                  <button
                    key={m.uid}
                    type="button"
                    onClick={() => {
                      const qP = `Why was "${m.userAnswer}" wrong on ${m.uid} (${m.subtopic}), and how do I solve it step-by-step?`;
                      setPinnedUid(m.uid);
                      setUserWrongAns(m.userAnswer);
                      setSubject(m.subject);
                      setTopic(m.subtopic);
                      setMode("diagnose_mistake");
                      setQuestion(qP);
                      askTutor(qP, m.subject, "diagnose_mistake", { questionUid: m.uid, userWrongAnswer: m.userAnswer });
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 font-semibold hover:bg-rose-200 transition"
                  >
                    Review {m.uid}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Header & Input */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-900 text-white flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">Ask Any GATE {stream} Doubt</h2>
                <p className="text-xs text-slate-500">
                  Structured 5-step GATEPrep Coach: Concept &amp; Key Idea → Step-by-step Solution → Why Other Options Fail → Trap/Shortcut → Final Answer.
                </p>
              </div>
            </div>
            {result && (
              <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 text-[11px] font-semibold">
                {result.provider} · {result.embedding_backend}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="">All GATE {stream} Subjects</option>
              {subjectsList.filter(Boolean).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Optional subtopic (e.g. Paging, BCNF, A* Search)"
              className="md:col-span-2 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="px-3 py-2.5 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/40 font-semibold"
            >
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              rows={2}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (pinnedUid) {
                  setPinnedUid("");
                  setUserWrongAns("");
                }
              }}
              placeholder="e.g. Why are Context-Free Languages not closed under intersection, and how do you compute TLB EMAT with 2-level paging?"
              className="flex-1 p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm outline-none focus:ring-2 focus:ring-indigo-600"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => askTutor()}
              className="px-5 py-3 rounded-xl bg-indigo-700 hover:bg-indigo-600 text-white text-sm font-bold flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              {loading ? "Analyzing..." : "Ask Faculty Tutor"}
            </button>
          </div>

          {/* Quick Coaching Prompt Templates */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Templates:</span>
            {PROMPT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.label}
                type="button"
                onClick={() => {
                  setPinnedUid("");
                  setUserWrongAns("");
                  setMode(tpl.mode);
                  if (tpl.templateKind === "sprint" && studentCtx?.weak_topics?.length) {
                    const summary = studentCtx.weak_topics
                      .slice(0, 4)
                      .map((w) => `${w.topic} (${w.accuracy}%)`)
                      .join(", ");
                    setQuestion(
                      `Based on these weak topics of a student: ${summary}, create a 7-day focused study plan with daily micro-drills (number of questions + difficulty mix).`
                    );
                  } else if (tpl.templateKind === "adaptive15" && studentCtx?.weak_topics?.length) {
                    const topicList = studentCtx.weak_topics
                      .slice(0, 4)
                      .map((w) => w.topic)
                      .join(", ");
                    setQuestion(
                      `Generate a 15-question adaptive drill targeting these weak areas: ${topicList}.\nDifficulty distribution: 5 Easy, 6 Medium, 4 Hard. Prefer recent year style questions.`
                    );
                  } else {
                    setQuestion(tpl.text);
                  }
                }}
                className="px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 transition"
              >
                + {tpl.label}
              </button>
            ))}
          </div>

          {/* Starter Prompts */}
          <div className="flex flex-wrap gap-2 pt-1">
            {starterDoubts.map((d, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setPinnedUid("");
                  setUserWrongAns("");
                  setQuestion(d.q);
                  setSubject(d.subject);
                  askTutor(d.q, d.subject, mode);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-[11px] font-medium text-slate-700 dark:text-slate-300 transition flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3 text-indigo-600" />
                {d.q}
              </button>
            ))}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
        </div>

        {/* Answer + Hints + Practice Gen + Retrieved RAG Sources */}
        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 uppercase tracking-wide">
                  Faculty Response — "{result.askedQuestion}"
                </div>
                {result.interactionId && (
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500 hover:text-rose-600 flex items-center gap-1"
                  >
                    <Flag className="w-3 h-3" /> Report Issue
                  </button>
                )}
              </div>

              {reportMsg && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> {reportMsg}
                </div>
              )}

              {reportOpen && (
                <form onSubmit={submitReport} className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2.5 text-xs">
                  <div className="font-bold text-rose-800 dark:text-rose-300">Report Incorrect or Misleading AI Explanation</div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900"
                    >
                      <option value="Wrong Formula">Wrong Formula</option>
                      <option value="Wrong Calculation">Wrong Calculation</option>
                      <option value="Misleading Distractor Explanation">Misleading Distractor Explanation</option>
                      <option value="Off-Topic">Off-Topic</option>
                      <option value="Other">Other</option>
                    </select>
                    <input
                      value={reportNotes}
                      onChange={(e) => setReportNotes(e.target.value)}
                      placeholder="Optional details (what looked wrong?)"
                      className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900"
                    />
                    <button type="submit" className="px-3 py-1.5 rounded bg-rose-600 text-white font-bold">
                      Submit Report
                    </button>
                  </div>
                </form>
              )}

              {/* Misconception Alert */}
              {result.misconceptions?.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs space-y-1">
                  <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Misconception Alert
                  </div>
                  {result.misconceptions.map((mc, i) => (
                    <p key={i} className="text-amber-900 dark:text-amber-200">{mc}</p>
                  ))}
                </div>
              )}

              {/* Hint-First Reveal Action */}
              {result.mode === "hint_first" && result.hints?.length > 0 && (
                <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-sky-900 dark:text-sky-300">
                    <Lightbulb className="w-4 h-4 text-amber-500" /> Solution hidden while in Hint-First mode.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("explain");
                      askTutor(result.askedQuestion, subject, "explain");
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-bold"
                  >
                    Reveal Full Solution &amp; Option Analysis
                  </button>
                </div>
              )}

              <RichContent
                html={formatMarkdownLiteToHtml(result.answer)}
                className="text-sm text-slate-800 dark:text-slate-200"
              />

              {/* Verified Topic Practice Question Card */}
              {result.practice_question && (
                <div className="p-4 rounded-xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-indigo-900 dark:text-indigo-300">
                      Topic Practice Question · {result.practice_question.qtype} ({result.practice_question.marks}M)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold text-[10px]">
                      {result.practice_question.isOfficialPyq
                        ? `Official GATE ${result.practice_question.year || ""} PYQ (${result.practice_question.uid})`
                        : result.practice_question.sourceType === "AI_GENERATED"
                        ? `AI-Generated Practice — Non-PYQ (${result.practice_question.uid})`
                        : `Verified Practice — Non-PYQ (${result.practice_question.uid})`}
                    </span>
                  </div>
                  <RichContent html={result.practice_question.stemHtml} className="text-sm" />
                  {result.practice_question.qtype !== "NAT" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {["A", "B", "C", "D"].map((k) => {
                        const opt = result.practice_question.options?.[k];
                        if (!opt?.html) return null;
                        return (
                          <div key={k} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex gap-2">
                            <span className="font-bold">({k})</span>
                            <RichContent html={opt.html} />
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPracticeSolution((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold"
                  >
                    {showPracticeSolution ? "Hide Answer & Solution" : "Check Answer & Step-by-Step Solution"}
                  </button>
                  {showPracticeSolution && (
                    <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
                      <div className="font-bold text-emerald-700 dark:text-emerald-400">
                        Verified Answer: {result.practice_question.answerKey}
                      </div>
                      <RichContent html={result.practice_question.explanationHtml} />
                    </div>
                  )}
                </div>
              )}

              {/* Personalized Recommended Next Topics */}
              {result.recommended_topics?.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    Recommended Topics for Further Study
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.recommended_topics.map((rt, i) => (
                      <Link
                        key={i}
                        to="/practice"
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        title={rt.reason}
                      >
                        {rt.subject}: {rt.topic} ({rt.reason})
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-700" /> Supporting Verified Sources ({result.retrieved_context?.length || 0})
              </h3>
              <div className="space-y-3">
                {(result.retrieved_context || []).map((ctx) => (
                  <div key={ctx.uid} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-blue-400">{ctx.uid}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                        {Math.round((ctx.similarity || 0) * 100)}% match
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-semibold">
                      {ctx.subject} · {ctx.topic}{" "}
                      {ctx.kind === "study_note"
                        ? "· Study Note"
                        : ctx.source_type === "MANUAL_VERIFIED"
                        ? "· Verified Practice (Non-PYQ)"
                        : ctx.year
                        ? `· Official GATE ${ctx.year} PYQ`
                        : "· Official PYQ"}
                    </div>
                    <RichContent
                      html={formatMarkdownLiteToHtml(ctx.kind === "study_note" ? (ctx.concept || ctx.text) : ctx.stem_text)}
                      className="text-slate-700 dark:text-slate-200 line-clamp-4"
                    />
                    {ctx.kind === "question" && (
                      <>
                        <button
                          type="button"
                          onClick={() => setExpandedCtx((p) => ({ ...p, [ctx.uid]: !p[ctx.uid] }))}
                          className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400 flex items-center gap-1 pt-1"
                        >
                          <Eye className="w-3 h-3" /> {expandedCtx[ctx.uid] ? "Hide Key" : "Show Verified Key & Note"}
                        </button>
                        {expandedCtx[ctx.uid] && (
                          <div className="pt-1 border-t border-slate-200 dark:border-slate-700 text-[11px] space-y-1">
                            <div>Answer: <strong className="text-emerald-700 dark:text-emerald-400">{ctx.answer_key}</strong></div>
                            <RichContent
                              html={formatMarkdownLiteToHtml(ctx.explanation_text)}
                              className="text-slate-600 dark:text-slate-300"
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Recent AI_INTERACTION History */}
        {history.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-500" /> Recent Tutor Interactions ({history.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {history.slice(0, 6).map((h) => (
                <button
                  key={h._id}
                  type="button"
                  onClick={() =>
                    setResult({
                      askedQuestion: h.prompt,
                      answer: h.response,
                      provider: h.provider,
                      embedding_backend: h.embeddingBackend,
                      retrieved_context: h.retrievedContext || [],
                    })
                  }
                  className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition space-y-1"
                >
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200 line-clamp-1">{h.prompt}</div>
                  <div className="text-[11px] text-slate-500">
                    {h.subject || "All Subjects"} · {h.provider} · {new Date(h.createdAt).toLocaleDateString()}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
