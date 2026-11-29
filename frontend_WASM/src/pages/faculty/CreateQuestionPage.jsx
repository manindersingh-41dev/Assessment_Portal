import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Plus, Save, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../../api/client.js';
import { config } from '../../constants/config.js';
import { Alert, Badge, Breadcrumbs, Card, ErrorState, PageHeader } from '../../components/Common.jsx';
import Button from '../../components/Button.jsx';
import Input from '../../components/Input.jsx';
import LoadingSpinner from '../../components/LoadingSpinner.jsx';
import { useNotificationStore } from '../../store/notificationStore.js';

const initialQuestion = {
  title: '',
  description: '',
  input_format: '',
  output_format: '',
  constraints: '',
  sample_input: '',
  sample_output: '',
  sample_explanation: '',
  difficulty: 'easy',
  topic: '',
  language: 'c',
  total_marks: 10,
  status: 'draft',
  time_limit_seconds: 30,
  memory_limit_mb: 128,
};

const makeTestCase = (order, marks = 1) => ({
  input: '',
  expected_output: '',
  marks,
  is_sample: order === 1,
  order,
});

const apiErrorMessage = (error) => {
  const data = error?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data?.error === 'string') return data.error;
  if (data && typeof data === 'object') {
    const getMessage = (value) => {
      if (typeof value === 'string') return value;
      if (Array.isArray(value)) return value.map(getMessage).find(Boolean);
      if (value && typeof value === 'object') return Object.values(value).map(getMessage).find(Boolean);
      return '';
    };
    const message = getMessage(data);
    if (message) return message;
  }
  return 'Could not save the question. Please try again.';
};

