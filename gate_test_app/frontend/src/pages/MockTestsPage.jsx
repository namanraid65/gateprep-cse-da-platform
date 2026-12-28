import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Award, Clock, FileCheck, ShieldCheck, Play } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function MockTestsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stream = "CS";
  const [syllabus, setSyllabus] = useState([]);
  const [loadingSyllabus, setLoadingSyllabus] = useState(true);
  const [blueprint, setBlueprint] = useState(null);
  const [fiveYrBySubj, setFiveYrBySubj] = useState({});
  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoadingSyllabus(true);
    setSelectedSubjects([]);
    Promise.all([
      apiRequest(`/questions/meta/syllabus?stream=${stream}`),
      apiRequest(`/questions/meta/weightage-analysis?years=5&stream=${stream}`).catch(() => null),
      apiRequest("/tests/active").catch(() => ({ activeAttempts: [] })),
    ])
      .then(([res, tr, activeRes]) => {
        setSyllabus(
          (res.syllabus || []).filter((s) => s.subject !== "General Aptitude")
        );
        setBlueprint(res.blueprint || null);
        setActiveAttempt(activeRes?.activeAttempts?.[0] || null);
        if (tr?.subjects) {
          const map = {};
          for (const s of tr.subjects) map[s.subject] = s;
          setFiveYrBySubj(map);
        }
      })
      .catch(console.error)
      .finally(() => setLoadingSyllabus(false));
  }, [stream]);

  const toggleSubj = (s) => {
    setSelectedSubjects((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const launchMock = async (label, replacePrevious = false) => {
    setError("");
    setBusy(true);
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "FULL_MOCK",
          stream,
          subjects: selectedSubjects,
          negativeMarkingEnabled: true,
          replacePrevious,
          title: label,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AppShell title="Full-Length GATE Mock Tests (65 Qs · 100 Marks · 180 Mins)">
      <div className="space-y-6">
        <div className="bg-gradient-to-r from-blue-950 to-slate-900 text-white rounded-2xl p-6 shadow-md">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-800/70 text-xs font-semibold">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Official IIT GATE CSE Pattern Simulation
              </div>
              <h2 className="text-2xl font-bold">Full-Length GATE CSE Mock Examination</h2>
              <p className="text-sm text-slate-300">
                10 General Aptitude questions (15 Marks) + 55 Technical questions (85 Marks) with strict server-side
                180-minute deadline enforcement, official negative marking (-1/3 &amp; -2/3 on MCQs), and instant analytics.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
            {[
              { icon: FileCheck, k: "65 Questions", v: "10 GA + 55 Technical" },
              { icon: Award, k: "100 Marks", v: "30×1M + 35×2M" },
              { icon: Clock, k: "180 Minutes", v: "Auto-submit on expiry" },
              { icon: ShieldCheck, k: "MCQ · MSQ · NAT", v: "Strict GATE Marking" },
            ].map((b) => {
              const Icon = b.icon;
              return (
                <div key={b.k} className="bg-white/10 rounded-xl p-3">
                  <Icon className="w-4 h-4 text-blue-300 mb-1" />
                  <div className="text-sm font-bold">{b.k}</div>
                  <div className="text-[11px] text-slate-300">{b.v}</div>
                </div>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>
        )}

        {activeAttempt && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs space-y-0.5">
              <div className="font-bold text-amber-900 dark:text-amber-300">Active Exam In Progress: {activeAttempt.title}</div>
              <div className="text-slate-600 dark:text-slate-300">
                Starting a new mock below will automatically submit the unfinished session unless you resume it first.
              </div>
            </div>
            <Link
              to={`/exam/${activeAttempt._id}`}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shrink-0"
            >
              Resume Active Exam →
            </Link>
          </div>
        )}

        {/* Subject Weightage Selection */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              Technical Subject Scope (Optional — Leave unselected for ALL GATE {stream} Subjects)
            </h3>
            <p className="text-xs text-slate-500">
              General Aptitude (15 Marks) is automatically included. Pick specific technical subjects or leave empty for full syllabus.
            </p>
          </div>
          {loadingSyllabus ? (
            <div className="text-xs text-slate-500">Loading GATE {stream} technical subjects...</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {syllabus.map((s) => {
                const active = selectedSubjects.includes(s.subject);
                return (
                  <button
                    key={s.subject}
                    type="button"
                    onClick={() => toggleSubj(s.subject)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      active
                        ? "bg-blue-900 text-white border-blue-900"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {s.subject} ({s.count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Official Weightage Blueprint Table */}
        {blueprint && !selectedSubjects.length && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {blueprint.syllabusTitle || `GATE ${stream}`} Weightage Blueprint ({blueprint.totalQuestions} Qs · {blueprint.totalMarks} Marks)
                </h3>
                <p className="text-xs text-slate-500">
                  Mock papers strictly follow your active yearly syllabus configuration (out-of-syllabus topics excluded).{" "}
                  <Link to="/syllabus" className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                    Customize Syllabus
                  </Link>
                  {" · "}
                  <Link to="/trends" className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline">
                    View Full 5-Year Trends &amp; Subtopics →
                  </Link>
                </p>
              </div>
              <span className="px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                Weighted Drawing Active
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-4">Subject</th>
                    <th className="py-2 px-3">1-Mark Qs</th>
                    <th className="py-2 px-3">2-Mark Qs</th>
                    <th className="py-2 px-3">Total Qs</th>
                    <th className="py-2 px-3">5Y Avg / Est.</th>
                    <th className="py-2 pl-3 text-right">Blueprint Weight</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {blueprint.sections.map((r) => {
                    const fy = fiveYrBySubj[r.subject];
                    return (
                      <tr key={r.subject}>
                        <td className="py-2 pr-4 font-semibold text-slate-800 dark:text-slate-200">{r.subject}</td>
                        <td className="py-2 px-3">{r.m1}</td>
                        <td className="py-2 px-3">{r.m2}</td>
                        <td className="py-2 px-3 font-semibold">{r.totalQs}</td>
                        <td className="py-2 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">
                          {fy ? `${fy.avgMarks}M (${fy.estMarksRange})` : "—"}
                        </td>
                        <td className="py-2 pl-3 text-right font-bold text-blue-800 dark:text-blue-300">{r.marks}M ({r.marks}%)</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {blueprint.gaBreakdown?.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  General Aptitude Section Split (10 Qs · 15 Marks)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {blueprint.gaBreakdown.map((g) => (
                    <div key={g.name} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px]">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{g.name}</div>
                      <div className="text-slate-500 mt-1">
                        {g.m1}×1M + {g.m2}×2M = <strong className="text-blue-800 dark:text-blue-300">{g.marks} Marks</strong> ({g.totalQs} Qs)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Ready-to-launch mock cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              title: `GATE ${stream} Full Mock Test #1`,
              desc: "Balanced mix across all syllabus subjects following official 1M/2M section quotas.",
            },
            {
              title: `GATE ${stream} Full Mock Test #2 (Fresh Set)`,
              desc: "Randomized non-repeating draw prioritizing high-yield analytical and conceptual items.",
            },
            {
              title: `GATE ${stream} Speed & Accuracy Mock`,
              desc: "Full 180-minute examination pressure drill with comprehensive post-test analytics.",
            },
          ].map((m) => (
            <div
              key={m.title}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white">{m.title}</h4>
                <p className="text-xs text-slate-500 mt-1.5">{m.desc}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => launchMock(m.title, Boolean(activeAttempt))}
                className="w-full py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                {busy ? "Generating Exam..." : "Start 180-Min Full Exam"}
              </button>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
