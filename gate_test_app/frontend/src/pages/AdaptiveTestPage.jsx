import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  BrainCircuit,
  Play,
  Sparkles,
  Activity,
  Target,
  CheckCircle2,
  Cpu,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

const SUBJECT_LIST = [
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

export default function AdaptiveTestPage() {
  const navigate = useNavigate();
  const [modelInfo, setModelInfo] = useState(null);
  const [syllabus, setSyllabus] = useState([]);
  const [previewData, setPreviewData] = useState(null);
  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [selectedSubtopics, setSelectedSubtopics] = useState([]);
  const [questionCount, setQuestionCount] = useState(15);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [targetProb, setTargetProb] = useState(0.58);

  const [predInput, setPredInput] = useState({
    subject: "Algorithms",
    topic: "Graph traversals, minimum spanning trees, shortest paths",
    difficulty: "Medium",
    qtype: "MCQ",
    marks: 2,
  });
  const [predResult, setPredResult] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [starting, setStarting] = useState(false);
  const [predicting, setPredicting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/ai/model-metrics").then(setModelInfo).catch(() => {});
    apiRequest("/questions/meta/syllabus?stream=CS")
      .then((res) => setSyllabus(res.syllabus || []))
      .catch(() => {});
    loadPreview([], []);
  }, []);

  const loadPreview = async (subjectsArg = selectedSubjects, subtopicsArg = selectedSubtopics) => {
    setLoadingPreview(true);
    setError("");
    try {
      const res = await apiRequest("/ai/adaptive-preview", {
        method: "POST",
        body: { subjects: subjectsArg, subtopics: subtopicsArg, count: Math.min(20, questionCount) },
      });
      setPreviewData(res);
    } catch (err) {
      setError(err.message || "Failed to compute adaptive question preview");
    } finally {
      setLoadingPreview(false);
    }
  };

  const availableAdaptiveSubtopics = syllabus
    .filter((s) => !selectedSubjects.length || selectedSubjects.includes(s.subject))
    .flatMap((s) =>
      s.topics.flatMap((t) =>
        t.subtopics.map((sb) => ({ ...sb, subject: s.subject, topic: t.topic }))
      )
    );

  const predSubtopics =
    syllabus
      .find((s) => s.subject === predInput.subject)
      ?.topics.flatMap((t) => t.subtopics.map((sb) => sb.subtopic)) || [];

  const toggleSubject = (subj) => {
    const next = selectedSubjects.includes(subj)
      ? selectedSubjects.filter((s) => s !== subj)
      : [...selectedSubjects, subj];
    setSelectedSubjects(next);
    const validSubs = new Set(
      syllabus
        .filter((s) => !next.length || next.includes(s.subject))
        .flatMap((s) => s.topics.flatMap((t) => t.subtopics.map((sb) => sb.subtopic)))
    );
    setSelectedSubtopics((prev) => prev.filter((sb) => validSubs.has(sb)));
  };

  const toggleSubtopic = (sub) => {
    setSelectedSubtopics((prev) => (prev.includes(sub) ? prev.filter((s) => s !== sub) : [...prev, sub]));
  };

  const handlePredict = async (e) => {
    e.preventDefault();
    setPredicting(true);
    setError("");
    try {
      const res = await apiRequest("/ai/predict", { method: "POST", body: predInput });
      setPredResult(res.prediction);
    } catch (err) {
      setError(err.message || "Prediction request failed");
    } finally {
      setPredicting(false);
    }
  };

  const startAdaptiveTest = async () => {
    setStarting(true);
    setError("");
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "ADAPTIVE",
          stream: "CS",
          subjects: selectedSubjects,
          subtopics: selectedSubtopics,
          questionCount: Number(questionCount),
          durationMinutes: Number(durationMinutes),
          targetProb: Number(targetProb),
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not launch adaptive test");
      setStarting(false);
    }
  };

  const lrM = modelInfo?.metrics?.models?.logistic_regression;
  const rfM = modelInfo?.metrics?.models?.random_forest;
  const datasetInfo = modelInfo?.metrics?.dataset;
  const realAttemptSamples = Number(datasetInfo?.real_attempt_samples || 0);
  const syntheticSamples = Number(datasetInfo?.synthetic_samples || 0);
  const isSyntheticOnly = !datasetInfo || realAttemptSamples === 0;
  const estimateNote = !modelInfo?.online
    ? "Heuristic estimate only (Python ML service is offline)."
    : isSyntheticOnly
    ? `Estimate only — trained on ${syntheticSamples ? syntheticSamples.toLocaleString() : "5,000"} synthetic samples (${realAttemptSamples} real student attempts).`
    : `Trained on ${realAttemptSamples.toLocaleString()} real + ${syntheticSamples.toLocaleString()} synthetic samples.`;
  const modelCompChart =
    lrM && rfM
      ? [
          { metric: "Accuracy", LR: Math.round(lrM.accuracy * 100), RF: Math.round(rfM.accuracy * 100) },
          { metric: "Precision", LR: Math.round(lrM.precision * 100), RF: Math.round(rfM.precision * 100) },
          { metric: "Recall", LR: Math.round(lrM.recall * 100), RF: Math.round(rfM.recall * 100) },
          { metric: "F1 Score", LR: Math.round(lrM.f1_score * 100), RF: Math.round(rfM.f1_score * 100) },
          { metric: "ROC-AUC", LR: Math.round(lrM.roc_auc * 100), RF: Math.round(rfM.roc_auc * 100) },
        ]
      : [];

  const featureImpData = rfM?.feature_importances
    ? Object.entries(rfM.feature_importances)
        .map(([k, v]) => ({ feature: k.replace(/_/g, " "), importance: Math.round(v * 100) }))
        .sort((a, b) => b.importance - a.importance)
    : [];

  return (
    <AppShell title="Adaptive ML Test & Performance Predictor">
      <div className="space-y-6">
        {/* Banner */}
        <div className="bg-gradient-to-r from-indigo-950 via-blue-900 to-slate-900 text-white rounded-2xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold">
              <Cpu className="w-3.5 h-3.5 text-emerald-300" />
              {modelInfo?.online
                ? isSyntheticOnly
                  ? "FastAPI ML Engine Online · Synthetic-Data Estimate (LR + RF)"
                  : "FastAPI ML Engine Online · Logistic Regression + Random Forest"
                : "Fallback Mode Active · Heuristic Estimate Only (FastAPI ML Service Offline)"}
            </div>
            <h2 className="text-xl font-bold">Personalized Adaptive GATE Test Generator</h2>
            <p className="text-xs text-blue-100 leading-relaxed">
              Estimates your question-level success probability from historical accuracy, topic mastery, response time,
              question difficulty, attempt counts, and recent learning momentum—prioritizing weak topics in your optimal challenge zone.
              {" "}<span className="text-amber-200 font-semibold">{estimateNote}</span>
            </p>
          </div>
          <button
            type="button"
            disabled={starting}
            onClick={startAdaptiveTest}
            className="px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-md transition disabled:opacity-60"
          >
            <Play className="w-4 h-4 fill-current" />
            {starting ? "Calibrating CBT Exam..." : `Start Adaptive Test (${questionCount} Qs)`}
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Configurator + Quick ML Predictor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <BrainCircuit className="w-4 h-4 text-blue-700" /> Adaptive Test Configuration
              </h3>
              <button
                type="button"
                onClick={() => loadPreview(selectedSubjects, selectedSubtopics)}
                disabled={loadingPreview}
                className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100"
              >
                {loadingPreview ? "Scoring..." : "Refresh ML Preview"}
              </button>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Focus Subjects (leave empty to auto-target your weakest topics across all subjects)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(syllabus.length ? syllabus.map((s) => s.subject) : SUBJECT_LIST).map((s) => {
                  const active = selectedSubjects.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleSubject(s)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition ${
                        active
                          ? "bg-blue-900 text-white border-blue-900"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedSubjects.length > 0 && availableAdaptiveSubtopics.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Focus Subtopics (Optional · {availableAdaptiveSubtopics.length})
                  </span>
                  {selectedSubtopics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedSubtopics([])}
                      className="text-[11px] text-blue-700 hover:underline"
                    >
                      Clear ({selectedSubtopics.length})
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                  {availableAdaptiveSubtopics.map((sb) => {
                    const active = selectedSubtopics.includes(sb.subtopic);
                    return (
                      <button
                        key={`${sb.subject}-${sb.subtopic}`}
                        type="button"
                        onClick={() => toggleSubtopic(sb.subtopic)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition text-left ${
                          active
                            ? "bg-teal-700 text-white border-teal-700"
                            : "bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                        }`}
                      >
                        {sb.subtopic} ({sb.count})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Questions</label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {[10, 15, 25, 30, 45].map((n) => (
                    <option key={n} value={n}>{n} Questions</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Duration (Minutes)</label>
                <input
                  type="number"
                  min={10}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Target Challenge Level</label>
                <select
                  value={targetProb}
                  onChange={(e) => setTargetProb(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value={0.48}>Hard Stretch (~48% P)</option>
                  <option value={0.58}>Optimal ZPD (~58% P)</option>
                  <option value={0.70}>Confidence (~70% P)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Interactive Single Question ML Predictor */}
          <form onSubmit={handlePredict} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Target className="w-4 h-4 text-indigo-600" /> ML Success Estimator
            </h3>
            <p className="text-[11px] text-slate-500">
              Rough estimate from the Logistic Regression &amp; Random Forest models ({isSyntheticOnly ? "synthetic training data" : "hybrid training data"}).
            </p>
            <div className="space-y-2.5 text-xs">
              <select
                value={predInput.subject}
                onChange={(e) => {
                  const nextSubj = e.target.value;
                  const firstSub =
                    syllabus.find((s) => s.subject === nextSubj)?.topics?.[0]?.subtopics?.[0]?.subtopic || "";
                  setPredInput({ ...predInput, subject: nextSubj, topic: firstSub });
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {(syllabus.length ? syllabus.map((s) => s.subject) : SUBJECT_LIST).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {predSubtopics.length > 0 ? (
                <select
                  value={predInput.topic}
                  onChange={(e) => setPredInput({ ...predInput, topic: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="">All Subtopics ({predInput.subject})</option>
                  {predSubtopics.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              ) : (
                <input
                  value={predInput.topic}
                  onChange={(e) => setPredInput({ ...predInput, topic: e.target.value })}
                  placeholder="Topic / Subtopic"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              )}
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={predInput.difficulty}
                  onChange={(e) => setPredInput({ ...predInput, difficulty: e.target.value })}
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="Easy">Easy</option>
                  <option value="Medium">Medium</option>
                  <option value="Hard">Hard</option>
                </select>
                <select
                  value={predInput.qtype}
                  onChange={(e) => setPredInput({ ...predInput, qtype: e.target.value })}
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="MCQ">MCQ</option>
                  <option value="MSQ">MSQ</option>
                  <option value="NAT">NAT</option>
                </select>
                <select
                  value={predInput.marks}
                  onChange={(e) => setPredInput({ ...predInput, marks: Number(e.target.value) })}
                  className="px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value={1}>1M</option>
                  <option value={2}>2M</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={predicting}
                className="w-full py-2 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white font-semibold"
              >
                {predicting ? "Estimating..." : "Estimate Success Probability"}
              </button>
            </div>

            {predResult && (
              <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-xs space-y-1">
                <div className="flex items-center justify-between font-bold">
                  <span>Estimated P(Correct):</span>
                  <span className="text-indigo-700 dark:text-indigo-300 text-sm">
                    ~{Math.round(predResult.predicted_success_prob * 100)}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  Band: <strong>{predResult.readiness_band}</strong>
                </div>
                <div className="text-[11px] text-slate-500">
                  RF: ~{Math.round((predResult.rf_probability ?? predResult.predicted_success_prob) * 100)}% · LR:{" "}
                  ~{Math.round((predResult.lr_probability ?? predResult.predicted_success_prob) * 100)}%
                </div>
                <p className="text-[10px] text-amber-700 dark:text-amber-300 pt-1">
                  {estimateNote} Not a guaranteed real GATE score.
                </p>
              </div>
            )}
          </form>
        </div>

        {/* Adaptive Candidate Preview Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" /> ML-Prioritized Question Queue Preview
              </h3>
              <p className="text-xs text-slate-500">
                Sample verified GATE CSE questions ranked by topic weakness &amp; estimated challenge fit ({isSyntheticOnly ? "synthetic calibration" : "model estimate"}).
              </p>
            </div>
            {previewData?.profile && (
              <div className="text-xs text-slate-500">
                Baseline Accuracy: <strong>{Math.round(previewData.profile.prev_accuracy * 100)}%</strong> · Avg Time:{" "}
                <strong>{previewData.profile.avg_response_time}s/Q</strong>
              </div>
            )}
          </div>

          {loadingPreview ? (
            <div className="py-10 text-center text-xs text-slate-500">Running adaptive difficulty ranking...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">UID</th>
                    <th className="py-2 px-3">Subject / Topic</th>
                    <th className="py-2 px-3">Type · Diff</th>
                    <th className="py-2 px-3">Estimated P(Correct)</th>
                    <th className="py-2 px-3">Readiness Band</th>
                    <th className="py-2 pl-3">Selection Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {(previewData?.preview || []).slice(0, 8).map((it) => (
                    <tr key={it.uid} className="border-b border-slate-100 dark:border-slate-800/70">
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-blue-700 dark:text-blue-400">{it.uid}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{it.subtopic || it.topic}</div>
                        <div className="text-[11px] text-slate-500">
                          {it.subject}
                          {it.topic && it.topic !== it.subject && it.topic !== it.subtopic ? ` · ${it.topic}` : ""}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {it.qtype} ({it.marks}M) · {it.difficulty}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-indigo-700 dark:text-indigo-300">
                        ~{Math.round(it.predicted_success_prob * 100)}%
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                          {it.readiness_band}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-300">{it.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ML Evaluation Metrics (LR vs RF) */}
        {modelCompChart.length > 0 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h3 className="font-bold text-sm flex items-center gap-2 mb-1">
                <Activity className="w-4 h-4 text-emerald-600" /> Model Evaluation{isSyntheticOnly ? " (Synthetic Data)" : ""}: Logistic Regression vs Random Forest (%)
              </h3>
              <p className="text-[11px] text-slate-500 mb-3">{estimateNote}</p>
              <div className="h-60 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={modelCompChart} margin={{ top: 5, right: 12, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="metric" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="LR" name="Logistic Regression %" fill="#4f46e5" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="RF" name="Random Forest %" fill="#059669" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <h3 className="font-bold text-sm flex items-center gap-2 mb-1">
                <CheckCircle2 className="w-4 h-4 text-blue-700" /> Random Forest Feature Importance{isSyntheticOnly ? " (Synthetic)" : ""} (%)
              </h3>
              <p className="text-[11px] text-slate-500 mb-3">Weights reflect the current training dataset, not real GATE exam outcomes.</p>
              <div className="h-60 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={featureImpData} layout="vertical" margin={{ top: 5, right: 20, left: 35, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis type="number" tick={{ fontSize: 11 }} />
                    <YAxis dataKey="feature" type="category" width={120} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="importance" name="Importance %" fill="#1e3a8a" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