const CreateQuestionPage = () => {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const addNotification = useNotificationStore((state) => state.addNotification);
  const [question, setQuestion] = useState(initialQuestion);
  const [testCases, setTestCases] = useState([makeTestCase(1, 10)]);
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState('');
  const [testCaseError, setTestCaseError] = useState('');

  useEffect(() => {
    if (!isEditing) return undefined;

    let isCurrent = true;
    api.get(config.api.endpoints.questions.detail(id))
      .then(({ data }) => {
        if (!isCurrent) return;
        setQuestion({
          ...initialQuestion,
          title: data.title || '',
          description: data.description || '',
          input_format: data.input_format || '',
          output_format: data.output_format || '',
          constraints: data.constraints || '',
          sample_input: data.sample_input || '',
          sample_output: data.sample_output || '',
          sample_explanation: data.sample_explanation || '',
          difficulty: data.difficulty || 'medium',
          topic: data.topic || '',
          language: data.language || 'c',
          total_marks: data.total_marks ?? 10,
          status: data.status || 'draft',
          time_limit_seconds: data.time_limit_seconds ?? 30,
          memory_limit_mb: data.memory_limit_mb ?? 128,
        });
        const existingCases = Array.isArray(data.test_cases) ? data.test_cases : [];
        setTestCases(existingCases.length ? existingCases.map((testCase, index) => ({
          id: testCase.id,
          input: testCase.input || '',
          expected_output: testCase.expected_output || '',
          marks: testCase.marks ?? 1,
          is_sample: Boolean(testCase.is_sample),
          order: testCase.order || index + 1,
          has_results: Boolean(testCase.has_results),
        })) : [makeTestCase(1, data.total_marks ?? 10)]);
      })
      .catch((error) => {
        if (!isCurrent) return;
        const message = apiErrorMessage(error);
        setPageError(message);
        addNotification(message, 'error');
      })
      .finally(() => {
        if (isCurrent) setLoading(false);
      });

    return () => { isCurrent = false; };
  }, [id, isEditing, addNotification]);

  const testCaseMarks = useMemo(
    () => testCases.reduce((total, testCase) => total + (Number(testCase.marks) || 0), 0),
    [testCases]
  );

  const updateQuestion = (event) => {
    const { name, value } = event.target;
    setQuestion((current) => ({ ...current, [name]: value }));
  };

  const updateTestCase = (index, field, value) => {
    setTestCases((current) => current.map((testCase, currentIndex) => (
      currentIndex === index ? { ...testCase, [field]: value } : testCase
    )));
    setTestCaseError('');
  };

  const addTestCase = () => {
    setTestCases((current) => {
      const nextOrder = current.reduce((maximum, testCase) => Math.max(maximum, Number(testCase.order) || 0), 0) + 1;
      return [...current, makeTestCase(nextOrder)];
    });
    setTestCaseError('');
  };

  const removeTestCase = (index) => {
    setTestCases((current) => current
      .filter((_, currentIndex) => currentIndex !== index));
    setTestCaseError('');
  };

  const validateTestCases = () => {
    if (!testCases.length) return 'Add at least one test case.';
    if (!testCases.some((testCase) => testCase.is_sample)) return 'Mark at least one test case as a sample.';
    if (testCases.some((testCase) => !testCase.input.trim() || !testCase.expected_output.trim())) {
      return 'Every test case needs input and expected output.';
    }
    if (testCaseMarks !== Number(question.total_marks)) {
      return `Test-case marks total ${testCaseMarks}; it must equal the question total of ${question.total_marks}.`;
    }
    return '';
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setPageError('');
    const casesError = validateTestCases();
    setTestCaseError(casesError);
    if (casesError) return;

    setSaving(true);
    try {
      const payload = {
        ...question,
        total_marks: Number(question.total_marks),
        time_limit_seconds: Number(question.time_limit_seconds),
        memory_limit_mb: Number(question.memory_limit_mb),
        test_cases: testCases.map((testCase, index) => {
          const serializedCase = {
            ...testCase,
            marks: Number(testCase.marks),
            order: Number(testCase.order) || index + 1,
          };
          delete serializedCase.has_results;
          if (!isEditing || !serializedCase.id) delete serializedCase.id;
          return serializedCase;
        }),
      };

      if (isEditing) {
        await api.put(config.api.endpoints.questions.update(id), payload);
        addNotification('Question and test cases updated successfully.', 'success');
      } else {
        await api.post(config.api.endpoints.questions.create, payload);
        addNotification('Question and test cases created successfully.', 'success');
      }
      navigate('/faculty/questions');
    } catch (error) {
      const message = apiErrorMessage(error);
      setPageError(message);
      addNotification(message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const pageTitle = isEditing ? 'Edit Question' : 'Create Question';
  const goToBank = () => navigate('/faculty/questions');
  const breadcrumbs = <Breadcrumbs items={[{ label: 'Question Bank', onClick: goToBank }, { label: pageTitle }]} />;
  const marksMatch = testCaseMarks === Number(question.total_marks);

  if (loading) {
    return (
      <div className="flex min-h-72 items-center justify-center">
        <LoadingSpinner size="md" label="Loading question…" />
      </div>
    );
  }

  if (pageError && isEditing && !question.title) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6">
        <PageHeader title={pageTitle} breadcrumbs={breadcrumbs} />
        <ErrorState message={`${pageError} Go back to the question bank and open the question again.`} />
        <Button variant="outline" onClick={goToBank} icon={ArrowLeft}>Back to Question Bank</Button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6">
      <PageHeader title={pageTitle} breadcrumbs={breadcrumbs} />

      {pageError && <Alert type="error" title="Could not save question">{pageError}</Alert>}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Problem</h2>
          <Input label="Question Title" name="title" value={question.title} onChange={updateQuestion} maxLength={200} required placeholder="e.g. Sum of an Array" />
          <Input as="textarea" label="Problem Statement" name="description" value={question.description} onChange={updateQuestion} required rows={6} placeholder="e.g. Read N integers and print their sum." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="textarea" label="Input Format" name="input_format" value={question.input_format} onChange={updateQuestion} required rows={3} placeholder="e.g. First line: N. Second line: N integers." />
            <Input as="textarea" label="Output Format" name="output_format" value={question.output_format} onChange={updateQuestion} required rows={3} placeholder="e.g. One integer: the sum." />
          </div>
          <Input as="textarea" label="Constraints" name="constraints" value={question.constraints} onChange={updateQuestion} required rows={3} placeholder="e.g. 1 ≤ N ≤ 10⁵" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="textarea" label="Sample Input" name="sample_input" value={question.sample_input} onChange={updateQuestion} required rows={4} placeholder="e.g. 3&#10;1 2 3" />
            <Input as="textarea" label="Sample Output" name="sample_output" value={question.sample_output} onChange={updateQuestion} required rows={4} placeholder="e.g. 6" />
          </div>
          <Input as="textarea" label="Sample Explanation (Optional)" name="sample_explanation" value={question.sample_explanation} onChange={updateQuestion} rows={3} placeholder="e.g. 1 + 2 + 3 = 6" />
        </Card>

        <Card className="space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Settings</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="select" label="Difficulty" name="difficulty" value={question.difficulty} onChange={updateQuestion}>
              <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
            </Input>
            <Input label="Topic (Optional)" name="topic" value={question.topic || ''} onChange={updateQuestion} maxLength={100} placeholder="e.g. Arrays" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="select" label="Status" name="status" value={question.status} onChange={updateQuestion}>
              <option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option>
            </Input>
            <Input label="Language" value="C" readOnly helperText="Only C is supported for now." />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Total Marks" name="total_marks" type="number" min="1" max="100" value={question.total_marks} onChange={updateQuestion} required />
            <Input label="Time Limit (Seconds)" name="time_limit_seconds" type="number" min="1" max="3600" value={question.time_limit_seconds} onChange={updateQuestion} required />
            <Input label="Memory Limit (MB)" name="memory_limit_mb" type="number" min="1" max="2048" value={question.memory_limit_mb} onChange={updateQuestion} required />
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Test Cases</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">At least one must be a sample. Their marks must add up to the total marks.</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addTestCase} icon={Plus}>Add Test Case</Button>
          </div>
          {testCaseError && <Alert type="error" title="Check the test cases">{testCaseError}</Alert>}
          <div className="space-y-4">
            {testCases.map((testCase, index) => (
              <div key={testCase.id || `new-${index}`} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Test Case {index + 1}</h3>
                    <span className="inline-flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400">
                      {testCase.is_sample ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                      {testCase.is_sample ? 'Sample' : 'Hidden'}
                    </span>
                    {testCase.has_results && <Badge variant="warning">Used In Submissions</Badge>}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={testCase.has_results}
                    title={testCase.has_results ? 'This test case has recorded results and cannot be removed' : undefined}
                    aria-label={`Remove test case ${index + 1}`}
                    onClick={() => removeTestCase(index)}
                    icon={Trash2}
                  >Remove</Button>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Input as="textarea" label="Input" rows={4} value={testCase.input} onChange={(event) => updateTestCase(index, 'input', event.target.value)} placeholder="e.g. 3&#10;1 2 3" required readOnly={testCase.has_results} />
                  <Input as="textarea" label="Expected Output" rows={4} value={testCase.expected_output} onChange={(event) => updateTestCase(index, 'expected_output', event.target.value)} placeholder="e.g. 6" required readOnly={testCase.has_results} />
                </div>
                <div className="mt-4 grid items-end gap-4 sm:grid-cols-[12rem_1fr]">
                  <Input label="Marks" type="number" min="1" max="100" value={testCase.marks} onChange={(event) => updateTestCase(index, 'marks', Number(event.target.value))} required readOnly={testCase.has_results} />
                  <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input type="checkbox" checked={testCase.is_sample} disabled={testCase.has_results} onChange={(event) => updateTestCase(index, 'is_sample', event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500 dark:border-slate-600 dark:bg-slate-900" />
                    Show to students as a sample
                  </label>
                </div>
              </div>
            ))}
          </div>
          <p className={`flex items-center justify-end gap-2 text-sm tabular-nums ${marksMatch ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}`} aria-live="polite">
            {marksMatch && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            Test case marks: {testCaseMarks} of {Number(question.total_marks) || 0}
            {marksMatch ? ' (matches total)' : ''}
          </p>
        </Card>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={goToBank}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={loading} icon={Save}>
            {saving ? 'Saving…' : isEditing ? 'Save Changes' : 'Create Question'}
          </Button>
        </div>
      </form>
    </div>
  );
};

export default CreateQuestionPage;
