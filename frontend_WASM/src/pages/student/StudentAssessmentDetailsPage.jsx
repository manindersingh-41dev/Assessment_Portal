import React, { useEffect, useState } from 'react';
import { ArrowLeft, CalendarClock, CheckCircle2, Clock3, FileText, Info, Play } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Alert, Badge, Breadcrumbs, Card, ErrorState, PageHeader } from '../../components/Common';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';
import { attemptDeadline, formatIndiaDateTime, parseIndiaDateTime } from '../../utils/indiaDateTime.js';

const endpoints = config.api.endpoints;
const completedAssignmentStates = ['submitted', 'graded', 'expired'];

const asList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

const dateLabel = (value) => {
  return formatIndiaDateTime(value);
};

const StudentAssessmentDetailsPage = () => {
  const [assessment, setAssessment] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(0);
  const { id } = useParams();
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);

  const loadData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    const [assessmentResult, assignmentsResult] = await Promise.allSettled([
      api.get(endpoints.assessments.detail(id)),
      api.get(endpoints.assessments.myAssignments, { params: { page_size: 100 } }),
    ]);
    if (assessmentResult.status === 'rejected') {
      const message = assessmentResult.reason?.response?.data?.detail || 'Could not load this assessment.';
      setError(message);
      addNotification(message, 'error');
      setAssessment(null);
      setLoading(false);
      return;
    }

    const current = assessmentResult.value.data?.assessment || assessmentResult.value.data;
    setAssessment(current);
    if (assignmentsResult.status === 'fulfilled') {
      const ownAssignment = asList(assignmentsResult.value.data)
        .find((item) => String(item.assessment?.id || item.assessment) === String(id));
      setAssignment(ownAssignment || null);
    } else {
      setAssignment(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.get(endpoints.assessments.detail(id)),
      api.get(endpoints.assessments.myAssignments, { params: { page_size: 100 } }),
    ]).then(([assessmentResult, assignmentsResult]) => {
      if (!active) return;
      if (assessmentResult.status === 'rejected') {
        const message = assessmentResult.reason?.response?.data?.detail || 'Could not load this assessment.';
        setError(message);
        setAssessment(null);
        addNotification(message, 'error');
        return;
      }
      const current = assessmentResult.value.data?.assessment || assessmentResult.value.data;
      setAssessment(current);
      if (assignmentsResult.status === 'fulfilled') {
        const ownAssignment = asList(assignmentsResult.value.data)
          .find((item) => String(item.assessment?.id || item.assessment) === String(id));
        setAssignment(ownAssignment || null);
      } else {
        setAssignment(null);
      }
      setError('');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [addNotification, id]);

  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    const firstUpdate = window.setTimeout(updateNow, 0);
    const interval = window.setInterval(updateNow, 5_000);
    return () => {
      window.clearTimeout(firstUpdate);
      window.clearInterval(interval);
    };
  }, []);

  const backToList = () => navigate('/student/assessments');

  if (loading) {
    return <div className="py-16"><LoadingSpinner size="lg" label="Loading assessment…" /></div>;
  }
  if (!assessment) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader
          title="Assessment unavailable"
          breadcrumbs={<Breadcrumbs items={[{ label: 'My Assessments', onClick: backToList }, { label: 'Assessment' }]} />}
        />
        <ErrorState
          message={error || 'This assessment could not be found or is no longer assigned to you. Try again, or go back to My Assessments.'}
          onRetry={() => loadData()}
        />
        <Button variant="outline" icon={ArrowLeft} onClick={backToList}>Back to my assessments</Button>
      </div>
    );
  }

  const start = parseIndiaDateTime(assessment.start_time);
  const isSubmitted = completedAssignmentStates.includes(assignment?.status);
  const isUpcoming = Number.isFinite(start) && now < start;
  // Same closing rule as the exam screen (includes a timed attempt that ran out).
  const isPastEnd = now > attemptDeadline(assessment, assignment);
  const isActive = !isSubmitted && !isUpcoming && !isPastEnd;
  // Same status words and colours as the cards on My Assessments.
  const isExpired = assignment?.status === 'expired';
  const status = isSubmitted && !isExpired
    ? { label: 'Completed', variant: 'success' }
    : isSubmitted || isPastEnd
      ? { label: 'Closed', variant: 'danger' }
      : isUpcoming
        ? { label: 'Upcoming', variant: 'info' }
        : assignment?.status === 'started'
          ? { label: 'In Progress', variant: 'warning' }
          : { label: 'Not Started', variant: 'primary' };
  const questionCount = assessment.question_count
    ?? assessment.assessment_questions?.length
    ?? assessment.questions?.length
    ?? 0;
  // Tips about starting are only useful before the attempt is over.
  const showBeforeYouBegin = isActive || isUpcoming;
  const startAction = assignment?.status === 'started' ? 'Continue assessment' : 'Start assessment';
  const statusMessage = isSubmitted && !isExpired
    ? 'Your submission has been recorded.'
    : isSubmitted || isPastEnd
      ? 'The assessment window has closed.'
      : isUpcoming
        ? `This assessment opens ${dateLabel(assessment.start_time)}.`
        : !assignment
          ? 'This assessment is not assigned to you yet. Ask your faculty if you expected to take it.'
          : 'You can start while the assessment window is open. The coding workspace opens when you start.';

  const facts = [
    { icon: CalendarClock, label: 'Starts', value: dateLabel(assessment.start_time) },
    { icon: CalendarClock, label: 'Ends', value: dateLabel(assessment.end_time) },
    { icon: Clock3, label: 'Time limit', value: assessment.is_timed === false ? 'No time limit after starting' : `${assessment.duration_minutes} minutes` },
    { icon: CheckCircle2, label: 'Questions', value: `${questionCount} question${Number(questionCount) === 1 ? '' : 's'} · ${assessment.total_marks ?? '—'} marks` },
  ];
  if (assignment?.due_at) {
    facts.push({ icon: CalendarClock, label: 'Your deadline', value: dateLabel(assignment.due_at) });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={assessment.title}
        breadcrumbs={<Breadcrumbs items={[{ label: 'My Assessments', onClick: backToList }, { label: assessment.title }]} />}
        // The button shows only when it does something; the status badge
        // below already says Completed, Closed or Upcoming.
        actions={isActive && assignment ? (
          <Button size="lg" icon={Play} onClick={() => navigate(`/assessment/${assessment.id}`)}>
            {startAction}
          </Button>
        ) : null}
      />

      {error && <Alert type="warning">Some details may be missing: {error}</Alert>}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={status.variant}>{status.label}</Badge>
          <p className="min-w-0 text-sm text-slate-700 dark:text-slate-300">{statusMessage}</p>
        </div>
        {assessment.description && (
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-700 dark:text-slate-300">{assessment.description}</p>
        )}
        <dl className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 xl:grid-cols-3 dark:border-slate-800">
          {facts.map(({ icon: Icon, label, value }) => (
            <div key={label} className="min-w-0">
              <dt className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Icon className="h-4 w-4" aria-hidden="true" />{label}
              </dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <div className={`grid gap-6 ${showBeforeYouBegin ? 'lg:grid-cols-[minmax(0,1fr)_300px]' : ''}`}>
        <Card as="section" className="min-w-0" aria-labelledby="instructions-title">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary-600 dark:text-primary-400" aria-hidden="true" />
            <h2 id="instructions-title" className="text-lg font-semibold text-slate-900 dark:text-white">Instructions</h2>
          </div>
          {assessment.instructions ? (
            <div className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-slate-700 dark:text-slate-300">{assessment.instructions}</div>
          ) : (
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              {assessment.is_timed === false
                ? 'No extra instructions. Start before the assessment window closes; your saved work will be here when you return.'
                : 'No extra instructions. Read each question carefully and submit your work before the assessment closes.'}
            </p>
          )}
        </Card>

        {showBeforeYouBegin && (
        <Card as="aside" className="min-w-0" aria-labelledby="before-title">
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 shrink-0 text-primary-600 dark:text-primary-400" aria-hidden="true" />
            <h2 id="before-title" className="text-lg font-semibold text-slate-900 dark:text-white">Before You Begin</h2>
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-slate-700 dark:text-slate-300">
            <li>Check the start and end times above.</li>
            <li>{assessment.is_timed === false ? 'There is no timer after you start.' : 'Your timer begins when you start the assessment.'}</li>
            <li>{assessment.is_timed === false ? 'Your work is saved automatically; you can leave and come back later.' : 'Your work is saved automatically, but the timer keeps running while you are away.'}</li>
          </ul>
        </Card>
        )}
      </div>
    </div>
  );
};

export default StudentAssessmentDetailsPage;
