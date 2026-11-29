import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronLeft, ChevronRight, FileQuestion, Plus, Trash2, Upload, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Alert, Breadcrumbs, Card, CardTitle, EmptyState, PageHeader, SearchInput } from '../../components/Common';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';
import QuestionCreateModal from './QuestionCreateModal';
import BulkQuestionImportModal from './BulkQuestionImportModal';

const STEPS = ['Basic Details', 'Questions', 'Settings', 'Student Access', 'Review & Publish'];
const endpoints = config.api.endpoints;

const asList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  if (Array.isArray(data?.data)) return data.data;
  return [];
};

const unwrapAssessment = (data) => data?.assessment || data;

const loadQuestionBankPages = async () => {
  let url = endpoints.questions.list;
  const allQuestions = [];
  const visitedPages = new Set();

  while (url && !visitedPages.has(url)) {
    visitedPages.add(url);
    const response = await api.get(url);
    const payload = response.data;
    allQuestions.push(...asList(payload));
    url = Array.isArray(payload) ? null : payload?.next || null;
  }

  return allQuestions;
};

const toDateTimeInput = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 16);
};

const formatDate = (value) => {
  if (!value) return 'Not set';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not set' : date.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
};

const getErrorMessage = (error, fallback) => {
  const data = error?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data?.error === 'string') return data.error;
  if (data && typeof data === 'object') {
    const firstError = Object.values(data).flat(Infinity).find((item) => typeof item === 'string');
    if (firstError) return firstError;
  }
  return error?.message || fallback;
};

const getAssessmentQuestions = (assessment) => {
  const links = assessment?.questions || assessment?.assessment_questions || [];
  return links.map((link) => {
    const question = link.question && typeof link.question === 'object' ? link.question : null;
    return {
      id: question?.id || link.question || link.id,
      title: link.question_title || question?.title || link.title || 'Untitled question',
      difficulty: link.question_difficulty || question?.difficulty || link.difficulty || 'medium',
      marks: Number(link.marks || link.total_marks || question?.total_marks || 10),
    };
  }).filter((question) => question.id);
};

