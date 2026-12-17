import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UsersRound,
  UserCheck,
  UserX,
  Clock3,
  CalendarOff,
  ClipboardList,
  ListTodo,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { apiClient } from '../../../api/apiClient';
import AdminLayout from '../../../layouts/AdminLayout/AdminLayout';
import StatCard, { type StatCardTone } from '../components/StatCard';
import { getAdminDashboardData } from '../services/dashboard.service';
import employeeService from '../../Employee/services/employee.service';
import type { DashboardMetrics } from '../types/dashboard.types';
import type { BranchTimingInfo } from '../../../types/user.types';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { DailyAttendanceOverview } from '../../Attendance/components/DailyAttendanceOverview';

function AdminDashboardPage() {
  const navigate = useNavigate();
  const [dashboardMetrics, setDashboardMetrics] = useState<DashboardMetrics>(
    () => getAdminDashboardData().metrics
  );
  const [officeTiming, setOfficeTiming] = useState<BranchTimingInfo | null>(null);

  const fetchLiveMetrics = useCallback(async () => {
    try {
      const [res] = await Promise.all([
        apiClient.get('/employees/dashboard/admin'),
        employeeService.syncFromBackend().catch(() => {}),
      ]);
      const stats = res.data?.data?.stats;
      setOfficeTiming(res.data?.data?.officeTiming || null);
      if (stats) {
        setDashboardMetrics({
          totalEmployees: Number(stats.totalEmployees || 0),
          presentToday: Number(stats.presentToday || 0),
          absentToday: Number(stats.absentToday || 0),
          lateEmployees: Number(stats.lateToday || 0),
          employeesOnLeave: Number(stats.employeesOnLeave || 0),
          pendingLeaveRequests: Number(stats.pendingLeaves || 0),
          pendingTaskUpdates: Number(stats.pendingWorkUpdates || 0),
          pendingProfileRequests: Number(stats.pendingProfileRequests || 0),
        });
      }
    } catch {
      // Silent fallback to local metrics
    }
  }, []);

  useLiveSync(fetchLiveMetrics);
  const workforceCards = useMemo<{
    title: string;
    value: number;
    description: string;
    icon: LucideIcon;
    tone: StatCardTone;
    id: string;
  }[]>(
    () => [
      {
        title: 'Total Employees',
        value: dashboardMetrics.totalEmployees,
        description: 'Across all departments',
        icon: UsersRound,
        tone: 'blue',
        id: 'module-total-employees',
      },
      {
        title: 'Present Today',
        value: dashboardMetrics.presentToday,
        description: 'Attendance overview',
        icon: UserCheck,
        tone: 'green',
        id: 'module-present-today',
      },
      {
        title: 'Absent Today',
        value: dashboardMetrics.absentToday,
        description: 'Attendance overview',
        icon: UserX,
        tone: 'rose',
        id: 'module-absent-today',
      },
      {
        title: 'Late Employees',
        value: dashboardMetrics.lateEmployees,
        description: 'Attendance overview',
        icon: Clock3,
        tone: 'amber',
        id: 'module-late-employees',
      },
      {
        title: 'Employees On Leave',
        value: dashboardMetrics.employeesOnLeave,
        description: 'Currently on approved leave',
        icon: CalendarOff,
        tone: 'violet',
        id: 'module-employees-on-leave',
      },
    ],
    [
      dashboardMetrics.totalEmployees,
      dashboardMetrics.presentToday,
      dashboardMetrics.absentToday,
      dashboardMetrics.lateEmployees,
      dashboardMetrics.employeesOnLeave,
    ]
  );

  const pendingRequestCards = useMemo<{
    title: string;
    value: number;
    description: string;
    icon: LucideIcon;
    tone: StatCardTone;
    id: string;
    onClick?: () => void;
  }[]>(
    () => [
      {
        title: 'Pending Leave Requests',
        value: dashboardMetrics.pendingLeaveRequests,
        description: 'Awaiting Admin review',
        icon: ClipboardList,
        tone: 'amber',
        id: 'module-pending-leave-requests',
        onClick: () => navigate('/leaves'),
      },
      {
        title: 'Pending Task Updates',
        value: dashboardMetrics.pendingTaskUpdates,
        description: 'Awaiting Admin review',
        icon: ListTodo,
        tone: 'blue',
        id: 'module-pending-task-updates',
        onClick: () => navigate('/admin/work-updates'),
      },
      {
        title: 'Pending Profile Requests',
        value: dashboardMetrics.pendingProfileRequests ?? 0,
        description: 'Awaiting Admin review',
        icon: UserCheck,
        tone: 'violet',
        id: 'module-pending-profile-requests',
        onClick: () => navigate('/admin/profile-requests'),
      },
    ],
    [
      dashboardMetrics.pendingLeaveRequests,
      dashboardMetrics.pendingTaskUpdates,
      dashboardMetrics.pendingProfileRequests,
      navigate,
    ]
  );

  return (
    <AdminLayout>
      <div className="space-y-6 sm:space-y-7">
        <div className="mb-1">
          <h2 className="scroll-mt-24 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl" id="dashboard-overview">
            Dashboard Overview
          </h2>
        </div>

        {officeTiming && (
          <section className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4" aria-label="Configured office attendance timings">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-blue-950">Branch attendance timings</h3>
                <p className="text-xs text-blue-800/70">Live configuration from Super Admin · Grace period: {officeTiming.grace_period_minutes} minutes</p>
              </div>
              <span className="text-xs font-medium text-blue-800">Asia/Kolkata</span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              {[
                ['Morning Clock-In', officeTiming.morning_clock_in_start, officeTiming.morning_clock_in_end],
                ['Afternoon Clock-In', officeTiming.morning_clock_out_start, officeTiming.morning_clock_out_end],
                ['Afternoon Clock-Out', officeTiming.afternoon_clock_in_start, officeTiming.afternoon_clock_in_end],
                ['Evening Clock-Out', officeTiming.afternoon_clock_out_start, officeTiming.afternoon_clock_out_end],
              ].map(([label, start, end]) => (
                <div key={label} className="rounded-xl border border-blue-100 bg-white/80 p-3">
                  <p className="font-semibold text-slate-700">{label}</p>
                  <p className="mt-1 font-bold text-blue-900">{start} – {end}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Section 1: Workforce & Attendance Overview (Modules 1-5) */}
        <section aria-labelledby="workforce-overview-heading" className="scroll-mt-24" id="workforce-overview">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-500" id="workforce-overview-heading">
                Workforce & Attendance Overview
              </h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                5 metrics
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {workforceCards.map((card) => <StatCard {...card} key={card.title} />)}
          </div>
        </section>

        {/* Section 2: Pending Requests & Approvals */}
        <section aria-labelledby="pending-requests-heading" className="scroll-mt-24" id="pending-requests">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-500" id="pending-requests-heading">
                Pending Requests & Approvals
              </h3>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                {dashboardMetrics.pendingLeaveRequests + dashboardMetrics.pendingTaskUpdates + (dashboardMetrics.pendingProfileRequests ?? 0)} action items
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pendingRequestCards.map((card) => <StatCard {...card} key={card.title} />)}
          </div>
        </section>
        <DailyAttendanceOverview />
      </div>
    </AdminLayout>
  );
}

export default AdminDashboardPage;
