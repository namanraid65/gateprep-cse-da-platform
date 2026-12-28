import React, { Suspense, lazy, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import ErrorBoundary from "./components/ErrorBoundary";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";

// Route-level code splitting keeps /login and /register fast and defers Recharts/KaTeX/admin code
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const PracticePage = lazy(() => import("./pages/PracticePage"));
const MockTestsPage = lazy(() => import("./pages/MockTestsPage"));
const PyqPapersPage = lazy(() => import("./pages/PyqPapersPage"));
const CustomTestPage = lazy(() => import("./pages/CustomTestPage"));
const ExamCbtPage = lazy(() => import("./pages/ExamCbtPage"));
const ResultReviewPage = lazy(() => import("./pages/ResultReviewPage"));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const HistoryPage = lazy(() => import("./pages/HistoryPage"));
const BookmarksPage = lazy(() => import("./pages/BookmarksPage"));
const QuestionBankPage = lazy(() => import("./pages/QuestionBankPage"));
const AdaptiveTestPage = lazy(() => import("./pages/AdaptiveTestPage"));
const AiTutorPage = lazy(() => import("./pages/AiTutorPage"));
const StudyPlannerPage = lazy(() => import("./pages/StudyPlannerPage"));
const SyllabusSettingsPage = lazy(() => import("./pages/SyllabusSettingsPage"));
const TrendsAnalysisPage = lazy(() => import("./pages/TrendsAnalysisPage"));
const MistakeNotebookPage = lazy(() => import("./pages/MistakeNotebookPage"));
const FormulaBookPage = lazy(() => import("./pages/FormulaBookPage"));
const FeedbackPage = lazy(() => import("./pages/FeedbackPage"));
const AdminDashboardPage = lazy(() => import("./pages/AdminDashboardPage"));

const ROUTE_META = {
  "/login": { title: "Sign In — GATEPrep GATE CSE 2027", public: true },
  "/register": { title: "Create Account — GATEPrep GATE CSE 2027", public: true },
  "/dashboard": { title: "Dashboard — GATEPrep" },
  "/practice": { title: "Practice Tests — GATEPrep" },
  "/mock-tests": { title: "Full Mock Tests — GATEPrep" },
  "/pyqs": { title: "Previous Year Questions — GATEPrep" },
  "/custom-test": { title: "Custom Test Generator — GATEPrep" },
  "/analytics": { title: "Performance Analytics — GATEPrep" },
  "/history": { title: "Test History — GATEPrep" },
  "/mistakes": { title: "Mistake Notebook — GATEPrep" },
  "/formula-book": { title: "Formula & Notes — GATEPrep" },
  "/bookmarks": { title: "Bookmarked Questions — GATEPrep" },
  "/question-bank": { title: "Question Bank — GATEPrep" },
  "/adaptive-test": { title: "Adaptive ML Test — GATEPrep" },
  "/ai-tutor": { title: "AI GATE Tutor — GATEPrep" },
  "/study-planner": { title: "Study Planner — GATEPrep" },
  "/trends": { title: "5-Year PYQ Trends — GATEPrep" },
  "/syllabus": { title: "Syllabus Tracker — GATEPrep" },
  "/feedback": { title: "Beta Feedback — GATEPrep" },
  "/admin": { title: "Admin Console — GATEPrep" },
};

function RouteMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    const exact = ROUTE_META[pathname];
    const title = exact?.title
      || (pathname.startsWith("/exam/") ? "GATE CBT Examination — GATEPrep"
        : pathname.startsWith("/result/") ? "Result & Solutions — GATEPrep"
          : "GATEPrep — GATE CSE 2027 CBT Examination Platform");
    document.title = title;

    let robots = document.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement("meta");
      robots.setAttribute("name", "robots");
      document.head.appendChild(robots);
    }
    robots.setAttribute("content", exact?.public ? "index, follow" : "noindex, nofollow");
  }, [pathname]);
  return null;
}

function PageLoader({ label = "Loading view..." }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm font-medium text-slate-600 dark:text-slate-300"
    >
      <div className="flex items-center gap-2.5">
        <span className="w-4 h-4 rounded-full border-2 border-blue-900 border-t-transparent dark:border-blue-400 animate-spin" />
        <span>{label}</span>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader label="Loading GATEPrep..." />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ErrorBoundary>
          <BrowserRouter>
            <RouteMeta />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />

                <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
                <Route path="/practice" element={<ProtectedRoute><PracticePage /></ProtectedRoute>} />
                <Route path="/mocks" element={<Navigate to="/mock-tests" replace />} />
                <Route path="/mock-tests" element={<ProtectedRoute><MockTestsPage /></ProtectedRoute>} />
                <Route path="/pyqs" element={<ProtectedRoute><PyqPapersPage /></ProtectedRoute>} />
                <Route path="/custom-test" element={<ProtectedRoute><CustomTestPage /></ProtectedRoute>} />
                <Route path="/exam/:attemptId" element={<ProtectedRoute><ExamCbtPage /></ProtectedRoute>} />
                <Route path="/result/:attemptId" element={<ProtectedRoute><ResultReviewPage /></ProtectedRoute>} />
                <Route path="/analytics" element={<ProtectedRoute><AnalyticsPage /></ProtectedRoute>} />
                <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
                <Route path="/mistakes" element={<ProtectedRoute><MistakeNotebookPage /></ProtectedRoute>} />
                <Route path="/formula-book" element={<ProtectedRoute><FormulaBookPage /></ProtectedRoute>} />
                <Route path="/formulas" element={<Navigate to="/formula-book" replace />} />
                <Route path="/bookmarks" element={<ProtectedRoute><BookmarksPage /></ProtectedRoute>} />
                <Route path="/questions" element={<Navigate to="/question-bank" replace />} />
                <Route path="/question-bank" element={<ProtectedRoute><QuestionBankPage /></ProtectedRoute>} />
                <Route path="/adaptive" element={<Navigate to="/adaptive-test" replace />} />
                <Route path="/adaptive-test" element={<ProtectedRoute><AdaptiveTestPage /></ProtectedRoute>} />
                <Route path="/ai-tutor" element={<ProtectedRoute><AiTutorPage /></ProtectedRoute>} />
                <Route path="/planner" element={<Navigate to="/study-planner" replace />} />
                <Route path="/study-planner" element={<ProtectedRoute><StudyPlannerPage /></ProtectedRoute>} />
                <Route path="/trends" element={<ProtectedRoute><TrendsAnalysisPage /></ProtectedRoute>} />
                <Route path="/syllabus" element={<ProtectedRoute><SyllabusSettingsPage /></ProtectedRoute>} />
                <Route path="/feedback" element={<ProtectedRoute><FeedbackPage /></ProtectedRoute>} />
                <Route path="/admin" element={<ProtectedRoute><AdminDashboardPage /></ProtectedRoute>} />

                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ErrorBoundary>
      </AuthProvider>
    </ThemeProvider>
  );
}
