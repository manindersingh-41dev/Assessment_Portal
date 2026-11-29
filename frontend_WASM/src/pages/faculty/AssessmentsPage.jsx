import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Badge, Card, EmptyState, ErrorState, PageHeader, SearchInput } from '../../components/Common';
import { ConfirmDialog } from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';

const endpoints = config.api.endpoints;

const getList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

const dateLabel = (value) => {
  if (!value) return 'Not scheduled';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not scheduled' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const statusVariant = (status) => ({
  active: 'success',
  scheduled: 'info',
  draft: 'warning',
  closed: 'primary',
  archived: 'primary',
}[status] || 'primary');

const AssessmentsPage = () => {
  const [assessments, setAssessments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deletingAssessmentId, setDeletingAssessmentId] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);

  const fetchAssessments = useCallback(async () => {
    try {
      const response = await api.get(endpoints.assessments.list, { params: { page_size: 100 } });
      setAssessments(getList(response.data));
      setLoadError('');
    } catch (error) {
      const message = error.response?.data?.detail || 'Failed to load assessments.';
      setLoadError(message);
      addNotification(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [addNotification]);

  useEffect(() => {
    let active = true;
    api.get(endpoints.assessments.list, { params: { page_size: 100 } })
      .then((response) => {
        if (!active) return;
        setAssessments(getList(response.data));
        setLoadError('');
      })
      .catch((error) => {
        if (!active) return;
        const message = error.response?.data?.detail || 'Failed to load assessments.';
        setLoadError(message);
        addNotification(message, 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [addNotification]);

  const retryFetchAssessments = () => {
    setLoading(true);
    fetchAssessments();
  };

  const deleteAssessment = async (assessment) => {
    setDeletingAssessmentId(assessment.id);
    try {
      await api.delete(endpoints.assessments.delete(assessment.id));
      setAssessments((current) => current.filter((item) => item.id !== assessment.id));
      addNotification('Assessment deleted.', 'success');
    } catch (error) {
      addNotification(error.response?.data?.error || error.response?.data?.detail || 'Could not delete this assessment.', 'error');
    } finally {
      setDeletingAssessmentId(null);
      setConfirmTarget(null);
    }
  };

  const filteredAssessments = useMemo(() => assessments.filter((assessment) => {
    const matchesSearch = assessment.title?.toLowerCase().includes(search.trim().toLowerCase());
    const matchesStatus = statusFilter === 'all' || assessment.status === statusFilter;
    return matchesSearch && matchesStatus;
  }), [assessments, search, statusFilter]);

  const searchTerm = search.trim();
  const goToCreate = () => navigate('/faculty/assessments/create');

  const renderEmpty = () => {
    if (!assessments.length) {
      return (
        <EmptyState
          icon={ClipboardList}
          title="No assessments yet"
          action={<Button onClick={goToCreate} icon={Plus}>Create Assessment</Button>}
        />
      );
    }
    if (searchTerm) {
      return (
        <EmptyState
          icon={Search}
          title={`No results for "${searchTerm}"`}
          action={<Button variant="outline" onClick={() => setSearch('')}>Clear Search</Button>}
        />
      );
    }
    return (
      <EmptyState
        icon={Search}
        title="No assessments with this status"
        action={<Button variant="outline" onClick={() => setStatusFilter('all')}>Show All Statuses</Button>}
      />
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assessments"
        actions={<Button onClick={goToCreate} icon={Plus}>Create Assessment</Button>}
      >
        <SearchInput
          id="assessment-search"
          label="Search assessments"
          placeholder="Search by title"
          value={search}
          onChange={setSearch}
          className="min-w-64 flex-1"
        />
        <div className="w-full sm:w-52">
          <Input as="select" label="Status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="active">Active</option>
            <option value="closed">Closed</option>
            <option value="archived">Archived</option>
          </Input>
        </div>
      </PageHeader>

      <Card>
        {loading ? (
          <div className="flex min-h-56 items-center justify-center">
            <LoadingSpinner size="md" label="Loading assessments…" />
          </div>
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={retryFetchAssessments} />
        ) : filteredAssessments.length === 0 ? (
          renderEmpty()
        ) : (
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full min-w-[760px] text-left text-sm">
              <caption className="sr-only">Your assessments</caption>
              <thead>
                <tr className="text-xs text-slate-600 dark:text-slate-300">
                  <th scope="col" className="px-4 py-3 font-semibold">Assessment</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Questions</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Total Marks</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Students</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Schedule</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAssessments.map((assessment) => (
                  <tr key={assessment.id}>
                    <td className="max-w-xs px-4 py-3">
                      <p className="truncate font-semibold text-slate-900 dark:text-white" title={assessment.title}>{assessment.title || '—'}</p>
                      {assessment.description && (
                        <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">{assessment.description}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">
                      {assessment.question_count ?? assessment.assessment_questions?.length ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{assessment.total_marks ?? '—'}</td>
                    <td className="px-4 py-3 text-right text-slate-700 dark:text-slate-300">{assessment.assignment_count ?? 0}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                      <span className="inline-flex items-start gap-2">
                        <CalendarClock className="mt-1 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{dateLabel(assessment.start_time)}<br />to {dateLabel(assessment.end_time)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={statusVariant(assessment.status)}>{assessment.status || 'draft'}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button variant="ghost" size="sm" icon={Eye} aria-label={`View ${assessment.title}`} onClick={() => navigate(`/faculty/assessments/${assessment.id}`)}>View</Button>
                        <Button variant="outline" size="sm" icon={Pencil} aria-label={`Edit ${assessment.title}`} onClick={() => navigate(`/faculty/assessments/${assessment.id}/edit`)}>Edit</Button>
                        <Button
                          variant="danger"
                          size="sm"
                          icon={Trash2}
                          loading={deletingAssessmentId === assessment.id}
                          disabled={deletingAssessmentId !== null && deletingAssessmentId !== assessment.id}
                          aria-label={`Delete ${assessment.title}`}
                          onClick={() => setConfirmTarget(assessment)}
                        >Delete</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmDialog
        isOpen={Boolean(confirmTarget)}
        title="Delete Assessment"
        confirmLabel="Delete Assessment"
        busyLabel="Deleting…"
        tone="danger"
        busy={deletingAssessmentId !== null}
        onConfirm={() => confirmTarget && deleteAssessment(confirmTarget)}
        onCancel={() => setConfirmTarget(null)}
      >
        <p>
          This permanently deletes <strong className="text-slate-900 dark:text-white">{confirmTarget?.title}</strong> together with its student assignments, submissions and results.
        </p>
        <p>This cannot be undone.</p>
      </ConfirmDialog>
    </div>
  );
};

export default AssessmentsPage;
