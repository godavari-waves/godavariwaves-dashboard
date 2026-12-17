import { FormEvent, useCallback, useState } from 'react';
import {
  Building2,
  Copy,
  Edit3,
  KeyRound,
  LockKeyhole,
  Plus,
  Power,
  Trash2,
  UserPlus,
  UnlockKeyhole,
  X,
} from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { extractApiError } from '../../../api/apiClient';
import { validateLoginEmail } from '../../Authentication/components/LoginForm';
import superAdminApi, { AdminAccountItem, BranchItem } from '../../../services/superAdminApi.service';

function getAdminEmailError(email: string): string | null {
  const normalizedEmail = email.trim();
  if (validateLoginEmail(normalizedEmail) || !normalizedEmail.toLowerCase().endsWith('.com')) {
    return 'Enter a valid company email address ending in .com.';
  }
  return null;
}

function getAdminPasswordError(password: string): string | null {
  if (password.length < 6) return 'Password must contain at least 6 characters.';
  if (/\s/.test(password)) return 'Password cannot contain spaces.';
  if (!/[A-Z]/.test(password)) return 'Password must include at least one uppercase letter.';
  if (!/[a-z]/.test(password)) return 'Password must include at least one lowercase letter.';
  if (!/[0-9]/.test(password)) return 'Password must include at least one number.';
  if (!/[^A-Za-z0-9\s]/.test(password)) return 'Password must include at least one special character.';
  return null;
}

type AdminCredentialField = 'email' | 'phone' | 'password';

