import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  FileText,
  Maximize,
  Minimize,
  Play,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '../../components/Button';
import { Alert, Badge } from '../../components/Common';
import { Modal } from '../../components/Modal';
import CodeEditor from '../../components/CodeEditor';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';
import api from '../../api/client';
import { config } from '../../constants/config';
import { parseIndiaDateTime } from '../../utils/indiaDateTime.js';
import {
  detectKnownBrowserExtensions,
  EXTENSION_MARKER_ATTRIBUTES,
} from '../../utils/knownBrowserExtensionDetector.js';
import { createWasmRunner, RUNNER_TYPE, WASM_COMPILER_VERSION, WASM_RUNNER_VERSION } from '../../runner';

const endpoints = config.api.endpoints;
const DEFAULT_CODE = '#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n    return 0;\n}\n';
const FINAL_STATES = new Set(['completed', 'failed']);
const CODE_SPEED_WINDOW_MS = 1_000;
const CODE_SPEED_LIMIT_WPM = 85;
const CODE_SPEED_SUSTAIN_MS = 3_000;
const CODE_SPEED_GAP_TOLERANCE_MS = 750;
const CHARACTERS_PER_WORD = 5;
const MAX_INTEGRITY_WARNINGS = 3;
const EXIT_EVENT_SUPPRESSION_MS = 3_000;
const SCREEN_SIZE_TOLERANCE_PX = 2;

const readScreenGeometry = () => ({
  viewportWidth: Math.round(window.innerWidth),
  viewportHeight: Math.round(window.innerHeight),
  screenWidth: Math.round(window.screen.width),
  screenHeight: Math.round(window.screen.height),
  devicePixelRatio: Number((window.devicePixelRatio || 1).toFixed(2)),
});

const screenGeometryChanged = (baseline, current, ignoreViewport = false) => (
  Math.abs(baseline.screenWidth - current.screenWidth) > SCREEN_SIZE_TOLERANCE_PX
  || Math.abs(baseline.screenHeight - current.screenHeight) > SCREEN_SIZE_TOLERANCE_PX
  || Math.abs(baseline.devicePixelRatio - current.devicePixelRatio) > 0.02
  || (!ignoreViewport && (
    Math.abs(baseline.viewportWidth - current.viewportWidth) > SCREEN_SIZE_TOLERANCE_PX
    || Math.abs(baseline.viewportHeight - current.viewportHeight) > SCREEN_SIZE_TOLERANCE_PX
  ))
);

const createSpeedBreachEventId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === 'x' ? random : ((random & 0x3) | 0x8)).toString(16);
  });
};

const getInsertedText = (previousCode, nextCode) => {
  let prefixLength = 0;
  const maxPrefix = Math.min(previousCode.length, nextCode.length);
  while (prefixLength < maxPrefix && previousCode[prefixLength] === nextCode[prefixLength]) {
    prefixLength += 1;
  }

  let suffixLength = 0;
  while (
    suffixLength < previousCode.length - prefixLength
    && suffixLength < nextCode.length - prefixLength
    && previousCode[previousCode.length - 1 - suffixLength]
      === nextCode[nextCode.length - 1 - suffixLength]
  ) {
    suffixLength += 1;
  }

  return {
    text: nextCode.slice(prefixLength, nextCode.length - suffixLength),
    startIndex: prefixLength,
  };
};

const getIntegrityLockDescription = (assignment) => {
  if (assignment.cheating_flag_reason === 'high_code_writing_speed') {
    return 'Code-writing speed stayed above 85 WPM for at least three seconds after persistent integrity warnings.';
  }
  if (assignment.cheating_flag_reason === 'bulk_code_insertion') {
    return 'The code editor received more than 6 words in one second, so the coding window was locked immediately.';
  }
  if (assignment.cheating_flag_reason === 'rapid_code_insertion') {
    return 'The code editor received more than 3 words per second after the persistent warning limit was reached.';
  }
  return 'A page-level integrity event occurred after persistent integrity warnings.';
};

const isCodeInsertionIntegrityEvent = (eventType) => (
  eventType === 'rapid_code_insertion' || eventType === 'bulk_code_insertion'
);

const asList = (data) => {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
};

const unwrapAssessment = (data) => data?.assessment || data;

