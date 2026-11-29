import React, { useEffect, useMemo, useState } from 'react';
import { FileCode2, RefreshCw, Search } from 'lucide-react';
import { Button } from '../../components/Button';
import { Badge, EmptyState, ErrorState, PageHeader, PaginationBar, SearchInput } from '../../components/Common';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const PAGE_SIZE = 20;
// Same meaning as before: waiting = amber, running = sky, done = emerald, failed = rose.
const statusVariants = {
  pending: 'warning',
  compiling: 'info',
  compiled: 'info',
  executing: 'info',
  completed: 'success',
  failed: 'danger',
};

const dateLabel = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const StudentSubmissionsPage = () => {
  const [submissions, setSubmissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const addNotification = useNotificationStore((state) => state.addNotification);

  useEffect(() => {
    const controller = new AbortController();
    const loadSubmissions = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await api.get(config.api.endpoints.results.studentHistory, {
          params: { page, page_size: PAGE_SIZE },
          signal: controller.signal,
        });
        const data = response.data;
        const rows = Array.isArray(data) ? data : data?.results || [];
        setSubmissions(rows);
        setTotalCount(Number.isFinite(data?.count) ? data.count : rows.length);
        setPageCount(Math.max(1, Math.ceil((data?.count || 0) / PAGE_SIZE)));
      } catch (requestError) {
        if (controller.signal.aborted) return;
        const message = requestError.response?.data?.detail || 'Could not load your submission history.';
        setError(message);
        addNotification(message, 'error');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    loadSubmissions();
    return () => controller.abort();
  }, [addNotification, page, reloadKey]);

  const filteredSubmissions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return submissions;
    return submissions.filter((submission) => [
      submission.assessment_title,
      submission.question_title,
      submission.status_display,
      submission.verdict_display,
    ].some((value) => String(value || '').toLowerCase().includes(query)));
  }, [search, submissions]);

  const handleSearchChange = (value) => {
    setSearch(value);
    setPage(1);
  };

  const renderBody = () => {
    if (loading) {
      return <div className="py-12"><LoadingSpinner size="lg" label="Loading submission history…" /></div>;
    }
    if (error) {
      return <ErrorState message={`${error} Check your connection and try again.`} onRetry={() => setReloadKey((current) => current + 1)} />;
    }
    if (!filteredSubmissions.length) {
      return search.trim() ? (
        <EmptyState
          icon={Search}
          title={`No results for "${search.trim()}"`}
          description="Try another assessment name, question or status."
          action={<Button variant="outline" onClick={() => handleSearchChange('')}>Clear search</Button>}
        />
      ) : (
        <EmptyState
          icon={FileCode2}
          title="No submissions yet"
          description="Your code attempts appear here after you run or submit code in an assessment."
        />
      );
    }
    return (
      <div className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[820px] text-left text-sm">
          <caption className="sr-only">Your code submissions</caption>
          <thead className="text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Assessment</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Question</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Attempt</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Evaluation</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Tests passed</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Marks</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Submitted</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredSubmissions.map((submission) => {
              const questionLabel = submission.question_title
                ? `Q${submission.question_order}: ${submission.question_title}`
                : '—';
              const verdict = (submission.verdict_display || submission.verdict || '').replaceAll('_', ' ');
              return (
                <tr key={submission.submission_id} className="text-slate-700 dark:text-slate-200">
                  <td className="max-w-[14rem] truncate px-4 py-3 font-medium" title={submission.assessment_title || undefined}>
                    {submission.assessment_title || '—'}
                  </td>
                  <td className="max-w-[16rem] truncate px-4 py-3" title={questionLabel}>{questionLabel}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{submission.attempt_number ?? '—'}</td>
                  <td className="min-w-[18rem] px-4 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={statusVariants[submission.status] || 'primary'}>
                        {submission.status_display || submission.status || '—'}
                      </Badge>
                      {verdict && <span className="capitalize text-slate-600 dark:text-slate-400">{verdict}</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                    {submission.passed_test_cases ?? 0} / {submission.total_test_cases ?? 0}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{submission.marks_obtained ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{dateLabel(submission.created_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Submission History"
        actions={(
          <Button variant="outline" icon={RefreshCw} onClick={() => setReloadKey((current) => current + 1)} loading={loading}>
            Refresh
          </Button>
        )}
      >
        <SearchInput
          id="submission-search"
          className="w-full sm:max-w-md"
          value={search}
          onChange={handleSearchChange}
          placeholder="Assessment, question or status"
          label="Search submissions on this page"
        />
      </PageHeader>

      {renderBody()}

      {!loading && !error && totalCount > 0 && (
        <PaginationBar
          page={page}
          pageSize={PAGE_SIZE}
          total={totalCount}
          onPrevious={() => setPage((current) => Math.max(1, current - 1))}
          onNext={() => setPage((current) => Math.min(pageCount, current + 1))}
        />
      )}
    </div>
  );
};

export default StudentSubmissionsPage;
