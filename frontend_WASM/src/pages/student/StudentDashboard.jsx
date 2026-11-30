import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CalendarClock, CheckCircle2, Clock3, ClipboardList, PlayCircle, RefreshCw } from 'lucide-react';
import { Button } from '../../components/Button';
import { Badge, Card, CardDescription, CardTitle, EmptyState, ErrorState, PageHeader } from '../../components/Common';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import { useAuthStore } from '../../store/authStore';
import api from '../../api/client';
import { config } from '../../constants/config';
import { attemptDeadline, formatIndiaDateTime, parseIndiaDateTime } from '../../utils/indiaDateTime.js';

const endpoints = config.api.endpoints;
const tabs = [
  { key: 'all', label: 'All', path: '/student/assessments' },
  { key: 'active', label: 'Active', path: '/student/assessments/active' },
  { key: 'upcoming', label: 'Upcoming', path: '/student/assessments/upcoming' },
  { key: 'completed', label: 'Completed', path: '/student/assessments/completed' },
];

const asList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

const assessmentCategory = (assessment, now) => {
  const assignmentStatus = assessment.assignment?.status;
  if (['submitted', 'graded', 'expired'].includes(assignmentStatus)) return 'completed';
  const start = parseIndiaDateTime(assessment.start_time);
  if (Number.isFinite(start) && now < start) return 'upcoming';
  // Same closing rule as the exam screen, including a timed attempt whose
  // time limit has run out.
  if (now > attemptDeadline(assessment, assessment.assignment)) return 'completed';
  return 'active';
};

const dateLabel = (value) => {
  return formatIndiaDateTime(value);
};

// One status vocabulary for students, shared with the assessment details page:
// Upcoming = info, Not Started = primary, In Progress = warning,
// Completed = success, Closed (missed) = danger. Grey is never a status.
const cardStatus = (assessment, category) => {
  const assignmentStatus = assessment.assignment?.status;
  if (category === 'upcoming') return { label: 'Upcoming', variant: 'info' };
  if (category === 'active') {
    return assignmentStatus === 'started'
      ? { label: 'In Progress', variant: 'warning' }
      : { label: 'Not Started', variant: 'primary' };
  }
  if (['submitted', 'graded'].includes(assignmentStatus)) return { label: 'Completed', variant: 'success' };
  return { label: 'Closed', variant: 'danger' };
};

// Result statuses keep the same colours as on the My Results page.
const resultVariant = (status) => ({
  evaluated: 'success',
  processing: 'warning',
  incomplete: 'primary',
  evaluation_failed: 'danger',
}[status] || 'primary');

const emptyCopy = {
  active: { title: 'No active assessments right now', description: 'Assessments appear here when their start time arrives.' },
  upcoming: { title: 'No upcoming assessments', description: 'New assessments from your faculty will show up here.' },
  completed: { title: 'No completed assessments yet', description: 'Assessments you submit or that have closed appear here.' },
};

const emptyIcons = { active: PlayCircle, upcoming: CalendarClock, completed: CheckCircle2 };

const DetailRow =({ icon: Icon, label, children }) => (
  <div className="flex items-start justify-between gap-3">
    <dt className="inline-flex shrink-0 items-center gap-2 text-slate-600 dark:text-slate-300">
      <Icon className="h-4 w-4" aria-hidden="true" />{label}
    </dt>
    <dd className="min-w-0 text-right font-semibold tabular-nums text-slate-900 dark:text-white">{children}</dd>
  </div>
);

const AssessmentCard = ({ assessment, category, onOpen }) => {
  const actionText = category === 'active'
    ? assessment.assignment?.status === 'started' ? 'Continue assessment' : 'Start assessment'
    : 'View details';
  const status = cardStatus(assessment, category);

  return (
    <Card as="article" className="flex h-full min-w-0 flex-col">
      <div className="flex items-start justify-between gap-3">
        <CardTitle as="h3" className="min-w-0 truncate text-base" title={assessment.title}>{assessment.title}</CardTitle>
        <Badge variant={status.variant} className="shrink-0">{status.label}</Badge>
      </div>
      {assessment.description && (
        <CardDescription className="mt-2 line-clamp-2">{assessment.description}</CardDescription>
      )}
      <dl className="my-4 space-y-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
        <DetailRow icon={ClipboardList} label="Questions">
          {assessment.question_count ?? assessment.assessment_questions?.length ?? 0}
        </DetailRow>
        <DetailRow icon={CheckCircle2} label="Total marks">{assessment.total_marks ?? '—'}</DetailRow>
        <DetailRow icon={Clock3} label="Time limit">
          {assessment.is_timed === false ? 'None' : `${assessment.duration_minutes} min`}
        </DetailRow>
        <DetailRow icon={CalendarClock} label={category === 'upcoming' ? 'Starts' : 'Ends'}>
          {dateLabel(category === 'upcoming' ? assessment.start_time : assessment.assignment?.due_at || assessment.end_time)}
        </DetailRow>
      </dl>
      <Button className="mt-auto" variant={category === 'active' ? 'primary' : 'outline'} fullWidth onClick={onOpen}>
        {actionText}<ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Button>
    </Card>
  );
};

