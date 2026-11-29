import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, ChevronDown, ChevronUp, ClipboardList, RefreshCw, Search } from 'lucide-react';
import { Button } from '../../components/Button';
import { Badge, EmptyState, ErrorState, PageHeader, PaginationBar, SearchInput, StatCard } from '../../components/Common';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

// Same colours as before (and as Recent Results on the dashboard).
const statusVariants = {
  evaluated: 'success',
  processing: 'warning',
  incomplete: 'primary',
  evaluation_failed: 'danger',
};
const PAGE_SIZE = 20;

const dateLabel = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const StudentResultsPage = () => {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [expandedResult, setExpandedResult] = useState(null);
  const [page, setPage] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const addNotification = useNotificationStore((state) => state.addNotification);

  useEffect(() => {
    const controller = new AbortController();
    const loadResults = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await api.get(config.api.endpoints.results.studentResults, {
          params: { page, page_size: PAGE_SIZE },
          signal: controller.signal,
        });
        const data = response.data;
        const rows = Array.isArray(data) ? data : data?.results || [];
        setResults(rows);
        setTotalCount(Number.isFinite(data?.count) ? data.count : rows.length);
        setPageCount(Math.max(1, Math.ceil((data?.count || 0) / PAGE_SIZE)));
      } catch (requestError) {
        if (controller.signal.aborted) return;
        const message = requestError.response?.data?.detail || 'Could not load your results.';
        setError(message);
        addNotification(message, 'error');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    loadResults();
    return () => controller.abort();
  }, [addNotification, page, reloadKey]);

  const filteredResults = useMemo(() => {
    const query = search.trim().toLowerCase();
    return results.filter((result) => !query || String(result.assessment_title || '').toLowerCase().includes(query));
  }, [results, search]);

  const evaluatedResults = results.filter((result) => result.status === 'evaluated');
  const averageScore = evaluatedResults.length
    ? evaluatedResults.reduce((sum, result) => sum + (Number(result.percentage) || 0), 0) / evaluatedResults.length
    : 0;
  const passedTests = results.reduce((sum, result) => sum + (Number(result.passed_test_cases) || 0), 0);
  const totalTests = results.reduce((sum, result) => sum + (Number(result.total_test_cases) || 0), 0);

  const handleSearchChange = (value) => {
    setSearch(value);
    setPage(1);
  };

  const renderBreakdown = (result) => {
    const questions = result.question_results || [];
    if (!questions.length) {
      return <p className="text-sm text-slate-600 dark:text-slate-400">No question details are available for this result yet.</p>;
    }
    return (
      <div className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">Question breakdown for {result.assessment_title || 'this assessment'}</caption>
          <thead className="text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="whitespace-nowrap py-2 pr-4 font-semibold">Question</th>
              <th scope="col" className="whitespace-nowrap py-2 pr-4 text-right font-semibold">Score</th>
              <th scope="col" className="whitespace-nowrap py-2 pr-4 text-right font-semibold">Tests passed</th>
              <th scope="col" className="whitespace-nowrap py-2 font-semibold">Verdict</th>
            </tr>
          </thead>
          <tbody>
            {questions.map((question) => {
              const label = question.question_title ? `Q${question.question_order}: ${question.question_title}` : '—';
              return (
                <tr key={question.question_id} className="border-t border-slate-200 dark:border-slate-800">
                  <td className="max-w-[18rem] truncate py-2 pr-4" title={label}>{label}</td>
                  <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums">{question.marks_obtained ?? '—'} / {question.total_marks ?? '—'}</td>
                  <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums">{question.passed_test_cases ?? '—'} / {question.total_test_cases ?? '—'}</td>
                  <td className="py-2 capitalize">{(question.verdict || '').replaceAll('_', ' ') || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const renderBody = () => {
    if (loading) {
      return <div className="py-12"><LoadingSpinner size="lg" label="Loading results…" /></div>;
    }
    if (error) {
      return <ErrorState message={`${error} Check your connection and try again.`} onRetry={() => setReloadKey((current) => current + 1)} />;
    }
    if (!filteredResults.length) {
      return search.trim() ? (
        <EmptyState
          icon={Search}
          title={`No results for "${search.trim()}"`}
          description="Try another assessment name."
          action={<Button variant="outline" onClick={() => handleSearchChange('')}>Clear search</Button>}
        />
      ) : (
        <EmptyState
          icon={BarChart3}
          title="No results yet"
          description="Your scores appear here after you submit an assessment."
        />
      );
    }
    return (
      <div className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[820px] text-left text-sm">
          <caption className="sr-only">Your assessment results</caption>
          <thead className="text-slate-600 dark:text-slate-300">
            <tr>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Assessment</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Score</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Percentage</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 text-right font-semibold">Tests passed</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Status</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">Submitted</th>
              <th scope="col" className="px-4 py-3"><span className="sr-only">Question breakdown</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredResults.map((result) => {
              const isExpanded = expandedResult === result.assignment_id;
              const breakdownId = `breakdown-${result.assignment_id || result.id}`;
              return (
                <React.Fragment key={result.assignment_id || result.id}>
                  <tr className="text-slate-700 dark:text-slate-200">
                    <td className="max-w-[16rem] truncate px-4 py-3 font-medium" title={result.assessment_title || undefined}>
                      {result.assessment_title || '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{result.marks_obtained ?? '—'} / {result.total_marks ?? '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{Number(result.percentage || 0).toFixed(1)}%</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{result.passed_test_cases ?? 0} / {result.total_test_cases ?? 0}</td>
                    <td className="px-4 py-3">
                      <Badge variant={statusVariants[result.status] || 'primary'}>
                        {(result.status || 'processing').replaceAll('_', ' ')}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{dateLabel(result.submitted_at)}</td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="ghost" aria-expanded={isExpanded} aria-controls={isExpanded ? breakdownId : undefined}
                        aria-label={`${isExpanded ? 'Hide' : 'Show'} question breakdown for ${result.assessment_title || 'this assessment'}`}
                        onClick={() => setExpandedResult((current) => current === result.assignment_id ? null : result.assignment_id)}>
                        {isExpanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                        Breakdown
                      </Button>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr id={breakdownId}>
                      <td colSpan="7" className="bg-slate-50 px-4 py-4 dark:bg-slate-900/70">
                        {renderBreakdown(result)}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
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
        title="My Results"
        actions={(
          <Button variant="outline" icon={RefreshCw} onClick={() => setReloadKey((current) => current + 1)} loading={loading}>
            Refresh
          </Button>
        )}
      >
        <SearchInput
          id="results-search"
          className="w-full sm:max-w-md"
          value={search}
          onChange={handleSearchChange}
          placeholder="Assessment name"
          label="Search results on this page"
        />
      </PageHeader>

      {!loading && !error && results.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Scorecards" value={results.length} icon={ClipboardList} tone="primary" caption="On this page" />
          <StatCard
            label="Average score"
            value={evaluatedResults.length ? `${averageScore.toFixed(1)}%` : '—'}
            icon={BarChart3}
            tone="info"
            caption="Evaluated scorecards only"
          />
          <StatCard
            label="Test cases passed"
            value={`${passedTests} / ${totalTests}`}
            icon={CheckCircle2}
            tone="success"
            caption="Best or latest attempt per question"
          />
        </div>
      )}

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

export default StudentResultsPage;
