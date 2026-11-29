import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ChevronDown, ClipboardList, Eye, RefreshCw, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { Alert, Badge, Card, EmptyState, ErrorState, PageHeader, PaginationBar, SearchInput } from '../../components/Common';
import { Modal } from '../../components/Modal';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const PAGE_SIZE = 100;
const asList = (data) => Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
// Status -> Badge variant, keeping the same colour meanings as before:
// sky = in progress, rose = failed, emerald = done, amber = processing,
// slate = not started / closed.
const statusVariants = {
  pending: 'info',
  compiling: 'info',
  compiled: 'info',
  executing: 'info',
  failed: 'danger',
  completed: 'success',
  evaluated: 'success',
  processing: 'warning',
  incomplete: 'primary',
  in_progress: 'info',
  not_submitted: 'danger',
  evaluation_failed: 'danger',
  active: 'success',
  draft: 'warning',
  scheduled: 'info',
  closed: 'primary',
  archived: 'primary',
};

const errorMessage = (error, fallback) => error?.response?.data?.detail
  || error?.response?.data?.error
  || fallback;

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const statusLabel = (row) => {
  const hasSubmission = (row.question_results || []).some((question) => question.submission_id);
  if (row.status === 'in_progress' && !hasSubmission) return 'Not submitted';
  return (row.status || 'processing').replaceAll('_', ' ');
};

const ACTIVE_EVALUATION_STATUSES = new Set(['pending', 'compiling', 'compiled', 'executing']);
const hasActiveEvaluations = (resultSet) => (resultSet?.results || []).some((row) => (
  row.question_results || []
).some((question) => ACTIVE_EVALUATION_STATUSES.has(question.status)));

