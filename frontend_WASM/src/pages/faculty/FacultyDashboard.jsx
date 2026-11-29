import React, { useEffect, useState } from 'react';
import { Activity, ArrowRight, CheckCircle2, ClipboardList, FileCode2, Gauge, Plus, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Badge, Card, ErrorState, PageHeader, StatCard } from '../../components/Common';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const asList = (data) => Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];

// Same meanings as before: amber = waiting, sky = in progress, emerald = done, rose = failed.
const submissionStatusVariant = {
  pending: 'warning',
  compiling: 'info',
  compiled: 'info',
  executing: 'info',
  completed: 'success',
  failed: 'danger',
};

const FacultyDashboard = () => {
  const [stats, setStats] = useState(null);
  const [recentSubmissions, setRecentSubmissions] = useState([]);
  const [lockedAssignments, setLockedAssignments] = useState([]);
  const [unlockingAssignmentId, setUnlockingAssignmentId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const addNotification = useNotificationStore((state) => state.addNotification);

  useEffect(() => {
    const controller = new AbortController();
    const loadDashboard = async () => {
      setLoading(true);
      setError('');
      const [statsResult, submissionsResult, lockedAssignmentsResult] = await Promise.allSettled([
        api.get(config.api.endpoints.assessments.statistics, { signal: controller.signal }),
        api.get(config.api.endpoints.results.facultyOverview, {
          params: { page_size: 5 },
          signal: controller.signal,
        }),
        api.get(config.api.endpoints.assessments.lockedAssignments, {
          params: { page_size: 100 },
          signal: controller.signal,
        }),
      ]);
      if (controller.signal.aborted) return;

      if (statsResult.status === 'fulfilled') setStats(statsResult.value.data || {});
      else {
        const message = statsResult.reason?.response?.data?.detail || 'Could not load faculty statistics.';
        setError(message);
        addNotification(message, 'error');
      }

      if (submissionsResult.status === 'fulfilled') {
        setRecentSubmissions(asList(submissionsResult.value.data));
      } else {
        addNotification('Recent submissions could not be loaded.', 'warning');
      }
      if (lockedAssignmentsResult.status === 'fulfilled') {
        setLockedAssignments(asList(lockedAssignmentsResult.value.data));
      } else {
        addNotification('Coding locks could not be loaded.', 'warning');
      }
      setLoading(false);
    };
    loadDashboard();
    return () => controller.abort();
  }, [addNotification, reloadKey]);

  const removeCodingLock = async (assignmentId) => {
    setUnlockingAssignmentId(assignmentId);
    try {
      await api.post(config.api.endpoints.assessments.clearCheatingFlag(assignmentId));
      setLockedAssignments((current) => current.filter((assignment) => assignment.id !== assignmentId));
      addNotification('Coding lock removed and this assessment warning count reset to zero.', 'success');
    } catch (errorDetails) {
      const message = errorDetails.response?.data?.error
        || errorDetails.response?.data?.detail
        || errorDetails.response?.data?.message
        || `Could not remove the coding lock${errorDetails.response?.status ? ` (HTTP ${errorDetails.response.status})` : errorDetails.message ? `: ${errorDetails.message}` : '.'}`;
      addNotification(message, 'error');
    } finally {
      setUnlockingAssignmentId(null);
    }
  };

  const metrics = [
    { label: 'Assessments', value: stats?.total_assessments ?? 0, icon: ClipboardList, tone: 'primary' },
    { label: 'Active Now', value: stats?.active_assessments ?? 0, icon: Activity, tone: 'success' },
    { label: 'Assigned Students', value: stats?.total_students ?? 0, icon: Users, tone: 'info' },
    { label: 'Submissions', value: stats?.total_submissions ?? 0, icon: FileCode2, tone: 'info' },
    { label: 'Average Score', value: `${Number(stats?.average_score ?? 0).toFixed(1)}%`, icon: Gauge, tone: 'primary' },
    { label: 'Acceptance Rate', value: `${Number(stats?.acceptance_rate ?? 0).toFixed(1)}%`, icon: CheckCircle2, tone: 'success' },
  ];
  const lockReason = (assignment) => (assignment.cheating_flag_reason === 'high_code_writing_speed'
    ? `Typing speed ${Math.round(assignment.cheating_flag_speed_wpm || 0)} WPM`
    : ['rapid_code_insertion', 'bulk_code_insertion'].includes(assignment.cheating_flag_reason)
      ? `Code inserted at ${(Number(assignment.cheating_flag_words_per_second) || 0).toFixed(1)} words per second`
      : `Rule break: ${String(assignment.cheating_flag_reason || 'integrity check').replaceAll('_', ' ')}`);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome${user?.first_name ? `, ${user.first_name}` : ''}`}
        actions={(
          <>
            <Button variant="outline" icon={RefreshCw} onClick={() => setReloadKey((current) => current + 1)} loading={loading}>Refresh</Button>
            <Button variant="primary" icon={Plus} onClick={() => navigate('/faculty/assessments/create')}>Create Assessment</Button>
          </>
        )}
      />

      {error && <ErrorState message={error} onRetry={() => setReloadKey((current) => current + 1)} />}

      {/* First thing to act on: students whose coding window is locked. Shown only when there are any. */}
      {lockedAssignments.length > 0 && (
        <Card className="space-y-4 border-rose-200 dark:border-rose-900">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900 dark:text-white">
            <ShieldAlert className="h-5 w-5 text-rose-600 dark:text-rose-300" aria-hidden="true" />
            Locked Coding Screens
            <Badge variant="danger">{lockedAssignments.length}</Badge>
          </h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {lockedAssignments.map((assignment) => (
              <li key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-60">
                  <p className="truncate font-semibold text-slate-900 dark:text-white">{assignment.student_name || assignment.student_email || 'Student'}</p>
                  <p className="truncate text-sm text-slate-600 dark:text-slate-300">{assignment.assessment_title || 'Assessment'} · {lockReason(assignment)}</p>
                </div>
                <Button size="sm" variant="outline" loading={unlockingAssignmentId === assignment.id} onClick={() => removeCodingLock(assignment.id)}>
                  Remove Lock
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Faculty statistics">
        {metrics.map((metric) => (
          <StatCard key={metric.label} label={metric.label} value={loading ? '—' : metric.value} icon={metric.icon} tone={metric.tone} />
        ))}
      </section>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Recent Submissions</h2>
          <Button variant="outline" size="sm" onClick={() => navigate('/faculty/results')}>View All Results<ArrowRight size={16} /></Button>
        </div>

        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Five most recent student submissions</caption>
            <thead className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              <tr><th scope="col" className="px-4 py-3">Student</th><th scope="col" className="px-4 py-3">Assessment / Question</th><th scope="col" className="px-4 py-3">Status</th><th scope="col" className="px-4 py-3">Verdict</th><th scope="col" className="px-4 py-3 text-right">Marks</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan="5" className="px-4 py-8"><LoadingSpinner label="Loading recent submissions…" /></td></tr>
              ) : recentSubmissions.length ? recentSubmissions.map((submission) => (
                <tr key={submission.submission_id} className="text-slate-700 dark:text-slate-200">
                  <td className="max-w-[14rem] px-4 py-3"><p className="truncate font-medium">{submission.student_name || 'Student'}</p><p className="truncate text-xs text-slate-500 dark:text-slate-400">{submission.student_email}</p></td>
                  <td className="max-w-[16rem] px-4 py-3"><p className="truncate font-medium">{submission.assessment_title}</p><p className="truncate text-xs text-slate-500 dark:text-slate-400">Q{submission.question_order}: {submission.question_title}</p></td>
                  <td className="px-4 py-3"><Badge variant={submissionStatusVariant[submission.status] || 'primary'}>{submission.status_display || submission.status}</Badge></td>
                  <td className="whitespace-nowrap px-4 py-3 capitalize">{(submission.verdict || '—').replaceAll('_', ' ')}</td>
                  <td className="px-4 py-3 text-right">{submission.marks_obtained ?? '—'}</td>
                </tr>
              )) : (
                <tr><td colSpan="5" className="px-4 py-8 text-center text-slate-600 dark:text-slate-400">No submissions yet. They appear here as soon as students submit code.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};

export default FacultyDashboard;
