import React, { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, FileQuestion, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/client.js';
import { config } from '../../constants/config.js';
import { Badge, Card, EmptyState, ErrorState, PageHeader, PaginationBar, SearchInput } from '../../components/Common.jsx';
import Button from '../../components/Button.jsx';
import Input from '../../components/Input.jsx';
import LoadingSpinner from '../../components/LoadingSpinner.jsx';
import Modal, { ConfirmDialog } from '../../components/Modal.jsx';
import BulkQuestionImportModal from './BulkQuestionImportModal.jsx';
import { useNotificationStore } from '../../store/notificationStore.js';
import { formatDate } from '../../utils/formatters.js';

const PAGE_SIZE = 10;

const getApiError = (error, fallback) => {
  const data = error?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data?.error === 'string') return data.error;
  if (typeof data === 'string') return data;
  if (data && typeof data === 'object') {
    const firstError = Object.values(data).flat(Infinity).find((value) => typeof value === 'string');
    if (firstError) return firstError;
  }
  return fallback;
};

const statusVariant = (status) => ({
  active: 'success',
  draft: 'warning',
  archived: 'primary',
}[status?.toLowerCase()] || 'primary');

const loadQuestionPages = async () => {
  let url = config.api.endpoints.questions.list;
  const allQuestions = [];
  const visitedPages = new Set();

  // The active API paginates without supporting search/filter query params.
  // Load each page so search and filters cover the full question bank.
  while (url && !visitedPages.has(url)) {
    visitedPages.add(url);
    const response = await api.get(url);
    const payload = response.data;
    allQuestions.push(...(Array.isArray(payload) ? payload : payload.results || []));
    url = Array.isArray(payload) ? null : payload.next;
  }

  return allQuestions;
};