const FacultyResultsPage = () => {
  const [assessments, setAssessments] = useState([]);
  const [assessmentLoading, setAssessmentLoading] = useState(true);
  const [assessmentError, setAssessmentError] = useState('');
  const [expandedAssessmentId, setExpandedAssessmentId] = useState(null);
  const [backgroundRefreshAssessmentId, setBackgroundRefreshAssessmentId] = useState(null);
  const [assessmentResults, setAssessmentResults] = useState({});
  const [exportingAssessmentId, setExportingAssessmentId] = useState(null);
  const [search, setSearch] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedSubmission, setSelectedSubmission] = useState(null);
  const [expandedResult, setExpandedResult] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [retryingSubmissionId, setRetryingSubmissionId] = useState(null);
  const addNotification = useNotificationStore((state) => state.addNotification);
  const resultControllersRef = useRef(new Map());
  const detailControllerRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadAssessments = async () => {
      setAssessmentLoading(true);
      setAssessmentError('');
      setAssessmentResults({});
      setExpandedAssessmentId(null);
      setBackgroundRefreshAssessmentId(null);
      const loadedAssessments = [];
      const visitedPages = new Set();
      let url = config.api.endpoints.assessments.list;
      let isFirstPage = true;

      try {
        while (url && !visitedPages.has(url)) {
          visitedPages.add(url);
          const response = await api.get(url, {
            ...(isFirstPage ? { params: { page_size: PAGE_SIZE } } : {}),
            signal: controller.signal,
          });
          const data = response.data;
          loadedAssessments.push(...asList(data));
          url = Array.isArray(data) ? null : data?.next || null;
          isFirstPage = false;
        }
        if (!controller.signal.aborted) setAssessments(loadedAssessments);
      } catch (requestError) {
        if (controller.signal.aborted) return;
        const message = errorMessage(requestError, 'Could not load your assessments.');
        setAssessmentError(message);
        addNotification(message, 'error');
      } finally {
        if (!controller.signal.aborted) setAssessmentLoading(false);
      }
    };

    loadAssessments();
    return () => controller.abort();
  }, [addNotification, reloadKey]);

  const loadAssessmentResults = useCallback(async (assessmentId, page = 1) => {
    resultControllersRef.current.get(assessmentId)?.abort();
    const controller = new AbortController();
    resultControllersRef.current.set(assessmentId, controller);
    setAssessmentResults((current) => ({
      ...current,
      [assessmentId]: {
        ...current[assessmentId],
        page,
        loading: true,
        error: '',
      },
    }));

    try {
      const response = await api.get(config.api.endpoints.results.facultyStudentWiseResults, {
        params: { assessment_id: assessmentId, page, page_size: PAGE_SIZE },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = response.data;
      setAssessmentResults((current) => ({
        ...current,
        [assessmentId]: {
          results: asList(data),
          count: data?.count ?? data?.length ?? 0,
          page,
          hasNext: Boolean(data?.next),
          hasPrevious: Boolean(data?.previous),
          loading: false,
          loaded: true,
          error: '',
        },
      }));
    } catch (requestError) {
      if (controller.signal.aborted) return;
      const message = errorMessage(requestError, 'Could not load results for this assessment.');
      setAssessmentResults((current) => ({
        ...current,
        [assessmentId]: {
          ...current[assessmentId],
          loading: false,
          error: message,
        },
      }));
    } finally {
      if (resultControllersRef.current.get(assessmentId) === controller) {
        resultControllersRef.current.delete(assessmentId);
      }
    }
  }, []);

  useEffect(() => {
    if (expandedAssessmentId || !backgroundRefreshAssessmentId) return undefined;
    const resultSet = assessmentResults[backgroundRefreshAssessmentId];
    if (!resultSet?.loaded || resultSet.loading) return undefined;
    if (!hasActiveEvaluations(resultSet)) return undefined;

    const interval = window.setInterval(() => {
      loadAssessmentResults(backgroundRefreshAssessmentId, resultSet.page || 1);
    }, 20000);
    return () => window.clearInterval(interval);
  }, [assessmentResults, backgroundRefreshAssessmentId, expandedAssessmentId, loadAssessmentResults]);

  useEffect(() => () => {
    resultControllersRef.current.forEach((controller) => controller.abort());
    detailControllerRef.current?.abort();
  }, []);

  const filteredAssessments = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return assessments;
    return assessments.filter((assessment) => [assessment.title, assessment.description, assessment.status]
      .some((value) => String(value || '').toLowerCase().includes(query)));
  }, [assessments, search]);

  const toggleAssessment = (assessmentId) => {
    if (expandedAssessmentId === assessmentId) {
      setExpandedAssessmentId(null);
      setBackgroundRefreshAssessmentId(assessmentId);
      const current = assessmentResults[assessmentId];
      if (current?.loaded && !current.loading) {
        loadAssessmentResults(assessmentId, current.page || 1);
      }
      return;
    }
    setBackgroundRefreshAssessmentId(null);
    setExpandedAssessmentId(assessmentId);
    const current = assessmentResults[assessmentId];
    if (!current?.loaded && !current?.loading) loadAssessmentResults(assessmentId, 1);
  };

  const handleRefresh = () => {
    resultControllersRef.current.forEach((controller) => controller.abort());
    resultControllersRef.current.clear();
    setAssessmentResults({});
    setBackgroundRefreshAssessmentId(null);
    setReloadKey((current) => current + 1);
  };

  const handleExport = async (assessmentId) => {
    setExportingAssessmentId(assessmentId);
    try {
      const response = await api.get(config.api.endpoints.results.exportCSV, {
        params: { assessment_id: assessmentId },
        responseType: 'blob',
      });
      const downloadUrl = window.URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `assessment-${assessmentId}-results.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(downloadUrl), 1000);
      addNotification('Results CSV downloaded.', 'success');
    } catch (exportError) {
      addNotification(errorMessage(exportError, 'Could not export this assessment.'), 'error');
    } finally {
      setExportingAssessmentId(null);
    }
  };

  const handleRetryEvaluation = async (assessmentId, submissionId, page) => {
    setRetryingSubmissionId(submissionId);
    try {
      await api.post(config.api.endpoints.submissions.retryEvaluation(submissionId));
      addNotification('Evaluation retry queued.', 'success');
      await loadAssessmentResults(assessmentId, page);
    } catch (retryError) {
      addNotification(errorMessage(retryError, 'Could not retry this evaluation.'), 'error');
    } finally {
      setRetryingSubmissionId(null);
    }
  };

  const openSubmission = useCallback(async (submissionId) => {
    detailControllerRef.current?.abort();
    const controller = new AbortController();
    detailControllerRef.current = controller;
    setSelectedSubmission(null);
    setDetailError('');
    setDetailLoading(true);
    try {
      const response = await api.get(config.api.endpoints.results.facultySubmissionDetails, {
        params: { submission_id: submissionId },
        signal: controller.signal,
      });
      if (!controller.signal.aborted) setSelectedSubmission(response.data);
    } catch (detailRequestError) {
      if (!controller.signal.aborted) setDetailError(errorMessage(detailRequestError, 'Could not load this submission.'));
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  }, []);

  const closeSubmission = useCallback(() => {
    detailControllerRef.current?.abort();
    detailControllerRef.current = null;
    setSelectedSubmission(null);
    setDetailError('');
    setDetailLoading(false);
  }, []);

  const submission = selectedSubmission?.submission;

  const trimmedSearch = search.trim();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Results"
        actions={(
          <Button variant="outline" onClick={handleRefresh} loading={assessmentLoading} icon={RefreshCw}>
            Refresh Results
          </Button>
        )}
      >
        <SearchInput
          id="results-search"
          label="Search assessments"
          placeholder="Search by title or status"
          className="w-full max-w-md"
          value={search}
          onChange={setSearch}
        />
      </PageHeader>

      {assessmentLoading ? (
        <Card><div className="py-8"><LoadingSpinner size="lg" label="Loading assessments…" /></div></Card>
      ) : assessmentError ? (
        <ErrorState message={assessmentError} onRetry={handleRefresh} />
      ) : filteredAssessments.length ? (
        <section className="space-y-3" aria-label="Assessments">
          <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">
            {filteredAssessments.length} assessment{filteredAssessments.length === 1 ? '' : 's'}
          </p>
          {filteredAssessments.map((assessment) => {
            const expanded = expandedAssessmentId === assessment.id;
            const resultSet = assessmentResults[assessment.id] || {};
            const studentCount = resultSet.count ?? assessment.assignment_count ?? 0;
            return (
              <section key={assessment.id} className="overflow-hidden rounded-2xl border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900" aria-label={assessment.title}>
                <div className="flex flex-wrap items-center gap-2 p-3 sm:p-4">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 basis-80 items-center gap-3 rounded-lg p-1 text-left transition-colors duration-150 ease-out hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:bg-slate-800/60"
                    aria-expanded={expanded}
                    aria-controls={`assessment-results-${assessment.id}`}
                    onClick={() => toggleAssessment(assessment.id)}
                  >
                    <ChevronDown className={`h-5 w-5 shrink-0 text-slate-500 transition-transform duration-200 ease-out ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-900 dark:text-white" title={assessment.title}>{assessment.title}</span>
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        <span>{assessment.question_count ?? 0} questions</span>
                        <span>{assessment.assignment_count ?? 0} students</span>
                        <span>{assessment.total_marks ?? 0} marks</span>
                        <span>{assessment.is_timed === false ? 'No time limit' : `${assessment.duration_minutes ?? '—'} min`}</span>
                      </span>
                      <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">
                        {formatDate(assessment.start_time)} – {formatDate(assessment.end_time)}
                      </span>
                    </span>
                    <Badge className="shrink-0" variant={statusVariants[assessment.status] || 'primary'}>
                      {(assessment.status || 'unknown').replaceAll('_', ' ')}
                    </Badge>
                  </button>
                  <Button
                    size="sm"
                    variant="outline"
                    icon={ArrowDownToLine}
                    loading={exportingAssessmentId === assessment.id}
                    onClick={() => handleExport(assessment.id)}
                    aria-label={`Export results for ${assessment.title} as CSV`}
                  >
                    Export CSV
                  </Button>
                </div>

                {expanded && (
                  <div id={`assessment-results-${assessment.id}`} className="space-y-3 border-t border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-900/40 sm:p-4">
                    {resultSet.error && (
                      <ErrorState message={resultSet.error} onRetry={() => loadAssessmentResults(assessment.id, resultSet.page || 1)} />
                    )}

                    {resultSet.loading ? (
                      <div className="py-8"><LoadingSpinner size="md" label="Loading students…" /></div>
                    ) : resultSet.results?.length ? (
                      <>
                        <p className="text-sm font-medium tabular-nums text-slate-700 dark:text-slate-200">
                          {studentCount} assigned student{studentCount === 1 ? '' : 's'}
                        </p>
                        <div className="relative min-w-0 overflow-x-auto">
                          <table className="w-full min-w-[760px] text-left text-sm">
                            <caption className="sr-only">Student results for {assessment.title}</caption>
                            <thead className="text-xs text-slate-600 dark:text-slate-400">
                              <tr>
                                <th scope="col" className="px-3 py-2">Student</th>
                                <th scope="col" className="px-3 py-2 text-right">Score</th>
                                <th scope="col" className="px-3 py-2 text-right">Percentage</th>
                                <th scope="col" className="px-3 py-2 text-right">Tests Passed</th>
                                <th scope="col" className="px-3 py-2">Status</th>
                                <th scope="col" className="px-3 py-2"><span className="sr-only">Question details</span></th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                              {resultSet.results.map((row) => {
                                const label = statusLabel(row);
                                const badgeKey = label === 'Not submitted' ? 'not_submitted' : row.status;
                                const rowExpanded = expandedResult === row.assignment_id;
                                const studentName = row.student_name || 'Unnamed student';
                                return (
                                  <React.Fragment key={row.assignment_id || row.id}>
                                    <tr className="text-slate-700 dark:text-slate-200">
                                      <td className="px-3 py-3">
                                        <p className="max-w-[16rem] truncate font-medium" title={studentName}>{studentName}</p>
                                        <p className="max-w-[16rem] truncate text-xs text-slate-600 dark:text-slate-400" title={row.student_email}>{row.student_email || '—'}</p>
                                      </td>
                                      <td className="px-3 py-3 text-right font-medium tabular-nums">{Number(row.marks_obtained || 0)} / {row.total_marks ?? '—'}</td>
                                      <td className="px-3 py-3 text-right tabular-nums">{Number(row.percentage || 0).toFixed(1)}%</td>
                                      <td className="px-3 py-3 text-right tabular-nums">{row.passed_test_cases ?? 0} / {row.total_test_cases ?? 0}</td>
                                      <td className="px-3 py-3"><Badge variant={statusVariants[badgeKey] || 'warning'}>{label}</Badge></td>
                                      <td className="px-3 py-3 text-right">
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          icon={Eye}
                                          aria-expanded={rowExpanded}
                                          aria-label={`${rowExpanded ? 'Hide' : 'Show'} question results for ${studentName}`}
                                          onClick={() => setExpandedResult((current) => current === row.assignment_id ? null : row.assignment_id)}
                                        >
                                          {rowExpanded ? 'Hide Questions' : 'Show Questions'}
                                        </Button>
                                      </td>
                                    </tr>
                                    {rowExpanded && (
                                      <tr>
                                        <td colSpan="6" className="bg-white px-3 py-4 dark:bg-slate-950/40">
                                          <div className="relative overflow-x-auto">
                                            <table className="w-full min-w-[800px] text-left text-sm">
                                              <caption className="sr-only">Question results for {studentName}</caption>
                                              <thead className="text-xs text-slate-600 dark:text-slate-400">
                                                <tr>
                                                  <th scope="col" className="py-2 pr-4">Question</th>
                                                  <th scope="col" className="py-2 pr-4 text-right">Score</th>
                                                  <th scope="col" className="py-2 pr-4 text-right">Tests Passed</th>
                                                  <th scope="col" className="py-2 pr-4">Evaluation</th>
                                                  <th scope="col" className="py-2 pr-4">Verdict</th>
                                                  <th scope="col" className="py-2">Actions</th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                                {(row.question_results || []).map((question) => (
                                                  <tr key={question.question_id}>
                                                    <td className="py-3 pr-4">
                                                      <span className="block max-w-[18rem] truncate" title={question.question_title}>Q{question.question_order}: {question.question_title}</span>
                                                    </td>
                                                    <td className="py-3 pr-4 text-right tabular-nums">{question.marks_obtained ?? '—'} / {question.total_marks ?? '—'}</td>
                                                    <td className="py-3 pr-4 text-right tabular-nums">{question.passed_test_cases ?? '—'} / {question.total_test_cases ?? '—'}</td>
                                                    <td className="py-3 pr-4">
                                                      <Badge variant={statusVariants[question.is_stale ? 'processing' : question.status] || 'warning'}>
                                                        {question.is_stale ? 'Stale' : (question.status || 'unknown').replaceAll('_', ' ')}
                                                      </Badge>
                                                      {question.evaluation_generation > 1 && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Retry {question.evaluation_generation - 1}</p>}
                                                    </td>
                                                    <td className="py-3 pr-4 capitalize">{(question.verdict || 'not evaluated').replaceAll('_', ' ')}</td>
                                                    <td className="py-3">
                                                      <div className="flex flex-wrap gap-2">
                                                        {question.submission_id && (
                                                          <Button size="sm" variant="outline" icon={Eye} onClick={() => openSubmission(question.submission_id)}>View Code</Button>
                                                        )}
                                                        {question.submission_id && (question.status === 'failed' || question.is_stale) && (
                                                          <Button size="sm" variant="outline" icon={RefreshCw} loading={retryingSubmissionId === question.submission_id}
                                                            onClick={() => handleRetryEvaluation(assessment.id, question.submission_id, resultSet.page || 1)}>
                                                            Retry Evaluation
                                                          </Button>
                                                        )}
                                                        {!question.submission_id && <span className="text-slate-500 dark:text-slate-400">—</span>}
                                                      </div>
                                                      {question.is_stale && question.submission_updated_at && (
                                                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300" title={formatDate(question.submission_updated_at)}>
                                                          No update since {formatDate(question.submission_updated_at)}
                                                        </p>
                                                      )}
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    ) : !resultSet.error ? (
                      <EmptyState
                        icon={Users}
                        title="No students assigned yet"
                        description="Assigned students appear here, including those who have not submitted."
                      />
                    ) : null}

                    {resultSet.count > PAGE_SIZE && !resultSet.loading && (
                      <PaginationBar
                        className="border-t border-slate-200 pt-3 dark:border-slate-700"
                        page={resultSet.page || 1}
                        pageSize={PAGE_SIZE}
                        total={resultSet.count}
                        onPrevious={() => loadAssessmentResults(assessment.id, resultSet.page - 1)}
                        onNext={() => loadAssessmentResults(assessment.id, resultSet.page + 1)}
                      />
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </section>
      ) : trimmedSearch ? (
        <EmptyState
          icon={ClipboardList}
          title={`No results for "${trimmedSearch}"`}
          action={<Button variant="outline" onClick={() => setSearch('')}>Clear Search</Button>}
        />
      ) : (
        <EmptyState icon={ClipboardList} title="No assessments yet" description="Results appear here once you create an assessment." />
      )}

      <Modal
        isOpen={detailLoading || Boolean(detailError) || Boolean(selectedSubmission)}
        onClose={closeSubmission}
        title="Review Submission"
        headerExtra={submission ? (
          <Badge variant={statusVariants[submission.status] || 'warning'}>{submission.verdict_display || submission.status_display || submission.status}</Badge>
        ) : null}
        size="2xl"
        footer={<Button variant="outline" onClick={closeSubmission}>Close</Button>}
      >
        {detailLoading ? <div className="py-6"><LoadingSpinner size="md" label="Loading submission…" /></div> : detailError ? (
          <Alert type="error" title="Submission could not be loaded">{detailError}</Alert>
        ) : submission ? (
          <div className="space-y-6">
            <div className="min-w-0">
              <h3 className="break-words font-semibold text-slate-900 dark:text-white">{submission.question_title}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">{submission.student_name}</p>
            </div>
            {submission.compilation_error && <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-rose-50 p-4 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{submission.compilation_error}</pre>}
            <section>
              <h4 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Submitted Code</h4>
              <pre className="max-h-96 overflow-auto rounded-lg bg-slate-950 p-4 text-xs leading-5 text-slate-100"><code>{submission.source_code}</code></pre>
            </section>
            <section>
              <h4 className="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-200">Test Case Results</h4>
              {selectedSubmission.test_case_verdicts?.length ? (
                <ul className="space-y-2">
                  {selectedSubmission.test_case_verdicts.map((testCase) => (
                    <li key={testCase.test_case_order} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                      <span>Case {testCase.test_case_order}{testCase.is_sample ? ' · sample' : ' · hidden'}</span>
                      <span className="capitalize tabular-nums">{testCase.status.replaceAll('_', ' ')} · {testCase.marks_obtained} marks</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-600 dark:text-slate-400">Evaluation details are not available yet.</p>}
            </section>
          </div>
        ) : null}
      </Modal>
    </div>
  );
};

export default FacultyResultsPage;
