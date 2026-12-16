import React, { useEffect, useState } from "react";
import { Bookmark, Eye, Trash2 } from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent, { resolveAssetUrl } from "../components/RichContent";
import { apiRequest } from "../utils/api";

export default function BookmarksPage() {
  const [bookmarks, setBookmarks] = useState([]);
  const [revealed, setRevealed] = useState({});
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    apiRequest("/questions/bookmarks/list")
      .then((res) => setBookmarks(res.bookmarks || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const removeBookmark = async (id) => {
    await apiRequest(`/questions/${id}/bookmark`, { method: "POST" });
    setBookmarks((prev) => prev.filter((q) => q._id !== id));
  };

  return (
    <AppShell title="Bookmarked Questions">
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Bookmark className="w-4 h-4 text-amber-500 fill-amber-500" />
            Saved for Revision ({bookmarks.length})
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading bookmarks...</div>
        ) : bookmarks.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500">
            No questions bookmarked yet. Click the bookmark icon inside any exam or solution review.
          </div>
        ) : (
          <div className="space-y-4">
            {bookmarks.map((q, i) => (
              <div key={q._id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    #{i + 1} · {q.subject} / {q.subtopic} · <span className="text-blue-700 dark:text-blue-400">{q.qtype} ({q.marks}M)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setRevealed((r) => ({ ...r, [q._id]: !r[q._id] }))}
                      className="px-2.5 py-1 rounded bg-blue-50 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-xs font-semibold flex items-center gap-1"
                    >
                      <Eye className="w-3.5 h-3.5" /> {revealed[q._id] ? "Hide Answer" : "Show Answer"}
                    </button>
                    <button
                      onClick={() => removeBookmark(q._id)}
                      className="p-1.5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      title="Remove Bookmark"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <RichContent html={q.stemHtml} className="text-sm" />
                {q.codeHtml && <RichContent html={q.codeHtml} />}
                {q.stemImg && <img src={resolveAssetUrl(q.stemImg)} alt="Diagram" className="max-h-64 bg-white p-2 rounded border" />}

                {revealed[q._id] && (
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
        )}
      </div>
    </AppShell>
  );
}
