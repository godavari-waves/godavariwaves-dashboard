import { useState, useEffect, useCallback, useRef, type ChangeEvent } from 'react';
import { ArrowLeft, Building2, Camera, Clock3, Lock, MapPin, Save, ShieldCheck, KeyRound, Eye, EyeOff, Mail } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AdminLayout from '../../../layouts/AdminLayout/AdminLayout';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { useAuth } from '../../../context/AuthContext';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { getAssetUrl } from '../../../config/env.config';
import {
  getAdminInitials,
  readAdminProfile,
  saveAdminProfile,
  type AdminProfile,
} from '../services/adminProfile.service';

const MAX_PHOTO_SIZE = 2 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getNewPasswordErrors(password: string, currentPassword: string, minimumLength: number): string[] {
  if (!password) return ['New password is required.'];

  const errors: string[] = [];
  if (password.length < minimumLength) errors.push(`Password must be at least ${minimumLength} characters.`);
  if (!/[A-Z]/.test(password)) errors.push('Include one uppercase letter.');
  if (!/[a-z]/.test(password)) errors.push('Include one lowercase letter.');
  if (!/[0-9]/.test(password)) errors.push('Include one number.');
  if (!/[^A-Za-z0-9\s]/.test(password)) errors.push('Include one special character.');
  if (/\s/.test(password)) errors.push('Password cannot contain spaces.');
  if (password === currentPassword) {
    errors.push('New password cannot be the same as the current password.');
  }
  return errors;
}

