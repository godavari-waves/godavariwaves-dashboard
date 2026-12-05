import { FormEvent, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { LoadingSpinner } from '../../../components/common/UI';
import { useAuth } from '../../../context/AuthContext';

function ForcedPasswordChangePage() {
  const { user, isAuthenticated, loading, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  if (loading) return <LoadingSpinner label="Checking your account..." />;
  if (!isAuthenticated) return <Navigate replace to="/admin/login" />;
  if (!user?.mustChangePassword) {
    const destination = user?.role === 'Super Admin'
      ? '/super-admin'
      : user?.role === 'Admin' || user?.role === 'HR'
        ? '/admin'
        : '/employee/dashboard';
    return <Navigate replace to={destination} />;
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const minimumLength = user?.role === 'Admin' ? 6 : 8;
    if (newPassword.length < minimumLength || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword) || !/[^A-Za-z0-9\s]/.test(newPassword)) {
      setError(`Use at least ${minimumLength} characters, including uppercase, lowercase, a number, and a special character.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      await apiClient.post('/auth/change-password', { currentPassword, newPassword, confirmPassword });
      await refreshUser();
      const destination = user.role === 'Super Admin'
        ? '/super-admin'
        : user.role === 'Admin' || user.role === 'HR'
          ? '/admin'
          : '/employee/dashboard';
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(extractApiError(requestError, 'Unable to change your password. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-lg">
        <p className="text-xs font-bold uppercase tracking-wider text-blue-700">Account security</p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Change your temporary password</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Set a new password to continue to your dashboard.
        </p>
        <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-medium text-slate-700">
            Temporary password
            <input
              autoComplete="current-password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              onChange={(event) => setCurrentPassword(event.target.value)}
              required
              type="password"
              value={currentPassword}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            New password
            <input
              autoComplete="new-password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              onChange={(event) => setNewPassword(event.target.value)}
              required
              type="password"
              value={newPassword}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Confirm new password
            <input
              autoComplete="new-password"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
              type="password"
              value={confirmPassword}
            />
          </label>
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">{error}</p>}
          <button
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            disabled={saving}
            type="submit"
          >
            {saving ? 'Updating password...' : 'Update password'}
          </button>
        </form>
      </section>
    </main>
  );
}

export default ForcedPasswordChangePage;
