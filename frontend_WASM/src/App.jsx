/** Application route tree. */

import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuthStore } from './store/authStore.js';
import { useThemeStore } from './store/themeStore.js';
import ToastContainer from './components/Toast.jsx';
import MobileOSBlocked, { isMobileOSBlocked } from './components/MobileOSBlocked.jsx';
import ProtectedRoute from './utils/ProtectedRoute.jsx';
import LoadingSpinner from './components/LoadingSpinner.jsx';

import AuthLayout from './layouts/AuthLayout.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import CodingLayout from './layouts/CodingLayout.jsx';
import StudentPortalProtection from './layouts/StudentPortalProtection.jsx';

import LoginPage from './pages/LoginPage.jsx';
import RegisterPage from './pages/RegisterPage.jsx';
import VerifyOTPPage from './pages/VerifyOTPPage.jsx';
import ForgotPasswordPage from './pages/ForgotPasswordPage.jsx';
import ResetPasswordPage from './pages/ResetPasswordPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

// Pages after sign-in load on demand, so the sign-in screen stays small and
// the code editor (Monaco) only downloads when an assessment is opened.
const StudentDashboard = lazy(() => import('./pages/student/StudentDashboard.jsx'));
const StudentSubmissionsPage = lazy(() => import('./pages/student/StudentSubmissionsPage.jsx'));
const StudentResultsPage = lazy(() => import('./pages/student/StudentResultsPage.jsx'));
const StudentAssessmentDetailsPage = lazy(() => import('./pages/student/StudentAssessmentDetailsPage.jsx'));
const AssessmentAttemptPage = lazy(() => import('./pages/student/AssessmentAttemptPage.jsx'));

const FacultyDashboard = lazy(() => import('./pages/faculty/FacultyDashboard.jsx'));
const QuestionBankPage = lazy(() => import('./pages/faculty/QuestionBankPage.jsx'));
const CreateQuestionPage = lazy(() => import('./pages/faculty/CreateQuestionPage.jsx'));
const AssessmentsPage = lazy(() => import('./pages/faculty/AssessmentsPage.jsx'));
const AssessmentDetailsPage = lazy(() => import('./pages/faculty/AssessmentDetailsPage.jsx'));
const CreateAssessmentPage = lazy(() => import('./pages/faculty/CreateAssessmentPage.jsx'));
const AssessmentEditPage = lazy(() => import('./pages/faculty/AssessmentEditPage.jsx'));
const ResultsPage = lazy(() => import('./pages/faculty/ResultsPage.jsx'));
const StudentAccessPage = lazy(() => import('./pages/faculty/StudentAccessPage.jsx'));
const FacultyProfilePage = lazy(() => import('./pages/faculty/FacultyProfilePage.jsx'));

export function App() {
  useEffect(() => {
    if (isMobileOSBlocked) return;
    useAuthStore.getState().initialize();
    useThemeStore.getState().initializeTheme();
  }, []);

  if (isMobileOSBlocked) return <MobileOSBlocked />;

  return (
    <>
      <BrowserRouter>
        <Suspense fallback={<LoadingSpinner size="lg" fullScreen label="Loading page…" />}>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />

          <Route element={<ProtectedRoute guestOnly><AuthLayout /></ProtectedRoute>}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verify-otp" element={<VerifyOTPPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
          </Route>

          <Route element={<ProtectedRoute requiredRole="student"><StudentPortalProtection /></ProtectedRoute>}>
            <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
              <Route path="/dashboard" element={<StudentDashboard />} />
              <Route path="/student/dashboard" element={<StudentDashboard />} />
              <Route path="/student/assessments" element={<StudentDashboard />} />
              <Route path="/student/assessments/active" element={<StudentDashboard filter="active" />} />
              <Route path="/student/assessments/upcoming" element={<StudentDashboard filter="upcoming" />} />
              <Route path="/student/assessments/completed" element={<StudentDashboard filter="completed" />} />
              <Route path="/student/assessments/:id" element={<StudentAssessmentDetailsPage />} />
              <Route path="/student/submissions" element={<StudentSubmissionsPage />} />
              <Route path="/student/results" element={<StudentResultsPage />} />
              <Route path="/student/profile" element={<FacultyProfilePage />} />
            </Route>
            <Route element={<CodingLayout />}>
              <Route path="/assessment/:id" element={<AssessmentAttemptPage />} />
            </Route>
          </Route>

          <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route element={<ProtectedRoute requiredRole="faculty" />}>
              <Route path="/faculty/dashboard" element={<FacultyDashboard />} />
              <Route path="/faculty/questions" element={<QuestionBankPage />} />
              <Route path="/faculty/questions/create" element={<CreateQuestionPage />} />
              <Route path="/faculty/questions/:id/edit" element={<CreateQuestionPage />} />
              <Route path="/faculty/assessments" element={<AssessmentsPage />} />
              <Route path="/faculty/assessments/create" element={<CreateAssessmentPage />} />
              <Route path="/faculty/assessments/:id" element={<AssessmentDetailsPage />} />
              <Route path="/faculty/assessments/:id/edit" element={<AssessmentEditPage />} />
              <Route path="/faculty/results" element={<ResultsPage />} />
              <Route path="/faculty/students" element={<StudentAccessPage />} />
              <Route path="/faculty/profile" element={<FacultyProfilePage />} />
            </Route>
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
      <ToastContainer />
    </>
  );
}

export default App;