const StudentDashboard = ({ filter = 'all' }) => {
  const [assessments, setAssessments] = useState([]);
  const [recentResults, setRecentResults] = useState([]);
  const [resultsLoading, setResultsLoading] = useState(true);
  const [resultsRefreshKey, setResultsRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(0);
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);

  const loadDashboard = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError('');
    const [assessmentsResult, assignmentsResult] = await Promise.allSettled([
      api.get(endpoints.assessments.list, { params: { page_size: 100 } }),
      api.get(endpoints.assessments.myAssignments, { params: { page_size: 100 } }),
    ]);

    if (assessmentsResult.status === 'rejected') {
      const message = assessmentsResult.reason?.response?.data?.detail || 'Could not load your assessments.';
      setError(message);
      addNotification(message, 'error');
      setAssessments([]);
      setLoading(false);
      return;
    }

    const assessmentRows = asList(assessmentsResult.value.data);
    const assignmentRows = assignmentsResult.status === 'fulfilled'
      ? asList(assignmentsResult.value.data)
      : [];
    if (assignmentsResult.status === 'rejected') {
      addNotification('Assessment progress could not be loaded; dates are used to show status.', 'warning');
    }
    const assignmentByAssessment = new Map(
      assignmentRows.map((assignment) => [String(assignment.assessment?.id || assignment.assessment), assignment]),
    );
    setAssessments(assessmentRows.map((assessment) => ({
      ...assessment,
      assignment: assignmentByAssessment.get(String(assessment.id)),
    })));
    setError('');
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.get(endpoints.assessments.list, { params: { page_size: 100 } }),
      api.get(endpoints.assessments.myAssignments, { params: { page_size: 100 } }),
    ]).then(([assessmentsResult, assignmentsResult]) => {
      if (!active) return;
      if (assessmentsResult.status === 'rejected') {
        const message = assessmentsResult.reason?.response?.data?.detail || 'Could not load your assessments.';
        setError(message);
        addNotification(message, 'error');
        setAssessments([]);
        return;
      }
      const assessmentRows = asList(assessmentsResult.value.data);
      const assignmentRows = assignmentsResult.status === 'fulfilled'
        ? asList(assignmentsResult.value.data)
        : [];
      if (assignmentsResult.status === 'rejected') {
        addNotification('Assessment progress could not be loaded; dates are used to show status.', 'warning');
      }
      const assignmentByAssessment = new Map(
        assignmentRows.map((assignment) => [String(assignment.assessment?.id || assignment.assessment), assignment]),
      );
      setAssessments(assessmentRows.map((assessment) => ({
        ...assessment,
        assignment: assignmentByAssessment.get(String(assessment.id)),
      })));
      setError('');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [addNotification]);

  useEffect(() => {
    const controller = new AbortController();
    setResultsLoading(true);
    api.get(endpoints.results.studentResults, {
      params: { page_size: 3 },
      signal: controller.signal,
    }).then((response) => {
      setRecentResults(asList(response.data));
    }).catch((requestError) => {
      if (!controller.signal.aborted) {
        addNotification(requestError.response?.data?.detail || 'Recent results could not be loaded.', 'warning');
      }
    }).finally(() => {
      if (!controller.signal.aborted) setResultsLoading(false);
    });
    return () => controller.abort();
  }, [addNotification, resultsRefreshKey]);

  useEffect(() => {
    const updateNow = () => setNow(Date.now());
    const firstUpdate = window.setTimeout(updateNow, 0);
    const interval = window.setInterval(updateNow, 5_000);
    return () => {
      window.clearTimeout(firstUpdate);
      window.clearInterval(interval);
    };
  }, []);

  const categorized = useMemo(() => assessments.reduce((groups, assessment) => {
    const category = assessmentCategory(assessment, now);
    groups[category].push(assessment);
    return groups;
  }, { active: [], upcoming: [], completed: [] }), [assessments, now]);

  const visibleAssessments = filter === 'all'
    ? []
    : categorized[filter] || [];

  const openAssessment = (assessment, category) => {
    if (category === 'active') navigate(`/assessment/${assessment.id}`);
    else navigate(`/student/assessments/${assessment.id}`);
  };

  const renderCards = (items, category, limit = Infinity) => (
    items.length === 0 ? (
      <EmptyState icon={emptyIcons[category] || ClipboardList} title={emptyCopy[category]?.title || 'No assessments right now'}
        description={emptyCopy[category]?.description} />
    ) : (
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3">
        {items.slice(0, limit).map((assessment) => (
          <AssessmentCard key={assessment.id} assessment={assessment} category={category}
            onOpen={() => openAssessment(assessment, category)} />
        ))}
      </div>
    )
  );

  const pageTitle = filter === 'all' ? 'My Assessments' : `${filter[0].toUpperCase()}${filter.slice(1)} Assessments`;
  const headerTitle = filter === 'all'
    ? `Welcome back${user?.first_name ? `, ${user.first_name}` : ''}`
    : pageTitle;
  const sectionTitles = { active: 'Active Assessments', upcoming: 'Upcoming Assessments', completed: 'Completed Assessments' };

  const renderSection = (category) => (
    <section key={category} className="space-y-4" aria-labelledby={`section-${category}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={`section-${category}`} className="text-lg font-semibold text-slate-900 dark:text-white">{sectionTitles[category]}</h2>
        {categorized[category].length > 3 && (
          <Button size="sm" variant="ghost" onClick={() => navigate(`/student/assessments/${category}`)}>
            View all<ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      {renderCards(categorized[category], category, 3)}
    </section>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={headerTitle}
        actions={(
          <Button variant="outline" onClick={() => { loadDashboard(); setResultsRefreshKey((current) => current + 1); }} loading={loading} icon={RefreshCw}>
            Refresh
          </Button>
        )}
      >
        <div className="flex w-full flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist" aria-label="Assessment categories">
          {tabs.map((tab) => (
            <button key={tab.key} type="button" role="tab" aria-selected={filter === tab.key}
              onClick={() => navigate(tab.path)}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-semibold transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${filter === tab.key
                ? 'bg-primary-50 text-primary-700 dark:bg-primary-950/50 dark:text-primary-300'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'}`}>
              {tab.label}
              {tab.key !== 'all' && !loading && (
                <span className="ml-2 tabular-nums opacity-70">
                  <span className="sr-only">(</span>{categorized[tab.key].length}<span className="sr-only">)</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </PageHeader>

      {loading ? (
        <div className="py-16"><LoadingSpinner size="lg" label="Loading your assessments…" /></div>
      ) : error ? (
        <ErrorState message={`${error} Check your connection and try again.`} onRetry={() => loadDashboard()} />
      ) : filter === 'all' ? (
        <div className="space-y-8">
          {renderSection('active')}
          {renderSection('upcoming')}

          <section className="space-y-4" aria-labelledby="section-results">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="section-results" className="text-lg font-semibold text-slate-900 dark:text-white">Recent Results</h2>
              <Button size="sm" variant="ghost" onClick={() => navigate('/student/results')}>
                All results<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {resultsLoading ? (
              <Card><LoadingSpinner size="md" label="Loading results…" /></Card>
            ) : recentResults.length ? (
              <Card as="ul" className="divide-y divide-slate-100 py-1 dark:divide-slate-800">
                {recentResults.map((result) => (
                  <li key={result.assignment_id || result.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900 dark:text-white" title={result.assessment_title}>{result.assessment_title || '—'}</p>
                      <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">
                        {result.marks_obtained ?? '—'} / {result.total_marks ?? '—'} marks · {Number(result.percentage || 0).toFixed(1)}%
                      </p>
                    </div>
                    <Badge variant={resultVariant(result.status)} className="shrink-0">{(result.status || 'processing').replaceAll('_', ' ')}</Badge>
                  </li>
                ))}
              </Card>
            ) : (
              <EmptyState icon={BarChart3} title="No results yet" description="Your scores appear here after you submit an assessment." />
            )}
          </section>

          {renderSection('completed')}

          <Card className="border-sky-200 bg-sky-50/60 dark:border-sky-900 dark:bg-sky-950/20">
            <CardTitle as="h2" className="text-base">Need help?</CardTitle>
            <CardDescription>Open an assessment to read its instructions. The coding workspace opens when you start an active assessment.</CardDescription>
          </Card>
        </div>
      ) : (
        <section aria-label={pageTitle}>
          {renderCards(visibleAssessments, filter)}
        </section>
      )}
    </div>
  );
};

export default StudentDashboard;
