/** Accessible modal dialog with Escape handling and focus containment. */

import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { titleCase } from '../utils/titleCase';

const sizeClasses = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
};

// `dismissible={false}`: the dialog cannot be closed by clicking outside, Esc
// or a close button (used for warning screens); only its own buttons close it.
// `headerExtra`: a status badge or key detail shown next to the title.
export const Modal = ({ isOpen, onClose, title, headerExtra, children, footer, size = 'md', className = '', dismissible = true }) => {
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);

  useEffect(() => {
    onCloseRef.current = onClose;
    dismissibleRef.current = dismissible;
  }, [onClose, dismissible]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (closeButtonRef.current || dialogRef.current?.querySelector('button:not([disabled])') || dialogRef.current)?.focus();

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (dismissibleRef.current) onCloseRef.current?.();
        return;
      }

      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = [...dialogRef.current.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )];
      if (!focusable.length) {
        event.preventDefault();
        dialogRef.current.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <button
        type="button"
        className="absolute inset-0 cursor-default bg-slate-950/50 backdrop-blur-sm dark:bg-black/70"
        onClick={dismissible ? onClose : undefined}
        aria-label={dismissible ? 'Close dialog' : undefined}
        aria-hidden={dismissible ? undefined : true}
        tabIndex={-1}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className={`relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 ${sizeClasses[size] || sizeClasses.md} ${className}`}
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-100 px-4 py-4 dark:border-slate-800 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h2 id={titleId} className="min-w-0 break-words text-lg font-semibold text-slate-900 dark:text-white">{title}</h2>
            {headerExtra}
          </div>
          {dismissible && (
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              aria-label="Close dialog"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="min-h-0 overflow-y-auto p-4 sm:p-6">{children}</div>
        {/* Cancel (first) sits on the left, the main action (last) on the right; stacked full width on phones. */}
        {footer && <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-slate-100 px-4 py-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:[&>*:first-child:not(:only-child)]:mr-auto">{footer}</div>}
      </div>
    </div>
  );
};

/**
 * Confirmation dialog for actions that change or remove things. Names exactly
 * what will happen, says whether it can be undone, and puts Cancel (outline) on
 * the left and the action (filled) on the right.
 */
export const ConfirmDialog = ({
  isOpen,
  title,
  children,
  confirmLabel,
  busyLabel = 'Working…',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}) => {
  const toneClasses = tone === 'danger'
    ? 'bg-danger-600 text-white hover:bg-danger-700 focus-visible:ring-danger-500'
    : 'bg-primary-600 text-white hover:bg-primary-700 focus-visible:ring-primary-500';
  return (
    <Modal
      isOpen={isOpen}
      onClose={busy ? () => {} : onCancel}
      title={title}
      size="md"
      footer={(
        <>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy || undefined}
            className={`min-h-11 rounded-lg px-4 text-sm font-semibold disabled:opacity-70 focus:outline-none focus-visible:ring-2 ${toneClasses}`}
          >
            {busy ? busyLabel : titleCase(confirmLabel)}
          </button>
        </>
      )}
    >
      <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">{children}</div>
    </Modal>
  );
};

export default Modal;
