import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Plus, Save, Trash2 } from 'lucide-react';
import { Alert } from '../../components/Common';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Modal } from '../../components/Modal';
import api from '../../api/client';
import { config } from '../../constants/config';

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
  total_marks: 10,
  time_limit_seconds: 30,
  memory_limit_mb: 128,
};

const makeTestCase = (order, marks = 10) => ({
  input: '',
  expected_output: '',
  marks,
  is_sample: order === 1,
  order,
});

const getErrorMessage = (error) => {
  const data = error?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data?.error === 'string') return data.error;
  if (data && typeof data === 'object') {
    const findMessage = (value) => {
      if (typeof value === 'string') return value;
      if (Array.isArray(value)) return value.map(findMessage).find(Boolean);
      if (value && typeof value === 'object') return Object.values(value).map(findMessage).find(Boolean);
      return '';
    };
    const message = findMessage(data);
    if (message) return message;
  }
  return 'Could not create this question. Please try again.';
};

const QuestionCreateModal = ({ isOpen, onClose, onCreated }) => {
  const [question, setQuestion] = useState(initialQuestion);
  const [testCases, setTestCases] = useState([makeTestCase(1, 10)]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [testCaseError, setTestCaseError] = useState('');
  const testCaseMarks = useMemo(
    () => testCases.reduce((total, testCase) => total + (Number(testCase.marks) || 0), 0),
    [testCases],
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuestion(initialQuestion);
    setTestCases([makeTestCase(1, 10)]);
    setError('');
    setTestCaseError('');
  }, [isOpen]);

  const close = () => {
    if (!saving) onClose();
  };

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
    setTestCases((current) => [
      ...current,
      makeTestCase(current.reduce((maximum, testCase) => Math.max(maximum, Number(testCase.order) || 0), 0) + 1, 1),
    ]);
  };

  const removeTestCase = (index) => {
    setTestCases((current) => current.filter((_, currentIndex) => currentIndex !== index));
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
    setError('');
    const validationError = validateTestCases();
    setTestCaseError(validationError);
    if (validationError) return;

    setSaving(true);
    try {
      const response = await api.post(config.api.endpoints.questions.create, {
        ...question,
        total_marks: Number(question.total_marks),
        time_limit_seconds: Number(question.time_limit_seconds),
        memory_limit_mb: Number(question.memory_limit_mb),
        test_cases: testCases.map((testCase, index) => ({
          ...testCase,
          marks: Number(testCase.marks),
          order: index + 1,
        })),
      });
      const createdQuestion = response.data?.question || response.data;
      if (!createdQuestion?.id) throw new Error('The server did not return the new question.');
      onCreated(createdQuestion);
      onClose();
    } catch (createError) {
      setError(getErrorMessage(createError));
    } finally {
      setSaving(false);
    }
  };

  const marksMatch = testCaseMarks === Number(question.total_marks);

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Create Question"
      size="2xl"
      footer={(
        <>
          <Button type="button" variant="outline" onClick={close} disabled={saving}>Cancel</Button>
          <Button type="submit" form="question-create-form" loading={saving} icon={Save}>
            {saving ? 'Saving…' : 'Create and Add Question'}
          </Button>
        </>
      )}
    >
      <form id="question-create-form" onSubmit={handleSubmit} className="space-y-6">
        <p className="text-sm text-slate-600 dark:text-slate-400">The question is saved to your question bank and added to this assessment.</p>

        {error && <Alert type="error" title="Question was not created">{error}</Alert>}
        {testCaseError && <Alert type="error" title="Check the test cases">{testCaseError}</Alert>}

        <div className="space-y-4">
          <Input label="Question Title" name="title" value={question.title} onChange={updateQuestion} maxLength={200} required placeholder="e.g. Sum of an Array" />
          <Input as="textarea" label="Problem Statement" name="description" value={question.description} onChange={updateQuestion} rows={4} required placeholder="e.g. Read N integers and print their sum." />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="textarea" label="Input Format" name="input_format" value={question.input_format} onChange={updateQuestion} rows={3} required placeholder="e.g. First line: N. Second line: N integers." />
            <Input as="textarea" label="Output Format" name="output_format" value={question.output_format} onChange={updateQuestion} rows={3} required placeholder="e.g. One integer: the sum." />
          </div>
          <Input as="textarea" label="Constraints" name="constraints" value={question.constraints} onChange={updateQuestion} rows={3} required placeholder="e.g. 1 ≤ N ≤ 10⁵" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="textarea" label="Sample Input" name="sample_input" value={question.sample_input} onChange={updateQuestion} rows={3} required placeholder="e.g. 3&#10;1 2 3" />
            <Input as="textarea" label="Sample Output" name="sample_output" value={question.sample_output} onChange={updateQuestion} rows={3} required placeholder="e.g. 6" />
          </div>
          <Input as="textarea" label="Sample Explanation (Optional)" name="sample_explanation" value={question.sample_explanation} onChange={updateQuestion} rows={2} placeholder="e.g. 1 + 2 + 3 = 6" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input as="select" label="Difficulty" name="difficulty" value={question.difficulty} onChange={updateQuestion}>
              <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
            </Input>
            <Input label="Topic (Optional)" name="topic" value={question.topic} onChange={updateQuestion} maxLength={100} placeholder="e.g. Arrays" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Input label="Total Marks" name="total_marks" type="number" min="1" max="100" value={question.total_marks} onChange={updateQuestion} required />
            <Input label="Time Limit (Seconds)" name="time_limit_seconds" type="number" min="1" max="3600" value={question.time_limit_seconds} onChange={updateQuestion} required />
            <Input label="Memory Limit (MB)" name="memory_limit_mb" type="number" min="1" max="2048" value={question.memory_limit_mb} onChange={updateQuestion} required />
          </div>
        </div>

        <section className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Test Cases</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">At least one must be a sample. Their marks must add up to the total marks.</p>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addTestCase} icon={Plus}>Add Test Case</Button>
          </div>
          {testCases.map((testCase, index) => (
            <div key={index} className="space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">Test Case {index + 1}</span>
                  <span className="inline-flex items-center gap-1 text-sm text-slate-600 dark:text-slate-400">
                    {testCase.is_sample ? <Eye className="h-4 w-4" aria-hidden="true" /> : <EyeOff className="h-4 w-4" aria-hidden="true" />}
                    {testCase.is_sample ? 'Sample' : 'Hidden'}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  icon={Trash2}
                  disabled={testCases.length === 1}
                  title={testCases.length === 1 ? 'A question needs at least one test case' : undefined}
                  onClick={() => removeTestCase(index)}
                  aria-label={`Remove test case ${index + 1}`}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input as="textarea" label="Input" rows={2} value={testCase.input} onChange={(event) => updateTestCase(index, 'input', event.target.value)} required placeholder="e.g. 3&#10;1 2 3" />
                <Input as="textarea" label="Expected Output" rows={2} value={testCase.expected_output} onChange={(event) => updateTestCase(index, 'expected_output', event.target.value)} required placeholder="e.g. 6" />
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <div className="w-32">
                  <Input label="Marks" type="number" min="1" max="100" value={testCase.marks} onChange={(event) => updateTestCase(index, 'marks', event.target.value)} required />
                </div>
                <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={testCase.is_sample} onChange={(event) => updateTestCase(index, 'is_sample', event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500" />
                  Show to students as a sample
                </label>
              </div>
            </div>
          ))}
          <p className={`flex items-center justify-end gap-2 text-sm tabular-nums ${marksMatch ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400'}`} aria-live="polite">
            {marksMatch && <CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
            Test case marks: {testCaseMarks} of {Number(question.total_marks) || 0}
            {marksMatch ? ' (matches total)' : ''}
          </p>
        </section>
      </form>
    </Modal>
  );
};

export default QuestionCreateModal;