const QuestionBankPage = () => {
  const [questions, setQuestions] = useState([]);
  const [search, setSearch] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedQuestionId, setSelectedQuestionId] = useState(null);
  const [detailsRecord, setDetailsRecord] = useState(null);
  const [detailsErrorRecord, setDetailsErrorRecord] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);

  useEffect(() => {
    let isCurrent = true;
    loadQuestionPages()
      .then((allQuestions) => {
        if (isCurrent) setQuestions(allQuestions);
      })
      .catch((error) => {
        if (!isCurrent) return;
        const message = getApiError(error, 'Could not load the question bank.');
        setLoadError(message);
        addNotification(getApiError(error, 'Failed to fetch questions.'), 'error');
      })
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => { isCurrent = false; };
  }, [refreshVersion, addNotification]);

  const refreshQuestions = () => {
    setLoadError('');
    setLoading(true);
    setRefreshVersion((version) => version + 1);
  };

  useEffect(() => {
    if (!selectedQuestionId) return undefined;

    let isCurrent = true;
    api.get(config.api.endpoints.questions.detail(selectedQuestionId))
      .then(({ data }) => {
        if (isCurrent) setDetailsRecord({ id: selectedQuestionId, data });
      })
      .catch((error) => {
        if (isCurrent) {
          const message = getApiError(error, 'Could not load question details.');
          setDetailsErrorRecord({ id: selectedQuestionId, message });
          addNotification(message, 'error');
        }
      });

    return () => { isCurrent = false; };
  }, [selectedQuestionId, addNotification]);

  const questionDetails = detailsRecord?.id === selectedQuestionId ? detailsRecord.data : null;
  const detailsError = detailsErrorRecord?.id === selectedQuestionId ? detailsErrorRecord.message : '';
  const detailsLoading = Boolean(selectedQuestionId) && !questionDetails && !detailsError;

  const filteredQuestions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return questions.filter((question) => {
      const matchesSearch = !term || `${question.title || ''} ${question.description || ''}`.toLowerCase().includes(term);
      const matchesDifficulty = difficultyFilter === 'all' || question.difficulty?.toLowerCase() === difficultyFilter;
      const matchesStatus = statusFilter === 'all' || question.status?.toLowerCase() === statusFilter;
      return matchesSearch && matchesDifficulty && matchesStatus;
    });
  }, [questions, search, difficultyFilter, statusFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredQuestions.length / PAGE_SIZE));
  const visibleQuestions = filteredQuestions.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(config.api.endpoints.questions.delete(deleteTarget.id));
      addNotification('Question deleted successfully.', 'success');
      setDeleteTarget(null);
      refreshQuestions();
    } catch (error) {
      addNotification(getApiError(error, 'Failed to delete question.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleBulkImported = (createdQuestions) => {
    setSearch('');
    setDifficultyFilter('all');
    setStatusFilter('all');
    setPage(1);
    refreshQuestions();
    addNotification(`${createdQuestions.length} questions and their test cases were added to the question bank.`, 'success');
  };

  const searchTerm = search.trim();
  const filtersActive = difficultyFilter !== 'all' || statusFilter !== 'all';
  const clearSearch = () => { setSearch(''); setPage(1); };
  const clearFilters = () => { setDifficultyFilter('all'); setStatusFilter('all'); setPage(1); };

  const renderEmpty = () => {
    if (!questions.length) {
      return (
        <EmptyState
          icon={FileQuestion}
          title="No questions yet"
          action={<Button onClick={() => navigate('/faculty/questions/create')} icon={Plus}>Create Question</Button>}
        />
      );
    }
    if (searchTerm) {
      return (
        <EmptyState
          icon={Search}
          title={`No results for "${searchTerm}"`}
          action={<Button variant="outline" onClick={clearSearch}>Clear Search</Button>}
        />
      );
    }
    return (
      <EmptyState
        icon={Search}
        title="No questions match these filters"
        action={filtersActive && <Button variant="outline" onClick={clearFilters}>Clear Filters</Button>}
      />
    );
  };

  const detailHeading = 'text-sm font-semibold text-slate-900 dark:text-white';
  const detailText = 'mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300';
  const codeBlock = 'mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-800 dark:bg-slate-950 dark:text-slate-200';

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      <PageHeader
        title="Question Bank"
        actions={(
          <>
            <Button variant="outline" onClick={() => setBulkImportOpen(true)} icon={Upload}>Upload Questions</Button>
            <Button onClick={() => navigate('/faculty/questions/create')} icon={Plus}>Create Question</Button>
          </>
        )}
      >
        <SearchInput
          id="question-bank-search"
          label="Search questions"
          placeholder="Search title or description"
          value={search}
          onChange={(value) => { setSearch(value); setPage(1); }}
          className="min-w-64 flex-1"
        />
        <div className="w-full sm:w-48">
          <Input
            as="select"
            label="Difficulty"
            value={difficultyFilter}
            onChange={(event) => { setDifficultyFilter(event.target.value); setPage(1); }}
          >
            <option value="all">All Difficulties</option>
            <option value="easy">Easy</option>
            <option value="medium">Medium</option>
            <option value="hard">Hard</option>
          </Input>
        </div>
        <div className="w-full sm:w-48">
          <Input
            as="select"
            label="Status"
            value={statusFilter}
            onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Input>
        </div>
      </PageHeader>

      <Card className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
          Questions
          {!loading && !loadError && (
            <span className="ml-2 text-sm font-normal tabular-nums text-slate-600 dark:text-slate-400">
              {filteredQuestions.length} {filteredQuestions.length === 1 ? 'question' : 'questions'}
            </span>
          )}
        </h2>

        {loading ? (
          <div className="flex min-h-56 items-center justify-center">
            <LoadingSpinner size="md" label="Loading questions…" />
          </div>
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={refreshQuestions} />
        ) : visibleQuestions.length === 0 ? (
          renderEmpty()
        ) : (
          <>
            <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">Questions in your question bank</caption>
                <thead className="text-xs text-slate-600 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-semibold">Question</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Topic</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Difficulty</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Marks</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-4 py-3 font-semibold">Created</th>
                    <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleQuestions.map((question) => (
                    <tr key={question.id}>
                      <td className="max-w-xs px-4 py-3">
                        <p className="truncate font-semibold text-slate-900 dark:text-white" title={question.title}>{question.title || '—'}</p>
                        {question.description && <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">{question.description}</p>}
                      </td>
                      <td className="max-w-40 px-4 py-3">
                        {question.topic
                          ? <span className="inline-block max-w-full truncate rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300" title={question.topic}>{question.topic}</span>
                          : <span className="text-slate-500">—</span>}
                      </td>
                      <td className="px-4 py-3 capitalize text-slate-700 dark:text-slate-300">{question.difficulty || '—'}</td>
                      <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{question.total_marks ?? '—'}</td>
                      <td className="px-4 py-3">
                        {question.status ? <Badge variant={statusVariant(question.status)}>{question.status}</Badge> : <span className="text-slate-500">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">{question.created_at ? formatDate(question.created_at) : '—'}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" variant="ghost" aria-label={`View ${question.title}`} onClick={() => setSelectedQuestionId(question.id)} icon={Eye}>View</Button>
                          <Button size="sm" variant="outline" aria-label={`Edit ${question.title}`} onClick={() => navigate(`/faculty/questions/${question.id}/edit`)} icon={Pencil}>Edit</Button>
                          <Button
                            size="sm"
                            variant="danger"
                            aria-label={`Delete ${question.title}`}
                            title={question.has_submissions ? 'Questions with submissions cannot be deleted' : question.status?.toLowerCase() === 'draft' ? 'Delete question' : 'Only draft questions can be deleted'}
                            disabled={question.status?.toLowerCase() !== 'draft' || question.has_submissions}
                            onClick={() => setDeleteTarget(question)}
                            icon={Trash2}
                          >Delete</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">Only draft questions without submissions can be deleted.</p>
            <PaginationBar
              page={page}
              pageSize={PAGE_SIZE}
              total={filteredQuestions.length}
              onPrevious={() => setPage((value) => Math.max(1, value - 1))}
              onNext={() => setPage((value) => Math.min(pageCount, value + 1))}
            />
          </>
        )}
      </Card>

      <Modal
        isOpen={Boolean(selectedQuestionId)}
        onClose={() => setSelectedQuestionId(null)}
        title={questionDetails?.title || 'Question Details'}
        headerExtra={questionDetails?.status && <Badge variant={statusVariant(questionDetails.status)}>{questionDetails.status}</Badge>}
        size="2xl"
        footer={(
          <>
            <Button variant="outline" onClick={() => setSelectedQuestionId(null)}>Close</Button>
            {questionDetails && <Button icon={Pencil} onClick={() => navigate(`/faculty/questions/${questionDetails.id}/edit`)}>Edit Question</Button>}
          </>
        )}
      >
        {detailsLoading ? (
          <div className="flex justify-center py-8">
            <LoadingSpinner size="md" label="Loading question details…" />
          </div>
        ) : questionDetails ? (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ['Difficulty', questionDetails.difficulty],
                ['Total Marks', questionDetails.total_marks],
                ['Language', questionDetails.language?.toUpperCase() || 'C'],
                ['Time Limit', questionDetails.time_limit_seconds != null ? `${questionDetails.time_limit_seconds} seconds` : null],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</dt>
                  <dd className="mt-1 text-sm font-semibold capitalize tabular-nums text-slate-900 dark:text-white">{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3 className={detailHeading}>Problem Statement</h3>
              <p className={detailText}>{questionDetails.description || '—'}</p>
            </section>
            <div className="grid gap-4 sm:grid-cols-2">
              <section>
                <h3 className={detailHeading}>Input Format</h3>
                <p className={detailText}>{questionDetails.input_format || '—'}</p>
              </section>
              <section>
                <h3 className={detailHeading}>Output Format</h3>
                <p className={detailText}>{questionDetails.output_format || '—'}</p>
              </section>
            </div>
            <section>
              <h3 className={detailHeading}>Constraints</h3>
              <p className={detailText}>{questionDetails.constraints || '—'}</p>
            </section>
            <div className="grid gap-4 sm:grid-cols-2">
              <section>
                <h3 className={detailHeading}>Sample Input</h3>
                <pre className={codeBlock}>{questionDetails.sample_input || '—'}</pre>
              </section>
              <section>
                <h3 className={detailHeading}>Sample Output</h3>
                <pre className={codeBlock}>{questionDetails.sample_output || '—'}</pre>
              </section>
            </div>
            {questionDetails.sample_explanation && (
              <section>
                <h3 className={detailHeading}>Sample Explanation</h3>
                <p className={detailText}>{questionDetails.sample_explanation}</p>
              </section>
            )}
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Created {questionDetails.created_at ? formatDate(questionDetails.created_at, 'long') : '—'}
            </p>
            {Array.isArray(questionDetails.test_cases) && (
              <section>
                <h3 className={detailHeading}>Test Cases ({questionDetails.test_cases.length})</h3>
                {questionDetails.test_cases.length ? (
                  <div className="mt-3 space-y-3">
                    {questionDetails.test_cases.map((testCase, index) => (
                      <div key={testCase.id || index} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="font-semibold text-slate-900 dark:text-white">Test Case {testCase.order || index + 1}</span>
                          <span className="flex items-center gap-3 text-slate-600 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              {testCase.is_sample ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                              {testCase.is_sample ? 'Sample (shown to students)' : 'Hidden'}
                            </span>
                            <span className="tabular-nums">{testCase.marks ?? '—'} marks</span>
                          </span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div><p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Input</p><pre className={codeBlock}>{testCase.input || '—'}</pre></div>
                          <div><p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Expected Output</p><pre className={codeBlock}>{testCase.expected_output || '—'}</pre></div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">No test cases yet. Edit the question to add them.</p>}
              </section>
            )}
          </div>
        ) : detailsError ? (
          <ErrorState message={detailsError} />
        ) : (
          <p className="py-8 text-sm text-slate-600 dark:text-slate-400">Question details are unavailable.</p>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Delete Question"
        confirmLabel="Delete Question"
        busyLabel="Deleting…"
        tone="danger"
        busy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      >
        <p>
          This permanently deletes <strong className="text-slate-900 dark:text-white">{deleteTarget?.title}</strong> and all of its test cases. This cannot be undone.
        </p>
      </ConfirmDialog>

      <BulkQuestionImportModal
        isOpen={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        onImported={handleBulkImported}
      />
    </div>
  );
};

export default QuestionBankPage;
