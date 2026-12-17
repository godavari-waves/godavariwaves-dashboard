import { FormEvent, useCallback, useState } from 'react';
import { Building2, Clock3, Edit3, Globe2, MapPin, Plus, Trash2, X } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { BranchItem } from '../../../services/superAdminApi.service';

const defaultTimingForm = {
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
  full_day_hours: 9.0,
  half_day_time: '',
  absent_time: '',
  weekend_days: '[0,6]',
  holiday_rules: 'Company and branch holidays excluded from absent and leave deductions',
};

const parseWeekendDays = (value: string): number[] => {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6) : [];
  } catch {
    return [0, 6];
  }
};

export function SuperAdminBranchesPage() {
  const { showToast } = useToast();
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [branchForm, setBranchForm] = useState({
    name: '',
    branch_code: '',
    office_location: '',
    city: '',
    state: '',
    country: 'India',
    timezone: 'Asia/Kolkata',
    status: 'Active',
    ...defaultTimingForm,
  });

  const [timingModalBranch, setTimingModalBranch] = useState<BranchItem | null>(null);
  const [timingForm, setTimingForm] = useState(defaultTimingForm);
  const [saving, setSaving] = useState(false);

  const loadBranches = useCallback(async () => {
    try {
      const list = await superAdminApi.listBranches();
      setBranches(list);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useLiveSync(loadBranches);

  const openCreateBranch = () => {
    setEditingBranch(null);
    setBranchForm({
      name: '',
      branch_code: '',
      office_location: '',
      city: '',
      state: '',
      country: 'India',
      timezone: 'Asia/Kolkata',
      status: 'Active',
      ...defaultTimingForm,
    });
    setBranchModalOpen(true);
  };

  const openEditBranch = (b: BranchItem) => {
    setEditingBranch(b);
    setBranchForm({
      name: b.name,
      branch_code: b.branch_code,
      office_location: b.office_location,
      city: b.city,
      state: b.state,
      country: b.country,
      timezone: b.timezone,
      status: b.status,
      ...(b.timings
        ? {
            office_start_time: b.timings.office_start_time,
            office_end_time: b.timings.office_end_time,
            morning_clock_in_start: b.timings.morning_clock_in_start,
            morning_clock_in_end: b.timings.morning_clock_in_end,
            morning_clock_out_start: b.timings.morning_clock_out_start,
            morning_clock_out_end: b.timings.morning_clock_out_end,
            afternoon_clock_in_start: b.timings.afternoon_clock_in_start,
            afternoon_clock_in_end: b.timings.afternoon_clock_in_end,
            afternoon_clock_out_start: b.timings.afternoon_clock_out_start,
            afternoon_clock_out_end: b.timings.afternoon_clock_out_end,
            grace_period_minutes: b.timings.grace_period_minutes,
            late_mark_time: b.timings.late_mark_time,
            half_day_hours: Number(b.timings.half_day_hours),
            full_day_hours: Number(b.timings.full_day_hours),
            half_day_time: b.timings.half_day_time,
            absent_time: b.timings.absent_time,
            weekend_days: b.timings.weekend_days || '[0,6]',
            holiday_rules: b.timings.holiday_rules || '',
          }
        : defaultTimingForm),
    });
    setBranchModalOpen(true);
  };

  const openTimingsModal = (b: BranchItem) => {
    setTimingModalBranch(b);
    setTimingForm(
      b.timings
        ? {
            office_start_time: b.timings.office_start_time,
            office_end_time: b.timings.office_end_time,
            morning_clock_in_start: b.timings.morning_clock_in_start,
            morning_clock_in_end: b.timings.morning_clock_in_end,
            morning_clock_out_start: b.timings.morning_clock_out_start,
            morning_clock_out_end: b.timings.morning_clock_out_end,
            afternoon_clock_in_start: b.timings.afternoon_clock_in_start,
            afternoon_clock_in_end: b.timings.afternoon_clock_in_end,
            afternoon_clock_out_start: b.timings.afternoon_clock_out_start,
            afternoon_clock_out_end: b.timings.afternoon_clock_out_end,
            grace_period_minutes: b.timings.grace_period_minutes,
            late_mark_time: b.timings.late_mark_time,
            half_day_hours: Number(b.timings.half_day_hours),
            full_day_hours: Number(b.timings.full_day_hours),
            half_day_time: b.timings.half_day_time,
            absent_time: b.timings.absent_time,
            weekend_days: b.timings.weekend_days || '[0,6]',
            holiday_rules: b.timings.holiday_rules || '',
          }
        : defaultTimingForm
    );
  };

  const handleSaveBranch = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingBranch) {
        await superAdminApi.updateBranch(editingBranch.id, branchForm);
        showToast('Branch details updated.', 'success');
      } else {
        await superAdminApi.createBranch(branchForm);
        showToast('New company branch and office timings created.', 'success');
      }
      setBranchModalOpen(false);
      await loadBranches();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTimings = async (e: FormEvent) => {
    e.preventDefault();
    if (!timingModalBranch) return;
    setSaving(true);
    try {
      await superAdminApi.updateBranchTimings(timingModalBranch.id, timingForm);
      showToast(`Office timings updated for ${timingModalBranch.name}. Applied to branch employees.`, 'success');
      setTimingModalBranch(null);
      await loadBranches();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBranch = async (b: BranchItem) => {
    if (!window.confirm(`Permanently delete branch "${b.name}"?`)) return;
    try {
      await superAdminApi.deleteBranch(b.id);
      showToast('Branch deleted permanently.', 'success');
      await loadBranches();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Branches & Office Timing Rules</h1>
            <p className="mt-1 text-sm text-slate-500">
              Configure branch locations, time zones, and shift attendance policies (only Super Admin can edit timings).
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateBranch}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add Company Branch
          </button>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading branches..." />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {branches.map((b) => (
              <div key={b.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">{b.name}</h3>
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                          {b.branch_code}
                        </span>
                        <StatusBadge status={b.status} />
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                        <MapPin className="h-3.5 w-3.5" />
                        {b.office_location} — {b.city}, {b.state}, {b.country}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                        <Globe2 className="h-3.5 w-3.5" />
                        Time Zone: {b.timezone} • {b.admins?.length || 0} Admin(s) • {b.totalEmployees || 0} Employee(s)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditBranch(b)}
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                      title="Edit Branch Details"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    {!b.is_default && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteBranch(b)}
                        className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                        title="Delete Branch"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-100 bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-slate-400">Office Hours</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.office_start_time || 'Timing unavailable'} – {b.timings?.office_end_time || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Morning Clock-In</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.morning_clock_in_start || 'Timing unavailable'} – {b.timings?.morning_clock_in_end || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Afternoon Clock-In</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.morning_clock_out_start || 'Timing unavailable'} – {b.timings?.morning_clock_out_end || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Afternoon Clock-Out</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.afternoon_clock_in_start || 'Timing unavailable'} – {b.timings?.afternoon_clock_in_end || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Evening Clock-Out</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.afternoon_clock_out_start || 'Timing unavailable'} – {b.timings?.afternoon_clock_out_end || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Grace / Late Mark</span>
                    <p className="font-semibold text-slate-800">
                      {b.timings?.grace_period_minutes ?? 'Timing unavailable'} mins ({b.timings?.late_mark_time || 'Calculated from office start'})
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Half-Day Rule</span>
                    <p className="font-semibold text-slate-800">
                      &lt; {b.timings?.half_day_hours ?? 'Timing unavailable'} hrs / {b.timings?.half_day_time || 'Timing unavailable'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Absent Cutoff</span>
                    <p className="font-semibold text-slate-800">{b.timings?.absent_time || 'Timing unavailable'}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-500">
                    Admins: {b.admins?.map((a) => a.employee?.full_name || a.email).join(', ') || 'None assigned'}
                  </span>
                  <button
                    type="button"
                    onClick={() => openTimingsModal(b)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    <Clock3 className="h-3.5 w-3.5" />
                    Configure Office Timings
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Branch Details Modal */}
        {branchModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
            <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-slate-900">
                  {editingBranch ? `Edit Branch — ${editingBranch.name}` : 'Create New Company Branch'}
                </h2>
                <button type="button" onClick={() => setBranchModalOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveBranch} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Branch Name *</label>
                    <input
                      required
                      value={branchForm.name}
                      onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                      placeholder="Bangalore Branch"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Branch Code</label>
                    <input
                      value={branchForm.branch_code}
                      onChange={(e) => setBranchForm({ ...branchForm, branch_code: e.target.value })}
                      placeholder="BLR-01 (Auto if empty)"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Office Location *</label>
                    <input
                      required
                      value={branchForm.office_location}
                      onChange={(e) => setBranchForm({ ...branchForm, office_location: e.target.value })}
                      placeholder="Tech Park Tower B, Outer Ring Road"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">City *</label>
                    <input
                      required
                      value={branchForm.city}
                      onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                      placeholder="Bangalore"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">State *</label>
                    <input
                      required
                      value={branchForm.state}
                      onChange={(e) => setBranchForm({ ...branchForm, state: e.target.value })}
                      placeholder="Karnataka"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Country</label>
                    <input
                      value={branchForm.country}
                      onChange={(e) => setBranchForm({ ...branchForm, country: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Time Zone</label>
                    <input
                      value={branchForm.timezone}
                      onChange={(e) => setBranchForm({ ...branchForm, timezone: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setBranchModalOpen(false)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                    {saving ? 'Saving...' : editingBranch ? 'Save Branch' : 'Create Branch'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Branch Office Timings Modal (Super Admin Exclusive) */}
        {timingModalBranch && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
            <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Configure Office Timings — {timingModalBranch.name}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Updates apply immediately to the Branch Admin and all Employees in this branch.
                  </p>
                </div>
                <button type="button" onClick={() => setTimingModalBranch(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <form onSubmit={handleSaveTimings} className="space-y-4">
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
                  {[
                    ['Office Start', 'office_start_time'],
                    ['Office End', 'office_end_time'],
                    ['Absent Time', 'absent_time'],
                    ['Morning In Start', 'morning_clock_in_start'],
                    ['Morning In End', 'morning_clock_in_end'],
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
                        value={String((timingForm as any)[key] || '')}
                        onChange={(e) => setTimingForm({ ...timingForm, [key]: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  ))}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Grace Period (mins)</label>
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={timingForm.grace_period_minutes}
                      onChange={(e) => setTimingForm({ ...timingForm, grace_period_minutes: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Half-Day Hours</label>
                    <input
                      type="number"
                      step="0.5"
                      min={1}
                      max={8}
                      value={timingForm.half_day_hours}
                      onChange={(e) => setTimingForm({ ...timingForm, half_day_hours: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Full-Day Hours</label>
                    <input
                      type="number"
                      step="0.5"
                      min={4}
                      max={16}
                      value={timingForm.full_day_hours}
                      onChange={(e) => setTimingForm({ ...timingForm, full_day_hours: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Half-Day Cutoff</label>
                    <input
                      type="time"
                      value={timingForm.half_day_time}
                      onChange={(e) => setTimingForm({ ...timingForm, half_day_time: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <fieldset>
                    <legend className="mb-2 text-xs font-semibold text-slate-700">Weekend Rules</legend>
                    <div className="flex flex-wrap gap-3">
                      {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, dayIndex) => {
                        const selected = parseWeekendDays(timingForm.weekend_days);
                        return (
                          <label key={day} className="flex items-center gap-1.5 text-xs text-slate-600">
                            <input
                              checked={selected.includes(dayIndex)}
                              onChange={(event) => {
                                const nextDays = event.target.checked
                                  ? [...selected, dayIndex]
                                  : selected.filter((item) => item !== dayIndex);
                                setTimingForm({ ...timingForm, weekend_days: JSON.stringify(nextDays.sort()) });
                              }}
                              type="checkbox"
                            />
                            {day}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Holiday & Attendance Rules Summary</label>
                  <textarea
                    rows={2}
                    value={timingForm.holiday_rules}
                    onChange={(e) => setTimingForm({ ...timingForm, holiday_rules: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setTimingModalBranch(null)} className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                    {saving ? 'Applying...' : 'Save & Apply to Branch'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminBranchesPage;
