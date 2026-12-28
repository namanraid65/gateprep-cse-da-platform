import React, { useEffect, useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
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
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { apiRequest } from "../utils/api";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/adaptive-test", label: "Adaptive ML Test", icon: BrainCircuit, badge: "AI" },
  { to: "/ai-tutor", label: "AI GATE Tutor", icon: Bot, badge: "RAG" },
  { to: "/study-planner", label: "Study Planner", icon: CalendarCheck2, badge: "SM2" },
  { to: "/practice", label: "Practice Tests", icon: BookOpenCheck },
  { to: "/trends", label: "5-Year PYQ Trends", icon: TrendingUp, badge: "5Y" },
  { to: "/mock-tests", label: "Full Mock Tests", icon: Award },
  { to: "/pyqs", label: "Previous Year Questions", icon: FileArchive },
  { to: "/custom-test", label: "Custom Test Generator", icon: SlidersHorizontal },
  { to: "/analytics", label: "Performance Analytics", icon: BarChart3 },
  { to: "/history", label: "Test History", icon: History },
  { to: "/mistakes", label: "Mistake Notebook", icon: AlertTriangle },
  { to: "/bookmarks", label: "Bookmarked Questions", icon: Bookmark },
  { to: "/question-bank", label: "Question Bank", icon: Database },
  { to: "/syllabus", label: "Syllabus Tracker", icon: Settings2 },
];

export default function AppShell({ children, title = "Dashboard" }) {
  const { user, logout, updateStream } = useAuth();
  const { dark, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [syllabusTitle, setSyllabusTitle] = useState("GATE CSE 2027");
  const navigate = useNavigate();

  const stream = "CS";

  useEffect(() => {
    let mounted = true;
    const fetchLabel = () => {
      apiRequest(`/questions/meta/syllabus?stream=${stream}`)
        .then((res) => {
          if (mounted && res?.syllabusTitle) setSyllabusTitle(res.syllabusTitle);
        })
        .catch(() => {});
    };
    fetchLabel();
    window.addEventListener("gateprep-syllabus-updated", fetchLabel);
    return () => {
      mounted = false;
      window.removeEventListener("gateprep-syllabus-updated", fetchLabel);
    };
  }, [stream]);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-blue-900 dark:bg-blue-600 text-white flex items-center justify-center font-bold shadow-sm">
          <GraduationCap className="w-5 h-5" />
        </div>
        <div>
          <div className="font-bold text-slate-900 dark:text-white leading-tight tracking-tight">GATEPrep</div>
          <div className="text-[11px] font-medium text-blue-700 dark:text-blue-400">GATE {stream} CBT Suite</div>
        </div>
      </div>

      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="uppercase tracking-wider font-semibold text-slate-400 text-[10px]">Target Exam</span>
        <Link
          to="/syllabus"
          onClick={() => setMobileOpen(false)}
          title="Configure yearly GATE syllabus"
          className="px-2 py-0.5 rounded bg-blue-900 dark:bg-blue-700 hover:bg-blue-800 text-white font-bold text-[11px]"
        >
          {syllabusTitle}
        </Link>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {NAV_ITEMS.map(({ to, label, icon: Icon, badge }) => (
          <NavLink
            key={to}
            to={to}
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
                isActive
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-300 border-l-4 border-blue-800 dark:border-blue-400 pl-2"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70"
              }`
            }
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </span>
            {badge && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold shrink-0">
                {badge}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2 min-w-0">
            {user?.avatarUrl && (
              <img
                src={user.avatarUrl}
                alt={user?.name || "Profile"}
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
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/50 transition"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        <SidebarContent />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64 max-w-[80vw] h-full z-10">
            <SidebarContent />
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
              aria-label="Open menu"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white truncate">{title}</h1>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              title="Toggle Light / Dark Mode"
            >
              {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
