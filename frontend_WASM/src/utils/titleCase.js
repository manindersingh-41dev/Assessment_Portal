/**
 * Title Case for short UI labels ("Back to Assessment", "1 of 2").
 * Small words stay lowercase unless they start or end the label; words that
 * already contain capitals or digits (CSV, WPM, Q1, C11) are left untouched.
 */
const SMALL_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'vs', 'via',
]);

export const titleCase = (text) => {
  if (typeof text !== 'string') return text;
  const words = text.split(/(\s+)/);
  const wordIndexes = words.map((word, index) => (word.trim() ? index : -1)).filter((index) => index >= 0);
  const firstIndex = wordIndexes[0];
  const lastIndex = wordIndexes[wordIndexes.length - 1];
  return words.map((word, index) => {
    if (!word.trim()) return word;
    if (/[A-Z0-9]/.test(word.slice(1)) || /^[^a-z]/.test(word)) return word;
    const lower = word.toLowerCase();
    if (SMALL_WORDS.has(lower) && index !== firstIndex && index !== lastIndex) return lower;
    return word.charAt(0).toUpperCase() + word.slice(1);
  }).join('');
};

/** Applies titleCase to the plain-text parts of React children. */
export const titleCaseChildren = (children) => {
  if (typeof children === 'string') return titleCase(children);
  if (Array.isArray(children)) return children.map((child) => (typeof child === 'string' ? titleCase(child) : child));
  return children;
};
