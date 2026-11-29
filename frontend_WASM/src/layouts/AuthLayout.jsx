/**
 * Authentication Layout
 * Clean, modern split-card background with smooth ambient gradient accents
 * and dedicated theme toggle for accessible contrast.
 */

import React, { useEffect } from 'react';
import { Outlet, Link } from 'react-router-dom';
import { useThemeStore } from '../store/themeStore.js';
import { Moon, Sun, GraduationCap } from 'lucide-react';

const COPYRIGHT_YEAR = new Date().getFullYear();

export const AuthLayout = () => {
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const initializeTheme = useThemeStore((state) => state.initializeTheme);

  useEffect(() => {
    initializeTheme();
  }, [initializeTheme]);

  return (
    <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between relative overflow-x-hidden transition-colors duration-200 ease-out">
      {/* Ambient background decoration */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-primary-500/10 dark:bg-primary-500/20 rounded-full blur-3xl"></div>
      </div>

      {/* Top Bar with Branding & Theme Switcher */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-4 py-4 sm:px-6 sm:py-6 flex items-center justify-between gap-4">
        <Link
          to="/"
          className="flex min-w-0 items-center gap-3 group rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-50 dark:focus-visible:ring-offset-slate-950"
        >
          <div className="w-10 h-10 shrink-0 rounded-xl bg-primary-600 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform duration-200 ease-out">
            <GraduationCap className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="block truncate text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              Geeta University
            </span>
            <span className="block text-xs font-medium text-primary-600 dark:text-primary-400">
              Assessment Portal
            </span>
          </div>
        </Link>

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 ease-out shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? (
            <Sun className="w-5 h-5 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="w-5 h-5 text-slate-600" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* Center Container */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div className="w-full max-w-md">
          <Outlet />
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
        © {COPYRIGHT_YEAR} Geeta University. All rights reserved.
      </footer>
    </div>
  );
};

export default AuthLayout;
