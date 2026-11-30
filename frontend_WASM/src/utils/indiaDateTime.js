const INDIA_TIME_ZONE = 'Asia/Kolkata';
const INDIA_OFFSET = '+05:30';
const HAS_TIME_ZONE = /(?:z|[+-]\d{2}:?\d{2})$/i;

export const parseIndiaDateTime = (value) => {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || !value.trim()) return Number.NaN;

  const normalized = value.trim()
    .replace(' ', 'T')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  if (HAS_TIME_ZONE.test(normalized)) return Date.parse(normalized);

  const indiaLocal = /^\d{4}-\d{2}-\d{2}$/.test(normalized)
    ? `${normalized}T00:00:00${INDIA_OFFSET}`
    : `${normalized}${INDIA_OFFSET}`;
  return Date.parse(indiaLocal);
};

export const formatIndiaDateTime = (value) => {
  const timestamp = parseIndiaDateTime(value);
  if (!Number.isFinite(timestamp)) return 'Not scheduled';

  return new Date(timestamp).toLocaleString('en-IN', {
    timeZone: INDIA_TIME_ZONE,
  });
};

/**
 * The moment a student's attempt closes: the earliest of the closing time
 * (the student's own deadline if set, otherwise the assessment end time) and,
 * for timed assessments that were started, start time + time limit.
 * Infinity when nothing applies.
 */
export const attemptDeadline = (assessment, assignment) => {
  // A student's own deadline (set when faculty unlock an attempt) replaces
  // the assessment end time for that student.
  const deadlines = [parseIndiaDateTime(assignment?.due_at || assessment?.end_time)];
  if (assessment?.is_timed !== false && assignment?.started_at) {
    deadlines.push(
      parseIndiaDateTime(assignment.started_at) + Number(assessment.duration_minutes || 0) * 60_000,
    );
  }
  const validDeadlines = deadlines.filter(Number.isFinite);
  return validDeadlines.length ? Math.min(...validDeadlines) : Infinity;
};
