import { useCallback, useState } from 'react';
import { CalendarCheck2, Download } from 'lucide-react';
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
  const [attendanceRows, setAttendanceRows] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const now = useWorkingHoursClock(attendanceRows.some((row) => row.workingTimerStartedAt));

  const loadData = useCallback(async () => {
    try {
      const bId = branchId ? Number(branchId) : undefined;
      const [brList, attReport] = await Promise.all([
        superAdminApi.listBranches(),
        superAdminApi.getAttendanceReport({ branchId: bId, startDate: date, endDate: date }),
      ]);
      setBranches(brList);
      setAttendanceRows(attReport?.rows || []);
      setSummary(attReport?.filteredSummary || {});
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchId, date, showToast]);

  useLiveSync(loadData);

  const handleExportPdf = async () => {
    const [year, month] = exportMonth.split('-').map(Number);
    if (!year || !month) return;
    setExporting(true);
    try {
      await superAdminApi.exportAttendancePdf({ branchId: branchId ? Number(branchId) : undefined, month, year });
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
          <div><h1 className="text-xl font-bold text-slate-900">Branch Attendance &amp; Pending Leaves</h1><p className="mt-1 text-sm text-slate-500">Monitor daily attendance across branches.</p></div>
          <div className="flex flex-wrap items-center gap-3">
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium"><option value="">All Branches</option>{branches.map((branch) => <option key={branch.id} value={String(branch.id)}>{branch.name}</option>)}</select>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" />
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">Report Month<input type="month" value={exportMonth} onChange={(e) => setExportMonth(e.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-normal" /></label>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[['Total Employees', summary.totalEmployees ?? 0, 'text-slate-900'], ['Present', summary.present ?? 0, 'text-emerald-700'], ['Absent', summary.absent ?? 0, 'text-rose-600'], ['Late', summary.late ?? 0, 'text-amber-600'], ['On Leave', summary.leave ?? 0, 'text-violet-700']].map(([label, value, color]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"><p className="text-xs font-medium text-slate-500">{label}</p><p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p></div>)}
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4"><div className="flex items-center gap-2"><CalendarCheck2 className="h-4 w-4 text-blue-600" /><h2 className="text-base font-semibold text-slate-900">Branch Daily Attendance ({date})</h2></div><button type="button" onClick={() => void handleExportPdf()} disabled={exporting} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"><Download className="h-3.5 w-3.5" />{exporting ? 'Exporting...' : 'Export PDF'}</button></div>
          {loading ? <div className="p-8"><LoadingSpinner label="Loading attendance..." /></div> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500"><tr><th className="px-5 py-3">Employee</th><th className="px-4 py-3">Branch</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Morning In</th><th className="px-4 py-3">Afternoon In</th><th className="px-4 py-3">Afternoon Out</th><th className="px-4 py-3">Evening Out</th><th className="px-4 py-3">Hours</th><th className="px-4 py-3">Late Duration</th><th className="px-4 py-3 text-center">Status</th></tr></thead><tbody className="divide-y divide-slate-100">{attendanceRows.map((row, index) => <tr key={`${row.employee?.id}-${index}`} className="hover:bg-slate-50/60"><td className="px-5 py-3"><p className="font-semibold text-slate-900">{row.employee?.fullName}</p><p className="font-mono text-xs text-slate-500">{row.employee?.employeeId}</p></td><td className="px-4 py-3 text-xs text-slate-600">{row.employee?.branchName || 'Head Office'}</td><td className="px-4 py-3 text-xs text-slate-600">{row.employee?.department}</td><td className="px-4 py-3 text-xs text-slate-700">{row.loginTime || '-'}</td><td className="px-4 py-3 text-xs text-slate-700">{row.afternoonClockIn || '-'}</td><td className="px-4 py-3 text-xs text-slate-700">{row.afternoonClockOut || '-'}</td><td className="px-4 py-3 text-xs text-slate-700">{row.logoutTime || '-'}</td><td className="px-4 py-3 text-xs text-slate-700">{formatReportWorkingHours(row, now)}</td><td className="px-4 py-3 text-xs text-slate-700">{formatLateDuration(row.lateMinutes ?? 0)}</td><td className="px-4 py-3 text-center"><StatusBadge status={row.status} /></td></tr>)}</tbody></table></div>}
        </section>
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminAttendanceLeavesPage;