function AdminProfileSettingsPage() {
  const navigate = useNavigate();
  const { user, refreshUser } = useAuth();
  const lastUserIdRef = useRef<number | null>(user?.id ?? null);
  const [adminEmployeeId, setAdminEmployeeId] = useState<number | null>(() => user?.employee?.id ?? null);
  const [savedProfile, setSavedProfile] = useState<AdminProfile>(() =>
    user
      ? {
          fullName: user.employee?.fullName || user.email.split('@')[0] || 'Administrator',
          email: user.email,
          avatarUrl: user.employee?.profilePicture ? (getAssetUrl(user.employee.profilePicture) || '') : '',
        }
      : readAdminProfile()
  );
  const [draft, setDraft] = useState<AdminProfile>(savedProfile);
  const [validationMessage, setValidationMessage] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Password management state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [touchedPasswordFields, setTouchedPasswordFields] = useState({
    current: false,
    new: false,
    confirm: false,
  });

  const newPasswordErrors = getNewPasswordErrors(newPassword, currentPassword, user?.role === 'Admin' ? 6 : 8);
  const currentPasswordError =
    touchedPasswordFields.current && !currentPassword ? 'Current password is required.' : '';
  const confirmPasswordError =
    touchedPasswordFields.confirm && !confirmPassword
      ? 'Confirm new password is required.'
      : touchedPasswordFields.confirm && confirmPassword !== newPassword
        ? 'Passwords do not match.'
        : '';
  const canSavePassword =
    Boolean(currentPassword) &&
    newPasswordErrors.length === 0 &&
    Boolean(confirmPassword) &&
    confirmPassword === newPassword &&
    !isChangingPassword;

  const savedProfileRef = useRef(savedProfile);
  savedProfileRef.current = savedProfile;

  // Keep profile state strictly aligned with whichever Admin account is currently logged in
  useEffect(() => {
    if (!user) return;
    const liveFromUser: AdminProfile = {
      fullName: user.employee?.fullName || user.email.split('@')[0] || 'Administrator',
      email: user.email || '',
      avatarUrl: user.employee?.profilePicture ? (getAssetUrl(user.employee.profilePicture) || '') : '',
    };
    setAdminEmployeeId(user.employee?.id ?? null);
    if (lastUserIdRef.current !== user.id) {
      lastUserIdRef.current = user.id;
      setSavedProfile(liveFromUser);
      setDraft(liveFromUser);
      saveAdminProfile(liveFromUser);
    }
  }, [user]);

  // Load live admin profile from backend & keep synced across tabs/devices
  const syncAdminProfile = useCallback(async () => {
    try {
      const res = await apiClient.get('/auth/me');
      const u = res.data?.data?.user || res.data?.data;
      if (u) {
        const fullName = u.employee?.fullName || u.fullName || u.email?.split('@')[0] || 'Administrator';
        const email = u.email || '';
        const avatarUrl = u.employee?.profilePicture ? (getAssetUrl(u.employee.profilePicture) || '') : '';
        setAdminEmployeeId(u.employee?.id ?? null);
        const liveProfile: AdminProfile = {
          fullName,
          email,
          avatarUrl,
        };
        const prevSaved = savedProfileRef.current;
        const userChanged = lastUserIdRef.current !== u.id;
        lastUserIdRef.current = u.id;
        setSavedProfile(liveProfile);
        setDraft((prev) => {
          // Always reset draft if the active admin changed, or if user hasn't modified fields locally
          if (
            userChanged ||
            (prev.fullName === prevSaved.fullName &&
              prev.email === prevSaved.email &&
              prev.avatarUrl === prevSaved.avatarUrl)
          ) {
            return liveProfile;
          }
          return prev;
        });
        saveAdminProfile(liveProfile);
      }
    } catch {
      // Ignore silent background fetch failure
    }
  }, []);

  useLiveSync(syncAdminProfile);

  const handlePhotoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    setSaveMessage('');
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setValidationMessage('Choose an image file to update the profile photo.');
      return;
    }
    if (file.size > MAX_PHOTO_SIZE) {
      setValidationMessage('Choose an image smaller than 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const avatarUrl = reader.result;
      if (typeof avatarUrl !== 'string') {
        setValidationMessage('The selected image could not be read.');
        return;
      }

      setDraft((profile) => ({ ...profile, avatarUrl }));
      setValidationMessage('');
    };
    reader.onerror = () => {
      setValidationMessage('The selected image could not be read.');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    const fullName = draft.fullName.trim();
    const email = draft.email.trim();
    if (!fullName) {
      setValidationMessage('Enter the admin name.');
      setSaveMessage('');
      return;
    }
    if (!EMAIL_PATTERN.test(email)) {
      setValidationMessage('Enter a valid email address.');
      setSaveMessage('');
      return;
    }

    setIsSavingProfile(true);
    setValidationMessage('');
    setSaveMessage('');

    try {
      const targetEmployeeId = adminEmployeeId || user?.employee?.id;
      if (!targetEmployeeId) {
        setValidationMessage('Unable to identify your Admin employee record in database.');
        setIsSavingProfile(false);
        return;
      }

      // Sync to backend database for the currently logged-in Admin
      const parts = fullName.split(/\s+/);
      const firstName = parts[0] || fullName;
      const lastName = parts.slice(1).join(' ') || 'User';

      await apiClient.put(`/employees/${targetEmployeeId}`, {
        first_name: firstName,
        last_name: lastName,
        company_email: email,
        photo_url: draft.avatarUrl || null,
        profile_picture: draft.avatarUrl || null,
      });

      const updatedProfile = { ...draft, fullName, email };
      saveAdminProfile(updatedProfile);
      setDraft(updatedProfile);
      setSavedProfile(updatedProfile);
      await refreshUser();
      setSaveMessage('Profile and company email updated in database successfully.');
    } catch (error) {
      setValidationMessage(extractApiError(error, 'Unable to save profile changes. Please try again.'));
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleCancel = () => {
    setDraft({ ...savedProfile });
    setValidationMessage('');
    setSaveMessage('');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');
    setTouchedPasswordFields({ current: true, new: true, confirm: true });

    if (!currentPassword) {
      setPasswordError('Current password is required.');
      return;
    }
    if (newPasswordErrors.length > 0) {
      return;
    }
    if (!confirmPassword || newPassword !== confirmPassword) {
      return;
    }

    setIsChangingPassword(true);
    try {
      await apiClient.post('/auth/change-password', {
        currentPassword,
        newPassword,
        confirmPassword,
      });
      setPasswordSuccess('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setTouchedPasswordFields({ current: false, new: false, confirm: false });
    } catch (error) {
      setPasswordError(extractApiError(error, 'Failed to update password. Verify your current password.'));
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <AdminLayout>
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-blue-700">Administrator account</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Profile &amp; Settings
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Manage your administrator profile details, company email, and login password.
            </p>
          </div>
          <button
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
            onClick={() => navigate('/admin', { state: { activeNavigation: 'Dashboard Overview' } })}
            type="button"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            Back to Dashboard
          </button>
        </div>

        {/* Profile Card */}
        <section
          aria-labelledby="admin-profile-heading"
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="border-b border-slate-100 px-5 py-4 sm:px-7">
            <h3 className="text-base font-semibold text-slate-900" id="admin-profile-heading">
              Admin Profile &amp; Email
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Update your administrative name and primary login email.
            </p>
          </div>

          <div className="grid gap-6 p-5 sm:p-7 md:grid-cols-[220px_minmax(0,1fr)]">
            <div className="flex flex-col items-center rounded-xl bg-slate-50 p-5 text-center">
              <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-2xl font-bold text-blue-700 ring-4 ring-white shadow-sm">
                {draft.avatarUrl ? (
                  <img alt={`${draft.fullName} profile`} className="h-full w-full object-cover" src={draft.avatarUrl} />
                ) : (
                  getAdminInitials(draft.fullName)
                )}
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900">{draft.fullName || 'Admin'}</p>
              <p className="mt-1 text-xs text-slate-500">Administrator</p>

              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-200 hover:text-blue-700 focus-within:ring-2 focus-within:ring-blue-500/30">
                <Camera aria-hidden="true" className="h-4 w-4" />
                Upload photo
                <input
                  accept="image/*"
                  className="sr-only"
                  onChange={handlePhotoChange}
                  type="file"
                />
              </label>
              {draft.avatarUrl && (
                <button
                  className="mt-2 text-xs font-medium text-slate-500 underline-offset-2 hover:text-rose-600 hover:underline"
                  onClick={() => {
                    setDraft((profile) => ({ ...profile, avatarUrl: '' }));
                    setSaveMessage('');
                  }}
                  type="button"
                >
                  Remove photo
                </button>
              )}
              <p className="mt-2 text-[11px] leading-5 text-slate-400">Image files up to 2 MB</p>
            </div>

            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Admin name
                  <input
                    autoComplete="name"
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                    onChange={(event) => {
                      setDraft((profile) => ({ ...profile, fullName: event.target.value }));
                      setSaveMessage('');
                    }}
                    placeholder="Enter admin name"
                    value={draft.fullName}
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Company login email
                  <div className="relative mt-1.5">
                    <input
                      autoComplete="email"
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                      onChange={(event) => {
                        setDraft((profile) => ({ ...profile, email: event.target.value }));
                        setSaveMessage('');
                      }}
                      placeholder="admin@gmail.com"
                      type="email"
                      value={draft.email}
                    />
                    <Mail className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  </div>
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-3.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs text-slate-500">Role</p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">Administrator</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-lg border border-slate-200 p-3.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                    <Building2 aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs text-slate-500">Assigned Branch</p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-900">
                      {user?.branch?.name || 'Godavari Waves'} {user?.branch?.branchCode ? `(${user.branch.branchCode})` : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* View-Only Branch Office Timings (Managed Exclusively by Super Admin) */}
              {user?.branch && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock3 className="h-4 w-4 text-blue-600" />
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                        Branch Office Timings & Attendance Policy
                      </h4>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                      <Lock className="h-3 w-3" /> View Only (Managed by Super Admin)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs xl:grid-cols-4">
                    <div className="min-w-0">
                      <span className="text-slate-400">Office Location</span>
                      <p className="mt-0.5 flex items-start gap-1 font-semibold text-slate-800">
                        <MapPin aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-slate-400" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{user.branch.officeLocation}</span>
                      </p>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-400">Time Zone</span>
                      <p className="mt-0.5 font-semibold text-slate-800 [overflow-wrap:anywhere]">{user.branch.timezone}</p>
                    </div>
                    <div>
                      <span className="text-slate-400">Office Hours</span>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        {user.branch.timings?.office_start_time || '09:30'} – {user.branch.timings?.office_end_time || '18:30'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Grace / Late Mark</span>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        {user.branch.timings?.grace_period_minutes ?? 15} mins ({user.branch.timings?.late_mark_time || '09:45'})
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Morning Window</span>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        In: {user.branch.timings?.morning_clock_in_start || '09:00'}–{user.branch.timings?.morning_clock_in_end || '09:30'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Afternoon Window</span>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        In: {user.branch.timings?.afternoon_clock_in_start || '14:00'}–{user.branch.timings?.afternoon_clock_in_end || '14:15'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Half-Day Rule</span>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        &lt; {user.branch.timings?.half_day_hours ?? 4.5} hrs / {user.branch.timings?.half_day_time || '14:00'}
                      </p>
                    </div>
                    <div>
                      <span className="text-slate-400">Auto-Absent Time</span>
                      <p className="font-semibold text-slate-800 mt-0.5">{user.branch.timings?.absent_time || '11:00'}</p>
                    </div>
                  </div>
                </div>
              )}

              {validationMessage && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700" role="alert">
                  {validationMessage}
                </p>
              )}
              {saveMessage && (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700" role="status">
                  {saveMessage}
                </p>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                <button
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30"
                  onClick={handleCancel}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  disabled={isSavingProfile}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50"
                  onClick={handleSave}
                  type="button"
                >
                  <Save aria-hidden="true" className="h-4 w-4" />
                  {isSavingProfile ? 'Saving...' : 'Save Profile & Email'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Dedicated Admin Password Management Card */}
        <section
          aria-labelledby="admin-security-heading"
          className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
        >
          <div className="border-b border-slate-100 px-5 py-4 sm:px-7">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-blue-50 rounded-lg text-blue-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900" id="admin-security-heading">
                  Create / Change Admin Password
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Update your administrator account password. Your new password will be hashed and saved directly in MySQL.
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handlePasswordChange} className="p-5 sm:p-7 space-y-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showCurrentPassword ? 'text' : 'password'}
                    required
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      setTouchedPasswordFields((fields) => ({ ...fields, current: true }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    onBlur={() =>
                      setTouchedPasswordFields((fields) => ({ ...fields, current: true }))
                    }
                    placeholder="Enter current password"
                    className="w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 transition"
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {currentPasswordError && (
                  <p className="mt-1 text-xs text-rose-600" role="alert">
                    {currentPasswordError}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setTouchedPasswordFields((fields) => ({ ...fields, new: true }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    onBlur={() =>
                      setTouchedPasswordFields((fields) => ({ ...fields, new: true }))
                    }
                    placeholder="Enter new password (min 8 chars)"
                    className="w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 transition"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {touchedPasswordFields.new && newPasswordErrors.length > 0 && (
                  <ul aria-live="polite" className="mt-1 space-y-0.5">
                    {newPasswordErrors.map((error) => (
                      <li className="text-xs text-rose-600" key={error}>
                        {error}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm New Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setTouchedPasswordFields((fields) => ({ ...fields, confirm: true }));
                      setPasswordError('');
                      setPasswordSuccess('');
                    }}
                    onBlur={() =>
                      setTouchedPasswordFields((fields) => ({ ...fields, confirm: true }))
                    }
                    placeholder="Confirm new password"
                    className="w-full h-11 rounded-lg border border-slate-200 bg-white px-3.5 pr-10 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 transition"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {confirmPasswordError && (
                  <p className="mt-1 text-xs text-rose-600" role="alert">
                    {confirmPasswordError}
                  </p>
                )}
              </div>
            </div>

            {passwordError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {passwordError}
              </p>
            )}
            {passwordSuccess && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-700">
                {passwordSuccess}
              </p>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-400">
                8+ characters, uppercase, lowercase, number, special character, no spaces.
              </span>
              <button
                type="submit"
                disabled={!canSavePassword}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {isChangingPassword ? 'Saving Password...' : 'Save New Password'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </AdminLayout>
  );
}

export default AdminProfileSettingsPage;
