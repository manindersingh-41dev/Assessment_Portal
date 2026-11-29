/** Shared card, badge, and alert primitives. */

import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Search, X } from 'lucide-react';
import { titleCaseChildren } from '../utils/titleCase';

// Cards: 16px padding, 16px radius, a 1px soft border and no shadow. Cards
// that only show data have no hover effect.
export const Card = ({ as: Component = 'div', children, className = '', ...props }) => (
  <Component
    className={`rounded-2xl border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 ${className}`}
    {...props}
  >
    {children}
  </Component>
);

export const CardHeader = ({ children, className = '', ...props }) => (
  <div className={`-mx-4 -mt-4 mb-4 border-b border-slate-100 px-4 py-4 dark:border-slate-800 ${className}`} {...props}>
    {children}
  </div>
);

export const CardTitle = ({ as: Component = 'h2', children, className = '', ...props }) => (
  <Component className={`text-lg font-semibold text-slate-900 dark:text-white ${className}`} {...props}>
    {children}
  </Component>
);

export const CardDescription = ({ children, className = '', ...props }) => (
  <p className={`mt-1 text-sm text-slate-500 dark:text-slate-400 ${className}`} {...props}>
    {children}
  </p>
);

export const CardContent = ({ children, className = '', ...props }) => (
  <div className={className} {...props}>{children}</div>
);

export const CardFooter = ({ children, className = '', ...props }) => (
  <div className={`-mx-4 -mb-4 mt-4 border-t border-slate-100 px-4 py-4 dark:border-slate-800 ${className}`} {...props}>
    {children}
  </div>
);

/**
 * Stat card: label top left, icon in a small chip top right, a large value
 * and an optional one-line caption. `tone` picks one of the portal's existing
 * icon-chip colour pairs.
 */
const statTones = {
  primary: 'bg-primary-50 text-primary-700 dark:bg-primary-950/60 dark:text-primary-300',
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  warning: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  danger: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
  info: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export const StatCard = ({ label, value, icon: Icon, caption, tone = 'primary', className = '' }) => (
  <Card className={`flex h-full flex-col gap-2 ${className}`}>
    <div className="flex items-start justify-between gap-3">
      <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{label}</p>
      {Icon && (
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${statTones[tone] || statTones.primary}`} aria-hidden="true">
          <Icon className="h-5 w-5" />
        </span>
      )}
    </div>
    <p className="text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">{value}</p>
    {caption && <p className="text-xs text-slate-500 dark:text-slate-400">{caption}</p>}
  </Card>
);

/**
 * Page header. Row 1: title (and optional one-line description) on the left,
 * actions on the right (outline buttons first, the main filled button last).
 * Row 2 (optional): search and filters.
 */
export const PageHeader = ({ title, description, actions, breadcrumbs, children, className = '' }) => (
  <header className={`space-y-4 ${className}`}>
    {breadcrumbs}
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
    </div>
    {children && <div className="flex flex-wrap items-end gap-3">{children}</div>}
  </header>
);

/** Breadcrumbs for detail pages: "Section / Item / Details". */
export const Breadcrumbs = ({ items = [] }) => (
  <nav aria-label="Breadcrumb">
    <ol className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`} className="flex min-w-0 items-center gap-2">
          {index > 0 && <span aria-hidden="true">/</span>}
          {item.onClick && index < items.length - 1 ? (
            <button
              type="button"
              onClick={item.onClick}
              className="rounded font-medium text-primary-700 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-primary-300"
            >
              {item.label}
            </button>
          ) : (
            <span className="max-w-[16rem] truncate" aria-current={index === items.length - 1 ? 'page' : undefined}>{item.label}</span>
          )}
        </li>
      ))}
    </ol>
  </nav>
);

/** Empty state: an icon, one line, and the next action. */
export const EmptyState = ({ icon: Icon, title, description, action, className = '' }) => (
  <div className={`flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center dark:border-slate-700 ${className}`} role="status" aria-live="polite">
    {Icon && <Icon className="h-8 w-8 text-slate-500 dark:text-slate-400" aria-hidden="true" />}
    <p className="text-base font-semibold text-slate-900 dark:text-white">{title}</p>
    {description && <p className="max-w-md text-sm text-slate-600 dark:text-slate-400">{description}</p>}
    {action}
  </div>
);