const CreateAssessmentWizard = ({ isEdit = false, assessmentId = null }) => {
  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [initialLoading, setInitialLoading] = useState(Boolean(isEdit));
  const [timerPreferenceLoaded, setTimerPreferenceLoaded] = useState(Boolean(isEdit));
  const [questionBank, setQuestionBank] = useState([]);
  const [questionSearch, setQuestionSearch] = useState('');
  const [questionDifficulty, setQuestionDifficulty] = useState('all');
  const [createQuestionOpen, setCreateQuestionOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [students, setStudents] = useState([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentsUnavailable, setStudentsUnavailable] = useState(false);
  const [selectedStudents, setSelectedStudents] = useState([]);
  const [assessment, setAssessment] = useState(null);
  const [persistedAssessmentId, setPersistedAssessmentId] = useState(null);
  const [formData, setFormData] = useState({
    title: '',
    description: '',
    instructions: '',
    duration_minutes: 60,
    is_timed: true,
    is_open_to_all_students: true,
    start_time: '',
    end_time: '',
    selected_questions: [],
  });
  const timerPreferenceSaveQueueRef = useRef(Promise.resolve());
  // UI only: once a step fails validation, show the problems next to its fields.
  const [attemptedSteps, setAttemptedSteps] = useState({});

  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);
  const canEditStudents = !isEdit || (!assessment?.is_published && !assessment?.published_at);
  const totalMarks = useMemo(
    () => formData.selected_questions.reduce((sum, question) => sum + Number(question.marks || 0), 0),
    [formData.selected_questions],
  );
  const filteredQuestions = useMemo(() => questionBank.filter((question) => {
    const query = questionSearch.trim().toLowerCase();
    const matchesSearch = !query || question.title?.toLowerCase().includes(query);
    const matchesDifficulty = questionDifficulty === 'all'
      || question.difficulty?.toLowerCase() === questionDifficulty;
    return matchesSearch && matchesDifficulty;
  }), [questionBank, questionSearch, questionDifficulty]);
  const filteredStudents = useMemo(() => students.filter((student) => {
    const query = studentSearch.trim().toLowerCase();
    const name = `${student.first_name || ''} ${student.last_name || ''}`.trim().toLowerCase();
    return !query || name.includes(query) || student.email?.toLowerCase().includes(query);
  }), [students, studentSearch]);

  useEffect(() => {
    let active = true;

    const load = async () => {
      const preferenceRequest = isEdit
        ? Promise.resolve(null)
        : api.get(endpoints.auth.facultyProfile);
      const [questionsResult, studentsResult, preferenceResult] = await Promise.allSettled([
        loadQuestionBankPages(),
        api.get(endpoints.users.studentsList),
        preferenceRequest,
      ]);

      if (!active) return;
      const loadedQuestionBank = questionsResult.status === 'fulfilled'
        ? asList(questionsResult.value)
        : [];
      if (questionsResult.status === 'fulfilled') {
        setQuestionBank(loadedQuestionBank);
      } else {
        addNotification('Could not load your question bank.', 'error');
      }
      if (studentsResult.status === 'fulfilled') {
        setStudents(asList(studentsResult.value.data));
      } else {
        setStudentsUnavailable(true);
      }
      if (!isEdit) {
        if (preferenceResult.status === 'fulfilled') {
          const savedTimerPreference = preferenceResult.value?.data?.default_assessment_is_timed;
          if (typeof savedTimerPreference === 'boolean') {
            setFormData((current) => ({ ...current, is_timed: savedTimerPreference }));
          }
        } else {
          addNotification('Could not load your saved timer preference; using the timed default.', 'warning');
        }
        setTimerPreferenceLoaded(true);
      }

      if (isEdit && assessmentId) {
        try {
          const response = await api.get(endpoints.assessments.detail(assessmentId));
          const current = unwrapAssessment(response.data);
          if (!active) return;
          setAssessment(current);
          setPersistedAssessmentId(current.id || assessmentId);
          setFormData({
            title: current.title || '',
            description: current.description || '',
            instructions: current.instructions || '',
            duration_minutes: current.duration_minutes || 60,
            is_timed: current.is_timed !== false,
            is_open_to_all_students: current.is_open_to_all_students !== false,
            start_time: toDateTimeInput(current.start_time || current.start_datetime),
            end_time: toDateTimeInput(current.end_time || current.end_datetime),
            selected_questions: getAssessmentQuestions(current).map((question) => ({
              ...loadedQuestionBank.find((bankQuestion) => String(bankQuestion.id) === String(question.id)),
              ...question,
            })),
          });

          try {
            const assignmentResponse = await api.get(endpoints.assessments.assignments(assessmentId), {
              params: { student_ids_only: 1 },
            });
            const ids = asList(assignmentResponse.data?.student_ids).filter(Boolean);
            if (active) setSelectedStudents(ids);
          } catch {
            // Assignment data is optional for editing assessment content.
          }
        } catch (error) {
          if (active) addNotification(getErrorMessage(error, 'Failed to load this assessment.'), 'error');
        }
      }

      if (active) setInitialLoading(false);
    };

    load();
    return () => { active = false; };
  }, [addNotification, assessmentId, isEdit]);

  const updateField = (field, value) => {
    setFormData((current) => ({ ...current, [field]: value }));
  };

  const updateTimerPreference = (value) => {
    updateField('is_timed', value);
    timerPreferenceSaveQueueRef.current = timerPreferenceSaveQueueRef.current
      .catch(() => undefined)
      .then(() => api.patch(endpoints.auth.facultyProfile, {
        default_assessment_is_timed: value,
      }))
      .catch((error) => {
        addNotification(
          getErrorMessage(error, 'This assessment setting changed, but your default preference could not be saved.'),
          'warning',
        );
      });
  };

  const addQuestion = (question) => {
    if (formData.selected_questions.some((item) => item.id === question.id)) return;
    setFormData((current) => ({
      ...current,
      selected_questions: [
        ...current.selected_questions,
        { ...question, marks: Number(question.total_marks || question.marks || 10) },
      ],
    }));
  };

  const handleQuestionCreated = (question) => {
    setQuestionBank((current) => [question, ...current.filter((item) => item.id !== question.id)]);
    addQuestion(question);
    setQuestionSearch('');
    setQuestionDifficulty('all');
    addNotification('Question created and added to this assessment.', 'success');
  };

  const handleBulkQuestionsImported = (createdQuestions) => {
    setQuestionBank((current) => [
      ...createdQuestions,
      ...current.filter((question) => !createdQuestions.some((created) => created.id === question.id)),
    ]);
    setFormData((current) => {
      const selectedIds = new Set(current.selected_questions.map((question) => question.id));
      const additions = createdQuestions
        .filter((question) => !selectedIds.has(question.id))
        .map((question) => ({
          ...question,
          marks: Number(question.total_marks || 10),
        }));
      return {
        ...current,
        selected_questions: [...current.selected_questions, ...additions],
      };
    });
    setQuestionSearch('');
    setQuestionDifficulty('all');
    addNotification(
      `${createdQuestions.length} questions and their test cases were added to the question bank and this assessment.`,
      'success',
    );
  };

  const handleExistingQuestionsAdded = (existingQuestions) => {
    setFormData((current) => {
      const selectedIds = new Set(current.selected_questions.map((question) => String(question.id)));
      const additions = existingQuestions
        .filter((question) => !selectedIds.has(String(question.id)))
        .map((question) => ({
          ...question,
          marks: Number(question.total_marks || question.marks || 10),
        }));

      return additions.length
        ? { ...current, selected_questions: [...current.selected_questions, ...additions] }
        : current;
    });
    setQuestionSearch('');
    setQuestionDifficulty('all');
    addNotification(
      `${existingQuestions.length} existing question${existingQuestions.length === 1 ? '' : 's'} added to this assessment.`,
      'success',
    );
  };

  const removeQuestion = (questionId) => {
    setFormData((current) => ({
      ...current,
      selected_questions: current.selected_questions.filter((question) => question.id !== questionId),
    }));
  };

  const updateQuestionMarks = (questionId, marks) => {
    setFormData((current) => ({
      ...current,
      selected_questions: current.selected_questions.map((question) => (
        question.id === questionId ? { ...question, marks: Number(marks) } : question
      )),
    }));
  };

  const toggleStudent = (studentId) => {
    setSelectedStudents((current) => current.includes(studentId)
      ? current.filter((id) => id !== studentId)
      : [...current, studentId]);
  };

  const validateStep = () => {
    if (step === 0 && !formData.title.trim()) {
      addNotification('Enter an assessment title to continue.', 'warning');
      return false;
    }
    if (step === 1 && formData.selected_questions.length === 0) {
      addNotification('Add at least one question to continue.', 'warning');
      return false;
    }
    if (step === 2) {
      const start = new Date(formData.start_time);
      const end = new Date(formData.end_time);
      if (!formData.start_time || !formData.end_time || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        addNotification('Set a start and end time for the assessment.', 'warning');
        return false;
      }
      if (end <= start) {
        addNotification('The end time must be after the start time.', 'warning');
        return false;
      }
      if (formData.is_timed && (!Number.isInteger(Number(formData.duration_minutes)) || Number(formData.duration_minutes) < 1)) {
        addNotification('Assessment duration must be at least one minute.', 'warning');
        return false;
      }
      if (totalMarks > 1000) {
        addNotification('Assessment total marks cannot exceed 1,000.', 'warning');
        return false;
      }
    }
    if (step === 3 && canEditStudents
      && !formData.is_open_to_all_students && selectedStudents.length === 0) {
      addNotification('Select at least one student, or make the assessment available to all students.', 'warning');
      return false;
    }
    return true;
  };

  const nextStep = () => {
    if (validateStep()) setStep((current) => Math.min(current + 1, STEPS.length - 1));
    else setAttemptedSteps((current) => ({ ...current, [step]: true }));
  };

  // Plain-language field errors, shown after the person tries to continue.
  const fieldErrors = (() => {
    if (!attemptedSteps[step]) return {};
    const errors = {};
    if (step === 0 && !formData.title.trim()) errors.title = 'Enter a title for this assessment.';
    if (step === 2) {
      const start = new Date(formData.start_time);
      const end = new Date(formData.end_time);
      if (!formData.start_time || Number.isNaN(start.getTime())) errors.start_time = 'Choose when the assessment opens.';
      if (!formData.end_time || Number.isNaN(end.getTime())) errors.end_time = 'Choose when the assessment closes.';
      else if (!errors.start_time && end <= start) errors.end_time = 'The end time must be after the start time.';
      if (formData.is_timed && (!Number.isInteger(Number(formData.duration_minutes)) || Number(formData.duration_minutes) < 1)) {
        errors.duration_minutes = 'Enter a whole number of minutes, at least 1.';
      }
    }
    return errors;
  })();

  const payload = () => ({
    title: formData.title.trim(),
    description: formData.description,
    instructions: formData.instructions,
    duration_minutes: Number(formData.duration_minutes),
    is_timed: formData.is_timed,
    is_open_to_all_students: formData.is_open_to_all_students,
    start_time: new Date(formData.start_time).toISOString(),
    end_time: new Date(formData.end_time).toISOString(),
    total_marks: totalMarks,
    questions: formData.selected_questions.map((question, index) => ({
      question: question.id,
      marks: Number(question.marks),
      order: index + 1,
    })),
  });

  const publishAndAssign = async (id) => {
    if (!assessment?.is_published) {
      await api.post(endpoints.assessments.publish(id));
      setAssessment((current) => ({ ...current, is_published: true, status: 'active' }));
    }
    if (!formData.is_open_to_all_students && selectedStudents.length > 0) {
      await api.post(endpoints.assessments.assign(id), { student_ids: selectedStudents });
    }
  };

  const handleSubmit = async () => {
    if (!validateStep() || formData.selected_questions.some((question) => question.marks < 1 || question.marks > 100)) {
      if (formData.selected_questions.some((question) => question.marks < 1 || question.marks > 100)) {
        addNotification('Question marks must be between 1 and 100.', 'warning');
      }
      return;
    }

    setLoading(true);
    let id = persistedAssessmentId;
    try {
      await timerPreferenceSaveQueueRef.current;
      if (isEdit && id) {
        const response = await api.put(endpoints.assessments.update(id), payload());
        const saved = unwrapAssessment(response.data);
        setAssessment((current) => ({ ...current, ...saved }));
      } else if (!id) {
        const response = await api.post(endpoints.assessments.create, payload());
        const saved = unwrapAssessment(response.data);
        id = saved.id;
        setPersistedAssessmentId(id);
        setAssessment(saved);
      }

      if (!id) throw new Error('The server did not return an assessment ID.');
      await publishAndAssign(id);
      addNotification(
        formData.is_open_to_all_students
          ? 'Assessment published for all current and future students.'
          : 'Assessment published and assigned to the selected students.',
        'success',
      );
      navigate('/faculty/assessments');
    } catch (error) {
      const message = getErrorMessage(error, 'Failed to save the assessment.');
      addNotification(
        id ? `Assessment ${id === persistedAssessmentId ? 'was saved' : 'was created'}, but the next step failed: ${message}` : message,
        'error',
        7000,
      );
    } finally {
      setLoading(false);
    }
  };

  const pageTitle = isEdit ? 'Edit Assessment' : 'Create Assessment';
  const breadcrumbs = (
    <Breadcrumbs
      items={[
        { label: 'Assessments', onClick: () => navigate('/faculty/assessments') },
        ...(isEdit && formData.title ? [{ label: formData.title }] : []),
        { label: isEdit ? 'Edit' : 'Create' },
      ]}
    />
  );

  if (initialLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title={pageTitle} breadcrumbs={breadcrumbs} />
        <Card className="flex justify-center"><div className="py-8">
          <LoadingSpinner size="lg" label="Loading assessment…" />
        </div></Card>
      </div>
    );
  }

  const isLastStep = step === STEPS.length - 1;
  const reviewItems = [
    { label: 'Title', value: formData.title || '—' },
    { label: 'Questions', value: formData.selected_questions.length },
    { label: 'Total Marks', value: totalMarks },
    { label: 'Time Limit', value: formData.is_timed ? `${formData.duration_minutes} minutes` : 'No time limit after starting' },
    { label: 'Starts', value: formatDate(formData.start_time) },
    { label: 'Ends', value: formatDate(formData.end_time) },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={pageTitle} breadcrumbs={breadcrumbs} />

      <Card>
        <p className="text-sm text-slate-600 dark:text-slate-400" aria-live="polite">
          Step {step + 1} of {STEPS.length}: <span className="font-semibold text-slate-900 dark:text-white">{STEPS[step]}</span>
        </p>
        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {STEPS.map((label, index) => {
            const isDone = index < step;
            const isCurrent = index === step;
            return (
              <li key={label} className="min-w-0">
                <button
                  type="button"
                  onClick={() => isDone && setStep(index)}
                  disabled={index > step}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex min-h-11 w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 disabled:cursor-not-allowed ${
                    isCurrent
                      ? 'border-primary-500 bg-primary-50 font-semibold text-primary-700 dark:bg-primary-950/50 dark:text-primary-300'
                      : isDone
                        ? 'border-slate-200 font-medium text-emerald-700 hover:bg-slate-50 dark:border-slate-700 dark:text-emerald-300 dark:hover:bg-slate-800'
                        : 'border-dashed border-slate-300 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      isDone
                        ? 'bg-emerald-100 dark:bg-emerald-900/40'
                        : isCurrent
                          ? 'bg-primary-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                    aria-hidden="true"
                  >
                    {isDone ? <Check size={14} /> : index + 1}
                  </span>
                  <span className="min-w-0 leading-tight">{label}</span>
                  <span className="sr-only">{isDone ? '(completed)' : isCurrent ? '(current step)' : '(not started)'}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </Card>

      <Card>
        {step === 0 && (
          <div className="space-y-4">
            <CardTitle>Basic Details</CardTitle>
            <Input label="Assessment Title" required value={formData.title} maxLength={200}
              error={fieldErrors.title}
              onChange={(event) => updateField('title', event.target.value)} />
            <Input label="Description" as="textarea" rows={3} value={formData.description}
              onChange={(event) => updateField('description', event.target.value)} />
            <Input label="Instructions for Students" as="textarea" rows={4} value={formData.instructions}
              helperText="Students see these before they start."
              onChange={(event) => updateField('instructions', event.target.value)} />
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>Questions</CardTitle>
              <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400">
                {formData.selected_questions.length} selected · {totalMarks} marks
              </p>
            </div>
            {attemptedSteps[1] && formData.selected_questions.length === 0 && (
              <Alert type="warning">Add at least one question to continue.</Alert>
            )}
            <div className="grid gap-6 lg:grid-cols-2 *:min-w-0">
              <section className="rounded-xl border border-slate-200 p-4 dark:border-slate-700" aria-labelledby="wizard-question-bank">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h3 id="wizard-question-bank" className="font-semibold text-slate-900 dark:text-white">Question Bank</h3>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setBulkImportOpen(true)} icon={Upload}>
                      Upload Questions
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setCreateQuestionOpen(true)} icon={Plus}>
                      Create Question
                    </Button>
                  </div>
                </div>
                <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_180px] *:min-w-0">
                  <SearchInput id="wizard-question-search" label="Search questions" placeholder="Search questions"
                    value={questionSearch} onChange={setQuestionSearch} />
                  <Input as="select" aria-label="Filter by difficulty" value={questionDifficulty}
                    onChange={(event) => setQuestionDifficulty(event.target.value)}>
                    <option value="all">All Difficulties</option>
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </Input>
                </div>
                <ul className="max-h-96 space-y-2 overflow-y-auto">
                  {filteredQuestions.map((question) => {
                    const selected = formData.selected_questions.some((item) => item.id === question.id);
                    return (
                      <li key={question.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white" title={question.title}>{question.title}</p>
                          <p className="mt-1 text-xs capitalize text-slate-500 dark:text-slate-400">
                            {question.difficulty || 'medium'} · {question.total_marks || question.marks || 10} marks
                          </p>
                          <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                            {question.latest_assessment?.title
                              ? `Last used in: ${question.latest_assessment.title}`
                              : 'Not used yet'}
                          </p>
                        </div>
                        <Button size="sm" variant={selected ? 'secondary' : 'outline'} disabled={selected}
                          icon={selected ? Check : Plus}
                          aria-label={selected ? `${question.title} added` : `Add ${question.title}`}
                          onClick={() => addQuestion(question)}>
                          {selected ? 'Added' : 'Add'}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                {filteredQuestions.length === 0 && (
                  questionBank.length ? (
                    <EmptyState
                      icon={FileQuestion}
                      title={questionSearch.trim() ? `No results for "${questionSearch.trim()}"` : 'No questions match this filter'}
                      action={(
                        <Button size="sm" variant="outline" onClick={() => { setQuestionSearch(''); setQuestionDifficulty('all'); }}>
                          {questionSearch.trim() ? 'Clear Search' : 'Clear Filter'}
                        </Button>
                      )}
                    />
                  ) : (
                    <EmptyState
                      icon={FileQuestion}
                      title="Your question bank is empty"
                      action={<Button size="sm" onClick={() => setCreateQuestionOpen(true)} icon={Plus}>Create Question</Button>}
                    />
                  )
                )}
              </section>

              <section aria-labelledby="wizard-selected-questions">
                <h3 id="wizard-selected-questions" className="mb-3 font-semibold text-slate-900 dark:text-white">Selected Questions</h3>
                {formData.selected_questions.length === 0 ? (
                  <EmptyState icon={FileQuestion} title="No questions added yet" description="Use Add next to a question in the bank." />
                ) : (
                  <ol className="max-h-[29rem] space-y-2 overflow-y-auto">
                    {formData.selected_questions.map((question, index) => (
                      <li key={question.id} className="flex items-center gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                        <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">{index + 1}.</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white" title={question.title}>{question.title}</p>
                          <p className="mt-1 text-xs capitalize text-slate-500 dark:text-slate-400">{question.difficulty}</p>
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                          <span className="sr-only">Marks for {question.title}</span>
                          <input type="number" min="1" max="100" value={question.marks}
                            aria-invalid={question.marks < 1 || question.marks > 100 ? true : undefined}
                            onChange={(event) => updateQuestionMarks(question.id, event.target.value)}
                            className={`min-h-11 w-16 rounded-lg border bg-white px-2 text-center text-sm tabular-nums text-slate-900 dark:bg-slate-900 dark:text-white sm:min-h-9 ${
                              question.marks < 1 || question.marks > 100 ? 'border-danger-500' : 'border-slate-300 dark:border-slate-700'
                            }`} />
                          <span aria-hidden="true">marks</span>
                        </label>
                        <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Remove ${question.title}`} onClick={() => removeQuestion(question.id)} />
                      </li>
                    ))}
                  </ol>
                )}
                {formData.selected_questions.some((question) => question.marks < 1 || question.marks > 100) && (
                  <p className="mt-2 text-sm text-danger-600 dark:text-danger-400" role="alert">Each question needs between 1 and 100 marks.</p>
                )}
              </section>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <CardTitle>Settings</CardTitle>
            <div className="grid gap-4 sm:grid-cols-2 *:min-w-0">
              <Input label="Start Date and Time" type="datetime-local" required value={formData.start_time}
                error={fieldErrors.start_time}
                onChange={(event) => updateField('start_time', event.target.value)} />
              <Input label="End Date and Time" type="datetime-local" required value={formData.end_time}
                error={fieldErrors.end_time}
                onChange={(event) => updateField('end_time', event.target.value)} />
              <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700 sm:col-span-2">
                <legend className="px-1 text-sm font-medium text-slate-700 dark:text-slate-200">Time Limit</legend>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" checked={formData.is_timed} disabled={!timerPreferenceLoaded}
                    onChange={(event) => updateTimerPreference(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500" />
                  <span>
                    <span className="block text-sm font-medium text-slate-900 dark:text-white">Use a completion timer</span>
                    <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">When off, students must start during the scheduled window, then may leave and resume later without a time limit.</span>
                    <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">{timerPreferenceLoaded ? 'Your choice is saved as the default for future assessments.' : 'Loading your saved timer preference…'}</span>
                  </span>
                </label>
              </fieldset>
              <Input label="Duration (Minutes)" type="number" min="1" max="480" required={formData.is_timed}
                disabled={!formData.is_timed} value={formData.duration_minutes}
                error={fieldErrors.duration_minutes}
                onChange={(event) => updateField('duration_minutes', event.target.value)} />
              <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Total Marks</p>
                <p className="mt-1 text-xl font-semibold tabular-nums text-slate-900 dark:text-white">{totalMarks}</p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Sum of the question marks. Maximum 1,000.</p>
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>Student Access</CardTitle>
              <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                <Users size={16} aria-hidden="true" />
                {formData.is_open_to_all_students ? 'All current and future students' : `${selectedStudents.length} selected`}
              </p>
            </div>
            <fieldset disabled={!canEditStudents} className="grid gap-3 md:grid-cols-2">
              <legend className="sr-only">Who can take this assessment</legend>
              <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors duration-150 ease-out ${formData.is_open_to_all_students ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
                <input type="radio" name="assessment-audience" checked={formData.is_open_to_all_students}
                  onChange={() => updateField('is_open_to_all_students', true)} className="mt-1" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">All current and future students</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">Any student, including those who register later, can start it once published.</span>
                </span>
              </label>
              <label className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition-colors duration-150 ease-out ${!formData.is_open_to_all_students ? 'border-primary-500 bg-primary-50 dark:bg-primary-950/30' : 'border-slate-200 dark:border-slate-700'}`}>
                <input type="radio" name="assessment-audience" checked={!formData.is_open_to_all_students}
                  onChange={() => updateField('is_open_to_all_students', false)} className="mt-1" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">Selected students only</span>
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-400">Choose students below. Students who register later are not included.</span>
                </span>
              </label>
            </fieldset>
            {!formData.is_open_to_all_students && studentsUnavailable && (
              <Alert type="warning" title="Student list unavailable">
                The student list could not be loaded. Reload the page before publishing for selected students.
              </Alert>
            )}
            {!formData.is_open_to_all_students && isEdit && (assessment?.is_published || assessment?.published_at) && (
              <Alert type="info">
                Students already assigned keep their access. You can add students here; unticking a student does not remove their access.
              </Alert>
            )}
            {!canEditStudents && (
              <Alert type="info">Who can take this assessment can't be changed after it is published.</Alert>
            )}
            {attemptedSteps[3] && canEditStudents && !formData.is_open_to_all_students && selectedStudents.length === 0 && (
              <Alert type="warning">Select at least one student, or choose All current and future students.</Alert>
            )}
            {!formData.is_open_to_all_students && (
              <>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <SearchInput id="wizard-student-search" label="Search students" placeholder="Search by name or email"
                    className="flex-1" value={studentSearch} onChange={setStudentSearch} />
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" onClick={() => setSelectedStudents([])} disabled={selectedStudents.length === 0}>Clear Selection</Button>
                    <Button variant="outline" onClick={() => setSelectedStudents(students.map((student) => student.id))}
                      disabled={students.length === 0}>Select All</Button>
                  </div>
                </div>
                {filteredStudents.length === 0 ? (
                  students.length ? (
                    <EmptyState
                      icon={Users}
                      title={`No results for "${studentSearch.trim()}"`}
                      action={<Button size="sm" variant="outline" onClick={() => setStudentSearch('')}>Clear Search</Button>}
                    />
                  ) : (
                    <EmptyState icon={Users} title="No students to assign yet" description="Students appear here after they register." />
                  )
                ) : (
                  <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    {filteredStudents.map((student) => (
                      <label key={student.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-slate-100 p-3 last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                        <input type="checkbox" checked={selectedStudents.includes(student.id)} onChange={() => toggleStudent(student.id)}
                          className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900 dark:text-white">
                            {[student.first_name, student.last_name].filter(Boolean).join(' ') || student.email}
                          </span>
                          <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{student.email}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <CardTitle>Review &amp; Publish</CardTitle>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 *:min-w-0">
              {reviewItems.map((item) => (
                <div key={item.label} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <dt className="text-xs text-slate-600 dark:text-slate-400">{item.label}</dt>
                  <dd className="mt-1 break-words font-semibold tabular-nums text-slate-900 dark:text-white">{item.value}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <p className="text-xs text-slate-600 dark:text-slate-400">Student Access</p>
              <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                {formData.is_open_to_all_students ? 'All current and future students' : `${selectedStudents.length} selected students`}
              </p>
            </div>
            <section aria-labelledby="wizard-review-questions">
              <h3 id="wizard-review-questions" className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Question Order</h3>
              <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {formData.selected_questions.map((question, index) => (
                  <li key={question.id} className="flex justify-between gap-4 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-900 dark:text-white" title={question.title}>{index + 1}. {question.title}</span>
                    <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-400">{question.marks} marks</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button variant="outline" icon={step === 0 ? undefined : ChevronLeft}
            onClick={() => step === 0 ? navigate('/faculty/assessments') : setStep((current) => current - 1)}>
            {step === 0 ? 'Cancel' : 'Go Back'}
          </Button>
          {!isLastStep ? (
            <Button onClick={nextStep}>Continue to {STEPS[step + 1]}<ChevronRight size={16} aria-hidden="true" /></Button>
          ) : (
            <Button onClick={handleSubmit} loading={loading}>
              {loading
                ? (isEdit && assessment?.is_published ? 'Saving…' : 'Publishing…')
                : (isEdit && assessment?.is_published ? 'Save Changes' : 'Publish Assessment')}
            </Button>
          )}
        </div>
      </Card>

      <QuestionCreateModal
        isOpen={createQuestionOpen}
        onClose={() => setCreateQuestionOpen(false)}
        onCreated={handleQuestionCreated}
      />
      <BulkQuestionImportModal
        isOpen={bulkImportOpen}
        onClose={() => setBulkImportOpen(false)}
        onImported={handleBulkQuestionsImported}
        onAddExisting={handleExistingQuestionsAdded}
        questionBank={questionBank}
        selectedQuestionIds={formData.selected_questions.map((question) => question.id)}
      />
    </div>
  );
};

export default CreateAssessmentWizard;
