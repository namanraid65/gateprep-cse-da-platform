import React, { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  BookOpenCheck,
  Award,
  FileArchive,
  SlidersHorizontal,
  BarChart3,
  History,
  Bookmark,
  Database,
  Settings2,
  TrendingUp,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  GraduationCap,
  BrainCircuit,
  Bot,
  CalendarCheck2,
  AlertTriangle,
  BookMarked,
  MessageSquarePlus,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { apiRequest } from "../utils/api";

const CORE_NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/practice", label: "Practice Tests", icon: BookOpenCheck },
  { to: "/mock-tests", label: "Full Mock Tests", icon: Award },
  { to: "/pyqs", label: "PYQ Papers", icon: FileArchive },
];

const NAV_GROUPS = [
  {
    id: "ai",
    label: "AI & Smart Prep",
    items: [
      { to: "/ai-tutor", label: "AI GATE Tutor", icon: Bot, badge: "RAG" },
      { to: "/adaptive-test", label: "Adaptive ML Test", icon: BrainCircuit, badge: "AI" },
      { to: "/study-planner", label: "Study Planner", icon: CalendarCheck2 },
      { to: "/custom-test", label: "Custom Test", icon: SlidersHorizontal },
    ],
  },
  {
    id: "revise",
    label: "Library & Revision",
    items: [
      { to: "/syllabus", label: "Syllabus Tracker", icon: Settings2 },
      { to: "/mistakes", label: "Mistake Notebook", icon: AlertTriangle },
      { to: "/formula-book", label: "Formula & Notes", icon: BookMarked },
      { to: "/bookmarks", label: "Bookmarks", icon: Bookmark },
      { to: "/question-bank", label: "Question Bank", icon: Database },
      { to: "/trends", label: "5-Year PYQ Trends", icon: TrendingUp },
    ],
  },
  {
    id: "insights",
    label: "Progress & More",
    items: [
      { to: "/analytics", label: "Analytics", icon: BarChart3 },
      { to: "/history", label: "Test History", icon: History },
      { to: "/feedback", label: "Beta Feedback", icon: MessageSquarePlus, badge: "BETA" },
    ],
  },
];

// Module-level cache prevents refetching syllabus metadata on every single route transition
let cachedSyllabusLabel = null;
let syllabusFetchPromise = null;