/** Error state: "Something went wrong" + Try Again. */
export const ErrorState = ({ message, onRetry, className = '' }) => (
  <div className={`flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-8 text-center dark:border-rose-900 dark:bg-rose-950/50 ${className}`} role="alert">
    <AlertCircle className="h-8 w-8 text-rose-600 dark:text-rose-300" aria-hidden="true" />
    <p className="text-base font-semibold text-rose-900 dark:text-rose-100">Something went wrong</p>
    {message && <p className="max-w-md text-sm text-rose-900 dark:text-rose-100">{message}</p>}
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-lg border border-rose-300 bg-white px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-200"
      >
        Try Again
      </button>
    )}
  </div>
);

/** Search box with an icon and a clear (×) button. */
export const SearchInput = ({ value, onChange, placeholder = 'Search', label = 'Search', className = '', ...props }) => (
  <div className={`relative min-w-0 ${className}`}>
    <label className="sr-only" htmlFor={props.id}>{label}</label>
    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" aria-hidden="true" />
    <input
      type="search"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      aria-label={label}
      className="block min-h-11 w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-10 text-sm text-slate-900 outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 [&::-webkit-search-cancel-button]:hidden"
      {...props}
    />
    {value && (
      <button
        type="button"
        onClick={() => onChange('')}
        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:bg-slate-800 dark:hover:text-white"
        aria-label="Clear search"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    )}
  </div>
);

/** "1 – 25 of 245" with Previous / Next, disabled at the ends. */
export const PaginationBar = ({ page, pageSize, total, onPrevious, onNext, className = '' }) => {
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-3 ${className}`}>
      <p className="text-sm tabular-nums text-slate-600 dark:text-slate-400" aria-live="polite">
        {first} – {last} of {total}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={onPrevious} disabled={page <= 1} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800">Previous</button>
        <button type="button" onClick={onNext} disabled={last >= total} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800">Next</button>
      </div>
    </div>
  );
};

const badgeVariants = {
  primary: 'bg-primary-50 text-primary-700 ring-primary-600/15 dark:bg-primary-950/60 dark:text-primary-300 dark:ring-primary-400/20',
  info: 'bg-sky-50 text-sky-700 ring-sky-600/15 dark:bg-sky-950/50 dark:text-sky-300 dark:ring-sky-400/20',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-400/20',
  warning: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-400/20',
  danger: 'bg-rose-50 text-rose-700 ring-rose-600/15 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-400/20',
  neutral: 'bg-slate-100 text-slate-700 ring-slate-500/15 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-400/20',
};

export const Badge = ({ children, variant = 'primary', className = '', ...props }) => (
  <span
    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ${badgeVariants[variant] || badgeVariants.primary} ${className}`}
    {...props}
  >
    {titleCaseChildren(typeof children === 'string' ? children.replaceAll('_', ' ') : children)}
  </span>
);

const alertVariants = {
  info: {
    icon: Info,
    classes: 'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-100',
    iconClasses: 'text-sky-600 dark:text-sky-300',
  },
  success: {
    icon: CheckCircle2,
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100',
    iconClasses: 'text-emerald-600 dark:text-emerald-300',
  },
  warning: {
    icon: AlertTriangle,
    classes: 'border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100',
    iconClasses: 'text-amber-600 dark:text-amber-300',
  },
  danger: {
    icon: AlertCircle,
    classes: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-100',
    iconClasses: 'text-rose-600 dark:text-rose-300',
  },
  error: {
    icon: AlertCircle,
    classes: 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-100',
    iconClasses: 'text-rose-600 dark:text-rose-300',
  },
};

export const Alert = ({ type = 'info', title, children, onClose, className = '', ...props }) => {
  const variant = alertVariants[type] || alertVariants.info;
  const Icon = variant.icon;

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border p-4 ${variant.classes} ${className}`}
      role={type === 'danger' || type === 'error' ? 'alert' : 'status'}
      {...props}
    >
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${variant.iconClasses}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <h3 className="mb-1 font-semibold">{title}</h3>}
        <div className="text-sm leading-relaxed">{children}</div>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="-mr-1 -mt-1 rounded-lg p-1.5 opacity-70 transition hover:bg-black/5 hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-current dark:hover:bg-white/10"
          aria-label="Dismiss message"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

