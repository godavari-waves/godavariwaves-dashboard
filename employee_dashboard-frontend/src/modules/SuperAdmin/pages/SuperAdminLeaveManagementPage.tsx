import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CalendarDays, Search, Users, X } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { BranchItem } from '../../../services/superAdminApi.service';

type LeaveRow = {
  id: number; employeeInternalId?: number; employeeId: string; employeeName: string; branch: string; department: string;
  leaveType: string; fromDate: string; toDate: string; totalDays: number; status: string;
  classification: string | null; clDays: number; lopDays: number; reason?: string;
};

export default function SuperAdminLeaveManagementPage() {
  const { showToast } = useToast();
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [rows, setRows] = useState<LeaveRow[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const [summary, setSummary] = useState({ totalEmployeesOnLeave: 0, pendingRequests: 0, totalCLDays: 0, totalLOPDays: 0 });
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [status, setStatus] = useState('All');
  const [search, setSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await superAdminApi.getLeaveManagement({
        branchId: branchId ? Number(branchId) : undefined,
        departmentId: departmentId ? Number(departmentId) : undefined,
        status: status === 'All' ? undefined : status,
        search: search || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setRows(data?.rows || []);
      setSummary(data?.summary || {});
      setDepartments(data?.departments || []);
    } catch (error) {
      showToast(extractApiError(error, 'Unable to load leave management.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchId, departmentId, endDate, search, startDate, status, showToast]);

  useEffect(() => { void superAdminApi.listBranches().then(setBranches).catch(() => undefined); }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);

  const openDetails = async (employeeId: string) => {
    const source = rows.find((row) => row.employeeId === employeeId);
    if (!source) return;
    try {
      setSelected(await superAdminApi.getEmployeeLeaveSummary(Number(source.employeeInternalId)));
      return;
    } catch { /* The table remains usable if a legacy record has no internal id. */ }
    // The report is intentionally usable even when the employee code is not numeric.
    const matching = rows.filter((row) => row.employeeId === employeeId);
    setSelected({ employee: { employeeId, name: source.employeeName, branch: source.branch, department: source.department }, history: matching, summary: {
      totalRequests: matching.length,
      approvedDays: matching.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.totalDays, 0),
      pendingDays: matching.filter((row) => row.status === 'Pending').reduce((sum, row) => sum + row.totalDays, 0),
      rejectedDays: matching.filter((row) => row.status === 'Rejected').reduce((sum, row) => sum + row.totalDays, 0),
      totalCLEntitlement: 1, clConsumed: matching.reduce((sum, row) => sum + row.clDays, 0),
      remainingCL: Math.max(0, 1 - matching.reduce((sum, row) => sum + row.clDays, 0)),
      totalLOPDays: matching.reduce((sum, row) => sum + row.lopDays, 0),
    }});
  };

  return <SuperAdminLayout>
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div><h1 className="text-xl font-bold text-slate-900">Leave Management</h1><p className="mt-1 text-sm text-slate-500">All employee leave requests across branches. CL entitlement follows the configured monthly policy.</p></div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold"><span className="rounded-lg bg-blue-50 px-3 py-2 text-blue-700">CL: 1 day / month</span><span className="rounded-lg bg-rose-50 px-3 py-2 text-rose-700">Excess approved leave: LOP</span></div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[["Employees on Leave", summary.totalEmployeesOnLeave, 'text-emerald-700'], ['Pending Requests', summary.pendingRequests, 'text-orange-600'], ['Total CL Days', summary.totalCLDays, 'text-blue-700'], ['Total LOP Days', summary.totalLOPDays, 'text-rose-700']].map(([label, value, color]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"><p className="text-xs font-medium text-slate-500">{label}</p><p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p></div>)}
      </div>
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-3 lg:grid-cols-6">
        <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"><option value="">All branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
        <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"><option>All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select>
        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm md:col-span-2"><Search className="h-4 w-4 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employee name or ID" className="min-w-0 flex-1 bg-transparent outline-none" /></label>
        <div className="flex gap-2"><input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="min-w-0 w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs" /><input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="min-w-0 w-1/2 rounded-xl border border-slate-200 bg-slate-50 px-2 py-2 text-xs" /></div>
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><h2 className="flex items-center gap-2 text-base font-semibold"><CalendarDays className="h-4 w-4 text-blue-600" />Employee Leave Records</h2><span className="text-xs text-slate-500">{rows.length} request(s)</span></div>{loading ? <div className="p-8"><LoadingSpinner label="Loading leave records..." /></div> : rows.length === 0 ? <div className="p-10 text-center text-sm text-slate-400">No leave requests match the selected filters.</div> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500"><tr>{['Employee', 'Branch', 'Department', 'Leave Type', 'From', 'To', 'Days', 'Status', 'Classification', 'Action'].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.id} className="hover:bg-slate-50/60"><td className="px-4 py-3"><button onClick={() => void openDetails(row.employeeId)} className="text-left"><p className="font-semibold text-slate-900">{row.employeeName}</p><p className="font-mono text-xs text-slate-500">{row.employeeId}</p></button></td><td className="px-4 py-3 text-xs">{row.branch}</td><td className="px-4 py-3 text-xs">{row.department}</td><td className="px-4 py-3"><span className="rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700">{row.leaveType}</span></td><td className="px-4 py-3 text-xs">{row.fromDate}</td><td className="px-4 py-3 text-xs">{row.toDate}</td><td className="px-4 py-3 text-xs font-semibold">{row.totalDays}</td><td className="px-4 py-3"><StatusBadge status={row.status} /></td><td className="px-4 py-3 text-xs">{row.status === 'Approved' ? <span className={row.lopDays > 0 ? 'font-semibold text-rose-700' : 'font-semibold text-blue-700'}>{row.classification} <span className="font-normal text-slate-500">({row.clDays} CL / {row.lopDays} LOP)</span></span> : <span className="text-slate-400">—</span>}</td><td className="px-4 py-3"><button onClick={() => void openDetails(row.employeeId)} className="text-xs font-semibold text-blue-700 hover:underline">View details</button></td></tr>)}</tbody></table></div>}</section>
      {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onClick={() => setSelected(null)}><div className="max-h-[90vh] w-full max-w-4xl overflow-auto rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}><div className="flex items-start justify-between border-b border-slate-100 p-5"><div><h2 className="text-lg font-bold">{selected.employee.name}</h2><p className="text-xs text-slate-500">{selected.employee.employeeId} · {selected.employee.branch} · {selected.employee.department}</p></div><button onClick={() => setSelected(null)}><X className="h-5 w-5 text-slate-400" /></button></div><div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-4">{[['Requests', selected.summary.totalRequests], ['Approved days', selected.summary.approvedDays], ['CL consumed', selected.summary.clConsumed], ['LOP days', selected.summary.totalLOPDays]].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-slate-50 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 font-bold">{value}</p></div>)}</div><div className="px-5 pb-5"><div className="mb-3 flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4 text-blue-600" />Complete leave history</div><div className="divide-y divide-slate-100 rounded-xl border border-slate-200">{selected.history.map((item: any) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"><span>{item.fromDate || item.start_date} → {item.toDate || item.end_date}</span><span>{item.totalDays} day(s)</span><StatusBadge status={item.status} /><span className="font-semibold text-blue-700">{item.classification || '—'}</span></div>)}</div></div></div></div>}
    </div>
  </SuperAdminLayout>;
}
