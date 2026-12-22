import React, { useEffect, useState } from "react";
import { Bot, Send, Sparkles, BookOpen, Clock, Eye } from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent from "../components/RichContent";
import { apiRequest } from "../utils/api";

const SUBJECTS = [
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

const STARTER_DOUBTS = [
  { subject: "Databases", q: "Compare BCNF and 3NF for lossless join and dependency preservation." },
  { subject: "Algorithms", q: "When does Bellman-Ford detect a negative weight cycle vs Dijkstra?" },
  { subject: "Operating System", q: "How do you compute TLB Effective Access Time with multi-level paging?" },
  { subject: "Compiler Design", q: "Why can LALR(1) introduce reduce-reduce conflicts compared to CLR(1)?" },
];

function formatMarkdownLiteToHtml(text) {
  if (!text) return "";
  // Preserve $...$ and $$...$$ while converting basic markdown headings, bold, lists to crisp HTML for RichContent
  const escaped = String(text)
    .replace(/^####\s+(.*)$/gm, '<h4 class="font-bold text-sm text-blue-900 dark:text-blue-300 mt-3 mb-1">$1</h4>')
    .replace(/^###\s+(.*)$/gm, '<h3 class="font-bold text-base text-slate-900 dark:text-white mt-2 mb-2">$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/^- (.*)$/gm, "<li>$1</li>");

  const withLists = escaped.replace(/(<li>[\s\S]*?<\/li>\n?)+/g, (m) => `<ul class="list-disc pl-5 my-1.5 space-y-1">${m}</ul>`);
  return withLists
    .split(/\n{2,}/)
    .map((block) => (block.trim().startsWith("<") ? block : `<p>${block.replace(/\n/g, "<br/>")}</p>`))
    .join("");
}

export default function AiTutorPage() {
  const [question, setQuestion] = useState("");
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [expandedCtx, setExpandedCtx] = useState({});
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/ai/tutor/history")
      .then((res) => setHistory(res.history || []))
      .catch(() => {});
  }, []);

  const askTutor = async (customQ = null, customSubj = null) => {
    const qText = (customQ ?? question).trim();
    const sText = customSubj !== null ? customSubj : subject;
    if (qText.length < 3) {
      setError("Please enter a GATE CSE question or concept doubt (at least 3 characters).");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await apiRequest("/ai/tutor/ask", {
        method: "POST",
        body: { question: qText, subject: sText || null, topic: topic.trim() || null, topK: 5 },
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

  return (
    <AppShell title="AI GATE Tutor (RAG + Semantic Search)">
      <div className="space-y-6">
        {/* Header & Input */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-indigo-900 text-white flex items-center justify-center">
                <Bot className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">Ask Any GATE CSE Doubt</h2>
                <p className="text-xs text-slate-500">
                  Retrieves semantically matching GATE PYQs &amp; syllabus notes via Sentence-Transformers, then builds a step-by-step explanation.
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
              <option value="">All GATE CSE Subjects</option>
              {SUBJECTS.filter(Boolean).map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Optional topic (e.g. Paging, LR(1), Trees)"
              className="md:col-span-3 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Why are Context-Free Languages not closed under intersection, and how does Rice's theorem apply to decidability?"
              className="flex-1 p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm outline-none focus:ring-2 focus:ring-indigo-600"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => askTutor()}
              className="px-5 py-3 rounded-xl bg-indigo-700 hover:bg-indigo-600 text-white text-sm font-bold flex items-center justify-center gap-2 shrink-0 disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              {loading ? "Retrieving & Solving..." : "Ask AI Tutor"}
            </button>
          </div>

          {/* Starter Prompts */}
          <div className="flex flex-wrap gap-2 pt-1">
            {STARTER_DOUBTS.map((d, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setQuestion(d.q);
                  setSubject(d.subject);
                  askTutor(d.q, d.subject);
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

        {/* Answer + Retrieved RAG Sources */}
        {result && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 uppercase tracking-wide">
                Tutor Response — "{result.askedQuestion}"
              </div>
              <RichContent
                html={formatMarkdownLiteToHtml(result.answer)}
                className="text-sm text-slate-800 dark:text-slate-200"
              />
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-700" /> Retrieved GATE Context ({result.retrieved_context?.length || 0})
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
                      {ctx.subject} · {ctx.topic} {ctx.year ? `· GATE ${ctx.year}` : ""}
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 line-clamp-3">
                      {ctx.kind === "study_note" ? ctx.text : ctx.stem_text}
                    </p>
                    {ctx.kind === "question" && (
                      <>
                        <button
                          type="button"
                          onClick={() => setExpandedCtx((p) => ({ ...p, [ctx.uid]: !p[ctx.uid] }))}
                          className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-400 flex items-center gap-1 pt-1"
                        >
                          <Eye className="w-3 h-3" /> {expandedCtx[ctx.uid] ? "Hide Key" : "Show Official Key & Note"}
                        </button>
                        {expandedCtx[ctx.uid] && (
                          <div className="pt-1 border-t border-slate-200 dark:border-slate-700 text-[11px] space-y-1">
                            <div>Answer: <strong className="text-emerald-700 dark:text-emerald-400">{ctx.answer_key}</strong></div>
                            <div className="text-slate-600 dark:text-slate-300">{ctx.explanation_text}</div>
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