export function SuperAdminAdminsPage() {
  const { showToast } = useToast();
  const [admins, setAdmins] = useState<AdminAccountItem[]>([]);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchFilter, setBranchFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [touchedCredentials, setTouchedCredentials] = useState<Partial<Record<AdminCredentialField, boolean>>>({});
  const [createSubmitted, setCreateSubmitted] = useState(false);
  const [branchMode, setBranchMode] = useState<'new' | 'existing'>('new');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    branch_id: '',
    branch_name: '',
    office_location: '',
    city: '',
    state: '',
    country: 'India',
    timezone: 'Asia/Kolkata',
    office_start_time: '',
    office_end_time: '',
    morning_clock_in_start: '',
    morning_clock_in_end: '',
    morning_clock_out_start: '',
    morning_clock_out_end: '',
    afternoon_clock_in_start: '',
    afternoon_clock_in_end: '',
    afternoon_clock_out_start: '',
    afternoon_clock_out_end: '',
    grace_period_minutes: 0,
    late_mark_time: '',
    half_day_hours: 4.5,
  });

  const [editingAdmin, setEditingAdmin] = useState<AdminAccountItem | null>(null);
  const [editForm, setEditForm] = useState({ name: '', email: '', phone: '', branch_id: '' });

  const [resetAdmin, setResetAdmin] = useState<AdminAccountItem | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [credentialReveal, setCredentialReveal] = useState<{
    email: string;
    password: string;
    adminId: string;
    employeeId?: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [admList, brList] = await Promise.all([
        superAdminApi.listAdmins(branchFilter === 'all' ? undefined : Number(branchFilter)),
        superAdminApi.listBranches(),
      ]);
      setAdmins(admList);
      setBranches(brList);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchFilter, showToast]);

  useLiveSync(loadData);

  const credentialErrors = {
    email: form.email.trim() ? getAdminEmailError(form.email) : 'Enter a company email address.',
    phone: /^\d{10}$/.test(form.phone) ? null : 'Phone number must contain exactly 10 digits.',
    password: form.password ? getAdminPasswordError(form.password) : null,
  };

  const touchCredential = (field: AdminCredentialField) => {
    setTouchedCredentials((previous) => previous[field] ? previous : { ...previous, [field]: true });
  };

  const showCredentialError = (field: AdminCredentialField) =>
    touchedCredentials[field] || createSubmitted ? credentialErrors[field] : null;

  const emailError = showCredentialError('email');
  const phoneError = showCredentialError('phone');
  const passwordError = showCredentialError('password');

  const handleCreateAdmin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreateSubmitted(true);
    const firstInvalidField = (Object.keys(credentialErrors) as AdminCredentialField[])
      .find((field) => credentialErrors[field]);
    if (firstInvalidField) {
      e.currentTarget.querySelector<HTMLInputElement>('#create-admin-' + firstInvalidField)?.focus();
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: form.name,
        email: form.email,
        phone: form.phone,
        password: form.password,
      };
      if (branchMode === 'existing') {
        payload.branch_id = Number(form.branch_id);
      } else {
        payload.branch_name = form.branch_name;
        payload.office_location = form.office_location;
        payload.city = form.city;
        payload.state = form.state;
        payload.country = form.country;
        payload.timezone = form.timezone;
        payload.office_start_time = form.office_start_time;
        payload.office_end_time = form.office_end_time;
        payload.morning_clock_in_start = form.morning_clock_in_start;
        payload.morning_clock_in_end = form.morning_clock_in_end;
        payload.morning_clock_out_start = form.morning_clock_out_start;
        payload.morning_clock_out_end = form.morning_clock_out_end;
        payload.afternoon_clock_in_start = form.afternoon_clock_in_start;
        payload.afternoon_clock_in_end = form.afternoon_clock_in_end;
        payload.afternoon_clock_out_start = form.afternoon_clock_out_start;
        payload.afternoon_clock_out_end = form.afternoon_clock_out_end;
        payload.grace_period_minutes = Number(form.grace_period_minutes);
        payload.late_mark_time = form.late_mark_time;
        payload.half_day_hours = Number(form.half_day_hours);
      }
      const created = await superAdminApi.createAdmin(payload);
      showToast('Branch Admin account created successfully.', 'success');
      setCreateOpen(false);
      setCredentialReveal({
        email: form.email.trim().toLowerCase(),
        password: created.temporaryPassword,
        adminId: String(created.user.id),
        employeeId: created.employee.employee_code,
      });
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAdmin) return;
    const emailError = getAdminEmailError(editForm.email);
    if (emailError) {
      showToast(emailError, 'error');
      return;
    }
    if (!/^\d{10}$/.test(editForm.phone)) {
      showToast('Phone number must contain exactly 10 digits.', 'error');
      return;
    }
    setSaving(true);
    try {
      await superAdminApi.updateAdmin(editingAdmin.id, {
        name: editForm.name,
        email: editForm.email,
        phone: editForm.phone,
        branch_id: Number(editForm.branch_id),
      });
      showToast('Admin updated successfully.', 'success');
      setEditingAdmin(null);
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (adm: AdminAccountItem) => {
    try {
      if (adm.is_active) {
        await superAdminApi.deactivateAdmin(adm.id);
        showToast('Admin deactivated.', 'success');
      } else {
        await superAdminApi.activateAdmin(adm.id);
        showToast('Admin activated.', 'success');
      }
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetAdmin) return;
    if (newPassword) {
      const passwordError = getAdminPasswordError(newPassword);
      if (passwordError) {
        showToast(passwordError, 'error');
        return;
      }
    }
    setSaving(true);
    try {
      const reset = await superAdminApi.resetAdminPassword(resetAdmin.id, newPassword || undefined);
      showToast('Admin password reset successfully.', 'success');
      setCredentialReveal({
        email: reset.email || resetAdmin.email,
        password: reset.temporaryPassword,
        adminId: String(reset.adminId || resetAdmin.id),
        employeeId: resetAdmin.employee?.employee_code,
      });
      setResetAdmin(null);
      setNewPassword('');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLock = async (adm: AdminAccountItem) => {
    try {
      if (adm.is_locked) {
        await superAdminApi.unlockAdmin(adm.id);
        showToast('Admin account unlocked.', 'success');
      } else {
        await superAdminApi.lockAdmin(adm.id);
        showToast('Admin account locked.', 'success');
      }
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const copyCredentials = async () => {
    if (!credentialReveal) return;
    const text = [
      `Admin sign-in: ${new URL('/admin/login', window.location.origin).href}`,
      `Username: ${credentialReveal.email}`,
      `Temporary password: ${credentialReveal.password}`,
      `Admin ID: ${credentialReveal.adminId}`,
      credentialReveal.employeeId ? `Employee ID: ${credentialReveal.employeeId}` : '',
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Credentials copied. Save them now; the password will not be shown again.', 'success');
    } catch {
      showToast('Could not access the clipboard. Copy the credentials manually before closing this dialog.', 'error');
    }
  };

  const handleDelete = async (adm: AdminAccountItem) => {
    if (!window.confirm(`Permanently delete Admin "${adm.employee?.full_name || adm.email}"?`)) return;
    try {
      await superAdminApi.deleteAdmin(adm.id);
      showToast('Admin deleted permanently.', 'success');
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Branch Admins Management</h1>
            <p className="mt-1 text-sm text-slate-500">
              Create, assign branches & office timings, activate/deactivate, reset passwords, or delete Admins.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800"
            >
              <option value="all">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setForm((p) => ({ ...p, branch_id: branches[0]?.id ? String(branches[0].id) : '' }));
                setTouchedCredentials({});
                setCreateSubmitted(false);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Create Branch Admin
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          {loading ? (
            <div className="p-8">
              <LoadingSpinner label="Loading Admins..." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Admin Name & Email</th>
                    <th className="px-4 py-3">Branch & Office Location</th>
                    <th className="px-4 py-3">Office Timings</th>
                    <th className="px-4 py-3 text-center">Employees</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {admins.map((adm) => (
                    <tr key={adm.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{adm.employee?.full_name || adm.email}</p>
                        <p className="text-xs text-slate-500">
                          {adm.email} {adm.employee?.phone ? `• ${adm.employee.phone}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Admin ID: {adm.id} · Employee ID: {adm.employee?.employee_code || '-'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{adm.branch?.name || 'Unassigned'}</p>
                        <p className="text-xs text-slate-500">
                          {adm.branch?.office_location || '-'} {adm.branch?.timezone ? `• ${adm.branch.timezone}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {adm.branch?.timings
                          ? `${adm.branch.timings.office_start_time} – ${adm.branch.timings.office_end_time} (Grace ${adm.branch.timings.grace_period_minutes}m)`
                          : 'Timing unavailable'}
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold text-slate-800">
                        {adm.managedEmployeesCount ?? 0}
                      </td>
                      <td className="px-4 py-3.5 text-center">
                        <StatusBadge status={adm.is_active ? 'Active' : 'Inactive'} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAdmin(adm);
                              setEditForm({
                                name: adm.employee?.full_name || '',
                                email: adm.email,
                                phone: adm.employee?.phone || '',
                                branch_id: adm.branch_id ? String(adm.branch_id) : '',
                              });
                            }}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Edit Admin"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetAdmin(adm)}
                            className="rounded-lg border border-slate-200 p-1.5 text-indigo-600 hover:bg-indigo-50"
                            title="Reset Password"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleLock(adm)}
                            className={`rounded-lg border p-1.5 ${
                              adm.is_locked
                                ? 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                                : 'border-orange-200 text-orange-600 hover:bg-orange-50'
                            }`}
                            title={adm.is_locked ? 'Unlock Admin Account' : 'Lock Admin Account'}
                          >
                            {adm.is_locked ? <UnlockKeyhole className="h-4 w-4" /> : <LockKeyhole className="h-4 w-4" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(adm)}
                            className={`rounded-lg border p-1.5 ${
                              adm.is_active
                                ? 'border-amber-200 text-amber-600 hover:bg-amber-50'
                                : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                            }`}
                            title={adm.is_active ? 'Deactivate Admin' : 'Activate Admin'}
                          >
                            <Power className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(adm)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete Admin"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Create Admin + Branch & Office Timings Modal */}
        {createOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
            <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5 text-blue-600" />
                  <h2 className="text-lg font-bold text-slate-900">Create Branch Admin & Configuration</h2>
                </div>
                <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <form onSubmit={handleCreateAdmin} className="space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Admin Name *</label>
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="Rahul Sharma"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="create-admin-email" className="mb-1 block text-xs font-semibold text-slate-700">Company Email *</label>
                    <input
                      id="create-admin-email"
                      inputMode="email" autoComplete="email" aria-required="true"
                      value={form.email}
                      onChange={(e) => {
                        setForm({ ...form, email: e.target.value });
                        touchCredential('email');
                      }}
                      onBlur={() => touchCredential('email')}
                      placeholder="rahul@godavariwaves.com"
                      aria-invalid={Boolean(emailError)}
                      aria-describedby={emailError ? 'create-admin-email-error' : undefined}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm aria-invalid:border-rose-500"
                    />
                    {emailError && (
                      <p id="create-admin-email-error" className="mt-1 text-xs text-rose-600" role="alert">{emailError}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="create-admin-phone" className="mb-1 block text-xs font-semibold text-slate-700">Phone Number *</label>
                    <input
                      id="create-admin-phone"
                      type="tel" inputMode="numeric" autoComplete="tel-national" aria-required="true"
                      value={form.phone}
                      onChange={(e) => {
                        setForm({ ...form, phone: e.target.value });
                        touchCredential('phone');
                      }}
                      onBlur={() => touchCredential('phone')}
                      placeholder="9876543210"
                      aria-invalid={Boolean(phoneError)}
                      aria-describedby={phoneError ? 'create-admin-phone-error' : undefined}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm aria-invalid:border-rose-500"
                    />
                    {phoneError && (
                      <p id="create-admin-phone-error" className="mt-1 text-xs text-rose-600" role="alert">{phoneError}</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="create-admin-password" className="mb-1 block text-xs font-semibold text-slate-700">Initial Password</label>
                    <input
                      id="create-admin-password"
                      type="password" autoComplete="new-password"
                      value={form.password}
                      onChange={(e) => {
                        setForm({ ...form, password: e.target.value });
                        touchCredential('password');
                      }}
                      onBlur={() => touchCredential('password')}
                      placeholder="Leave blank to generate securely"
                      aria-invalid={Boolean(passwordError)}
                      aria-describedby={passwordError ? 'create-admin-password-error' : undefined}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm aria-invalid:border-rose-500"
                    />
                    {passwordError && (
                      <p id="create-admin-password-error" className="mt-1 text-xs text-rose-600" role="alert">{passwordError}</p>
                    )}
                    <p className="mt-1 text-[11px] text-slate-500">Use at least 6 characters with uppercase, lowercase, a number, and a special character. Leave blank to generate one. The Admin must change it at first login.</p>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Department</label>
                    <input readOnly value="Administration" className="w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-sm text-slate-600" />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                      <Building2 className="h-4 w-4 text-blue-600" /> Branch & Inherited Timing Setup
                    </span>
                    <div className="flex rounded-lg bg-slate-200/80 p-0.5 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setBranchMode('new')}
                        className={`rounded-md px-3 py-1 ${branchMode === 'new' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
                      >
                        Create New Branch
                      </button>
                      <button
                        type="button"
                        onClick={() => setBranchMode('existing')}
                        className={`rounded-md px-3 py-1 ${branchMode === 'existing' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
                      >
                        Assign Existing Branch
                      </button>
                    </div>
                  </div>

                  {branchMode === 'existing' ? (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Select Branch *</label>
                      <select
                        required
                        value={form.branch_id}
                        onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Choose Branch...</option>
                        {branches.map((b) => (
                          <option key={b.id} value={String(b.id)}>
                            {b.name} ({b.branch_code}) — {b.office_location}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Branch Name *</label>
                          <input
                            required
                            value={form.branch_name}
                            onChange={(e) => setForm({ ...form, branch_name: e.target.value })}
                            placeholder="Bangalore Branch"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Office Location *</label>
                          <input
                            required
                            value={form.office_location}
                            onChange={(e) => setForm({ ...form, office_location: e.target.value })}
                            placeholder="Tech Park, Whitefield"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">City *</label>
                          <input
                            required
                            value={form.city}
                            onChange={(e) => setForm({ ...form, city: e.target.value })}
                            placeholder="Bangalore"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">State *</label>
                          <input
                            required
                            value={form.state}
                            onChange={(e) => setForm({ ...form, state: e.target.value })}
                            placeholder="Karnataka"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Country *</label>
                          <input
                            required
                            value={form.country}
                            onChange={(e) => setForm({ ...form, country: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Time Zone</label>
                          <input
                            value={form.timezone}
                            onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        {[
                          ['Office Start', 'office_start_time'],
                          ['Office End', 'office_end_time'],
                          ['Morning Clock-In Start', 'morning_clock_in_start'],
                          ['Morning Clock-In End', 'morning_clock_in_end'],
                          ['Afternoon Clock-In Start', 'morning_clock_out_start'],
                          ['Afternoon Clock-In End', 'morning_clock_out_end'],
                          ['Afternoon Clock-Out Start', 'afternoon_clock_in_start'],
                          ['Afternoon Clock-Out End', 'afternoon_clock_in_end'],
                          ['Evening Clock-Out Start', 'afternoon_clock_out_start'],
                          ['Evening Clock-Out End', 'afternoon_clock_out_end'],
                        ].map(([label, key]) => (
                          <div key={key}>
                            <label className="mb-1 block text-xs font-semibold text-slate-700">{label}</label>
                            <input
                              type="time"
                              required
                              value={String((form as any)[key])}
                              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        ))}
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700">Grace (mins)</label>
                          <input
                            type="number"
                            value={form.grace_period_minutes}
                            onChange={(e) => setForm({ ...form, grace_period_minutes: Number(e.target.value) })}
                            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                    {saving ? 'Creating...' : 'Create Branch Admin'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Admin Modal */}
        {editingAdmin && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-slate-900">Edit Admin</h2>
                <button type="button" onClick={() => setEditingAdmin(null)}><X className="h-5 w-5 text-slate-400" /></button>
              </div>
              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Name</label>
                  <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Company Email</label>
                  <input required type="email" pattern="[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.com" title="Enter a valid company email ending in .com." aria-invalid={Boolean(editForm.email && getAdminEmailError(editForm.email))} value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  {editForm.email && getAdminEmailError(editForm.email) && <p className="mt-1 text-xs text-rose-600" role="alert">{getAdminEmailError(editForm.email)}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
                  <input required type="tel" inputMode="numeric" maxLength={10} pattern="[0-9]{10}" title="Enter exactly 10 digits." aria-invalid={Boolean(editForm.phone && !/^\d{10}$/.test(editForm.phone))} value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  {editForm.phone && !/^\d{10}$/.test(editForm.phone) && <p className="mt-1 text-xs text-rose-600" role="alert">Phone number must contain exactly 10 digits.</p>}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Assigned Branch</label>
                  <select required value={editForm.branch_id} onChange={(e) => setEditForm({ ...editForm, branch_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    {branches.map((b) => (
                      <option key={b.id} value={String(b.id)}>{b.name} ({b.branch_code})</option>
                    ))}
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-3">
                  <button type="button" onClick={() => setEditingAdmin(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button>
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Save</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Reset Password Modal */}
        {resetAdmin && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-slate-900">Reset Admin Password</h2>
                <button type="button" onClick={() => setResetAdmin(null)}><X className="h-5 w-5 text-slate-400" /></button>
              </div>
              <form onSubmit={handleResetPassword} className="space-y-4">
                <p className="text-xs text-slate-500">Resetting password for <strong>{resetAdmin.employee?.full_name || resetAdmin.email}</strong>.</p>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Leave blank to generate a temporary password"
                  minLength={6}
                  autoComplete="new-password"
                  aria-invalid={Boolean(newPassword && getAdminPasswordError(newPassword))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
                {newPassword && getAdminPasswordError(newPassword) && <p className="text-xs text-rose-600" role="alert">{getAdminPasswordError(newPassword)}</p>}
                <p className="text-[11px] text-slate-500">Use at least 6 characters with uppercase, lowercase, a number, and a special character. The Admin must change it at next login.</p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setResetAdmin(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600">Cancel</button>
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Reset Password</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {credentialReveal && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Admin Credentials</h2>
                  <p className="mt-1 text-xs text-amber-700">Copy and share securely. This password is shown only once.</p>
                  <p className="mt-1 text-sm text-slate-600">
                    Sign in at <a className="text-blue-700 underline" href="/admin/login" target="_blank" rel="noopener noreferrer">Admin Login</a>.
                    Change the temporary password on first sign-in to open the Admin Dashboard.
                  </p>
                </div>
                <button type="button" onClick={() => setCredentialReveal(null)} aria-label="Close credentials">
                  <X className="h-5 w-5 text-slate-400" />
                </button>
              </div>
              <dl className="space-y-3 rounded-xl bg-slate-50 p-4 text-sm">
                <div><dt className="text-xs font-medium text-slate-500">Username</dt><dd className="font-semibold text-slate-900">{credentialReveal.email}</dd></div>
                <div><dt className="text-xs font-medium text-slate-500">Temporary password</dt><dd className="break-all font-mono font-semibold text-slate-900">{credentialReveal.password}</dd></div>
                <div><dt className="text-xs font-medium text-slate-500">Admin ID</dt><dd className="font-semibold text-slate-900">{credentialReveal.adminId}</dd></div>
                {credentialReveal.employeeId && <div><dt className="text-xs font-medium text-slate-500">Employee ID</dt><dd className="font-semibold text-slate-900">{credentialReveal.employeeId}</dd></div>}
              </dl>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => void copyCredentials()} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                  <Copy className="h-4 w-4" /> Copy Credentials
                </button>
                <button type="button" onClick={() => setCredentialReveal(null)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700">
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminAdminsPage;
