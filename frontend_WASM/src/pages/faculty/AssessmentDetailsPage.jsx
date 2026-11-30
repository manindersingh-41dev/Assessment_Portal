import React, { useCallback, useEffect, useState } from 'react';
import { Award, ClipboardList, Clock3, FileQuestion, Pencil, SearchX, ShieldAlert, Users } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Alert, Badge, Breadcrumbs, Card, CardTitle, EmptyState, ErrorState, PageHeader, StatCard } from '../../components/Common';
import { ConfirmDialog } from '../../components/Modal';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const endpoints = config.api.endpoints;

const statusVariant = (status) => ({
  active: 'success',
  scheduled: 'info',
  draft: 'warning',
  closed: 'primary',
  archived: 'primary',
}[status] || 'primary');

const dateLabel = (value) => {
  if (!value) return 'Not scheduled';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not scheduled' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const AssessmentDetailsPage = () => {
  const [assessment, setAssessment] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [totalAssignments, setTotalAssignments] = useState(0);
  const [assignmentPage, setAssignmentPage] = useState(1);
  const [hasMoreAssignments, setHasMoreAssignments] = useState(false);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [reopeningWindow, setReopeningWindow] = useState(false);
  const [retryingNotificationId, setRetryingNotificationId] = useState(null);
  const [unlockingAssignmentId, setUnlockingAssignmentId] = useState(null);
  const [clearingWarningsAssignmentId, setClearingWarningsAssignmentId] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false);
  const { id } = useParams();
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);

  const fetchAssessment = useCallback(async () => {
    try {
      const [assessmentResponse, assignmentResponse] = await Promise.all([
        api.get(endpoints.assessments.detail(id)),
        api.get(endpoints.assessments.assignments(id), { params: { page: 1, page_size: 20 } }),
      ]);
      const current = assessmentResponse.data?.assessment || assessmentResponse.data;
      setAssessment(current);
      setLoadError('');
      const assignmentData = assignmentResponse.data?.assignments || assignmentResponse.data?.results || [];
      setAssignments(Array.isArray(assignmentData) ? assignmentData : []);
      setTotalAssignments(assignmentResponse.data?.total_assignments ?? assignmentData.length);
      setAssignmentPage(1);
      setHasMoreAssignments(Boolean(assignmentResponse.data?.next));
    } catch (error) {
      const message = error.response?.data?.detail || 'Failed to load assessment details.';
      setLoadError(message);
      addNotification(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [addNotification, id]);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get(endpoints.assessments.detail(id)),
      api.get(endpoints.assessments.assignments(id), { params: { page: 1, page_size: 20 } }),
    ])
      .then(([assessmentResponse, assignmentResponse]) => {
        if (!active) return;
        const current = assessmentResponse.data?.assessment || assessmentResponse.data;
        setAssessment(current);
        const assignmentData = assignmentResponse.data?.assignments || assignmentResponse.data?.results || [];
        setAssignments(Array.isArray(assignmentData) ? assignmentData : []);
        setTotalAssignments(assignmentResponse.data?.total_assignments ?? assignmentData.length);
        setAssignmentPage(1);
        setHasMoreAssignments(Boolean(assignmentResponse.data?.next));
        setLoadError('');
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.detail || 'Failed to load assessment details.';
        setLoadError(message);
        addNotification(message, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [addNotification, id]);

  const retryFetchAssessment = () => {
    setLoading(true);
    fetchAssessment();
  };

  const loadMoreAssignments = async () => {
    const nextPage = assignmentPage + 1;
    try {
      const response = await api.get(endpoints.assessments.assignments(id), {
        params: { page: nextPage, page_size: 20 },
      });
      const pageAssignments = response.data?.assignments || response.data?.results || [];
      setAssignments((current) => [...current, ...(Array.isArray(pageAssignments) ? pageAssignments : [])]);
      setAssignmentPage(nextPage);
      setHasMoreAssignments(Boolean(response.data?.next));
    } catch (error) {
      addNotification(error.response?.data?.detail || 'Could not load more assigned students.', 'error');
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const response = await api.post(endpoints.assessments.publish(id));
      const updated = response.data?.assessment || response.data;
      setAssessment((current) => ({ ...current, ...updated, is_published: true, status: 'active' }));
      addNotification('Assessment published.', 'success');
    } catch (error) {
      addNotification(error.response?.data?.detail || error.response?.data?.error || 'Could not publish the assessment.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  // Runs after the person confirms in the "Reopen Assessment" dialog.
  const handleReopenWindow = async () => {
    setReopeningWindow(true);
    try {
      const response = await api.post(endpoints.assessments.reopenWindow(id));
      const newEnd = response.data?.end_datetime;
      setAssessment((current) => ({
        ...current,
        end_datetime: newEnd,
        end_time: newEnd,
        status: 'active',
        is_published: true,
        is_open_to_all_students: true,
      }));
      addNotification('Assessment reopened for all students for 24 hours.', 'success');
      await fetchAssessment();
    } catch (error) {
      addNotification(error.response?.data?.error || 'Could not reopen this assessment.', 'error');
    } finally {
      setReopeningWindow(false);
      setReopenConfirmOpen(false);
    }
  };

  const retryEmail = async (assignmentId, notificationId) => {
    setRetryingNotificationId(notificationId);
    try {
      await api.post(endpoints.assessments.retryNotification(assignmentId, notificationId));
      addNotification('Email queued for delivery.', 'success');
      await fetchAssessment();
    } catch (error) {
      addNotification(error.response?.data?.error || 'Could not retry this email.', 'error');
    } finally {
      setRetryingNotificationId(null);
    }
  };

  const removeCodingLock = async (assignmentId) => {
    setUnlockingAssignmentId(assignmentId);
    try {
      const response = await api.post(endpoints.assessments.clearCheatingFlag(assignmentId));
      const updatedAssignment = response.data?.assignment;
      if (updatedAssignment) {
        setAssignments((current) => current.map((item) => (
          item.id === assignmentId ? { ...item, ...updatedAssignment } : item
        )));
      }
      addNotification('Coding lock removed and this assessment warning count reset to zero.', 'success');
    } catch (error) {
      const message = error.response?.data?.error
        || error.response?.data?.detail
        || error.response?.data?.message
        || `Could not remove the coding lock${error.response?.status ? ` (HTTP ${error.response.status})` : error.message ? `: ${error.message}` : '.'}`;
      addNotification(message, 'error');
    } finally {
      setUnlockingAssignmentId(null);
    }
  };

  const clearIntegrityWarnings = async (assignmentId) => {
    setClearingWarningsAssignmentId(assignmentId);
    try {
      const response = await api.post(endpoints.assessments.clearIntegrityWarnings(assignmentId));
      const updatedAssignment = response.data?.assignment;
      if (updatedAssignment) {
        setAssignments((current) => current.map((item) => (
          item.id === assignmentId ? { ...item, ...updatedAssignment } : item
        )));
      }
      addNotification('Integrity warnings cleared for this assessment.', 'success');
    } catch (error) {
      addNotification(error.response?.data?.error || 'Could not clear the student warnings.', 'error');
    } finally {
      setClearingWarningsAssignmentId(null);
    }
  };

  const reopenAssignment = async (assignmentId) => {
    if (!window.confirm('Unlock this student’s assessment for up to 24 hours? Saved drafts and submissions will be kept. Timed assessments still use their configured time limit.')) return;
    setUnlockingAssignmentId(assignmentId);
    try {
      const response = await api.post(endpoints.assessments.reopenAssignment(assignmentId));
      const updatedAssignment = response.data?.assignment;
      if (updatedAssignment) {
        setAssignments((current) => current.map((item) => (
          item.id === assignmentId ? { ...item, ...updatedAssignment } : item
        )));
      }
      addNotification('Assessment unlocked for the student for up to 24 hours.', 'success');
    } catch (error) {
      addNotification(error.response?.data?.error || 'Could not reopen this assessment.', 'error');
    } finally {
      setUnlockingAssignmentId(null);
    }
  };

  const goToAssessments = () => navigate('/faculty/assessments');
  const breadcrumbsFor = (label) => (
    <Breadcrumbs items={[{ label: 'Assessments', onClick: goToAssessments }, { label }]} />
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Assessment" breadcrumbs={breadcrumbsFor('Assessment')} />
        <Card><div className="py-8"><LoadingSpinner size="lg" label="Loading assessment…" /></div></Card>
      </div>
    );
  }
  if (loadError && !assessment) {
    return (
      <div className="space-y-6">
        <PageHeader title="Assessment" breadcrumbs={breadcrumbsFor('Assessment')} />
        <ErrorState message={loadError} onRetry={retryFetchAssessment} />
      </div>
    );
  }
  if (!assessment) {
    return (
      <div className="space-y-6">
        <PageHeader title="Assessment" breadcrumbs={breadcrumbsFor('Assessment')} />
        <EmptyState
          icon={SearchX}
          title="Assessment not found"
          action={<Button variant="outline" onClick={goToAssessments}>Go to Assessments</Button>}
        />
      </div>
    );
  }

  const questions = assessment.assessment_questions || assessment.questions || [];
  const hasEnded = new Date(assessment.end_time || assessment.end_datetime) < new Date();
  const assignedCount = assessment.assignment_count ?? assignments.length;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={breadcrumbsFor(assessment.title || 'Assessment')}
        title={(
          <span className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 break-words">{assessment.title}</span>
            <Badge variant={statusVariant(assessment.status)}>{assessment.status || 'draft'}</Badge>
          </span>
        )}
        actions={(
          <>
            <Button variant="outline" onClick={() => navigate(`/faculty/assessments/${id}/edit`)} icon={Pencil}>Edit Assessment</Button>
            {hasEnded && (
              <Button variant="success" loading={reopeningWindow} onClick={() => setReopenConfirmOpen(true)}>Reopen for 24 Hours</Button>
            )}
            {!assessment.is_published && (
              <Button variant="success" loading={publishing} onClick={handlePublish}>Publish Assessment</Button>
            )}
          </>
        )}
      />

      {loadError && <Alert type="warning">Some details could not be refreshed: {loadError}</Alert>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 *:min-w-0">
        <StatCard label="Questions" value={assessment.question_count ?? questions.length} icon={ClipboardList} tone="primary" />
        <StatCard label="Time Limit" value={assessment.is_timed === false ? 'None' : `${assessment.duration_minutes} min`} icon={Clock3} tone="info" />
        <StatCard label="Assigned Students" value={assignedCount} icon={Users} tone="success" />
        <StatCard label="Total Marks" value={assessment.total_marks ?? '—'} icon={Award} tone="primary" />
      </div>

      <div className="grid gap-6 *:min-w-0 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
        <div className="space-y-6">
          <Card>
            <CardTitle>Details</CardTitle>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Starts</dt><dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">{dateLabel(assessment.start_time)}</dd></div>
              <div><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Ends</dt><dd className="mt-1 text-sm text-slate-900 dark:text-slate-100">{dateLabel(assessment.end_time)}</dd></div>
              <div className="sm:col-span-2"><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Description</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{assessment.description || '—'}</dd></div>
              <div className="sm:col-span-2"><dt className="text-sm font-medium text-slate-600 dark:text-slate-400">Instructions</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-300">{assessment.instructions || '—'}</dd></div>
            </dl>
          </Card>

          <Card>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <CardTitle>Questions</CardTitle>
              <Button variant="outline" size="sm" icon={Pencil} onClick={() => navigate(`/faculty/assessments/${id}/edit`)}>Edit Questions</Button>
            </div>
            {questions.length === 0 ? (
              <EmptyState
                icon={FileQuestion}
                title="No questions added yet"
                action={<Button size="sm" variant="outline" onClick={() => navigate(`/faculty/assessments/${id}/edit`)}>Add Questions</Button>}
              />
            ) : (
              <div className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                <table className="w-full min-w-[500px] text-left text-sm">
                  <caption className="sr-only">Questions in this assessment, in order, with marks</caption>
                  <thead><tr className="border-y border-slate-100 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <th scope="col" className="px-3 py-3 text-right">#</th>
                    <th scope="col" className="px-3 py-3">Question</th>
                    <th scope="col" className="px-3 py-3">Difficulty</th>
                    <th scope="col" className="px-3 py-3 text-right">Marks</th>
                  </tr></thead>
                  <tbody>
                    {questions.map((link, index) => {
                      const question = link.question && typeof link.question === 'object' ? link.question : {};
                      const title = link.question_title || question.title || link.title || 'Question';
                      return (
                        <tr key={link.id || link.question || index} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
                          <td className="px-3 py-3 text-right tabular-nums text-slate-600 dark:text-slate-400">{link.order || index + 1}</td>
                          <td className="px-3 py-3 font-medium"><span className="block max-w-[28rem] truncate" title={title}>{title}</span></td>
                          <td className="px-3 py-3 capitalize text-slate-600 dark:text-slate-400">{link.question_difficulty || question.difficulty || link.difficulty || '—'}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{link.marks ?? '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Card className="h-fit">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <CardTitle>Assigned Students</CardTitle>
            <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">{totalAssignments}</p>
          </div>
          {assignments.length === 0 ? (
            <EmptyState
              className="mt-4"
              icon={Users}
              title="No students assigned yet"
              action={<Button size="sm" variant="outline" onClick={() => navigate(`/faculty/assessments/${id}/edit`)}>Assign Students</Button>}
            />
          ) : (
            <ul className="mt-4 max-h-[28rem] space-y-2 overflow-y-auto">
              {assignments.map((assignment) => {
                const notifications = assignment.email_notifications || [];
                const studentLabel = assignment.student_name || assignment.student_email || assignment.student?.email || 'Student';
                return (
                  <li key={assignment.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900 dark:text-white" title={studentLabel}>{studentLabel}</p>
                        {(assignment.student_email || assignment.student?.email) && (
                          <p className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-400">{assignment.student_email || assignment.student.email}</p>
                        )}
                      </div>
                      <Badge className="shrink-0" variant={assignment.status === 'submitted' || assignment.status === 'graded' ? 'success' : assignment.status === 'started' ? 'warning' : 'primary'}>{assignment.status || 'assigned'}</Badge>
                    </div>
                    {Number(assignment.integrity_warning_count) > 0 && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                        <span>Integrity warnings: {assignment.integrity_warning_count} of 2. A third rule break locks coding.</span>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={clearingWarningsAssignmentId === assignment.id}
                          disabled={clearingWarningsAssignmentId !== null && clearingWarningsAssignmentId !== assignment.id}
                          onClick={() => clearIntegrityWarnings(assignment.id)}
                        >
                          Clear Warnings
                        </Button>
                      </div>
                    )}
                    {(assignment.status === 'submitted' || assignment.status === 'graded') && (
                      <Button
                        className="mt-2"
                        size="sm"
                        variant="outline"
                        loading={unlockingAssignmentId === assignment.id}
                        disabled={unlockingAssignmentId !== null && unlockingAssignmentId !== assignment.id}
                        onClick={() => reopenAssignment(assignment.id)}
                      >
                        Unlock for up to 24 Hours
                      </Button>
                    )}
                    {assignment.is_flagged_cheating && (
                      <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
                        <p className="flex items-center gap-1 font-semibold"><ShieldAlert size={14} aria-hidden="true" />Coding Locked for Review</p>
                        <p className="mt-1">
                          {assignment.cheating_flag_reason === 'high_code_writing_speed'
                            ? `Code-writing speed: ${Math.round(assignment.cheating_flag_speed_wpm || 0)} WPM`
                            : ['rapid_code_insertion', 'bulk_code_insertion'].includes(assignment.cheating_flag_reason)
                              ? `Code insertion rate: ${(Number(assignment.cheating_flag_words_per_second) || 0).toFixed(1)} words/second`
                            : `Rule break: ${String(assignment.cheating_flag_reason || 'integrity check').replaceAll('_', ' ')}`}
                        </p>
                        {assignment.cheating_flag_sustained_ms > 0 && (
                          <p className="mt-1">Above limit for: {(assignment.cheating_flag_sustained_ms / 1000).toFixed(1)} seconds</p>
                        )}
                        <Button
                          className="mt-2"
                          size="sm"
                          variant="outline"
                          loading={unlockingAssignmentId === assignment.id}
                          onClick={() => removeCodingLock(assignment.id)}
                        >
                          Remove Coding Lock
                        </Button>
                      </div>
                    )}
                    {notifications.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                        {notifications.map((notification) => (
                          <div key={notification.id} className="text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-300">{notification.kind_display}</span>
                              <Badge variant={{ sent: 'success', failed: 'danger', pending: 'warning', queued: 'info', sending: 'info', skipped: 'primary' }[notification.status] || 'primary'}>
                                {notification.status_display || notification.status}
                              </Badge>
                            </div>
                            {notification.recipient_count > 1 && (
                              <p className="mt-1 break-words text-slate-600 dark:text-slate-400">
                                One group email to {notification.recipient_count} students: one in To, maninder.singh@geetauniversity.edu.in in CC, and the rest in BCC.
                              </p>
                            )}
                            {notification.status === 'failed' && notification.last_error && (
                              <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
                                <p className="min-w-0 flex-1 break-words text-rose-700 dark:text-rose-300">{notification.last_error}</p>
                                <Button size="sm" variant="ghost" loading={retryingNotificationId === notification.id} onClick={() => retryEmail(assignment.id, notification.id)}>
                                  Retry Email
                                </Button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {hasMoreAssignments && (
            <div className="mt-3 space-y-2">
              <p className="text-center text-xs tabular-nums text-slate-600 dark:text-slate-400">Showing {assignments.length} of {totalAssignments}</p>
              <Button className="w-full" size="sm" variant="outline" onClick={loadMoreAssignments}>Load More Students</Button>
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        isOpen={reopenConfirmOpen}
        title="Reopen Assessment"
        confirmLabel="Reopen for 24 Hours"
        busyLabel="Reopening…"
        tone="primary"
        busy={reopeningWindow}
        onConfirm={handleReopenWindow}
        onCancel={() => setReopenConfirmOpen(false)}
      >
        <p>
          This reopens the assessment for all students for 24 hours. Existing drafts and submitted questions will be kept,
          and students can continue or resubmit questions. Students with timed attempts will receive a fresh timer.
        </p>
        <p>Students can use the reopened window straight away, so this can't be undone.</p>
      </ConfirmDialog>
    </div>
  );
};

export default AssessmentDetailsPage;
