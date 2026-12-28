import React, { useEffect, useState } from "react";
import {
  BookMarked,
  Plus,
  Search,
  Pin,
  Trash2,
  Edit3,
  Save,
  X,
  Sparkles,
  FileText,
} from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent from "../components/RichContent";
import { apiRequest } from "../utils/api";

const CS_SUBJECTS = [
  "General Aptitude",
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
];

const KIND_META = {
  FORMULA: { label: "Formula", cls: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300" },
  CONCEPT: { label: "Concept", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" },
  TRAP: { label: "Common Trap", cls: "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300" },
  SHORTCUT: { label: "Shortcut", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300" },
};

const EMPTY_FORM = {
  subject: "Engineering Mathematics",
  topic: "",
  subtopic: "",
  title: "",
  kind: "FORMULA",
  formulaLatex: "",
  content: "",
  tagsText: "",
  pinnedForMock: false,
};

export default function FormulaBookPage() {
  const [tab, setTab] = useState("mine"); // mine | reference
  const [notes, setNotes] = useState([]);
  const [refNotes, setRefNotes] = useState([]);
  const [total, setTotal] = useState(0);
  const [pinnedCount, setPinnedCount] = useState(0);

  const [subjectFilter, setSubjectFilter] = useState("");
  const [kindFilter, setKindFilter] = useState("");
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadMyNotes = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (subjectFilter) params.set("subject", subjectFilter);
      if (kindFilter) params.set("kind", kindFilter);
      if (onlyPinned) params.set("pinned", "true");
      if (search.trim()) params.set("search", search.trim());
      const res = await apiRequest(`/notes?${params.toString()}`);
      setNotes(res.notes || []);
      setTotal(res.total || 0);
      setPinnedCount(res.pinnedCount || 0);
    } catch (err) {
      setError(err.message || "Failed to load notes");
    } finally {
      setLoading(false);
    }
  };

  const loadRefNotes = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (subjectFilter) params.set("subject", subjectFilter);
      if (search.trim()) params.set("search", search.trim());
      const res = await apiRequest(`/notes/reference?${params.toString()}`);
      setRefNotes(res.referenceNotes || []);
    } catch (err) {
      setError(err.message || "Failed to load reference formulas");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "mine") loadMyNotes();
    else loadRefNotes();
  }, [tab, subjectFilter, kindFilter, onlyPinned]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (tab === "mine") loadMyNotes();
    else loadRefNotes();
  };

  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError("");
  };

  const openEdit = (n) => {
    setEditingId(n._id);
    setForm({
      subject: n.subject || "Engineering Mathematics",
      topic: n.topic || "",
      subtopic: n.subtopic || "",
      title: n.title || "",
      kind: n.kind || "FORMULA",
      formulaLatex: n.formulaLatex || "",
      content: n.content || "",
      tagsText: (n.tags || []).join(", "),
      pinnedForMock: Boolean(n.pinnedForMock),
    });
    setShowForm(true);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = {
        subject: form.subject,
        topic: form.topic.trim(),
        subtopic: form.subtopic.trim(),
        title: form.title.trim(),
        kind: form.kind,
        formulaLatex: form.formulaLatex.trim(),
        content: form.content.trim(),
        tags: form.tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        pinnedForMock: Boolean(form.pinnedForMock),
      };
      if (editingId) {
        await apiRequest(`/notes/${editingId}`, { method: "PATCH", body: payload });
      } else {
        await apiRequest("/notes", { method: "POST", body: payload });
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      setTab("mine");
      await loadMyNotes();
    } catch (err) {
      setError(err.message || "Could not save note");
    } finally {
      setSaving(false);
    }
  };

  const togglePin = async (n) => {
    try {
      await apiRequest(`/notes/${n._id}`, {
        method: "PATCH",
        body: { pinnedForMock: !n.pinnedForMock },
      });
      await loadMyNotes();
    } catch (err) {
      setError(err.message || "Could not update pin state");
    }
  };

  const handleDelete = async (id) => {
    try {
      await apiRequest(`/notes/${id}`, { method: "DELETE" });
      await loadMyNotes();
    } catch (err) {
      setError(err.message || "Could not delete note");
    }
  };

  return (
    <AppShell title="Formula & Notes Book">
      <div className="space-y-5">
        {/* Header card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BookMarked className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              Personal GATE CS Formula & Notes Book
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Private student repository for formulas (LaTeX supported), traps, shortcuts & pre-mock quick revision.
              Zero answer keys exposed.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-semibold">
              {pinnedCount} pinned for mocks
            </span>
            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold transition"
            >
              <Plus className="w-4 h-4" /> Add Note / Formula
            </button>
          </div>
        </div>

        {/* Tabs + Filters */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("mine")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                tab === "mine"
                  ? "bg-blue-900 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              My Notes ({total})
            </button>
            <button
              type="button"
              onClick={() => setTab("reference")}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                tab === "reference"
                  ? "bg-blue-900 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> CS Reference Formulas
            </button>
          </div>

          <form onSubmit={handleSearch} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search titles, formulas, topics or tags..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            >
              <option value="">All CS Subjects</option>
              {CS_SUBJECTS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {tab === "mine" && (
              <>
                <select
                  value={kindFilter}
                  onChange={(e) => setKindFilter(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="">All Types</option>
                  {Object.entries(KIND_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setOnlyPinned((p) => !p)}
                  className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition ${
                    onlyPinned
                      ? "bg-amber-100 border-amber-400 text-amber-900 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" /> Pre-Mock Pinned
                </button>
              </>
            )}
          </form>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Create/Edit form drawer */}
        {showForm && (
          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-slate-900 border-2 border-blue-200 dark:border-blue-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingId ? "Edit Saved Note" : "Add Formula / Concept Note"}
              </h3>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                {CS_SUBJECTS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={form.kind}
                onChange={(e) => setForm({ ...form, kind: e.target.value })}
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                {Object.entries(KIND_META).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
              <input
                type="text"
                value={form.topic}
                onChange={(e) => setForm({ ...form, topic: e.target.value })}
                placeholder="Topic / Subtopic (optional)"
                className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Title (e.g., Master Theorem Case 2)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={form.formulaLatex}
              onChange={(e) => setForm({ ...form, formulaLatex: e.target.value })}
              placeholder="Optional LaTeX formula (e.g., $T(n) = aT(n/b) + f(n)$)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
            />
            <textarea
              required
              rows={3}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder="Your explanation, derivation clue, or exam trap reminder..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={form.tagsText}
                  onChange={(e) => setForm({ ...form, tagsText: e.target.value })}
                  placeholder="Tags (comma-separated)"
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.pinnedForMock}
                    onChange={(e) => setForm({ ...form, pinnedForMock: e.target.checked })}
                  />
                  Pin for pre-mock revision
                </label>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Note"}
              </button>
            </div>
          </form>
        )}

        {/* Content list */}
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading notes...</div>
        ) : tab === "mine" ? (
          notes.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No personal formulas or notes saved yet
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Save tricky GATE identities, common mistakes, and shortcuts in your private Formula Book so you can
                review pinned items in 5 minutes before every mock test.
              </p>
              <button
                type="button"
                onClick={openNew}
                className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-900 text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Create your first formula card
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {notes.map((n) => {
                const km = KIND_META[n.kind] || KIND_META.FORMULA;
                return (
                  <div
                    key={n._id}
                    className={`bg-white dark:bg-slate-900 border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                      n.pinnedForMock
                        ? "border-amber-400 dark:border-amber-700"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${km.cls}`}>
                              {km.label}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500 truncate">
                              {n.subject}{n.topic ? ` · ${n.topic}` : ""}
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{n.title}</h4>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => togglePin(n)}
                            title={n.pinnedForMock ? "Unpin from mock review" : "Pin for pre-mock review"}
                            className={`p-1.5 rounded-lg border ${
                              n.pinnedForMock
                                ? "bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300"
                                : "border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700"
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(n)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-700"
                            title="Edit"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(n._id)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {n.formulaLatex && (
                        <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs overflow-x-auto">
                          <RichContent html={n.formulaLatex} />
                        </div>
                      )}
                      <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                        <RichContent html={n.content} />
                      </div>
                    </div>
                    {n.tags?.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                        {n.tags.map((tg) => (
                          <span
                            key={tg}
                            className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300"
                          >
                            #{tg}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {refNotes.map((r) => (
              <div
                key={r.uid}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-blue-700 dark:text-blue-400">{r.subject}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono text-slate-500">
                    {r.uid}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{r.subtopic || r.topic}</h4>
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <RichContent html={r.concept} />
                </div>
                {r.trap && (
                  <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-300">
                    <strong>Trap Alert:</strong> <RichContent html={r.trap} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
