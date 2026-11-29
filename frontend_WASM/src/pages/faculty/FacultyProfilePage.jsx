import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, CircleUserRound, Mail, Save } from 'lucide-react';
import { Alert, Badge, Card, PageHeader } from '../../components/Common';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';

const FacultyProfilePage = () => {
  const user = useAuthStore((state) => state.user);
  const updateProfile = useAuthStore((state) => state.updateProfile);
  const addNotification = useNotificationStore((state) => state.addNotification);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [formData, setFormData] = useState({ first_name: '', last_name: '' });

  useEffect(() => {
    setFormData({
      first_name: user?.first_name || '',
      last_name: user?.last_name || '',
    });
  }, [user?.first_name, user?.last_name]);

  const handleChange = (event) => {
    setFormData((current) => ({ ...current, [event.target.name]: event.target.value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await updateProfile(formData);
      addNotification('Profile updated successfully.', 'success');
    } catch (updateError) {
      const message = updateError.message || 'Could not update your profile.';
      setError(message);
      addNotification(message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const fullName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Your Profile';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="My Profile" />

      {error && <Alert type="error" title="Profile could not be saved">{error}</Alert>}

      <div className="grid gap-6 lg:grid-cols-[0.8fr_1.2fr] *:min-w-0">
        <Card className="h-fit">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-800 dark:bg-primary-950 dark:text-primary-200" aria-hidden="true">
              <CircleUserRound size={30} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold text-slate-900 dark:text-white" title={fullName}>{fullName}</h2>
              <p className="text-sm capitalize text-slate-600 dark:text-slate-400">{user?.role || 'User'}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-start gap-3">
              <Mail size={17} className="mt-0.5 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <div className="min-w-0">
                <dt className="text-xs text-slate-600 dark:text-slate-400">Email Address</dt>
                <dd className="break-all text-sm font-medium text-slate-800 dark:text-slate-200">{user?.email || '—'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-3">
              {user?.is_email_verified
                ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden="true" />
                : <AlertCircle size={17} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />}
              <div className="min-w-0">
                <dt className="text-xs text-slate-600 dark:text-slate-400">Email Status</dt>
                <dd className="mt-1">
                  <Badge variant={user?.is_email_verified ? 'success' : 'warning'}>
                    {user?.is_email_verified ? 'Verified' : 'Not verified'}
                  </Badge>
                </dd>
              </div>
            </div>
          </dl>
        </Card>

        <Card>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Personal Information</h2>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <Input label="First Name" name="first_name" value={formData.first_name} onChange={handleChange} required disabled={loading} autoComplete="given-name" />
            <Input label="Last Name" name="last_name" value={formData.last_name} onChange={handleChange} disabled={loading} autoComplete="family-name" />
            <Input label="Email" value={user?.email || ''} disabled readOnly helperText="Your email address can't be changed here." />
            <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button type="submit" loading={loading} icon={Save}>{loading ? 'Saving…' : 'Save Changes'}</Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};

export default FacultyProfilePage;
