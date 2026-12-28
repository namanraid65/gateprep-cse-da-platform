import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import PracticePage from "./pages/PracticePage";
import MockTestsPage from "./pages/MockTestsPage";
import PyqPapersPage from "./pages/PyqPapersPage";
import CustomTestPage from "./pages/CustomTestPage";
import ExamCbtPage from "./pages/ExamCbtPage";
import ResultReviewPage from "./pages/ResultReviewPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import HistoryPage from "./pages/HistoryPage";
import BookmarksPage from "./pages/BookmarksPage";
import QuestionBankPage from "./pages/QuestionBankPage";
import AdaptiveTestPage from "./pages/AdaptiveTestPage";
import AiTutorPage from "./pages/AiTutorPage";
import StudyPlannerPage from "./pages/StudyPlannerPage";
import SyllabusSettingsPage from "./pages/SyllabusSettingsPage";
import TrendsAnalysisPage from "./pages/TrendsAnalysisPage";
import MistakeNotebookPage from "./pages/MistakeNotebookPage";

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm font-medium text-slate-500">
        Loading GATEPrep...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />

            <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
            <Route path="/practice" element={<ProtectedRoute><PracticePage /></ProtectedRoute>} />
            <Route path="/mock-tests" element={<ProtectedRoute><MockTestsPage /></ProtectedRoute>} />
            <Route path="/pyqs" element={<ProtectedRoute><PyqPapersPage /></ProtectedRoute>} />
            <Route path="/custom-test" element={<ProtectedRoute><CustomTestPage /></ProtectedRoute>} />
            <Route path="/exam/:attemptId" element={<ProtectedRoute><ExamCbtPage /></ProtectedRoute>} />
            <Route path="/result/:attemptId" element={<ProtectedRoute><ResultReviewPage /></ProtectedRoute>} />
            <Route path="/analytics" element={<ProtectedRoute><AnalyticsPage /></ProtectedRoute>} />
            <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
            <Route path="/mistakes" element={<ProtectedRoute><MistakeNotebookPage /></ProtectedRoute>} />
            <Route path="/bookmarks" element={<ProtectedRoute><BookmarksPage /></ProtectedRoute>} />
            <Route path="/question-bank" element={<ProtectedRoute><QuestionBankPage /></ProtectedRoute>} />
            <Route path="/adaptive-test" element={<ProtectedRoute><AdaptiveTestPage /></ProtectedRoute>} />
            <Route path="/ai-tutor" element={<ProtectedRoute><AiTutorPage /></ProtectedRoute>} />
            <Route path="/study-planner" element={<ProtectedRoute><StudyPlannerPage /></ProtectedRoute>} />
            <Route path="/trends" element={<ProtectedRoute><TrendsAnalysisPage /></ProtectedRoute>} />
            <Route path="/syllabus" element={<ProtectedRoute><SyllabusSettingsPage /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
