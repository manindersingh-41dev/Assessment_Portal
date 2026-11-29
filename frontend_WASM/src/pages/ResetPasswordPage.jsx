import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Check, Eye, EyeOff, KeyRound, LockKeyhole, Mail } from 'lucide-react';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Common.jsx';
import { useAuthStore } from '../store/authStore.js';
import { useNotificationStore } from '../store/notificationStore.js';

const fieldBase = 'min-h-11 w-full rounded-xl border bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/30 dark:bg-slate-800/70 dark:text-slate-100';
const fieldClass = `${fieldBase} border-slate-200 dark:border-slate-700`;
const invalidFieldClass = `${fieldBase} border-danger-500 dark:border-danger-400`;
const labelClass = 'mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300';

// Error text shown directly under the field it belongs to.
const FieldError = ({ id, children }) => (
  <p id={id} className="mt-1.5 text-sm text-danger-600 dark:text-danger-400" role="alert">{children}</p>
);

const ResetPasswordPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState(() => location.state?.email || sessionStorage.getItem('password_reset_email') || '');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  // Which field the current error belongs to ('' = a general error shown above the form).
  const [errorField, setErrorField] = useState('');
  const resetPassword = useAuthStore((state) => state.resetPassword);
  const addNotification = useNotificationStore((state) => state.addNotification);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage('');
    setErrorField('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^\d{6}$/.test(otp)) {
      setErrorField('otp');
      setErrorMessage('Enter the 6-digit code from your email.');
      return;
    }
    if (password.length < 8) {
      setErrorField('password');
      setErrorMessage('Your password must be at least 8 characters long.');
      return;
    }
    if (/^\d+$/.test(password)) {
      setErrorField('password');
      setErrorMessage('Your password cannot contain only numbers. Add a letter or symbol.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorField('confirm');
      setErrorMessage('The passwords do not match. Type the same password in both fields.');
      return;
    }

    setSubmitting(true);
    try {
      await resetPassword({
        email: normalizedEmail,
        otp,
        new_password: password,
        new_password_confirm: confirmPassword,
      });
      addNotification('Your password has been reset. Sign in with the new password.', 'success');
      navigate('/login', { replace: true });
    } catch (error) {
      setErrorMessage(error.message || 'Could not reset your password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card className="rounded-2xl border border-slate-300 bg-white/90 p-6 backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/90 sm:p-8">
      <Link to="/forgot-password" className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-slate-600 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-slate-400 dark:hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Request a new code
      </Link>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Set a new password</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">Enter the code we emailed you and choose a new password.</p>
      </div>

      {errorMessage && !errorField && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/60 dark:text-rose-200" role="alert">
          <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0" aria-hidden="true" />
          <p>{errorMessage}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reset-email" className={labelClass}>University email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <input id="reset-email" className={`${fieldClass} pl-10`} type="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@geetauniversity.edu.in" />
          </div>
        </div>
        <div>
          <label htmlFor="reset-otp" className={labelClass}>Reset code</label>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <input
              id="reset-otp"
              className={`${errorField === 'otp' ? invalidFieldClass : fieldClass} pl-10 font-mono tracking-[0.3em]`}
              type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
              value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456"
              aria-invalid={errorField === 'otp' || undefined}
              aria-describedby={errorField === 'otp' ? 'reset-otp-error' : undefined}
            />
          </div>
          {errorField === 'otp' && <FieldError id="reset-otp-error">{errorMessage}</FieldError>}
        </div>
        <div>
          <label htmlFor="reset-password" className={labelClass}>New password</label>
          <div className="relative">
            <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <input
              id="reset-password"
              className={`${errorField === 'password' ? invalidFieldClass : fieldClass} pl-10 pr-12`}
              type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required
              value={password} onChange={(event) => setPassword(event.target.value)}
              aria-invalid={errorField === 'password' || undefined}
              aria-describedby={errorField === 'password' ? 'reset-password-error' : 'reset-password-hint'}
            />
            <button type="button" onClick={() => setShowPassword((visible) => !visible)} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 dark:hover:text-slate-200" aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}>
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {errorField === 'password'
            ? <FieldError id="reset-password-error">{errorMessage}</FieldError>
            : <p id="reset-password-hint" className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">At least 8 characters, not only numbers.</p>}
        </div>
        <div>
          <label htmlFor="reset-confirm-password" className={labelClass}>Confirm new password</label>
          <div className="relative">
            <input
              id="reset-confirm-password"
              className={`${errorField === 'confirm' ? invalidFieldClass : fieldClass} pr-10`}
              type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required
              value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}
              aria-invalid={errorField === 'confirm' || undefined}
              aria-describedby={errorField === 'confirm' ? 'reset-confirm-error' : undefined}
            />
            {confirmPassword && password === confirmPassword && <Check className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />}
          </div>
          {errorField === 'confirm'
            ? <FieldError id="reset-confirm-error">{errorMessage}</FieldError>
            : confirmPassword && password === confirmPassword && (
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400" role="status">Passwords match.</p>
            )}
        </div>

        <Button type="submit" variant="primary" fullWidth loading={submitting} disabled={!email.trim() || otp.length !== 6}>
          {submitting ? 'Resetting password…' : 'Reset password'}
        </Button>
      </form>
    </Card>
  );
};

export default ResetPasswordPage;
