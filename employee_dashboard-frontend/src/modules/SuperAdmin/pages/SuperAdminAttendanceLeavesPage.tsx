import { useCallback, useState } from 'react';
import { CalendarCheck2, Check, ClipboardList, Download, X } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { formatLateDuration, formatReportWorkingHours } from '../../../helpers/attendance.helper';
import { useWorkingHoursClock } from '../../Attendance/hooks/useWorkingHoursClock';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { BranchItem } from '../../../services/superAdminApi.service';

export function SuperAdminAttendanceLeavesPage() {
  const { showToast } = useToast();
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [branchId, setBranchId] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exportMonth, setExportMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [onlyAdminLeaves, setOnlyAdminLeaves] = useState(true);
  const [attendanceRows, setAttendanceRows] = useState<any[]>([]);
  const now = useWorkingHoursClock(attendanceRows.some((row) => row.workingTimerStartedAt));
  const [summary, setSummary] = useState<any>({});
  const [leaves, setLeaves] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const bId = branchId ? Number(branchId) : undefined;
      const [brList, attReport, leaveList] = await Promise.all([
        superAdminApi.listBranches(),
        superAdminApi.getAttendanceReport({ branchId: bId, startDate: date, endDate: date }),
        superAdminApi.listLeaves({ branchId: bId, status: 'Pending', onlyAdminLeaves }),
      ]);
      setBranches(brList);
      setAttendanceRows(attReport?.rows || []);
      setSummary(attReport?.filteredSummary || {});
      setLeaves(leaveList);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchId, date, onlyAdminLeaves, showToast]);

  useLiveSync(loadData);

  const handleReviewLeave = async (id: number, action: 'Approved' | 'Rejected') => {
    let reason: string | undefined;
    if (action === 'Rejected') {
      reason = window.prompt('Enter rejection reason:') || undefined;
      if (!reason) return;
    }
    try {
      await superAdminApi.reviewLeave(id, action, reason);
      showToast(`Leave request ${action.toLowerCase()}.`, 'success');
      await loadData();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleExportPdf = async () => {
    const [year, month] = exportMonth.split('-').map(Number);
    if (!year || !month) return;
    setExporting(true);
    try {
      await superAdminApi.exportAttendancePdf({
        branchId: branchId ? Number(branchId) : undefined,
        month,
        year,
      });
      showToast('Monthly attendance PDF exported successfully.', 'success');
    } catch (err) {
      showToast(extractApiError(err, 'Unable to export attendance PDF.'), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <SuperAdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Branch Attendance & Pending Leaves</h1>
            <p className="mt-1 text-sm text-slate-500">
              Monitor daily attendance across branches and review pending Admin or branch leave requests.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={String(b.id)}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              Report Month
              <input
                type="month"
                value={exportMonth}
                onChange={(e) => setExportMonth(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal"
              />
            </label>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            ['Total Employees', summary.totalEmployees ?? 0, 'text-slate-900'],
            ['Present', summary.present ?? 0, 'text-emerald-700'],
            ['Absent', summary.absent ?? 0, 'text-rose-600'],
            ['Late', summary.late ?? 0, 'text-amber-600'],
            ['On Leave', summary.leave ?? 0, 'text-violet-700'],
          ].map(([label, val, color]) => (
            <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">{label}</p>
              <p className={`mt-1 text-2xl font-bold ${color}`}>{val}</p>
            </div>
          ))}
        </div>

        {/* Pending Leaves (Admin vs All Branch Toggle) */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">Pending Leave Requests</h2>
            </div>
            <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setOnlyAdminLeaves(true)}
                className={`rounded-md px-3 py-1 ${onlyAdminLeaves ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
              >
                Admin Leaves Only
              </button>
              <button
                type="button"
                onClick={() => setOnlyAdminLeaves(false)}
                className={`rounded-md px-3 py-1 ${!onlyAdminLeaves ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'}`}
              >
                All Branch Leaves
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {leaves.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-400">
                No pending {onlyAdminLeaves ? 'Admin ' : ''}leave requests in selected scope.
              </p>
            ) : (
              leaves.map((lv) => (
                <div key={lv.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{lv.employee?.full_name}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {lv.employee?.branch?.name || 'Head Office'}
                      </span>
                      <StatusBadge status={lv.status} />
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {lv.leaveType?.name} • {lv.start_date} to {lv.end_date} ({lv.total_days} day(s)) — {lv.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleReviewLeave(lv.id, 'Approved')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewLeave(lv.id, 'Rejected')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Attendance Table */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-semibold text-slate-900">Branch Daily Attendance ({date})</h2>
            </div>
            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={exporting}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Exporting…' : 'Export PDF'}
            </button>
          </div>
          {loading ? (
            <div className="p-8"><LoadingSpinner label="Loading attendance..." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Employee</th>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Morning In</th>
                    <th className="px-4 py-3">Afternoon In</th>
                    <th className="px-4 py-3">Afternoon Out</th>
                    <th className="px-4 py-3">Evening Out</th>
                    <th className="px-4 py-3">Hours</th>
                    <th className="px-4 py-3">Late Duration</th>
                    <th className="px-4 py-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendanceRows.map((row, idx) => (
                    <tr key={`${row.employee?.id}-${idx}`} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-slate-900">{row.employee?.fullName}</p>
                        <p className="text-xs text-slate-500 font-mono">{row.employee?.employeeId}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{row.employee?.branchName || 'Head Office'}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{row.employee?.department}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.loginTime || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.afternoonClockIn || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.afternoonClockOut || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{row.logoutTime || '-'}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{formatReportWorkingHours(row, now)}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">{formatLateDuration(row.lateMinutes ?? 0)}</td>
                      <td className="px-4 py-3 text-center"><StatusBadge status={row.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminAttendanceLeavesPage;