const formatTime = (seconds) => {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  return hours
    ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`;
};

const getErrorMessage = (error, fallback) => {
  const data = error?.response?.data;
  if (typeof data?.detail === 'string') return data.detail;
  if (typeof data?.error === 'string') return data.error;
  if (data && typeof data === 'object') {
    const message = Object.values(data).flat(Infinity).find((value) => typeof value === 'string');
    if (message) return message;
  }
  return error?.message || fallback;
};

const getTauriWindow = () => window.__TAURI__?.window?.getCurrentWindow?.() || null;

const getQuestionLinks = (assessment) => {
  const links = assessment?.questions || assessment?.assessment_questions || [];
  return links.map((link, index) => {
    const details = link.question_details || (typeof link.question === 'object' ? link.question : {});
    return {
      id: link.id,
      sourceQuestionId: typeof link.question === 'object' ? link.question.id : link.question,
      order: link.order || index + 1,
      marks: link.marks || 0,
      title: details.title || link.question_title || link.title || `Question ${index + 1}`,
      description: details.description || link.question_description || link.description || '',
      inputFormat: details.input_format || link.input_format || '',
      outputFormat: details.output_format || link.output_format || '',
      constraints: details.constraints || link.constraints || '',
      sampleInput: details.sample_input || link.sample_input || '',
      sampleOutput: details.sample_output || link.sample_output || '',
      difficulty: details.difficulty || link.question_difficulty || link.difficulty || 'medium',
      language: details.language || link.language || 'c',
    };
  }).filter((question) => question.id);
};

const effectiveDeadline = (assessment, assignment) => {
  const deadline = assignment.due_at || assessment.end_time;
  const deadlines = [parseIndiaDateTime(deadline)];
  if (assessment.is_timed !== false) {
    deadlines.push(
      parseIndiaDateTime(assignment.started_at) + Number(assessment.duration_minutes || 0) * 60_000,
    );
  }
  const validDeadlines = deadlines.filter(Number.isFinite);
  return validDeadlines.length ? Math.min(...validDeadlines) : Infinity;
};

const localDraftStorageKey = (assignmentId) => `assessment-drafts:${assignmentId}`;
const pendingClientRequestsStorageKey = (assignmentId) => `assessment-client-requests:${assignmentId}`;

const createClientSubmissionId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  if (!window.crypto?.getRandomValues) {
    throw new Error('This browser cannot create a secure submission ID. Please use a current browser over HTTPS.');
  }

  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const readPendingClientRequests = (assignmentId) => {
  try {
    const value = JSON.parse(window.localStorage.getItem(pendingClientRequestsStorageKey(assignmentId)) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

const savePendingClientRequest = (assignmentId, questionId, request) => {
  try {
    const requests = readPendingClientRequests(assignmentId);
    requests[questionId] = request;
    window.localStorage.setItem(pendingClientRequestsStorageKey(assignmentId), JSON.stringify(requests));
  } catch {
    // The server remains the source of truth once a pending evaluation is created.
  }
};

const clearPendingClientRequest = (assignmentId, questionId) => {
  try {
    const requests = readPendingClientRequests(assignmentId);
    delete requests[questionId];
    if (Object.keys(requests).length) {
      window.localStorage.setItem(pendingClientRequestsStorageKey(assignmentId), JSON.stringify(requests));
    } else {
      window.localStorage.removeItem(pendingClientRequestsStorageKey(assignmentId));
    }
  } catch {
    // A stale idempotency key is harmless after the server has returned a submission ID.
  }
};

const normalizeOutput = (value) => String(value ?? '')
  .trim()
  .replace(/\r\n/g, '\n')
  .replace(/\r/g, '\n')
  .split('\n')
  .map((line) => line.split(/\s+/).filter(Boolean).join(' '))
  .join('\n');

const outputsMatch = (actual, expected) => normalizeOutput(actual) === normalizeOutput(expected);

const supportsWasmRunner = () => typeof Worker !== 'undefined'
  && typeof WebAssembly !== 'undefined'
  && typeof WebAssembly.compile === 'function';

const readLocalDrafts = (assignmentId) => {
  try {
    const value = JSON.parse(window.localStorage.getItem(localDraftStorageKey(assignmentId)) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

const writeLocalDrafts = (assignmentId, value) => {
  try {
    window.localStorage.setItem(localDraftStorageKey(assignmentId), JSON.stringify(value));
  } catch {
    // Browser storage can be unavailable or full; the server draft is still saved.
  }
};

const formatVerdict = (status) => {
  if (!status) return 'Waiting';
  return status.replaceAll('_', ' ');
};

const AssessmentAttemptPage = () => {
  const [assessment, setAssessment] = useState(null);
  const [assignment, setAssignment] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [codes, setCodes] = useState({});
  const [deadlineAt, setDeadlineAt] = useState(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [runResults, setRunResults] = useState({});
  const [runProgressByQuestion, setRunProgressByQuestion] = useState({});
  const [submissionIds, setSubmissionIds] = useState({});
  const [submissionStatuses, setSubmissionStatuses] = useState({});
  const [submissionErrors, setSubmissionErrors] = useState({});
  const [submissionStatusErrors, setSubmissionStatusErrors] = useState({});
  const [draftSaveStatus, setDraftSaveStatus] = useState('saved');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittingQuestionIds, setSubmittingQuestionIds] = useState(() => new Set());
  const [finalized, setFinalized] = useState(false);
  const [polling, setPolling] = useState(false);
  const [integrityWarningCount, setIntegrityWarningCount] = useState(0);
  const [integrityWarningMessage, setIntegrityWarningMessage] = useState('');
  const [showIntegrityWarning, setShowIntegrityWarning] = useState(false);
  const [screenSizeLock, setScreenSizeLock] = useState(null);
  const [detectedExtensions, setDetectedExtensions] = useState([]);
  const lastObservedFullscreenRef = useRef(null);
  const screenGeometryBaselineRef = useRef(null);
  const screenSizeLockRef = useRef(null);
  const reportPageIntegrityEventRef = useRef(null);
  const intentionalExitRef = useRef(false);
  const exitEventSuppressedAtRef = useRef(0);
  const pendingWindowBlurTimerRef = useRef(null);
  const detectedExtensionsRef = useRef([]);
  const reloadAfterExtensionSettingsRef = useRef(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMobileKeyboardOpen, setIsMobileKeyboardOpen] = useState(false);
  const [visualViewportHeight, setVisualViewportHeight] = useState(0);
  const [startingAttempt, setStartingAttempt] = useState(false);
  const [startError, setStartError] = useState('');
  const [cheatingFlagSyncStatus, setCheatingFlagSyncStatus] = useState('');
  const [resultsHeightPercent, setResultsHeightPercent] = useState(36);
  const [resultsHeightPx, setResultsHeightPx] = useState(260);
  const [resizingResults, setResizingResults] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const { id } = useParams();
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const addNotification = useNotificationStore((state) => state.addNotification);
  const codeRef = useRef({});
  const submissionIdsRef = useRef({});
  const submissionStatusesRef = useRef({});
  const submissionStatusErrorsRef = useRef({});
  const draftSaveTimersRef = useRef(new Map());
  const draftSaveQueuesRef = useRef(new Map());
  const questionSubmitLocksRef = useRef(new Set());
  const questionSubmissionReadyRef = useRef(new Map());
  const pollingInFlightRef = useRef(false);
  const submitLockRef = useRef(false);
  const autoSubmitTriggeredRef = useRef(false);
  const runnerRef = useRef(null);
  const runnerQueueRef = useRef(Promise.resolve());
  const runnerGenerationRef = useRef(0);
  const attemptRootRef = useRef(null);
  const workspacePanelsRef = useRef(null);
  const lastPasteNoticeAtRef = useRef(0);
  const codeInsertionSamplesRef = useRef([]);
  const cheatingFlagRequestRef = useRef(false);
  const speedBreachActiveRef = useRef(false);
  const speedBreachInFlightRef = useRef(false);
  const speedBreachEventIdRef = useRef(null);
  const pendingSpeedBreachEventIdRef = useRef(null);
  const highSpeedStartedAtRef = useRef(null);
  const lastHighSpeedObservationAtRef = useRef(null);

  detectedExtensionsRef.current = detectedExtensions;

  useEffect(() => {
    let mutationDebounce = null;
    const syncDetectedExtensions = () => {
      const nextExtensions = detectKnownBrowserExtensions();
      if (
        nextExtensions.length === detectedExtensionsRef.current.length
        && nextExtensions.every((name, index) => name === detectedExtensionsRef.current[index])
      ) return;

      detectedExtensionsRef.current = nextExtensions;
      setDetectedExtensions(nextExtensions);
    };
    const scheduleDetection = () => {
      if (mutationDebounce !== null) window.clearTimeout(mutationDebounce);
      mutationDebounce = window.setTimeout(syncDetectedExtensions, 200);
    };
    const observer = new MutationObserver(scheduleDetection);

    syncDetectedExtensions();
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: EXTENSION_MARKER_ATTRIBUTES,
      childList: true,
      subtree: true,
    });
    const detectionInterval = window.setInterval(syncDetectedExtensions, 1500);
    document.addEventListener('visibilitychange', syncDetectedExtensions);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', syncDetectedExtensions);
      window.clearInterval(detectionInterval);
      if (mutationDebounce !== null) window.clearTimeout(mutationDebounce);
    };
  }, []);

  useEffect(() => {
    runnerGenerationRef.current += 1;
    return () => {
      runnerGenerationRef.current += 1;
      runnerRef.current?.dispose();
      runnerRef.current = null;
    };
  }, [id]);

  useEffect(() => {
    if (!resizingResults) return undefined;

    const resizeResults = (event) => {
      const bounds = workspacePanelsRef.current?.getBoundingClientRect();
      if (!bounds || bounds.height <= 0) return;
      const nextHeight = bounds.bottom - event.clientY;
      const clampedHeight = Math.min(bounds.height * 0.75, Math.max(bounds.height * 0.18, nextHeight));
      setResultsHeightPx(clampedHeight);
      setResultsHeightPercent((clampedHeight / bounds.height) * 100);
    };
    const stopResizing = () => setResizingResults(false);

    window.addEventListener('pointermove', resizeResults);
    window.addEventListener('pointerup', stopResizing);
    window.addEventListener('pointercancel', stopResizing);
    return () => {
      window.removeEventListener('pointermove', resizeResults);
      window.removeEventListener('pointerup', stopResizing);
      window.removeEventListener('pointercancel', stopResizing);
    };
  }, [resizingResults]);

  const currentQuestion = questions[currentQuestionIndex] || null;
  const currentCode = currentQuestion ? (codes[currentQuestion.id] ?? DEFAULT_CODE) : DEFAULT_CODE;
  const currentSubmission = currentQuestion ? submissionStatuses[currentQuestion.id] : null;
  const currentSubmissionPending = Boolean(currentSubmission && !FINAL_STATES.has(currentSubmission.status));
  const currentQuestionSubmitting = Boolean(currentQuestion && submittingQuestionIds.has(currentQuestion.id));
  const isExtensionBlocked = detectedExtensions.length > 0;
  const canEdit = isFullscreen
    && assignment?.status === 'started'
    && !assignment?.is_flagged_cheating
    && !screenSizeLock
    && !isExtensionBlocked
    && !finalized
    && (assessment?.is_timed === false || remainingSeconds > 0);
  const questionStatuses = useMemo(() => questions.map((question) => submissionStatuses[question.id]), [questions, submissionStatuses]);
  const completedSubmissions = questionStatuses.filter((status) => FINAL_STATES.has(status?.status)).length;
  const questionsNeedingWork = questions.filter((question) => {
    const result = submissionStatuses[question.id];
    return FINAL_STATES.has(result?.status) && result?.verdict !== 'accepted';
  }).length;
  const updateQuestionSubmissionStatus = useCallback((questionId, nextStatus) => {
    const updated = { ...submissionStatusesRef.current, [questionId]: nextStatus };
    submissionStatusesRef.current = updated;
    setSubmissionStatuses(updated);
  }, []);

  const updateSubmissionStatusError = useCallback((questionId, message) => {
    const currentMessage = submissionStatusErrorsRef.current[questionId];
    if (message ? currentMessage === message : !currentMessage) return;

    const updated = { ...submissionStatusErrorsRef.current };
    if (message) updated[questionId] = message;
    else delete updated[questionId];
    submissionStatusErrorsRef.current = updated;
    setSubmissionStatusErrors(updated);
  }, []);

  const runRunnerTask = useCallback((task) => {
    const generation = runnerGenerationRef.current;
    const execution = runnerQueueRef.current.catch(() => {}).then(() => {
      if (generation !== runnerGenerationRef.current) {
        throw new Error('The browser code run was cancelled because the assessment page changed.');
      }
      return task();
    });
    runnerQueueRef.current = execution.catch(() => {});
    return execution;
  }, []);

  const runClientEvaluation = useCallback(async ({
    questionId,
    submissionId,
    sourceCode,
    executionCases,
  }) => {
    const current = submissionStatusesRef.current[questionId] || {};
    setSubmissionErrors((items) => ({ ...items, [questionId]: '' }));
    updateSubmissionStatusError(questionId, null);
    updateQuestionSubmissionStatus(questionId, {
      ...current,
      id: submissionId,
      status: 'pending',
      client_processing: true,
      client_error: false,
      client_phase: 'Preparing the browser C compiler',
    });

    try {
      if (!supportsWasmRunner()) {
        throw new Error('This browser does not support WebAssembly workers. Please use a current version of Chrome, Edge, Firefox, or Safari.');
      }
      if (!Array.isArray(executionCases?.test_cases) || executionCases.test_cases.length === 0) {
        throw new Error('The server did not provide test cases for this submission. Try resuming the evaluation.');
      }
      if (!runnerRef.current) runnerRef.current = createWasmRunner();

      const execution = await runRunnerTask(() => runnerRef.current.runSubmission({
        sourceCode,
        testCases: executionCases.test_cases,
        timeLimitSeconds: executionCases.time_limit_seconds,
        onStatus: (progress) => {
          const existing = submissionStatusesRef.current[questionId] || {};
          updateQuestionSubmissionStatus(questionId, {
            ...existing,
            id: submissionId,
            status: 'pending',
            client_processing: true,
            client_error: false,
            client_phase: progress.phase,
            client_progress: progress.progress,
          });
        },
      }));

      const response = await api.post(
        endpoints.submissions.clientEvaluationResults(submissionId),
        {
          compilation: execution.compilation,
          test_results: execution.test_results,
        },
        { timeout: 120000 },
      );
      updateQuestionSubmissionStatus(questionId, response.data);
      updateSubmissionStatusError(questionId, null);
      return response.data;
    } catch (evaluationError) {
      const message = getErrorMessage(
        evaluationError,
        'The browser could not finish this evaluation. Your saved submission can be resumed.',
      );
      const existing = submissionStatusesRef.current[questionId] || {};
      updateQuestionSubmissionStatus(questionId, {
        ...existing,
        id: submissionId,
        status: 'pending',
        client_processing: false,
        client_error: true,
        client_phase: '',
      });
      setSubmissionErrors((items) => ({ ...items, [questionId]: message }));
      throw evaluationError;
    }
  }, [runRunnerTask, updateQuestionSubmissionStatus, updateSubmissionStatusError]);

  const resumeClientEvaluation = useCallback(async (questionId, submission) => {
    if (!submission?.id || typeof submission.source_code !== 'string') {
      throw new Error('The saved code for this pending evaluation could not be found. Submit this question again.');
    }

    try {
      const response = await api.get(endpoints.submissions.executionCases, {
        params: { submission_id: submission.id },
      });
      return await runClientEvaluation({
        questionId,
        submissionId: submission.id,
        sourceCode: submission.source_code,
        executionCases: response.data,
      });
    } catch (resumeError) {
      const message = getErrorMessage(resumeError, 'The pending browser evaluation could not be resumed.');
      const existing = submissionStatusesRef.current[questionId] || submission;
      updateQuestionSubmissionStatus(questionId, {
        ...existing,
        id: submission.id,
        status: 'pending',
        client_processing: false,
        client_error: true,
        client_phase: '',
      });
      setSubmissionErrors((items) => ({ ...items, [questionId]: message }));
      throw resumeError;
    }
  }, [runClientEvaluation, updateQuestionSubmissionStatus]);

  const resumePendingClientEvaluations = useCallback(async (statusesByQuestion) => {
    for (const [questionId, submission] of Object.entries(statusesByQuestion)) {
      if (submission.status !== 'pending'
        || !submission.can_resume_client_evaluation
        || typeof submission.source_code !== 'string') continue;
      try {
        await resumeClientEvaluation(questionId, submission);
      } catch {
        // The pending status remains visible with a manual resume action.
      }
    }
  }, [resumeClientEvaluation]);

  const createAndEvaluateClientSubmission = useCallback(async (question, sourceCode, onSubmissionSaved = () => {}) => {
    if (!assignment?.id) throw new Error('The assignment is not ready for submission.');
    if (!supportsWasmRunner()) {
      throw new Error('This browser does not support WebAssembly workers. Please use a current version of Chrome, Edge, Firefox, or Safari.');
    }

    const pendingRequests = readPendingClientRequests(assignment.id);
    const pendingRequest = pendingRequests[question.id];
    const sourceSnapshot = pendingRequest?.source_code ?? sourceCode;
    const clientSubmissionId = pendingRequest?.client_submission_id || createClientSubmissionId();
    savePendingClientRequest(assignment.id, question.id, {
      client_submission_id: clientSubmissionId,
      source_code: sourceSnapshot,
    });

    let response;
    try {
      response = await api.post(endpoints.submissions.clientEvaluations, {
        client_submission_id: clientSubmissionId,
        assignment_id: assignment.id,
        question_id: question.id,
        source_code: sourceSnapshot,
        runner_type: RUNNER_TYPE.WEB_WASM,
        runner_version: WASM_RUNNER_VERSION,
        compiler_version: WASM_COMPILER_VERSION,
      });
    } catch (createError) {
      if (createError.response?.status && createError.response.status < 500 && createError.response.status !== 429) {
        clearPendingClientRequest(assignment.id, question.id);
      }
      throw createError;
    }

    const submissionId = response.data?.submission_id || response.data?.id;
    if (!submissionId) throw new Error(`The server did not return a submission ID for ${question.title}.`);
    clearPendingClientRequest(assignment.id, question.id);
    const ids = { ...submissionIdsRef.current, [question.id]: submissionId };
    submissionIdsRef.current = ids;
    setSubmissionIds(ids);
    updateSubmissionStatusError(question.id, null);
    updateQuestionSubmissionStatus(question.id, {
      id: submissionId,
      question_id: question.id,
      source_code: sourceSnapshot,
      status: response.data.status || 'pending',
      client_processing: false,
      client_error: false,
    });
    onSubmissionSaved();

    if (response.data.status === 'completed' && response.data.result) {
      updateQuestionSubmissionStatus(question.id, response.data.result);
      return response.data.result;
    }

    return runClientEvaluation({
      questionId: question.id,
      submissionId,
      sourceCode: sourceSnapshot,
      executionCases: response.data,
    });
  }, [assignment, runClientEvaluation, updateQuestionSubmissionStatus, updateSubmissionStatusError]);

  const saveDraftNow = useCallback((questionId, sourceCode) => {
    if (!assignment?.id || finalized) return Promise.resolve();

    const priorSave = draftSaveQueuesRef.current.get(questionId) || Promise.resolve();
    const save = priorSave.catch(() => {}).then(async () => {
      await api.put(endpoints.assessments.assignmentDrafts(assignment.id), {
        question_id: questionId,
        source_code: sourceCode,
      });
      if (codeRef.current[questionId] === sourceCode) setDraftSaveStatus('saved');
    }).catch(() => {
      setDraftSaveStatus('error');
    });
    draftSaveQueuesRef.current.set(questionId, save);
    return save.finally(() => {
      if (draftSaveQueuesRef.current.get(questionId) === save) {
        draftSaveQueuesRef.current.delete(questionId);
      }
    });
  }, [assignment, finalized]);

  const scheduleDraftSave = useCallback((questionId, sourceCode) => {
    if (!assignment?.id || finalized) return;
    const priorTimer = draftSaveTimersRef.current.get(questionId);
    if (priorTimer) window.clearTimeout(priorTimer);
    setDraftSaveStatus('saving');
    const timer = window.setTimeout(() => {
      draftSaveTimersRef.current.delete(questionId);
      saveDraftNow(questionId, codeRef.current[questionId] ?? sourceCode);
    }, 700);
    draftSaveTimersRef.current.set(questionId, timer);
  }, [assignment?.id, finalized, saveDraftNow]);

  const flushDrafts = useCallback(async () => {
    draftSaveTimersRef.current.forEach((timer) => window.clearTimeout(timer));
    draftSaveTimersRef.current.clear();
    await Promise.all(Object.entries(codeRef.current).map(([questionId, sourceCode]) => (
      saveDraftNow(questionId, sourceCode)
    )));
  }, [saveDraftNow]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const loadAttempt = async () => {
      setLoading(true);
      setError('');
      setDeadlineAt(null);
      setRemainingSeconds(0);
      setDraftSaveStatus('saved');
      setFinalized(false);
      setStartingAttempt(false);
      setStartError('');
      setCheatingFlagSyncStatus('');
      setCurrentQuestionIndex(0);
      codeInsertionSamplesRef.current = [];
      cheatingFlagRequestRef.current = false;
      speedBreachActiveRef.current = false;
      speedBreachInFlightRef.current = false;
      speedBreachEventIdRef.current = null;
      pendingSpeedBreachEventIdRef.current = null;
      setIntegrityWarningCount(0);
      setIntegrityWarningMessage('');
      setShowIntegrityWarning(false);
      lastObservedFullscreenRef.current = null;
      screenGeometryBaselineRef.current = null;
      screenSizeLockRef.current = null;
      setScreenSizeLock(null);
      intentionalExitRef.current = false;
      exitEventSuppressedAtRef.current = 0;
      highSpeedStartedAtRef.current = null;
      lastHighSpeedObservationAtRef.current = null;
      autoSubmitTriggeredRef.current = false;
      submissionIdsRef.current = {};
      submissionStatusesRef.current = {};
      submissionStatusErrorsRef.current = {};
      setSubmissionIds({});
      setSubmissionStatuses({});
      setSubmissionErrors({});
      setSubmissionStatusErrors({});
      try {
        const [assessmentResponse, assignmentResponse] = await Promise.all([
          api.get(endpoints.assessments.detail(id), { signal }),
          api.get(endpoints.assessments.myAssignments, { params: { page_size: 100 }, signal }),
        ]);
        if (signal.aborted) return;

        const currentAssessment = unwrapAssessment(assessmentResponse.data);
        const myAssignment = asList(assignmentResponse.data).find(
          (item) => String(item.assessment?.id || item.assessment) === String(currentAssessment.id || id),
        );
        if (!myAssignment) throw new Error('This assessment is not assigned to your account.');

        const questionRows = getQuestionLinks(currentAssessment);
        if (!questionRows.length) throw new Error('This assessment does not have any available questions.');

        let activeAssignment = myAssignment;
        if (activeAssignment.status === 'expired') {
          throw new Error('This assessment assignment has expired.');
        }
        if (!['assigned', 'started', 'submitted', 'graded'].includes(activeAssignment.status)) {
          throw new Error('This assessment could not be started. Return to the details page and try again during its scheduled window.');
        }
        if (activeAssignment.status === 'started' && !activeAssignment.started_at) {
          throw new Error('The server did not record the assessment start time. Please reopen the assessment.');
        }

        const attemptDeadline = effectiveDeadline(currentAssessment, activeAssignment);
        if (Number.isFinite(attemptDeadline) && Date.now() > attemptDeadline) {
          throw new Error('This assessment has closed. Return to your assessment list to review its status.');
        }

        const codeMap = Object.fromEntries(questionRows.map((question) => [question.id, DEFAULT_CODE]));
        const startDeadline = activeAssignment.started_at
          ? effectiveDeadline(currentAssessment, activeAssignment)
          : NaN;
        if (Number.isFinite(startDeadline)) {
          setDeadlineAt(startDeadline);
          setRemainingSeconds(Math.max(0, Math.ceil((startDeadline - Date.now()) / 1000)));
        }
        setAssessment(currentAssessment);
        setAssignment(activeAssignment);
        setIntegrityWarningCount(Number(activeAssignment.integrity_warning_count) || 0);
        cheatingFlagRequestRef.current = Boolean(activeAssignment.is_flagged_cheating);
        if (activeAssignment.is_flagged_cheating) setCheatingFlagSyncStatus('saved');
        setQuestions(questionRows);
        setCodes(codeMap);
        codeRef.current = codeMap;
        if (['submitted', 'graded'].includes(activeAssignment.status)) setFinalized(true);

        const localDrafts = readLocalDrafts(activeAssignment.id);
        const [submissionsResult, draftsResult] = await Promise.allSettled([
          api.get(endpoints.submissions.byAssignment(activeAssignment.id), {
            params: { page_size: 100 },
            signal,
          }),
          api.get(endpoints.assessments.assignmentDrafts(activeAssignment.id), { signal }),
        ]);
        if (signal.aborted) return;

        const submissionRows = submissionsResult.status === 'fulfilled'
          ? asList(submissionsResult.value.data)
          : [];
        const latestByQuestion = {};
        for (const submission of submissionRows) {
          if (submission.question_id && !latestByQuestion[submission.question_id]) {
            latestByQuestion[submission.question_id] = submission;
          }
        }
        const stagedRequests = readPendingClientRequests(activeAssignment.id);
        Object.entries(latestByQuestion).forEach(([questionId, submission]) => {
          if (stagedRequests[questionId]?.source_code === submission.source_code) {
            clearPendingClientRequest(activeAssignment.id, questionId);
          }
        });
        const savedDrafts = draftsResult.status === 'fulfilled'
          ? asList(draftsResult.value.data?.drafts)
          : [];
        const draftByQuestion = Object.fromEntries(savedDrafts.map((draft) => [draft.question_id, draft]));
        const restoredCodeMap = { ...codeMap };
        const localSavedAt = Number(localDrafts.saved_at || 0);
        const localDraftsToSync = [];
        for (const question of questionRows) {
          const candidates = [];
          const submission = latestByQuestion[question.id];
          const savedDraft = draftByQuestion[question.id];
          const localCode = localDrafts.codes?.[question.id];
          if (submission && typeof submission.source_code === 'string') {
            candidates.push({ code: submission.source_code, savedAt: Date.parse(submission.created_at) || 0 });
          }
          if (savedDraft && typeof savedDraft.source_code === 'string') {
            candidates.push({ code: savedDraft.source_code, savedAt: Date.parse(savedDraft.updated_at) || 0 });
          }
          if (typeof localCode === 'string') {
            const localCodeSavedAt = Number(
              localDrafts.saved_at_by_question?.[question.id] || localSavedAt,
            );
            candidates.push({
              code: localCode,
              savedAt: localCodeSavedAt,
            });
            const newestServerCodeAt = Math.max(
              savedDraft ? Date.parse(savedDraft.updated_at) || 0 : 0,
              submission ? Date.parse(submission.created_at) || 0 : 0,
            );
            if (activeAssignment.status === 'started' && localCodeSavedAt > newestServerCodeAt) {
              localDraftsToSync.push({ question_id: question.id, source_code: localCode });
            }
          }
          candidates.sort((left, right) => left.savedAt - right.savedAt);
          if (candidates.length) restoredCodeMap[question.id] = candidates[candidates.length - 1].code;
        }
        codeRef.current = restoredCodeMap;
        setCodes(restoredCodeMap);
        localDraftsToSync.forEach((draft) => {
          api.put(endpoints.assessments.assignmentDrafts(activeAssignment.id), draft).catch(() => {});
        });
        const savedQuestionId = localDrafts.current_question_id;
        const savedQuestionIndex = questionRows.findIndex((question) => question.id === savedQuestionId);
        const resumeQuestionIndex = savedQuestionIndex >= 0 ? savedQuestionIndex : 0;
        setCurrentQuestionIndex(resumeQuestionIndex);
        writeLocalDrafts(activeAssignment.id, {
          ...localDrafts,
          current_question_id: questionRows[resumeQuestionIndex].id,
        });

        const idsByQuestion = Object.fromEntries(
          Object.entries(latestByQuestion).map(([questionId, submission]) => [questionId, submission.id]),
        );
        const statusEntries = await Promise.all(
          Object.entries(latestByQuestion).map(async ([questionId, submission]) => {
            try {
              const statusResponse = await api.get(
                endpoints.submissions.status(submission.id),
                { signal },
              );
              return [questionId, { ...submission, ...statusResponse.data }];
            } catch (statusError) {
              if (!signal.aborted) {
                updateSubmissionStatusError(
                  questionId,
                  getErrorMessage(statusError, 'Could not refresh this question’s evaluation status.'),
                );
              }
              return [questionId, submission];
            }
          }),
        );
        if (signal.aborted) return;
        const statusesByQuestion = Object.fromEntries(statusEntries);
        submissionIdsRef.current = idsByQuestion;
        setSubmissionIds(idsByQuestion);
        submissionStatusesRef.current = statusesByQuestion;
        setSubmissionStatuses(statusesByQuestion);
        void resumePendingClientEvaluations(statusesByQuestion);
      } catch (loadError) {
        if (signal.aborted) return;
        const message = getErrorMessage(loadError, 'Could not load this assessment attempt.');
        setError(message);
        addNotification(message, 'error');
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    };

    loadAttempt();
    return () => controller.abort();
  }, [addNotification, id, reloadKey, resumePendingClientEvaluations, updateSubmissionStatusError]);

  const performFinalSubmit = useCallback(async (automatic = false) => {
    if (
      !assignment
      || !questions.length
      || finalized
      || submitLockRef.current
      || (!automatic && detectedExtensionsRef.current.length > 0)
    ) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setShowSubmitConfirm(false);

    try {
      const activeSubmissionRequests = [...questionSubmitLocksRef.current]
        .map((questionId) => questionSubmissionReadyRef.current.get(questionId))
        .filter(Boolean);
      await Promise.all(activeSubmissionRequests);
      await flushDrafts();
      if (automatic) {
        const ids = { ...submissionIdsRef.current };
        for (const question of questions) {
          if (ids[question.id]) continue;
          try {
            await createAndEvaluateClientSubmission(
              question,
              codeRef.current[question.id] ?? DEFAULT_CODE,
            );
            ids[question.id] = submissionIdsRef.current[question.id];
          } catch (questionError) {
            const message = getErrorMessage(
              questionError,
              `Question ${question.order} could not be evaluated before automatic submission.`,
            );
            addNotification(`${question.title}: ${message}`, 'error', 7000);
          }
        }
      }

      await api.post(endpoints.assessments.submitAssignment(assignment.id), automatic ? { automatic: true } : {});
      setAssignment((current) => ({ ...current, status: 'submitted' }));
      setFinalized(true);
      addNotification(
        automatic
          ? 'Time is up. Your assessment has been submitted; any saved pending evaluations will continue.'
          : 'Assessment submitted. Any saved pending evaluations will continue and update your results.',
        'success',
      );
      navigate('/student/dashboard', { replace: true });
    } catch (submitError) {
      if (automatic) autoSubmitTriggeredRef.current = false;
      const message = getErrorMessage(submitError, 'Could not submit the assessment. Your code is still on this page; try again.');
      addNotification(message, 'error', 7000);
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }, [addNotification, assignment, createAndEvaluateClientSubmission, finalized, flushDrafts, navigate, questions]);

  const handleSubmitQuestion = useCallback(async () => {
    const canResumePending = currentSubmissionPending && currentSubmission?.client_error;
    const questionId = currentQuestion?.id;
    if (!assignment || !currentQuestion || !canEdit || (currentSubmissionPending && !canResumePending) || questionSubmitLocksRef.current.has(questionId) || submitLockRef.current) return;
    let markSubmissionReady;
    const submissionReady = new Promise((resolve) => {
      markSubmissionReady = resolve;
    });
    questionSubmitLocksRef.current.add(questionId);
    questionSubmissionReadyRef.current.set(questionId, submissionReady);
    setSubmittingQuestionIds((current) => new Set(current).add(questionId));
    setSubmissionErrors((current) => ({ ...current, [currentQuestion.id]: '' }));
    const sourceCode = codeRef.current[currentQuestion.id] ?? DEFAULT_CODE;

    try {
      await saveDraftNow(currentQuestion.id, sourceCode);
      if (canResumePending) {
        markSubmissionReady();
        await resumeClientEvaluation(currentQuestion.id, currentSubmission);
        addNotification(`Question ${currentQuestion.order} evaluation resumed.`, 'success');
      } else {
        await createAndEvaluateClientSubmission(currentQuestion, sourceCode, markSubmissionReady);
        addNotification(`Question ${currentQuestion.order} submitted and evaluated.`, 'success');
      }
    } catch (submitError) {
      const message = getErrorMessage(submitError, 'Could not submit this question. Your code is still available to edit.');
      setSubmissionErrors((items) => ({ ...items, [currentQuestion.id]: message }));
      addNotification(message, 'error', 7000);
    } finally {
      markSubmissionReady();
      questionSubmitLocksRef.current.delete(questionId);
      if (questionSubmissionReadyRef.current.get(questionId) === submissionReady) {
        questionSubmissionReadyRef.current.delete(questionId);
      }
      setSubmittingQuestionIds((current) => {
        const updated = new Set(current);
        updated.delete(questionId);
        return updated;
      });
      if (assessment?.is_timed !== false && remainingSeconds <= 0 && questionSubmitLocksRef.current.size === 0) performFinalSubmit(true);
    }
  }, [addNotification, assessment?.is_timed, assignment, canEdit, createAndEvaluateClientSubmission, currentQuestion, currentSubmission, currentSubmissionPending, performFinalSubmit, remainingSeconds, resumeClientEvaluation, saveDraftNow]);

  useEffect(() => {
    if (!deadlineAt || finalized) return undefined;
    const interval = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next === 0 && !autoSubmitTriggeredRef.current && !questionSubmitLocksRef.current.size && !submitLockRef.current) {
        autoSubmitTriggeredRef.current = true;
        if (assessment?.is_timed === false) {
          void flushDrafts().finally(() => navigate('/student/dashboard', { replace: true }));
        } else {
          performFinalSubmit(true);
        }
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [assessment?.is_timed, deadlineAt, finalized, flushDrafts, navigate, performFinalSubmit]);

  useEffect(() => {
    const ids = Object.entries(submissionIds);
    if (!ids.length) return undefined;
    const controller = new AbortController();
    let intervalId;

    const poll = async () => {
      if (pollingInFlightRef.current || controller.signal.aborted) return;
      const pending = Object.entries(submissionIds).filter(([questionId]) =>
        !FINAL_STATES.has(submissionStatusesRef.current[questionId]?.status)
          || Boolean(submissionStatusErrorsRef.current[questionId]),
      );
      if (!pending.length) {
        setPolling(false);
        window.clearInterval(intervalId);
        return;
      }

      pollingInFlightRef.current = true;
      setPolling(true);
      await Promise.all(pending.map(async ([questionId, submissionId]) => {
          try {
            const response = await api.get(endpoints.submissions.status(submissionId), {
              params: { summary: 1 },
              signal: controller.signal,
            });
            let result = response.data;
            if (FINAL_STATES.has(result.status)) {
              const detailResponse = await api.get(
                endpoints.submissions.status(submissionId),
                { signal: controller.signal },
              );
              result = detailResponse.data;
            }
            if (controller.signal.aborted) return;
            const existing = submissionStatusesRef.current[questionId] || {};
            const nextStatus = {
              ...result,
              source_code: existing.source_code,
              ...(result.status === 'pending' && existing.client_error ? { client_error: true } : {}),
              ...(result.status === 'pending' && existing.client_processing ? {
                client_processing: true,
                client_phase: existing.client_phase,
                client_progress: existing.client_progress,
              } : {}),
            };
            updateQuestionSubmissionStatus(questionId, nextStatus);
            if (FINAL_STATES.has(result.status)) {
              setSubmissionErrors((items) => {
                const updated = { ...items };
                delete updated[questionId];
                return updated;
              });
            }
            updateSubmissionStatusError(questionId, null);
          } catch (pollError) {
            if (controller.signal.aborted) return;
            updateSubmissionStatusError(
              questionId,
              getErrorMessage(pollError, 'Could not refresh this question’s evaluation status.'),
            );
          }
        }));
      pollingInFlightRef.current = false;
      if (!controller.signal.aborted) {
        const stillPending = Object.entries(submissionIds).some(([questionId]) =>
          !FINAL_STATES.has(submissionStatusesRef.current[questionId]?.status)
            || Boolean(submissionStatusErrorsRef.current[questionId]),
        );
        if (!stillPending) {
          setPolling(false);
          window.clearInterval(intervalId);
        }
      }
    };

    intervalId = window.setInterval(poll, 10000);
    poll();
    return () => {
      controller.abort();
      window.clearInterval(intervalId);
    };
  }, [submissionIds, updateQuestionSubmissionStatus, updateSubmissionStatusError]);

  useEffect(() => {
    const editorHasFocus = () => Boolean(
      document.activeElement?.closest?.('.monaco-editor')
        || document.activeElement?.matches?.('[aria-label="Code editor loading"]'),
    );
    const syncMobileViewport = () => {
      const viewport = window.visualViewport;
      if (!viewport) return;
      const viewportHeight = Math.round(viewport.height);
      const keyboardVisible = window.innerWidth < 1024
        && editorHasFocus()
        && (window.innerHeight - viewport.height > 120 || window.screen.height - viewport.height > 200);
      setVisualViewportHeight(viewportHeight);
      setIsMobileKeyboardOpen(keyboardVisible);
    };
    const onFocusChange = () => window.setTimeout(syncMobileViewport, 100);
    window.visualViewport?.addEventListener('resize', syncMobileViewport);
    window.addEventListener('resize', syncMobileViewport);
    document.addEventListener('focusin', onFocusChange);
    document.addEventListener('focusout', onFocusChange);
    syncMobileViewport();
    return () => {
      window.visualViewport?.removeEventListener('resize', syncMobileViewport);
      window.removeEventListener('resize', syncMobileViewport);
      document.removeEventListener('focusin', onFocusChange);
      document.removeEventListener('focusout', onFocusChange);
    };
  }, []);

  useEffect(() => {
    const syncFullscreen = async () => {
      const tauriWindow = getTauriWindow();
      let fullscreen = false;
      if (tauriWindow) {
        try {
          fullscreen = await tauriWindow.isFullscreen();
        } catch {
          fullscreen = false;
        }
      } else {
        fullscreen = document.fullscreenElement === attemptRootRef.current;
      }
      setIsFullscreen(fullscreen);
      const previousFullscreen = lastObservedFullscreenRef.current;
      lastObservedFullscreenRef.current = fullscreen;
      if (fullscreen) {
        const currentGeometry = readScreenGeometry();
        if (!screenGeometryBaselineRef.current) {
          screenGeometryBaselineRef.current = currentGeometry;
        } else if (assignment?.status === 'started' && !finalized) {
          const baseline = screenGeometryBaselineRef.current;
          const keyboardVisible = window.innerWidth < 1024
            && window.visualViewport
            && window.innerHeight - window.visualViewport.height > 120;
          if (screenGeometryChanged(baseline, currentGeometry, Boolean(keyboardVisible))) {
            if (!screenSizeLockRef.current) {
              const lock = { baseline, observed: currentGeometry };
              screenSizeLockRef.current = lock;
              setScreenSizeLock(lock);
              void flushDrafts();
            }
          } else if (screenSizeLockRef.current) {
            screenSizeLockRef.current = null;
            setScreenSizeLock(null);
          }
        }
      }
      if (previousFullscreen === true && !fullscreen) {
        exitEventSuppressedAtRef.current = Date.now();
        codeInsertionSamplesRef.current = [];
        highSpeedStartedAtRef.current = null;
        lastHighSpeedObservationAtRef.current = null;
        speedBreachActiveRef.current = false;
        speedBreachEventIdRef.current = null;
      }
      return fullscreen;
    };
    const onVisibilityChange = async () => {
      if (document.visibilityState !== 'hidden') {
        if (reloadAfterExtensionSettingsRef.current && detectedExtensionsRef.current.length > 0) {
          reloadAfterExtensionSettingsRef.current = false;
          await flushDrafts();
          window.location.reload();
        } else if (detectedExtensionsRef.current.length === 0) {
          reloadAfterExtensionSettingsRef.current = false;
        }
        return;
      }
      if (finalized) return;
      if (pendingWindowBlurTimerRef.current !== null) {
        window.clearTimeout(pendingWindowBlurTimerRef.current);
        pendingWindowBlurTimerRef.current = null;
      }
      const extensionLockActive = detectedExtensionsRef.current.length > 0;
      if (extensionLockActive) reloadAfterExtensionSettingsRef.current = true;
      Object.entries(codeRef.current).forEach(([questionId, sourceCode]) => {
        saveDraftNow(questionId, sourceCode);
      });
      if (await syncFullscreen() && !extensionLockActive) {
        reportPageIntegrityEventRef.current?.('tab_hidden');
      }
    };
    const onWindowBlur = () => {
      if (document.visibilityState === 'hidden' || detectedExtensionsRef.current.length > 0) return;
      if (pendingWindowBlurTimerRef.current !== null) {
        window.clearTimeout(pendingWindowBlurTimerRef.current);
      }
      pendingWindowBlurTimerRef.current = window.setTimeout(async () => {
        pendingWindowBlurTimerRef.current = null;
        if (document.visibilityState !== 'hidden') {
          if (await syncFullscreen()) {
            reportPageIntegrityEventRef.current?.('window_blur');
          }
        }
      }, 250);
    };
    const onFullscreenChange = () => { void syncFullscreen(); };
    const onWindowResize = () => { void syncFullscreen(); };
    const notifyPasteBlocked = () => {
      const now = Date.now();
      if (now - lastPasteNoticeAtRef.current < 1_500) return;
      lastPasteNoticeAtRef.current = now;
      addNotification('Pasting is disabled during this assessment. This was not recorded as an integrity warning.', 'info');
    };
    const onClipboard = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'paste' || event.type === 'drop') notifyPasteBlocked();
    };
    const onBeforeInput = (event) => {
      if (![
        'insertFromPaste',
        'insertFromPasteAsQuotation',
        'insertFromDrop',
        'insertFromYank',
      ].includes(event.inputType)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      notifyPasteBlocked();
    };
    const onKeyDown = (event) => {
      const key = event.key.toLowerCase();
      if (key === 'escape' && assignment?.status === 'started') {
        exitEventSuppressedAtRef.current = Date.now();
      }
      const pasteShortcut = ((event.ctrlKey || event.metaKey) && key === 'v')
        || (event.shiftKey && key === 'insert');
      const clipboardShortcut = ((event.ctrlKey || event.metaKey) && ['c', 'v', 'x'].includes(key))
        || (event.ctrlKey && key === 'insert')
        || (event.shiftKey && ['insert', 'delete'].includes(key));
      if (clipboardShortcut) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (pasteShortcut) notifyPasteBlocked();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('copy', onClipboard, true);
    document.addEventListener('cut', onClipboard, true);
    document.addEventListener('paste', onClipboard, true);
    document.addEventListener('beforeinput', onBeforeInput, true);
    document.addEventListener('drop', onClipboard, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('resize', onWindowResize);
    void syncFullscreen();
    const fullscreenPoll = assignment?.status === 'started' && !finalized
      ? window.setInterval(syncFullscreen, 750)
      : null;
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('copy', onClipboard, true);
      document.removeEventListener('cut', onClipboard, true);
      document.removeEventListener('paste', onClipboard, true);
      document.removeEventListener('beforeinput', onBeforeInput, true);
      document.removeEventListener('drop', onClipboard, true);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('resize', onWindowResize);
      if (pendingWindowBlurTimerRef.current !== null) {
        window.clearTimeout(pendingWindowBlurTimerRef.current);
        pendingWindowBlurTimerRef.current = null;
      }
      if (fullscreenPoll) window.clearInterval(fullscreenPoll);
    };
  }, [addNotification, assignment?.status, finalized, flushDrafts, saveDraftNow]);

  useEffect(() => {
    if (
      !assignment?.id
      || assignment.status !== 'started'
      || finalized
    ) return undefined;

    const controller = new AbortController();
    let requestInFlight = false;
    const refreshIntegrityStatus = async () => {
      if (requestInFlight || controller.signal.aborted) return;
      requestInFlight = true;
      try {
        const response = await api.get(
          endpoints.assessments.assignmentFlagStatus(assignment.id),
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        const wasFlagged = Boolean(assignment.is_flagged_cheating);
        const latestAssignment = { ...assignment, ...response.data };
        setAssignment(latestAssignment);
        setIntegrityWarningCount(Number(response.data.integrity_warning_count) || 0);
        if (wasFlagged && !latestAssignment.is_flagged_cheating) {
          cheatingFlagRequestRef.current = false;
          codeInsertionSamplesRef.current = [];
          highSpeedStartedAtRef.current = null;
          lastHighSpeedObservationAtRef.current = null;
          speedBreachActiveRef.current = false;
          speedBreachEventIdRef.current = null;
          setCheatingFlagSyncStatus('');
          addNotification('Faculty removed the coding lock. You may continue.', 'success');
        }
      } catch {
        // Retain the last known warning and lock state until the next refresh.
      } finally {
        requestInFlight = false;
      }
    };

    const interval = window.setInterval(refreshIntegrityStatus, 15000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [addNotification, assignment?.id, assignment?.is_flagged_cheating, assignment?.status, finalized]);

  const isFullscreenCodingWindowActive = () => {
    if (getTauriWindow()) return lastObservedFullscreenRef.current === true;
    return document.fullscreenElement === attemptRootRef.current;
  };

  const recordIntegrityEvent = (
    eventType,
    eventId,
    speedWpm = null,
    sustainedMs = null,
  ) => {
    if (
      !assignment?.id
      || assignment.status !== 'started'
      || !isFullscreenCodingWindowActive()
      || detectedExtensionsRef.current.length > 0
    ) {
      if (eventType === 'high_code_writing_speed') {
        speedBreachActiveRef.current = false;
        speedBreachInFlightRef.current = false;
        speedBreachEventIdRef.current = null;
        pendingSpeedBreachEventIdRef.current = null;
      }
      return;
    }
    setCheatingFlagSyncStatus('saving');

    api.post(endpoints.assessments.recordIntegrityEvent(assignment.id), {
      reason: eventType,
      speed_wpm: speedWpm,
      sustained_ms: sustainedMs,
      event_id: eventId,
    }).then((response) => {
      const result = response.data || {};
      if (result.ignored) {
        setCheatingFlagSyncStatus(cheatingFlagRequestRef.current ? 'saved' : '');
        return;
      }
      const savedAssignment = result.assignment;
      if (
        eventType === 'high_code_writing_speed'
        && pendingSpeedBreachEventIdRef.current === eventId
      ) {
        pendingSpeedBreachEventIdRef.current = null;
      }
      if (savedAssignment) {
        setAssignment((current) => {
          if (current?.is_flagged_cheating && !savedAssignment.is_flagged_cheating) return current;
          return { ...current, ...savedAssignment };
        });
      }
      setIntegrityWarningCount(Number(result.integrity_warning_count) || 0);
      if (result.locked) {
        cheatingFlagRequestRef.current = true;
        setCheatingFlagSyncStatus('saved');
      } else {
        setCheatingFlagSyncStatus(cheatingFlagRequestRef.current ? 'saved' : '');
        setIntegrityWarningMessage(result.message || 'An assessment integrity warning was recorded.');
        setShowIntegrityWarning(true);
      }
    }).catch((eventError) => {
      if (eventType === 'high_code_writing_speed') {
        pendingSpeedBreachEventIdRef.current = eventId;
        speedBreachActiveRef.current = false;
        highSpeedStartedAtRef.current = null;
        lastHighSpeedObservationAtRef.current = null;
        codeInsertionSamplesRef.current = [];
      }
      setCheatingFlagSyncStatus('failed');
      addNotification(
        getErrorMessage(eventError, 'The integrity event could not be saved to the server.'),
        'error',
      );
    }).finally(() => {
      if (eventType === 'high_code_writing_speed') speedBreachInFlightRef.current = false;
    });
  };

  const recordHighCodeSpeed = async (speedWpm, sustainedMs) => {
    if (
      !assignment?.id
      || assignment.status !== 'started'
      || cheatingFlagRequestRef.current
      || speedBreachInFlightRef.current
      || detectedExtensionsRef.current.length > 0
    ) return;

    speedBreachInFlightRef.current = true;
    let fullscreen = false;
    const tauriWindow = getTauriWindow();
    if (tauriWindow) {
      try {
        fullscreen = await tauriWindow.isFullscreen();
      } catch {
        fullscreen = false;
      }
    } else {
      fullscreen = document.fullscreenElement === attemptRootRef.current;
    }
    lastObservedFullscreenRef.current = fullscreen;
    setIsFullscreen(fullscreen);
    if (!fullscreen) {
      codeInsertionSamplesRef.current = [];
      highSpeedStartedAtRef.current = null;
      lastHighSpeedObservationAtRef.current = null;
      speedBreachActiveRef.current = false;
      speedBreachEventIdRef.current = null;
      pendingSpeedBreachEventIdRef.current = null;
      speedBreachInFlightRef.current = false;
      return;
    }

    speedBreachActiveRef.current = true;
    const eventId = pendingSpeedBreachEventIdRef.current
      || speedBreachEventIdRef.current
      || createSpeedBreachEventId();
    speedBreachEventIdRef.current = eventId;
    pendingSpeedBreachEventIdRef.current = eventId;
    speedBreachInFlightRef.current = true;
    recordIntegrityEvent('high_code_writing_speed', eventId, speedWpm, sustainedMs);
  };

  const recordPageIntegrityEvent = (eventType) => {
    if (
      !assignment?.id
      || assignment.status !== 'started'
      || finalized
      || cheatingFlagRequestRef.current
      || intentionalExitRef.current
      || detectedExtensionsRef.current.length > 0
      || (
        eventType === 'window_blur'
        && Date.now() - exitEventSuppressedAtRef.current < EXIT_EVENT_SUPPRESSION_MS
      )
    ) return;
    if (!isFullscreenCodingWindowActive()) return;
    recordIntegrityEvent(eventType, createSpeedBreachEventId());
  };
  reportPageIntegrityEventRef.current = recordPageIntegrityEvent;

  const updateCode = (questionId, nextCode, measureSpeed = true, inputMetadata = null) => {
    if (detectedExtensionsRef.current.length > 0 || screenSizeLockRef.current) return;
    if (measureSpeed && assignment?.status === 'started' && !inputMetadata?.isTrusted) return;
    const previousCode = codeRef.current[questionId] ?? '';
    if (
      measureSpeed
      && assignment?.status === 'started'
      && isFullscreenCodingWindowActive()
    ) {
      const insertion = getInsertedText(previousCode, nextCode);
      if (inputMetadata?.repeat) {
        codeInsertionSamplesRef.current = [];
        highSpeedStartedAtRef.current = null;
        lastHighSpeedObservationAtRef.current = null;
        speedBreachActiveRef.current = false;
        speedBreachEventIdRef.current = null;
      } else {
        const insertedTextCharacters = insertion.text.length;
        const insertedCharacters = inputMetadata?.isPrintable && insertedTextCharacters > 0 ? 1 : 0;
        if (insertedCharacters > 0) {
          const now = Date.now();
          const samples = codeInsertionSamplesRef.current.filter(
            (sample) => now - sample.at < CODE_SPEED_WINDOW_MS,
          );
          samples.push({ at: now, characters: insertedCharacters });
          codeInsertionSamplesRef.current = samples;
          const charactersInWindow = samples.reduce((total, sample) => total + sample.characters, 0);
          // One trusted printable keystroke is one character; speed is the rolling
          // one-second character count converted using five characters per word.
          const speedWpm = (charactersInWindow * 60_000)
            / (CHARACTERS_PER_WORD * CODE_SPEED_WINDOW_MS);

          if (speedWpm > CODE_SPEED_LIMIT_WPM) {
            if (!speedBreachActiveRef.current) {
              const lastObservation = lastHighSpeedObservationAtRef.current;
              if (
                highSpeedStartedAtRef.current === null
                || (lastObservation !== null && now - lastObservation > CODE_SPEED_GAP_TOLERANCE_MS)
              ) {
                highSpeedStartedAtRef.current = now;
              }
              lastHighSpeedObservationAtRef.current = now;
              if (now - highSpeedStartedAtRef.current >= CODE_SPEED_SUSTAIN_MS) {
                recordHighCodeSpeed(speedWpm, now - highSpeedStartedAtRef.current);
              }
            }
          } else {
            highSpeedStartedAtRef.current = null;
            lastHighSpeedObservationAtRef.current = null;
            speedBreachActiveRef.current = false;
            speedBreachEventIdRef.current = null;
          }
        }
      }
    }

    const updated = { ...codeRef.current, [questionId]: nextCode };
    codeRef.current = updated;
    setCodes(updated);
    if (assignment?.id) {
      const localDrafts = readLocalDrafts(assignment.id);
      writeLocalDrafts(assignment.id, {
        ...localDrafts,
        codes: { ...(localDrafts.codes || {}), [questionId]: nextCode },
        saved_at_by_question: {
          ...(localDrafts.saved_at_by_question || {}),
          [questionId]: Date.now(),
        },
        saved_at: Date.now(),
      });
      scheduleDraftSave(questionId, nextCode);
    }
  };

  const selectQuestion = (index) => {
    setCurrentQuestionIndex(index);
    if (assignment?.id && questions[index]) {
      const localDrafts = readLocalDrafts(assignment.id);
      writeLocalDrafts(assignment.id, {
        ...localDrafts,
        current_question_id: questions[index].id,
      });
    }
  };

  const handleRunCode = async () => {
    if (!assignment || !currentQuestion || !canEdit || running || currentQuestionSubmitting) return;
    if (!supportsWasmRunner()) {
      const message = 'This browser does not support WebAssembly workers. Please use a current version of Chrome, Edge, Firefox, or Safari.';
      setRunResults((current) => ({ ...current, [currentQuestion.id]: { error: message } }));
      return;
    }

    const questionId = currentQuestion.id;
    const sourceCode = codeRef.current[questionId] ?? DEFAULT_CODE;
    setRunning(true);
    setRunProgressByQuestion((current) => ({
      ...current,
      [questionId]: { phase: 'Loading visible test cases' },
    }));
    try {
      const casesResponse = await api.get(endpoints.submissions.executionCases, {
        params: { assignment_id: assignment.id, question_id: questionId },
      });
      const visibleCases = (casesResponse.data?.test_cases || []).filter((testCase) => testCase.is_sample);
      if (!visibleCases.length) {
        setRunResults((current) => ({
          ...current,
          [questionId]: { error: 'No visible test cases are available for this question.' },
        }));
        return;
      }

      if (!runnerRef.current) runnerRef.current = createWasmRunner();
      const execution = await runRunnerTask(() => runnerRef.current.runSubmission({
        sourceCode,
        testCases: visibleCases,
        timeLimitSeconds: casesResponse.data.time_limit_seconds,
        onStatus: (progress) => setRunProgressByQuestion((current) => ({
          ...current,
          [questionId]: progress,
        })),
      }));

      if (execution.compilation.status === 'error') {
        setRunResults((current) => ({
          ...current,
          [questionId]: {
            status: 'compilation_error',
            verdict: 'compilation_error',
            compilation_error: execution.compilation.diagnostics || 'The C compiler could not compile this code.',
            test_results: [],
          },
        }));
        return;
      }

      const executionById = new Map(execution.test_results.map((result) => [result.test_case_id, result]));
      const testResults = visibleCases.map((testCase) => {
        const result = executionById.get(String(testCase.id));
        let status = result?.status || 'runtime_error';
        if (status === 'completed') {
          status = result.exit_code === 0 && outputsMatch(result.stdout, testCase.expected_output)
            ? 'accepted'
            : result.exit_code === 0 ? 'wrong_answer' : 'runtime_error';
        }
        return {
          order: testCase.order,
          status,
          expected_output: testCase.expected_output,
          actual_output: result?.stdout || '',
          error: result?.stderr || '',
        };
      });
      const allPassed = testResults.every((result) => result.status === 'accepted');
      setRunResults((current) => ({
        ...current,
        [questionId]: {
          status: allPassed ? 'accepted' : 'failed',
          verdict: allPassed ? 'accepted' : 'failed',
          test_results: testResults,
        },
      }));
    } catch (runError) {
      const message = getErrorMessage(runError, 'The browser could not run this C program. Check the connection and try again.');
      setRunResults((current) => ({ ...current, [questionId]: { error: message } }));
      addNotification(message, 'error');
    } finally {
      setRunProgressByQuestion((current) => {
        const updated = { ...current };
        delete updated[questionId];
        return updated;
      });
      setRunning(false);
    }
  };

  const resetCurrentCode = () => {
    if (!currentQuestion) return;
    updateCode(currentQuestion.id, DEFAULT_CODE, false);
  };

  const requestAttemptFullscreen = useCallback(async () => {
    const rememberFullscreenGeometry = () => {
      if (!screenGeometryBaselineRef.current) {
        screenGeometryBaselineRef.current = readScreenGeometry();
      }
    };
    const tauriWindow = getTauriWindow();
    if (tauriWindow) {
      if (!await tauriWindow.isFullscreen()) await tauriWindow.setFullscreen(true);
      const fullscreen = await tauriWindow.isFullscreen();
      setIsFullscreen(fullscreen);
      lastObservedFullscreenRef.current = fullscreen;
      if (fullscreen) rememberFullscreenGeometry();
      return fullscreen;
    }

    if (document.fullscreenElement !== attemptRootRef.current) {
      if (!attemptRootRef.current?.requestFullscreen) {
        throw new Error('This browser does not support fullscreen assessments.');
      }
      await attemptRootRef.current.requestFullscreen();
    }
    const fullscreen = document.fullscreenElement === attemptRootRef.current;
    setIsFullscreen(fullscreen);
    lastObservedFullscreenRef.current = fullscreen;
    if (fullscreen) rememberFullscreenGeometry();
    return fullscreen;
  }, []);

  const enterFullscreen = useCallback(async () => {
    try {
      await requestAttemptFullscreen();
    } catch (fullscreenError) {
      addNotification(
        getErrorMessage(fullscreenError, 'Fullscreen is unavailable in this browser.'),
        'warning',
      );
    }
  }, [addNotification, requestAttemptFullscreen]);

  useEffect(() => {
    const onFullscreenShortcut = (event) => {
      if (event.key.toLowerCase() !== 'f11' || finalized) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void enterFullscreen();
    };

    document.addEventListener('keydown', onFullscreenShortcut, true);
    return () => document.removeEventListener('keydown', onFullscreenShortcut, true);
  }, [enterFullscreen, finalized]);

  const startAssessmentInFullscreen = async () => {
    if (
      !assignment?.id
      || !assessment
      || startingAttempt
      || detectedExtensionsRef.current.length > 0
    ) return;
    setStartingAttempt(true);
    setStartError('');
    try {
      if (!await requestAttemptFullscreen()) {
        throw new Error('Fullscreen is required to start this assessment.');
      }

      const response = await api.post(
        endpoints.assessments.startAssignment(assignment.id),
        {},
      );
      const startedAssignment = response.data?.assignment || response.data;
      setAssignment(startedAssignment);
      setIntegrityWarningCount(Number(startedAssignment.integrity_warning_count) || 0);
      const deadline = effectiveDeadline(assessment, startedAssignment);
      if (Number.isFinite(deadline)) {
        setDeadlineAt(deadline);
        setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      }
    } catch (startErrorDetails) {
      setStartError(getErrorMessage(startErrorDetails, 'Fullscreen is required to start the assessment.'));
    } finally {
      setStartingAttempt(false);
    }
  };

  const exitAttempt = async () => {
    intentionalExitRef.current = true;
    setShowExitConfirm(false);
    await flushDrafts();
    try {
      const tauriWindow = getTauriWindow();
      if (tauriWindow && await tauriWindow.isFullscreen()) {
        await tauriWindow.setFullscreen(false);
      } else if (document.fullscreenElement === attemptRootRef.current) {
        await document.exitFullscreen();
      }
    } catch {
      // Leave the attempt even if the platform rejects the fullscreen change.
    }
    if (assessment) navigate(`/student/assessments/${assessment.id}`);
    else navigate('/student/assessments');
  };

  const showLoadError = !loading && error;
  if (loading) {
    return <div className="flex min-h-dvh items-center justify-center bg-slate-950 text-sm text-slate-200">Loading your assessment…</div>;
  }
  if (showLoadError || !assessment || !assignment || !currentQuestion) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <Button variant="ghost" onClick={() => navigate('/student/assessments')}><ArrowLeft size={16} />My assessments</Button>
        <Alert type="error" title="Assessment could not be opened">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error || 'This assessment is unavailable.'}</span>
            <Button variant="secondary" size="sm" onClick={() => { setLoading(true); setReloadKey((value) => value + 1); }}>Try again</Button>
          </div>
        </Alert>
      </div>
    );
  }

  const remainingLabel = formatTime(remainingSeconds);
  const timerUrgent = Boolean(deadlineAt && remainingSeconds <= 300);
  const currentRunResult = runResults[currentQuestion.id];
  const currentVerdict = currentSubmission?.verdict_display || currentSubmission?.verdict || currentSubmission?.status_display || currentSubmission?.status;
  const currentSubmissionError = submissionErrors[currentQuestion.id]
    || currentSubmission?.compilation_error
    || currentSubmission?.error_message;
  const hasResultsPanel = Boolean(
    submissionErrors[currentQuestion.id] || currentSubmission || currentRunResult
  );

  return (
    <div
      ref={attemptRootRef}
      className={`flex min-h-dvh min-w-0 flex-col bg-slate-950 text-slate-100 lg:h-dvh lg:min-h-0 lg:overflow-hidden ${isMobileKeyboardOpen ? 'overflow-hidden' : ''}`}
      style={isMobileKeyboardOpen && visualViewportHeight ? { height: `${visualViewportHeight}px`, minHeight: 0 } : undefined}
      onContextMenu={(event) => event.preventDefault()}
    >
      {isExtensionBlocked && !finalized && (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/95 p-6" role="alertdialog" aria-modal="true" aria-labelledby="extension-lock-title">
          <div className="max-w-lg space-y-4 rounded-2xl border border-amber-800 bg-slate-900 p-6 text-center shadow-2xl">
            <ShieldAlert size={32} className="mx-auto text-amber-300" />
            <h2 id="extension-lock-title" className="text-xl font-bold text-white">Browser extension detected</h2>
            <p className="text-sm leading-6 text-slate-300">
              The coding window is paused while this extension is active:
            </p>
            <ul className="space-y-1 text-sm font-semibold text-amber-100" aria-label="Detected extensions">
              {detectedExtensions.map((extensionName) => <li key={extensionName}>{extensionName}</li>)}
            </ul>
            <p className="text-sm leading-6 text-slate-300">
              Turn off or remove them in your browser settings, then return here. Your work is saved and the page rechecks automatically; the coding window unlocks when their page markers are gone. Faculty do not need to clear this temporary block.
            </p>
            <p className="text-xs leading-5 text-slate-400">
              This page checks for browser extension scripts and selected writing and AI assistants. Some extensions run in isolated browser contexts and cannot be detected by a web page.
            </p>
          </div>
        </div>
      )}

      {screenSizeLock && assignment.status === 'started' && isFullscreen && !finalized && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/95 p-6" role="alertdialog" aria-modal="true" aria-labelledby="screen-size-lock-title">
          <div className="max-w-lg space-y-4 rounded-2xl border border-amber-800 bg-slate-900 p-6 text-center shadow-2xl">
            <ShieldAlert size={32} className="mx-auto text-amber-300" />
            <h2 id="screen-size-lock-title" className="text-xl font-bold text-white">Coding paused: screen size changed</h2>
            <p className="text-sm leading-6 text-slate-300">
              The display resolution or fullscreen window dimensions changed during the assessment. Coding, running, and submitting are paused.
            </p>
            <p className="text-xs leading-5 text-slate-400">
              Display: {screenSizeLock.baseline.screenWidth} × {screenSizeLock.baseline.screenHeight} px originally; {screenSizeLock.observed.screenWidth} × {screenSizeLock.observed.screenHeight} px detected. Fullscreen window: {screenSizeLock.baseline.viewportWidth} × {screenSizeLock.baseline.viewportHeight} px originally; {screenSizeLock.observed.viewportWidth} × {screenSizeLock.observed.viewportHeight} px detected.
            </p>
            <p className="text-sm leading-6 text-slate-300">
              Restore the original display and fullscreen window dimensions to resume. Your work is saved and coding unlocks automatically when they match again.
            </p>
          </div>
        </div>
      )}

      {assignment.status === 'assigned' ? (
        <section className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-5 px-5 py-12">
          <div className="space-y-3">
            <Badge variant="info">Fullscreen required</Badge>
            <h1 className="text-2xl font-bold text-white">{assessment.title}</h1>
            <p className="text-sm leading-6 text-slate-300">
              Enter fullscreen to start. The assessment timer begins after you enter fullscreen.
            </p>
            {assessment.instructions && (
              <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm leading-6 text-slate-300">
                {assessment.instructions}
              </div>
            )}
            {integrityWarningCount > 0 && (
              <div className="rounded-xl border border-amber-700 bg-amber-950/60 p-4 text-sm leading-6 text-amber-100" role="alert">
                <strong>Persistent integrity warnings: {Math.min(integrityWarningCount, MAX_INTEGRITY_WARNINGS)} of {MAX_INTEGRITY_WARNINGS}.</strong>{' '}
                Enter your own solution in the editor. Clipboard, paste, and drag-and-drop input are disabled.{' '}
                {integrityWarningCount >= MAX_INTEGRITY_WARNINGS
                  ? 'This is your final warning. Another integrity event will lock the coding window.'
                  : `After ${MAX_INTEGRITY_WARNINGS} warnings, another integrity event will lock the coding window.`}
              </div>
            )}
          </div>
          {startError && <Alert type="error">{startError}</Alert>}
          <div className="flex flex-wrap gap-3">
            <Button variant="ghost" onClick={exitAttempt} disabled={startingAttempt}>Back to assessment details</Button>
            <Button onClick={startAssessmentInFullscreen} loading={startingAttempt} disabled={startingAttempt || isExtensionBlocked}>
              Enter fullscreen and start assessment
            </Button>
          </div>
        </section>
      ) : (
        <>
      <header className={`z-10 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-3 py-2 sm:px-5 ${isMobileKeyboardOpen ? 'hidden' : ''}`}>
        <div className="flex min-w-0 items-center gap-3">
          <Button size="sm" variant="ghost" aria-label="Leave assessment" disabled={startingAttempt} onClick={() => setShowExitConfirm(true)}>
            <ArrowLeft size={17} />
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold sm:text-base">{assessment.title}</h1>
            <p className="truncate text-xs text-slate-400">{user?.first_name || user?.email || 'Student'} · {questions.length} question{questions.length === 1 ? '' : 's'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <div className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-sm font-bold tabular-nums ${timerUrgent ? 'border-rose-500/50 bg-rose-950/60 text-rose-200' : 'border-slate-700 bg-slate-800 text-slate-100'}`} aria-live="polite" aria-label={deadlineAt ? `Time remaining ${remainingLabel}` : 'No time limit'}>
            <Clock3 size={16} />{deadlineAt ? remainingLabel : 'No time limit'}
          </div>
          <Button size="sm" variant="ghost" onClick={enterFullscreen}
            disabled={isFullscreen && assignment.status === 'started' && !finalized}
            aria-label={isFullscreen ? 'Fullscreen active' : 'Enter fullscreen (F11)'}
            title={isFullscreen ? 'Fullscreen active' : 'Enter fullscreen (F11)'}>
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </Button>
        </div>
      </header>

      {integrityWarningCount > 0 && !assignment.is_flagged_cheating && (
        <div className="shrink-0 border-b border-amber-700 bg-amber-950/70 px-4 py-3 text-sm leading-6 text-amber-100" role="alert">
          <strong>Persistent integrity warnings: {Math.min(integrityWarningCount, MAX_INTEGRITY_WARNINGS)} of {MAX_INTEGRITY_WARNINGS}.</strong>{' '}
          Enter your own solution in the editor. Clipboard, paste, and drag-and-drop input are disabled.{' '}
          {integrityWarningCount >= MAX_INTEGRITY_WARNINGS
            ? 'This is your final warning. Another integrity event will lock the coding window.'
            : `After ${MAX_INTEGRITY_WARNINGS} warnings, another integrity event will lock the coding window.`}
        </div>
      )}

      <Modal
        isOpen={showIntegrityWarning}
        onClose={() => setShowIntegrityWarning(false)}
        title={integrityWarningCount >= MAX_INTEGRITY_WARNINGS ? 'Final integrity warning' : 'Integrity warning'}
        footer={<Button onClick={() => setShowIntegrityWarning(false)}>I understand</Button>}
      >
        <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">{integrityWarningMessage}</p>
        <p className="mt-3 text-sm font-semibold text-amber-700 dark:text-amber-300">
          Warnings given: {Math.min(integrityWarningCount, MAX_INTEGRITY_WARNINGS)} of {MAX_INTEGRITY_WARNINGS}.
        </p>
      </Modal>

      {assignment.status === 'started' && !isFullscreen && !finalized && (
        <div className="fixed inset-0 z-[40] flex items-center justify-center bg-slate-950/95 p-6" role="dialog" aria-modal="true" aria-labelledby="fullscreen-required-title">
          <div className="max-w-md space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-6 text-center shadow-2xl">
            <h2 id="fullscreen-required-title" className="text-xl font-bold text-white">Fullscreen required</h2>
            <p className="text-sm leading-6 text-slate-300">Return to fullscreen to continue coding, or leave the attempt.</p>
            <div className="flex flex-wrap justify-center gap-3">
              <Button variant="secondary" onClick={exitAttempt}>Leave attempt</Button>
              <Button onClick={enterFullscreen}>Return to fullscreen</Button>
            </div>
          </div>
        </div>
      )}

      {assignment.is_flagged_cheating && !finalized && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/95 p-6" role="alertdialog" aria-modal="true" aria-labelledby="cheating-flag-title">
          <div className="max-w-lg space-y-4 rounded-2xl border border-rose-800 bg-slate-900 p-6 text-center shadow-2xl">
            <ShieldAlert size={32} className="mx-auto text-rose-400" />
            <h2 id="cheating-flag-title" className="text-xl font-bold text-white">Coding screen locked</h2>
            <p className="text-sm leading-6 text-slate-300">
              {getIntegrityLockDescription(assignment)}{' '}
              This coding window is locked for faculty review.
            </p>
            {assignment.cheating_flag_reason === 'high_code_writing_speed' && (
              <p className="text-sm font-semibold text-rose-200">
              Recorded speed: {Math.round(assignment.cheating_flag_speed_wpm || 0)} WPM
              </p>
            )}
            {isCodeInsertionIntegrityEvent(assignment.cheating_flag_reason) && (
              <p className="text-sm font-semibold text-rose-200">
                Recorded insertion rate: {(Number(assignment.cheating_flag_words_per_second) || 0).toFixed(1)} words per second
              </p>
            )}
            {cheatingFlagSyncStatus === 'failed' && (
              <p className="text-xs text-amber-200">The flag could not be saved to the server. Contact faculty before leaving this screen.</p>
            )}
            <Button variant="secondary" onClick={exitAttempt}>Leave attempt</Button>
          </div>
        </div>
      )}

      <nav className={`flex shrink-0 items-center gap-2 overflow-x-auto border-b border-slate-800 bg-slate-900/70 px-3 py-2 sm:px-5 ${isMobileKeyboardOpen ? 'hidden' : ''}`} aria-label="Assessment questions">
        {questions.map((question, index) => {
          const result = submissionStatuses[question.id];
          const done = FINAL_STATES.has(result?.status);
          const needsWork = done && result?.verdict !== 'accepted';
          return (
            <button key={question.id} type="button" onClick={() => selectQuestion(index)}
              aria-current={index === currentQuestionIndex ? 'step' : undefined}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition ${index === currentQuestionIndex ? 'bg-primary-600 text-white' : needsWork ? 'bg-rose-950 text-rose-200 hover:bg-rose-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}>
              {needsWork ? <AlertTriangle size={14} /> : done ? <Check size={14} /> : <span>Q{index + 1}</span>}
              <span className="hidden sm:inline">{question.title}</span>
            </button>
          );
        })}
        <span className="ml-auto hidden shrink-0 text-xs text-slate-500 sm:block">{currentQuestion.marks} marks</span>
      </nav>

      <div className={`shrink-0 border-b border-sky-900/60 bg-sky-950/30 px-4 py-2 text-xs text-sky-100 ${isMobileKeyboardOpen ? 'hidden' : ''}`} role="note">
        C code runs in your browser. The server decides your final score, and results can rarely differ from local GCC.
      </div>

      {assignment.is_flagged_cheating && (
        <div className="flex shrink-0 items-center gap-2 border-b border-rose-900/70 bg-rose-950/70 px-4 py-3 text-sm text-rose-100" role="alert">
          <ShieldAlert size={17} />
          <span>
            Integrity lock: {getIntegrityLockDescription(assignment)}
            {' '}{cheatingFlagSyncStatus === 'failed' ? 'The flag could not be saved to the server.' : cheatingFlagSyncStatus === 'saving' ? 'Saving the flag…' : 'This attempt is flagged for faculty review.'}
          </span>
        </div>
      )}

      {questionsNeedingWork > 0 && !finalized && (
        <div className="shrink-0 border-b border-rose-900/70 bg-rose-950/50 px-4 py-2 text-sm text-rose-100" role="status">
          {questionsNeedingWork} question{questionsNeedingWork === 1 ? ' needs' : 's need'} attention. Select a marked question to review the error, edit the code, and submit it again.
        </div>
      )}

      {Object.keys(submissionIds).length > 0 && (finalized || polling) && (
        <div className={`flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm ${finalized ? 'border-emerald-900/70 bg-emerald-950/60 text-emerald-100' : 'border-sky-900/70 bg-sky-950/50 text-sky-100'}`}>
          <span><CheckCircle2 size={16} className="mr-2 inline" />
            {finalized ? 'Assessment submitted.' : `Checking question results (${completedSubmissions}/${questions.length})…`}
            {Object.keys(submissionStatusErrors).length > 0 ? ' A status check failed; the page will keep retrying.' : finalized ? ' Code evaluation status is shown with each question.' : ''}
          </span>
        </div>
      )}

      <main className={`grid min-w-0 flex-1 grid-cols-1 lg:min-h-0 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:grid-rows-1 ${isMobileKeyboardOpen ? 'min-h-0' : ''}`}>
        <section className={`min-h-0 max-h-[42dvh] overflow-y-auto border-b border-slate-800 bg-slate-900 px-4 py-5 sm:px-6 lg:max-h-none lg:border-b-0 lg:border-r ${isMobileKeyboardOpen ? 'hidden' : ''}`}>
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wide text-slate-400">
                <FileText size={14} />Question {currentQuestionIndex + 1} of {questions.length}
              </div>
              <h2 className="break-words text-xl font-bold text-white sm:text-2xl">{currentQuestion.title}</h2>
            </div>
            <Badge variant="info">{currentQuestion.marks} marks</Badge>
          </div>

          {currentQuestion.description && <p className="whitespace-pre-wrap text-sm leading-7 text-slate-300">{currentQuestion.description}</p>}
          {currentQuestion.inputFormat && <QuestionSection title="Input format">{currentQuestion.inputFormat}</QuestionSection>}
          {currentQuestion.outputFormat && <QuestionSection title="Output format">{currentQuestion.outputFormat}</QuestionSection>}
          {currentQuestion.constraints && <QuestionSection title="Constraints">{currentQuestion.constraints}</QuestionSection>}
          {currentQuestion.sampleInput && <QuestionSection title="Sample input" code>{currentQuestion.sampleInput}</QuestionSection>}
          {currentQuestion.sampleOutput && <QuestionSection title="Sample output" code>{currentQuestion.sampleOutput}</QuestionSection>}

          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4 text-xs text-slate-400">
            <span className="capitalize">Difficulty: {currentQuestion.difficulty}</span>
            <span aria-hidden="true">·</span>
            <span>Language: C</span>
            {currentSubmission && <Badge variant={currentSubmission.status === 'completed' && currentSubmission.verdict === 'accepted' ? 'success' : 'neutral'}>{formatVerdict(currentVerdict)}</Badge>}
          </div>
        </section>

        <section className={`flex min-h-[55dvh] min-w-0 flex-col bg-slate-950 lg:min-h-0 ${isMobileKeyboardOpen ? 'h-full min-h-0' : ''}`}>
          <div ref={workspacePanelsRef} className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col p-3 sm:p-4">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />solution.c
              </div>
              <span className="text-xs text-slate-500">
                {draftSaveStatus === 'saving' ? 'Saving…' : draftSaveStatus === 'error' ? 'Saved in this browser · sync failed' : 'Saved'} · C11
              </span>
            </div>
            <div className={`min-h-48 min-w-0 flex-1 overflow-hidden rounded-xl border border-slate-800 lg:min-h-0 ${isMobileKeyboardOpen ? 'min-h-0' : ''}`}>
              <CodeEditor code={currentCode} onChange={(value, inputMetadata) => updateCode(currentQuestion.id, value, true, inputMetadata)}
                language="c" readOnly={!canEdit} fontSize={14} />
            </div>
          </div>

          {hasResultsPanel && !isMobileKeyboardOpen && (
            <>
              <div
                role="separator"
                aria-label="Resize code editor and results"
                aria-orientation="horizontal"
                aria-valuemin={18}
                aria-valuemax={75}
                aria-valuenow={Math.round(resultsHeightPercent)}
                tabIndex={0}
                onPointerDown={(event) => {
                  event.preventDefault();
                  setResizingResults(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                    event.preventDefault();
                    const delta = event.key === 'ArrowDown' ? 4 : -4;
                    const nextPercent = Math.min(75, Math.max(18, resultsHeightPercent + delta));
                    const bounds = workspacePanelsRef.current?.getBoundingClientRect();
                    setResultsHeightPercent(nextPercent);
                    if (bounds?.height) setResultsHeightPx(bounds.height * nextPercent / 100);
                  }
                }}
                className={`flex h-3 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-slate-800 bg-slate-900 hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${resizingResults ? 'bg-slate-700' : ''}`}
                title="Drag to resize the code editor and results"
              >
                <span className="h-1 w-12 rounded-full bg-slate-500" />
              </div>
              <div
                className="min-h-32 min-w-0 shrink-0 overflow-y-auto overscroll-contain lg:min-h-0"
                style={{ height: `${resultsHeightPx}px` }}
              >
          {(submissionErrors[currentQuestion.id] || currentSubmission) && (
            <div className={`border-t px-4 py-3 ${currentSubmissionError || submissionStatusErrors[currentQuestion.id] || (FINAL_STATES.has(currentSubmission?.status) && currentSubmission?.verdict !== 'accepted') ? 'border-rose-900/70 bg-rose-950/40' : 'border-slate-800 bg-slate-900'}`} aria-live="polite">
              {submissionErrors[currentQuestion.id] ? (
                <>
                  <p className="mb-1 text-sm font-semibold text-rose-200">Question submission failed</p>
                  <pre className="whitespace-pre-wrap text-xs text-rose-100">{submissionErrors[currentQuestion.id]}</pre>
                  <p className="mt-2 text-xs text-slate-300">Your code is still available. Fix it and submit this question again.</p>
                </>
              ) : !FINAL_STATES.has(currentSubmission?.status) ? (
                <>
                  <p className="text-sm text-sky-200">Question evaluation is {formatVerdict(currentSubmission?.status)}…</p>
                  {currentSubmission?.client_phase && (
                    <p className="mt-1 text-xs text-slate-300">
                      {currentSubmission.client_phase}
                      {Number.isFinite(currentSubmission.client_progress)
                        ? ` · ${Math.round(currentSubmission.client_progress * 100)}%`
                        : ''}
                    </p>
                  )}
                  {submissionStatusErrors[currentQuestion.id] && (
                    <p className="mt-2 text-xs text-amber-200">
                      Could not refresh this result: {submissionStatusErrors[currentQuestion.id]}. The page will retry automatically.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p className={`mb-1 text-sm font-semibold ${currentSubmission.verdict === 'accepted' ? 'text-emerald-200' : 'text-rose-200'}`}>
                    {formatVerdict(currentVerdict)} · {currentSubmission.passed_test_cases ?? 0} / {currentSubmission.total_test_cases ?? 0} tests passed
                  </p>
                  {currentSubmissionError && <pre className="whitespace-pre-wrap text-xs text-rose-100">{currentSubmissionError}</pre>}
                  {submissionStatusErrors[currentQuestion.id] && (
                    <p className="mt-2 text-xs text-amber-200">
                      Could not load the full result: {submissionStatusErrors[currentQuestion.id]}. The page will retry automatically.
                    </p>
                  )}
                  {currentSubmission.test_case_verdicts?.length > 0 && (
                    <div className="mt-3 space-y-2">
                      {currentSubmission.test_case_verdicts.map((testCase) => (
                        <div key={testCase.test_case_order} className="rounded-lg border border-slate-800 p-3 text-xs">
                          {testCase.is_sample ? (
                            <>
                              <div className="mb-2 flex items-center justify-between gap-3">
                                <p className="font-semibold text-slate-300">Visible test case {testCase.test_case_order}</p>
                                <Badge variant={testCase.status === 'accepted' ? 'success' : 'danger'}>
                                  {formatVerdict(testCase.status)}
                                </Badge>
                              </div>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <div>
                                  <p className="mb-1 text-slate-500">Expected output</p>
                                  <pre className="overflow-x-auto whitespace-pre-wrap text-slate-400">{testCase.expected_output ?? '(not available)'}</pre>
                                </div>
                                <div>
                                  <p className="mb-1 text-slate-500">Your output</p>
                                  <pre className="overflow-x-auto whitespace-pre-wrap text-slate-200">{testCase.actual_output || '(no output)'}</pre>
                                </div>
                              </div>
                              {testCase.error_message && <pre className="mt-2 whitespace-pre-wrap text-rose-300">{testCase.error_message}</pre>}
                            </>
                          ) : (
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-semibold text-slate-300">Secret test case {testCase.test_case_order}</p>
                              <Badge variant={testCase.status === 'accepted' ? 'success' : 'danger'}>
                                {testCase.status_display || (testCase.status === 'accepted' ? 'Passed' : 'Failed')}
                              </Badge>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {currentSubmission.verdict !== 'accepted' && <p className="mt-2 text-xs text-slate-300">Your editor is still available. Make a correction and submit this question again.</p>}
                </>
              )}
            </div>
          )}

          {currentRunResult && (
            <div className="border-t border-slate-800 bg-slate-900 px-4 py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-300">Sample run</h3>
                <Badge variant={currentRunResult.verdict === 'accepted' ? 'success' : currentRunResult.error || currentRunResult.compilation_error || currentRunResult.verdict === 'failed' ? 'danger' : 'warning'}>
                  {formatVerdict(currentRunResult.verdict || (currentRunResult.error ? 'unavailable' : currentRunResult.status))}
                </Badge>
              </div>
              {currentRunResult.error && <p className="text-sm text-rose-300">{currentRunResult.error}</p>}
              {currentRunResult.compilation_error && <pre className="whitespace-pre-wrap text-sm text-rose-300">{currentRunResult.compilation_error}</pre>}
              <div className="space-y-2">
                {(currentRunResult.test_results || []).map((result) => (
                  <div key={result.order} className="rounded-lg border border-slate-800 p-3 text-xs">
                    <p className="mb-2 font-semibold text-slate-300">Sample case {result.order}: <span className="capitalize">{formatVerdict(result.status)}</span></p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <pre className="overflow-x-auto whitespace-pre-wrap text-slate-400">Expected: {result.expected_output}</pre>
                      <pre className="overflow-x-auto whitespace-pre-wrap text-slate-200">Your output: {result.actual_output || result.error || '(no output)'}</pre>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {runProgressByQuestion[currentQuestion.id] && (
            <div className="border-t border-slate-800 bg-slate-900 px-4 py-2 text-xs text-sky-200" role="status" aria-live="polite">
              Sample run: {runProgressByQuestion[currentQuestion.id].phase}
              {Number.isFinite(runProgressByQuestion[currentQuestion.id].progress)
                ? ` · ${Math.round(runProgressByQuestion[currentQuestion.id].progress * 100)}%`
                : ''}
            </div>
          )}
              </div>
            </>
          )}
          </div>

          <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-800 bg-slate-900 px-3 py-3 sm:px-4">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" disabled={!canEdit} onClick={resetCurrentCode}>Reset code</Button>
              <Button variant="secondary" size="sm" loading={running} disabled={!canEdit || running || currentQuestionSubmitting} onClick={handleRunCode}>
                <Play size={14} />Run sample
              </Button>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="secondary" loading={currentQuestionSubmitting}
                disabled={!canEdit || running || currentQuestionSubmitting || submitting || (currentSubmissionPending && !currentSubmission?.client_error)}
                onClick={handleSubmitQuestion}>
                <Send size={14} />{currentSubmissionPending
                  ? currentSubmission?.client_error ? 'Resume evaluation' : 'Evaluating question'
                  : submissionIds[currentQuestion.id] ? 'Submit question again' : 'Submit question'}
              </Button>
              {assignment.status === 'started' && !finalized && (
                <Button size="sm" loading={submitting} disabled={submitting || isExtensionBlocked}
                  onClick={() => setShowSubmitConfirm(true)}>
                  <CheckCircle2 size={14} />Submit assessment
                </Button>
              )}
            </div>
          </footer>
        </section>
      </main>

      <Modal
        isOpen={showSubmitConfirm}
        onClose={() => setShowSubmitConfirm(false)}
        title="Finish this assessment?"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setShowSubmitConfirm(false)}>Keep working</Button>
            <Button variant="danger" loading={submitting} disabled={submitting || isExtensionBlocked} onClick={() => performFinalSubmit(false)}>Submit assessment</Button>
          </>
        )}
      >
        <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
          Submitting now will close the assessment. Questions without a saved submission will count as unanswered. Any saved question evaluations that are still running will finish and update your results afterward.
        </p>
        {deadlineAt && remainingSeconds <= 300 && <p className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-300">Time remaining: {remainingLabel}</p>}
      </Modal>

      <Modal
        isOpen={showExitConfirm}
        onClose={() => setShowExitConfirm(false)}
        title="Leave the coding workspace?"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setShowExitConfirm(false)}>Stay here</Button>
            <Button variant="danger" onClick={exitAttempt}>Leave attempt</Button>
          </>
        )}
      >
        <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
          {assessment.is_timed === false
            ? 'Your work is autosaved. You can leave and return later; the assessment has no completion timer.'
            : 'The timer continues while you are away. Your work is autosaved, so you can return to finish before time expires.'}
        </p>
      </Modal>
        </>
      )}
    </div>
  );
};

const QuestionSection = ({ title, code = false, children }) => (
  <div className="mt-6">
    <h3 className="mb-2 text-sm font-semibold text-slate-200">{title}</h3>
    {code ? (
      <pre className="max-w-full overflow-x-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-sm text-slate-300">{children}</pre>
    ) : (
      <p className="whitespace-pre-wrap text-sm leading-6 text-slate-300">{children}</p>
    )}
  </div>
);

export default AssessmentAttemptPage;
