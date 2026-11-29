/** Responsive, role-specific primary navigation. */

import React, { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  FileCode2,
  GraduationCap,
  LayoutDashboard,
  Users,
  UserRound,
  X,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore.js';

// Each role gets its own grouped menu (one icon set: lucide).
const studentNavigation = [
  { items: [{ label: 'Dashboard', icon: LayoutDashboard, path: '/student/dashboard' }] },
  {
    heading: 'Assessments',
    items: [
      { label: 'All Assessments', icon: ClipboardCheck, path: '/student/assessments' },
      { label: 'Active', icon: Code2, path: '/student/assessments/active' },
      { label: 'Upcoming', icon: CalendarClock, path: '/student/assessments/upcoming' },
      { label: 'Completed', icon: CheckCircle2, path: '/student/assessments/completed' },
    ],
  },
  {
    heading: 'My Work',
    items: [
      { label: 'Submissions', icon: FileCode2, path: '/student/submissions' },
      { label: 'Results', icon: BarChart3, path: '/student/results' },
    ],
  },
  { heading: 'Account', items: [{ label: 'Profile', icon: UserRound, path: '/student/profile' }] },
];

const facultyNavigation = [
  { items: [{ label: 'Dashboard', icon: LayoutDashboard, path: '/faculty/dashboard' }] },
  {
    heading: 'Teaching',
    items: [
      { label: 'Question Bank', icon: BookOpen, path: '/faculty/questions' },
      { label: 'Assessments', icon: ClipboardCheck, path: '/faculty/assessments' },
    ],
  },
  {
    heading: 'Review',
    items: [
      { label: 'Results', icon: BarChart3, path: '/faculty/results' },
      { label: 'Students', icon: Users, path: '/faculty/students' },
    ],
  },
  { heading: 'Account', items: [{ label: 'Profile', icon: UserRound, path: '/faculty/profile' }] },
];

export const Sidebar = ({ isOpen = false, onClose = () => {} }) => {
  const user = useAuthStore((state) => state.user);
  const { pathname } = useLocation();
  const [isDesktop, setIsDesktop] = useState(false);
  const sidebarRef = useRef(null);
  const closeButtonRef = useRef(null);
  const isFaculty = user?.role === 'faculty';
  const navigation = isFaculty ? facultyNavigation : studentNavigation;
  const workspaceLabel = isFaculty ? 'Faculty pages' : 'Student pages';

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    onClose();
  }, [pathname, onClose]);

  useEffect(() => {
    if (!isOpen || isDesktop) return undefined;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !sidebarRef.current) return;

      const focusable = [...sidebarRef.current.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [isOpen, isDesktop, onClose]);

  return (
    <>
      {!isDesktop && isOpen && (
        <button
          type="button"
          className="fixed inset-0 z-40 cursor-default bg-slate-950/45 backdrop-blur-[1px] md:hidden"
          onClick={onClose}
          aria-label="Close navigation menu"
        />
      )}
      <aside
        ref={sidebarRef}
        id="primary-navigation"
        aria-label={`${isFaculty ? 'Faculty' : 'Student'} navigation`}
        aria-hidden={!isDesktop && !isOpen}
        aria-modal={!isDesktop && isOpen ? true : undefined}
        role={!isDesktop && isOpen ? 'dialog' : undefined}
        inert={!isDesktop && !isOpen ? true : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ease-out dark:border-slate-800 dark:bg-slate-900 md:z-40 md:w-64 md:max-w-none md:translate-x-0 md:shadow-none ${isOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-100 px-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-600 text-white shadow-sm">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">Geeta University</p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Assessment Portal</p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-300 dark:hover:bg-slate-800 md:hidden"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* The signed-in name and role live in the header's account menu, so they are not repeated here. */}
        <nav className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label={workspaceLabel}>
          {navigation.map((group, groupIndex) => (
            <div key={group.heading || `group-${groupIndex}`} className="space-y-1">
              {group.heading && (
                <p className="px-3 pb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{group.heading}</p>
              )}
              {group.items.map(({ label, icon: Icon, path }) => (
                <NavLink
                  key={path}
                  to={path}
                  end
                  onClick={onClose}
                  className={({ isActive }) => `group flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 ${isActive ? 'bg-primary-50 font-semibold text-primary-700 dark:bg-primary-950/60 dark:text-primary-300' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'}`}
                >
                  {({ isActive }) => (
                    <>
                      <Icon className={`h-5 w-5 shrink-0 ${isActive ? 'text-primary-600 dark:text-primary-300' : 'text-slate-500 dark:text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'}`} aria-hidden="true" />
                      <span className="truncate">{label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
};

export default Sidebar;