function NavItemLink({ to, label, icon: Icon, badge, onNavigate }) {
  return (
    <NavLink
      to={to}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium transition ${
          isActive
            ? "bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-300 border-l-4 border-blue-800 dark:border-blue-400 pl-2"
            : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
        }`
      }
    >
      <span className="flex items-center gap-3 min-w-0">
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
      {badge && (
        <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold shrink-0">
          {badge}
        </span>
      )}
    </NavLink>
  );
}

function SidebarNav({ stream, syllabusTitle, user, onNavigate, onLogout, showClose }) {
  const { pathname } = useLocation();
  const [openGroups, setOpenGroups] = useState(() => {
    const initial = { ai: false, revise: false, insights: false };
    try {
      const saved = JSON.parse(localStorage.getItem("gateprep_nav_groups") || "null");
      if (saved && typeof saved === "object") Object.assign(initial, saved);
    } catch {}
    // Always keep the group containing the active route expanded
    for (const grp of NAV_GROUPS) {
      if (grp.items.some((it) => pathname === it.to || pathname.startsWith(`${it.to}/`))) {
        initial[grp.id] = true;
      }
    }
    return initial;
  });

  useEffect(() => {
    for (const grp of NAV_GROUPS) {
      if (grp.items.some((it) => pathname === it.to || pathname.startsWith(`${it.to}/`))) {
        setOpenGroups((prev) => (prev[grp.id] ? prev : { ...prev, [grp.id]: true }));
      }
    }
  }, [pathname]);

  const toggleGroup = (id) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem("gateprep_nav_groups", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-blue-900 dark:bg-blue-600 text-white flex items-center justify-center font-bold shadow-sm shrink-0">
            <GraduationCap className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-slate-900 dark:text-white leading-tight tracking-tight">GATEPrep</div>
            <div className="text-[11px] font-medium text-blue-700 dark:text-blue-400">GATE {stream} CBT Suite</div>
          </div>
        </div>
        {showClose && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 text-[10px]">
          Target Exam
        </span>
        <Link
          to="/syllabus"
          onClick={onNavigate}
          title="Configure yearly GATE syllabus"
          className="px-2 py-0.5 rounded bg-blue-900 dark:bg-blue-700 hover:bg-blue-800 text-white font-bold text-[11px]"
        >
          {syllabusTitle}
        </Link>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
        <div className="space-y-0.5">
          {CORE_NAV_ITEMS.map((item) => (
            <NavItemLink key={item.to} {...item} onNavigate={onNavigate} />
          ))}
        </div>

        {NAV_GROUPS.map((grp) => {
          const isOpen = Boolean(openGroups[grp.id]);
          return (
            <div key={grp.id} className="space-y-0.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={() => toggleGroup(grp.id)}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition"
              >
                <span>{grp.label}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
              {isOpen && (
                <div className="space-y-0.5">
                  {grp.items.map((item) => (
                    <NavItemLink key={item.to} {...item} onNavigate={onNavigate} />
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {user?.role === "admin" && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <NavItemLink to="/admin" label="Admin Console" icon={ShieldCheck} badge="ADM" onNavigate={onNavigate} />
          </div>
        )}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 min-w-0">
            {user?.avatarUrl && (
              <img
                src={user.avatarUrl}
                alt={user?.name || "Profile"}
                width={24}
                height={24}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            )}
            <span className="truncate font-medium text-slate-800 dark:text-slate-200">{user?.name}</span>
          </div>
          <span className="px-2 py-0.5 rounded bg-blue-900 text-white text-[10px] font-bold shrink-0">
            GATE CSE
          </span>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 transition"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );
}

export default function AppShell({ children, title = "Dashboard" }) {
  const { user, logout } = useAuth();
  const { dark, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [syllabusTitle, setSyllabusTitle] = useState(cachedSyllabusLabel || "GATE CSE 2027");
  const navigate = useNavigate();

  const stream = "CS";

  useEffect(() => {
    let mounted = true;
    const fetchLabel = (force = false) => {
      if (!force && cachedSyllabusLabel) {
        if (mounted) setSyllabusTitle(cachedSyllabusLabel);
        return;
      }
      if (!syllabusFetchPromise || force) {
        syllabusFetchPromise = apiRequest(`/questions/meta/syllabus?stream=${stream}`)
          .then((res) => {
            if (res?.syllabusTitle) {
              cachedSyllabusLabel = res.syllabusTitle;
              return res.syllabusTitle;
            }
            return cachedSyllabusLabel || "GATE CSE 2027";
          })
          .catch(() => cachedSyllabusLabel || "GATE CSE 2027")
          .finally(() => {
            syllabusFetchPromise = null;
          });
      }
      syllabusFetchPromise.then((label) => {
        if (mounted && label) setSyllabusTitle(label);
      });
    };
    fetchLabel(false);
    const onSyllabusUpdated = () => fetchLabel(true);
    window.addEventListener("gateprep-syllabus-updated", onSyllabusUpdated);
    return () => {
      mounted = false;
      window.removeEventListener("gateprep-syllabus-updated", onSyllabusUpdated);
    };
  }, [stream]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const handleLogout = () => {
    cachedSyllabusLabel = null;
    logout();
    navigate("/login");
  };

  const closeMobile = () => setMobileOpen(false);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 overflow-x-hidden">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        <SidebarNav
          stream={stream}
          syllabusTitle={syllabusTitle}
          user={user}
          onNavigate={undefined}
          onLogout={handleLogout}
          showClose={false}
        />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div className="fixed inset-0 bg-black/50" onClick={closeMobile} aria-hidden="true" />
          <div className="relative w-64 max-w-[82vw] h-full z-10">
            <SidebarNav
              stream={stream}
              syllabusTitle={syllabusTitle}
              user={user}
              onNavigate={closeMobile}
              onLogout={handleLogout}
              showClose
            />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="w-4 h-4" aria-hidden="true" /> : <Menu className="w-4 h-4" aria-hidden="true" />}
            </button>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">{title}</h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title="Toggle Light / Dark Mode"
              aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            >
              {dark ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto min-w-0 outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
