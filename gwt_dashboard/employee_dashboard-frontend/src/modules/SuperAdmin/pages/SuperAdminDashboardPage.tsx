import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Building2,
  ClipboardList,
  Clock3,
  MapPin,
  RefreshCw,
  UserCheck,
  UserCog,
  UsersRound,
  UserX,
} from 'lucide-react';
import SuperAdminLayout from '../layout/SuperAdminLayout';
import StatCard from '../../Dashboard/components/StatCard';
import { LoadingSpinner, StatusBadge } from '../../../components/common/UI';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { DailyAttendanceOverview } from '../../Attendance/components/DailyAttendanceOverview';
import superAdminApi, {
  AuditLogEntry,
  SuperAdminDashboardResponse,
} from '../../../services/superAdminApi.service';

export function SuperAdminDashboardPage() {
  const navigate = useNavigate();
  const [selectedBranchId, setSelectedBranchId] = useState<string>('all');
  const [leaveScope, setLeaveScope] = useState<'admin' | 'all'>('admin');
  const [data, setData] = useState<SuperAdminDashboardResponse | null>(null);
  const [liveActivities, setLiveActivities] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    try {
      const bId = selectedBranchId === 'all' ? undefined : Number(selectedBranchId);
      const res = await superAdminApi.getDashboard(bId);
      setData(res);
      setLiveActivities(res.recentActivities || []);
    } catch {
      // Keep previous snapshot cleanly on transient network interruption
    } finally {
      setLoading(false);
    }
  }, [selectedBranchId]);

  useLiveSync(loadDashboard);

  useEffect(() => {
    const handleLiveActivity = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const act = detail?.activity as AuditLogEntry | undefined;
      if (act) {
        if (selectedBranchId !== 'all' && act.branchId && Number(act.branchId) !== Number(selectedBranchId)) {
          return;
        }
        setLiveActivities((prev) => [act, ...prev.filter((p) => p.activityId !== act.activityId)].slice(0, 25));
      }
      void loadDashboard();
    };
    window.addEventListener('gw:superadmin-activity', handleLiveActivity);
    return () => window.removeEventListener('gw:superadmin-activity', handleLiveActivity);
  }, [selectedBranchId, loadDashboard]);

  if (loading && !data) {
    return (
      <SuperAdminLayout>
        <div className="flex min-h-[50vh] items-center justify-center">
          <LoadingSpinner label="Loading Enterprise Super Admin Dashboard..." />
        </div>
      </SuperAdminLayout>
    );
  }

  const summary = data?.summary || {
    totalBranches: 0,
    activeBranches: 0,
    totalAdmins: 0,
    activeAdmins: 0,
    branchAdminsCount: 0,
    totalEmployees: 0,
    inactiveEmployees: 0,
    employeesLoggedIn: 0,
    employeesLoggedOut: 0,
    presentEmployees: 0,
    absentEmployees: 0,
    lateEmployees: 0,
    onLeaveEmployees: 0,
    pendingLeaves: 0,
    adminPendingLeaves: 0,
  };

  const selectedBranchObj =
    selectedBranchId === 'all'
      ? null
      : (data?.branches || []).find((b) => String(b.id) === selectedBranchId) || null;

  const displayedLeaves =
    leaveScope === 'admin'
      ? data?.adminPendingLeaveRequests || []
      : data?.pendingLeaveRequests || [];

  return (
    <SuperAdminLayout>
      <div className="space-y-6 sm:space-y-7">
        {/* Enterprise Title & Branch Selector Bar */}
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Enterprise Multi-Branch Overview
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {selectedBranchObj
                ? `Monitoring ${selectedBranchObj.name} (${selectedBranchObj.branch_code}) • ${selectedBranchObj.office_location}`
                : 'Organization-wide monitoring across all company branches and administrators'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <Building2 className="h-4 w-4 shrink-0 text-blue-600" />
              <label htmlFor="branch-scope-select" className="shrink-0 text-xs font-semibold text-slate-600">
                Branch:
              </label>
              <select
                id="branch-scope-select"
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="min-w-0 max-w-full truncate bg-transparent text-sm font-semibold text-slate-900 outline-none"
              >
                <option value="all">All Branches ({data?.branches?.length || 0})</option>
                {(data?.branches || []).map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name} ({b.branch_code})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {/* Section 1: Organization & Workforce Login State */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Branch & Workforce Status {selectedBranchObj ? `— ${selectedBranchObj.name}` : '— All Branches'}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              title="Total Branches"
              value={summary.totalBranches}
              description={`${summary.activeBranches} active company branches`}
              icon={Building2}
              tone="blue"
              onClick={() => navigate('/super-admin/branches')}
            />
            <StatCard
              title="Total Admins"
              value={selectedBranchId === 'all' ? summary.totalAdmins : summary.branchAdminsCount}
              description={`${summary.activeAdmins} active org admins`}
              icon={UserCog}
              tone="violet"
              onClick={() => navigate('/super-admin/admins')}
            />
            <StatCard
              title="Total Employees"
              value={summary.totalEmployees}
              description={selectedBranchObj ? `In ${selectedBranchObj.name}` : 'Across selected scope'}
              icon={UsersRound}
              tone="cyan"
              onClick={() => navigate('/super-admin/employees')}
            />
          </div>
        </section>

        {/* Section 2: Today's Attendance & Pending Leaves */}
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Today&apos;s Attendance & Pending Leaves
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Present Employees"
              value={summary.presentEmployees}
              description="Checked in today"
              icon={UserCheck}
              tone="green"
              onClick={() => navigate('/super-admin/attendance')}
            />
            <StatCard
              title="Absent Employees"
              value={summary.absentEmployees}
              description="Not checked in / Absent"
              icon={UserX}
              tone="rose"
              onClick={() => navigate('/super-admin/attendance')}
            />
            <StatCard
              title="Late Employees"
              value={summary.lateEmployees}
              description="Clocked in past grace window"
              icon={Clock3}
              tone="amber"
              onClick={() => navigate('/super-admin/attendance')}
            />
            <StatCard
              title="Admin Pending Leaves"
              value={summary.adminPendingLeaves}
              description={`${summary.pendingLeaves} total pending in scope`}
              icon={ClipboardList}
              tone="violet"
              onClick={() => navigate('/super-admin/attendance')}
            />
          </div>
        </section>

        {/* Section 3: Branch Breakdown Table */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Branch-Wise Workforce & Attendance</h3>
              <p className="text-xs text-slate-500">
                Click any branch to filter metrics and live audit activity
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/super-admin/branches')}
              className="rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Manage Branches & Timings
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Branch</th>
                  <th className="px-4 py-3">Office Location</th>
                  <th className="px-4 py-3 text-center">Admins</th>
                  <th className="px-4 py-3 text-center">Employees</th>
                  <th className="px-4 py-3 text-center">Present</th>
                  <th className="px-4 py-3 text-center">Absent</th>
                  <th className="px-4 py-3 text-center">Late</th>
                  <th className="px-4 py-3">Shift Timings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.branches || []).map((b) => {
                  const isSelected = String(b.id) === selectedBranchId;
                  return (
                    <tr
                      key={b.id}
                      onClick={() => setSelectedBranchId(isSelected ? 'all' : String(b.id))}
                      className={`cursor-pointer transition hover:bg-blue-50/40 ${
                        isSelected ? 'bg-blue-50/70' : ''
                      }`}
                    >
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        <div className="flex items-center gap-2">
                          <span>{b.name}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                            {b.branch_code}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">
                        <span className="inline-flex items-center gap-1 text-xs">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {b.office_location} ({b.city})
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold text-slate-700">{b.adminCount || 0}</td>
                      <td className="px-4 py-3.5 text-center font-semibold text-slate-900">{b.totalEmployees || 0}</td>
                      <td className="px-4 py-3.5 text-center font-semibold text-emerald-700">{b.presentEmployees || 0}</td>
                      <td className="px-4 py-3.5 text-center font-semibold text-rose-600">{b.absentEmployees || 0}</td>
                      <td className="px-4 py-3.5 text-center font-semibold text-amber-600">{b.lateEmployees || 0}</td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {b.timings ? `${b.timings.office_start_time} – ${b.timings.office_end_time}` : 'Timing unavailable'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4: Split View — Live Activity Monitor & Pending Admin Leaves */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Live Admin Activity Feed */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-600" />
                <h3 className="text-base font-semibold text-slate-900">Real-Time Admin & System Activity</h3>
              </div>
              <button
                type="button"
                onClick={() => navigate('/super-admin/audit-logs')}
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Full Audit Logs &rarr;
              </button>
            </div>
            <div className="max-h-[380px] divide-y divide-slate-100 overflow-y-auto">
              {liveActivities.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-400">No recorded activities yet for this branch.</p>
              ) : (
                liveActivities.map((act) => (
                  <div key={act.activityId || act.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-blue-700">{act.activityId}</span>
                        <span className="text-sm font-semibold text-slate-900">{act.adminName}</span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {act.action}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{act.branchName}</span>
                        {act.officeLocation && act.officeLocation !== '-' ? ` (${act.officeLocation})` : ''} •{' '}
                        {act.module}: {act.affectedRecord}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-xs text-slate-500">
                      <span>{act.date} {act.time}</span>
                      <StatusBadge status={act.status || 'Success'} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Pending Leaves Widget (Admin Leaves vs Branch All) */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">Pending Leaves</h3>
                <div className="flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setLeaveScope('admin')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      leaveScope === 'admin' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Admin Only ({summary.adminPendingLeaves})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeaveScope('all')}
                    className={`rounded-md px-2.5 py-1 transition ${
                      leaveScope === 'all' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    Branch ({summary.pendingLeaves})
                  </button>
                </div>
              </div>
            </div>
            <div className="max-h-[380px] divide-y divide-slate-100 overflow-y-auto">
              {displayedLeaves.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-400">
                  {leaveScope === 'admin'
                    ? 'No pending Admin leave requests in selected scope.'
                    : 'No pending leave requests in selected scope.'}
                </p>
              ) : (
                displayedLeaves.map((lv: any) => (
                  <div key={lv.id} className="space-y-1 px-5 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{lv.employee?.full_name || 'User'}</p>
                      <StatusBadge status={lv.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {lv.leaveType?.name} • {lv.start_date} to {lv.end_date} ({lv.total_days}d)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Branch: {lv.employee?.branch?.name || 'Head Office'}
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
        <DailyAttendanceOverview
          key={selectedBranchId}
          superAdmin
          branchId={selectedBranchId === 'all' ? undefined : Number(selectedBranchId)}
        />
      </div>
    </SuperAdminLayout>
  );
}

export default SuperAdminDashboardPage;
