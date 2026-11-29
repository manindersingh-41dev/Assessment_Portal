import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, LockKeyhole, RefreshCw, ShieldAlert, ShieldCheck, UnlockKeyhole, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Badge, Card, CardTitle, EmptyState, ErrorState, PageHeader, PaginationBar, SearchInput, StatCard } from '../../components/Common';
import { ConfirmDialog } from '../../components/Modal';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const getList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

const formatLastLogin = (value) => {
  if (!value) return 'Never signed in';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const StudentAccessPage = () => {
  const pageSize = 50;
  const [students, setStudents] = useState([]);
  const [lockedAssignments, setLockedAssignments] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    count: 0,
    next: null,
    previous: null,
    summary: {},
  });
  const [search, setSearch] = useState('');
  const [lockFilter, setLockFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('name');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pendingStudentId, setPendingStudentId] = useState(null);
  const [pendingCodingLockId, setPendingCodingLockId] = useState(null);
  const [unlockCandidate, setUnlockCandidate] = useState(null);
  const addNotification = useNotificationStore((state) => state.addNotification);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    try {
      const [studentsResult, lockedAssignmentsResult] = await Promise.allSettled([
        api.get(config.api.endpoints.users.studentsList, {
          params: {
            include_summary: 'true',
            page,
            page_size: pageSize,
            search,
            locked_only: lockFilter === 'locked' ? 'true' : undefined,
            sort: sortOrder,
          },
        }),
        api.get(config.api.endpoints.assessments.lockedAssignments, {
          params: { page_size: 100 },
        }),
      ]);
      if (studentsResult.status === 'rejected') throw studentsResult.reason;
      const data = studentsResult.value.data || {};
      setStudents(getList(data));
      setPagination({
        count: data.count ?? getList(data).length,
        next: data.next ?? null,
        previous: data.previous ?? null,
        summary: data.summary || {},
      });
      if (lockedAssignmentsResult.status === 'fulfilled') {
        setLockedAssignments(getList(lockedAssignmentsResult.value.data));
      } else {
        setLockedAssignments([]);
        addNotification('Locked assessment sessions could not be loaded.', 'warning');
      }
      setLoadError('');
    } catch (error) {
      const message = error.response?.data?.detail || 'Failed to load students.';
      setLoadError(message);
      addNotification(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [addNotification, lockFilter, page, pageSize, search, sortOrder]);

  useEffect(() => {
    const timeout = window.setTimeout(loadStudents, search ? 250 : 0);
    return () => window.clearTimeout(timeout);
  }, [loadStudents]);

  const filteredStudents = students;
  const activeStudentCount = pagination.summary.active_students ?? pagination.count;
  const lockedCount = pagination.summary.login_locked_students ?? 0;
  const scoredStudentCount = pagination.summary.scored_students ?? 0;

  // Runs after the person confirms in the "Clear Login Lock" dialog.
  const clearLoginLock = async (student) => {
    setPendingStudentId(student.id);
    try {
      const response = await api.post(
        config.api.endpoints.users.clearLoginLock(student.id)
      );
      setStudents((current) => (
        lockFilter === 'locked'
          ? current.filter((item) => item.id !== student.id)
          : current.map((item) => (
            item.id === student.id ? { ...item, login_locked: false } : item
          ))
      ));
      if (lockFilter === 'locked' && student.login_locked) {
        setPagination((current) => ({
          ...current,
          count: Math.max(current.count - 1, 0),
        }));
      }
      if (student.login_locked) {
        setPagination((current) => ({
          ...current,
          summary: {
            ...current.summary,
            login_locked_students: Math.max(
              (current.summary.login_locked_students || 0) - 1,
              0,
            ),
          },
        }));
      }
      const clearedAttempts = response.data?.cleared_attempts ?? 0;
      const message = clearedAttempts
        ? `Cleared ${clearedAttempts} recent failed login attempt${clearedAttempts === 1 ? '' : 's'} for ${student.email}.`
        : `No recent failed login attempts needed clearing for ${student.email}.`;
      addNotification(message, 'success');
    } catch (error) {
      const message = error.response?.data?.detail || 'Could not clear the student login lock.';
      addNotification(message, 'error');
    } finally {
      setPendingStudentId(null);
      setUnlockCandidate(null);
    }
  };

  const removeCodingLock = async (assignment) => {
    setPendingCodingLockId(assignment.id);
    try {
      await api.post(config.api.endpoints.assessments.clearCheatingFlag(assignment.id));
      setLockedAssignments((current) => current.filter((item) => item.id !== assignment.id));
      addNotification('Coding lock removed and this assessment warning count reset to zero.', 'success');
    } catch (error) {
      const message = error.response?.data?.error
        || error.response?.data?.detail
        || error.response?.data?.message
        || `Could not remove the coding lock${error.response?.status ? ` (HTTP ${error.response.status})` : error.message ? `: ${error.message}` : '.'}`;
      addNotification(message, 'error');
    } finally {
      setPendingCodingLockId(null);
    }
  };

  const trimmedSearch = search.trim();
  const clearSearch = () => {
    setPage(1);
    setSearch('');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        actions={(
          <Button className="whitespace-nowrap" variant="outline" icon={RefreshCw} loading={loading} onClick={loadStudents}>
            Refresh List
          </Button>
        )}
      >
        <SearchInput
          id="students-search"
          label="Search students"
          placeholder="Search name, email, roll number or department"
          className="w-full flex-1 basis-72"
          value={search}
          onChange={(value) => {
            setPage(1);
            setSearch(value);
          }}
        />
        <div className="w-full sm:w-48">
          <Input as="select" aria-label="Filter students by login status" value={lockFilter}
            onChange={(event) => {
              setPage(1);
              setLockFilter(event.target.value);
            }}>
            <option value="all">All Students</option>
            <option value="locked">Login Locked Only</option>
          </Input>
        </div>
        <div className="w-full sm:w-56">
          <Input as="select" aria-label="Sort students" value={sortOrder}
            onChange={(event) => {
              setPage(1);
              setSortOrder(event.target.value);
            }}>
            <option value="name">Sort by Name</option>
            <option value="score_high">Highest Average Score</option>
            <option value="score_low">Lowest Average Score</option>
          </Input>
        </div>
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-3 *:min-w-0">
        <StatCard label="Active Students" value={activeStudentCount} icon={Users} tone="primary" />
        <StatCard label="Login Locked" value={lockedCount} icon={LockKeyhole} tone="danger" />
        <StatCard label="Students with Graded Results" value={scoredStudentCount} icon={GraduationCap} tone="success" />
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <CardTitle>Locked Coding Sessions</CardTitle>
          {!loading && <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">{lockedAssignments.length} locked</p>}
        </div>
        {loading ? (
          <div className="py-4"><LoadingSpinner size="md" label="Loading locked sessions…" /></div>
        ) : lockedAssignments.length ? (
          <ul className="space-y-2">
            {lockedAssignments.map((assignment) => {
              const studentLabel = assignment.student_name || assignment.student_email || 'Student';
              return (
                <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/50 dark:bg-rose-950/20">
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex min-w-0 items-center gap-2 font-semibold text-slate-900 dark:text-white">
                      <ShieldAlert size={16} className="shrink-0 text-rose-600 dark:text-rose-300" aria-hidden="true" />
                      <span className="truncate" title={studentLabel}>{studentLabel}</span>
                    </p>
                    <p className="truncate text-slate-700 dark:text-slate-300">{assignment.assessment_title || 'Assessment'}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {assignment.cheating_flag_reason === 'high_code_writing_speed'
                        ? `Code-writing speed: ${Math.round(assignment.cheating_flag_speed_wpm || 0)} WPM`
                        : ['rapid_code_insertion', 'bulk_code_insertion'].includes(assignment.cheating_flag_reason)
                          ? `Code insertion rate: ${(Number(assignment.cheating_flag_words_per_second) || 0).toFixed(1)} words/second`
                        : `Rule break: ${String(assignment.cheating_flag_reason || 'integrity check').replaceAll('_', ' ')}`}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={UnlockKeyhole}
                    loading={pendingCodingLockId === assignment.id}
                    disabled={pendingCodingLockId !== null && pendingCodingLockId !== assignment.id}
                    onClick={() => removeCodingLock(assignment)}
                    aria-label={`Remove coding lock for ${studentLabel}`}
                  >
                    Remove Coding Lock
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon={ShieldCheck} title="No locked coding sessions" />
        )}
      </Card>

      <Card className="space-y-4">
        <CardTitle>All Students</CardTitle>
        {loading ? (
          <div className="py-12"><LoadingSpinner size="lg" label="Loading students…" /></div>
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={loadStudents} />
        ) : filteredStudents.length === 0 ? (
          trimmedSearch ? (
            <EmptyState
              icon={Users}
              title={`No results for "${trimmedSearch}"`}
              action={<Button variant="outline" onClick={clearSearch}>Clear Search</Button>}
            />
          ) : lockFilter === 'locked' ? (
            <EmptyState
              icon={ShieldCheck}
              title="No students have a login lock"
              action={<Button variant="outline" onClick={() => { setPage(1); setLockFilter('all'); }}>Show All Students</Button>}
            />
          ) : (
            <EmptyState icon={Users} title="No students yet" description="Students appear here after they register." />
          )
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[1120px] text-left text-sm">
              <caption className="sr-only">Students, with average score, assessment progress and login status</caption>
              <thead>
                <tr className="border-y border-slate-100 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  <th scope="col" className="px-4 py-3 font-semibold">Student</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Profile</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Average Score</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Submitted</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Last Login</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Login Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Access</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((student) => {
                  const name = [student.first_name, student.last_name].filter(Boolean).join(' ') || 'Student';
                  const profileLine = [student.department, student.year_of_study ? `Year ${student.year_of_study}` : null].filter(Boolean).join(' · ');
                  return (
                    <tr key={student.id} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                      <td className="px-4 py-4 font-medium text-slate-900 dark:text-white">
                        <span className="block max-w-[16rem] truncate" title={name}>{name}</span>
                        <a href={`mailto:${student.email}`} className="mt-1 block max-w-[16rem] truncate text-xs font-normal text-primary-700 hover:underline dark:text-primary-300" title={student.email}>
                          {student.email}
                        </a>
                      </td>
                      <td className="px-4 py-4 text-slate-700 dark:text-slate-300">
                        <p className="max-w-[14rem] truncate">{student.roll_number || '—'}</p>
                        <p className="mt-1 max-w-[14rem] truncate text-xs text-slate-600 dark:text-slate-400" title={profileLine}>{profileLine || '—'}</p>
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums">
                        {student.average_score == null ? (
                          <span className="text-slate-600 dark:text-slate-400">—</span>
                        ) : (
                          <>
                            <p className="font-semibold text-slate-900 dark:text-white">{Number(student.average_score).toFixed(1)}%</p>
                            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                              {student.graded_assessment_count} graded{student.missed_assessment_count > 0 ? ` · ${student.missed_assessment_count} missed` : ''}
                            </p>
                          </>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {student.completed_assessment_count ?? 0} of {student.assigned_assessment_count ?? 0}
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-700 dark:text-slate-300">
                        {formatLastLogin(student.last_login)}
                      </td>
                      <td className="px-4 py-4">
                        <Badge variant={student.login_locked ? 'danger' : 'success'}>
                          {student.login_locked ? 'Locked' : 'No lock'}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 text-right">
                        {student.login_locked ? (
                          <Button
                            variant="outline"
                            size="sm"
                            icon={UnlockKeyhole}
                            loading={pendingStudentId === student.id}
                            disabled={pendingStudentId !== null && pendingStudentId !== student.id}
                            onClick={() => setUnlockCandidate(student)}
                            aria-label={`Clear login lock for ${name}`}
                          >
                            Clear Login Lock
                          </Button>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !loadError && filteredStudents.length > 0 && (
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Average score counts graded results, and missed assessments as 0% after their deadline. Upcoming and ungraded assessments are not counted.
          </p>
        )}
        {!loadError && pagination.count > 0 && (
          <PaginationBar
            className="border-t border-slate-100 pt-4 dark:border-slate-800"
            page={page}
            pageSize={pageSize}
            total={pagination.count}
            onPrevious={() => {
              if (!pagination.previous || loading) return;
              setPage((current) => Math.max(current - 1, 1));
            }}
            onNext={() => {
              if (!pagination.next || loading) return;
              setPage((current) => current + 1);
            }}
          />
        )}
      </Card>

      <ConfirmDialog
        isOpen={Boolean(unlockCandidate)}
        title="Clear Login Lock"
        confirmLabel="Clear Login Lock"
        busyLabel="Clearing…"
        tone="primary"
        busy={pendingStudentId !== null}
        onConfirm={() => unlockCandidate && clearLoginLock(unlockCandidate)}
        onCancel={() => setUnlockCandidate(null)}
      >
        <p>
          This clears recent failed login attempts for <span className="break-all font-semibold text-slate-900 dark:text-white">{unlockCandidate?.email}</span> and lets them try signing in again.
        </p>
        <p>The cleared attempts can't be restored.</p>
      </ConfirmDialog>
    </div>
  );
};

export default StudentAccessPage;
