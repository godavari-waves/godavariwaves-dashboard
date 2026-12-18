import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Search, Users, UserRound, type LucideIcon } from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useToast } from '../../../providers/ToastProvider';
import { extractApiError } from '../../../api/apiClient';
import superAdminApi, { BranchItem } from '../../../services/superAdminApi.service';

type CurrentLeaveRow = {
  id: number; name: string; employeeId: string; role: 'Employee' | 'Admin'; branch: string; department: string;
  leaveType: string; fromDate: string; toDate: string; totalDays: number; daysCompleted: number; remainingDays: number; status: string;
};

export default function SuperAdminLeaveManagementPage() {
  const { showToast } = useToast();
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [rows, setRows] = useState<CurrentLeaveRow[]>([]);
  const [summary, setSummary] = useState({ employeesCurrentlyOnLeave: 0, adminsCurrentlyOnLeave: 0, totalPeopleCurrentlyOnLeave: 0 });
  const [branchId, setBranchId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await superAdminApi.getCurrentlyOnLeave({ branchId: branchId ? Number(branchId) : undefined, search: search || undefined });
      setRows(data?.rows || []);
      setSummary(data?.summary || {});
    } catch (error) {
      showToast(extractApiError(error, 'Unable to load currently active leaves.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [branchId, search, showToast]);

  useEffect(() => { void superAdminApi.listBranches().then(setBranches).catch((error) => showToast(extractApiError(error, 'Unable to load branches.'), 'error')); }, [showToast]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);

  const cards: Array<{ label: string; value: number; Icon: LucideIcon; color: string }> = [
    { label: 'Employees Currently On Leave', value: summary.employeesCurrentlyOnLeave, Icon: UserRound, color: 'text-blue-700' },
    { label: 'Admins Currently On Leave', value: summary.adminsCurrentlyOnLeave, Icon: Users, color: 'text-violet-700' },
    { label: 'Total People Currently On Leave', value: summary.totalPeopleCurrentlyOnLeave, Icon: CalendarDays, color: 'text-emerald-700' },
  ];

  return <SuperAdminLayout>
    <div className="space-y-6">
      <div><h1 className="text-xl font-bold text-slate-900">Currently On Leave</h1><p className="mt-1 text-sm text-slate-500">Employees and admins with approved leave active today.</p></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {cards.map(({ label, value, Icon, color }) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"><div className="flex items-center justify-between"><p className="text-xs font-medium text-slate-500">{label}</p><Icon className={`h-4 w-4 ${color}`} /></div><p className={`mt-1 text-2xl font-bold ${color}`}>{value}</p></div>)}
      </div>
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"><select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"><option value="">All Branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><label className="flex flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"><Search className="h-4 w-4 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employee or admin name / ID" className="min-w-0 flex-1 bg-transparent outline-none" /></label></div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><CalendarDays className="h-4 w-4 text-blue-600" />Currently On Leave</h2><span className="text-xs text-slate-500">{rows.length} currently active</span></div>{loading ? <div className="p-8"><LoadingSpinner label="Loading currently active leaves..." /></div> : rows.length === 0 ? <div className="p-10 text-center text-sm text-slate-400">No employees or admins are currently on leave.</div> : <div className="overflow-x-auto"><table className="w-full min-w-[1100px] text-left text-sm"><thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500"><tr>{['Employee/Admin Name', 'ID', 'Role', 'Branch', 'Department', 'Leave Type', 'From Date', 'To Date', 'Total Days', 'Days Completed', 'Remaining Days', 'Status'].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.id} className="hover:bg-slate-50/60"><td className="px-4 py-3 font-semibold text-slate-900">{row.name}</td><td className="px-4 py-3 font-mono text-xs text-slate-500">{row.employeeId}</td><td className="px-4 py-3"><span className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">{row.role}</span></td><td className="px-4 py-3 text-xs">{row.branch}</td><td className="px-4 py-3 text-xs">{row.department}</td><td className="px-4 py-3"><span className="rounded bg-blue-50 px-2 py-1 text-xs font-semibold text-blue-700">{row.leaveType}</span></td><td className="px-4 py-3 text-xs">{row.fromDate}</td><td className="px-4 py-3 text-xs">{row.toDate}</td><td className="px-4 py-3 text-xs font-semibold">{row.totalDays}</td><td className="px-4 py-3 text-xs">{row.daysCompleted}</td><td className="px-4 py-3 text-xs">{row.remainingDays}</td><td className="px-4 py-3"><StatusBadge status={row.status} /></td></tr>)}</tbody></table></div>}</section>
    </div>
  </SuperAdminLayout>;
}
