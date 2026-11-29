/** Authentication and role-aware route gate. */

import React from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore.js';
import LoadingSpinner from '../components/LoadingSpinner.jsx';

const getHomePath = (role) => {
  if (role === 'faculty') return '/faculty/dashboard';
  if (role === 'student') return '/student/dashboard';
  return '/login';
};

export const ProtectedRoute = ({ children, requiredRole = null, guestOnly = false }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const loading = useAuthStore((state) => state.loading);
  const user = useAuthStore((state) => state.user);
  const location = useLocation();
  const content = children || <Outlet />;

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 dark:bg-slate-950">
        <LoadingSpinner size="lg" label="Loading your session…" />
      </div>
    );
  }

  if (guestOnly) {
    if (!isAuthenticated) return content;

    const requestedPath = location.state?.from?.pathname;
    const requestedRole = requestedPath?.startsWith('/faculty/')
      ? 'faculty'
      : requestedPath?.startsWith('/student/') || requestedPath?.startsWith('/assessment/')
        ? 'student'
        : null;
    const canReturnToPath = requestedPath && requestedPath !== '/dashboard' && (!requestedRole || requestedRole === user?.role);
    return <Navigate to={canReturnToPath ? requestedPath : getHomePath(user?.role)} replace />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requiredRole && user.role !== requiredRole) {
    // Say plainly that this page belongs to another role, instead of silently
    // redirecting, and offer the way back to the user's own dashboard.
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 dark:bg-slate-950" role="alert">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-300 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">This page is not for your role</h1>
          <p className="text-base text-slate-600 dark:text-slate-400">
            This page is for {requiredRole === 'faculty' ? 'faculty' : 'students'} only. You are signed in as {user.role === 'faculty' ? 'faculty' : 'a student'}.
          </p>
          <Link
            to={getHomePath(user.role)}
            replace
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary-600 px-4 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
          >
            Go to My Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return content;
};

export default ProtectedRoute;
