import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock3,
  CalendarDays,
  CheckSquare,
  CheckCircle2,
  FileText,
  LogIn,
  LogOut,
  Bell,
  ClipboardList,
  Timer,
  Sparkles,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { useToast } from '../../../providers/ToastProvider';
import { getAssetUrl } from '../../../config/env.config';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { useAuth } from '../../../context/AuthContext';
import {
  calculateLateMinutesFromClockIn,
  formatLateDuration,
  formatAttendanceWorkingTimer,
  hasActiveAttendanceTimer,
} from '../../../helpers/attendance.helper';
import { formatAttendanceTiming, getAttendanceTimingWindows, getMorningClockInDeadline } from '../../../helpers/attendanceTiming.helper';
import {
  LoadingSpinner,
  Button,
  Modal,
} from '../../../components/common/UI';
import type {
  AttendanceRecord,
  LeaveBalanceItem,
  NotificationItem,
  BranchTimingInfo,
} from '../../../types/user.types';

interface DashboardData {
  employee: {
    id: number;
    employee_code: string;
    full_name: string;
    profile_picture?: string | null;
    department?: { name: string } | null;
    designation?: { title: string } | null;
  };
  today: string;
  officeTimezone?: string;
  officeTiming?: BranchTimingInfo | null;
  summary: {
    todayAttendanceStatus: string;
    workingHours: number;
    totalLeaveBalance: number;
    pendingTasksCount: number;
    completedTasksCount: number;
    pendingWorkUpdatesCount: number;
  };
  todayAttendance: AttendanceRecord | null;
  leaveOverview: {
    balances: LeaveBalanceItem[];
    pendingRequestsCount: number;
  };
  notifications: {
    items: NotificationItem[];
    unreadCount: number;
  };
  recentWorkUpdates?: Array<{ id: number; work_date: string; work_description?: string }>;
}

type CardTone = 'blue' | 'green' | 'rose' | 'amber' | 'violet' | 'cyan';

const TONE_STYLES: Record<CardTone, { icon: string; accent: string; label: string }> = {
  blue: { icon: 'bg-blue-50 text-blue-600', accent: 'bg-blue-500', label: 'text-blue-700' },
  green: { icon: 'bg-emerald-50 text-emerald-600', accent: 'bg-emerald-500', label: 'text-emerald-700' },
  rose: { icon: 'bg-rose-50 text-rose-600', accent: 'bg-rose-500', label: 'text-rose-700' },
  amber: { icon: 'bg-amber-50 text-amber-600', accent: 'bg-amber-500', label: 'text-amber-700' },
  violet: { icon: 'bg-violet-50 text-violet-600', accent: 'bg-violet-500', label: 'text-violet-700' },
  cyan: { icon: 'bg-cyan-50 text-cyan-700', accent: 'bg-cyan-500', label: 'text-cyan-700' },
};

const formatTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : '--:--';

const EMPTY_DASHBOARD_DATA: DashboardData = {
  employee: {
    id: 0,
    employee_code: '--',
    full_name: 'Employee',
    profile_picture: null,
    department: null,
    designation: null,
  },
  today: new Date().toISOString().split('T')[0],
  summary: {
    todayAttendanceStatus: 'Not Checked In',
    workingHours: 0,
    totalLeaveBalance: 0,
    pendingTasksCount: 0,
    completedTasksCount: 0,
    pendingWorkUpdatesCount: 0,
  },
  todayAttendance: null,
  leaveOverview: {
    balances: [],
    pendingRequestsCount: 0,
  },
  notifications: {
    items: [],
    unreadCount: 0,
  },
  recentWorkUpdates: [],
};

export const EmployeeDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { user } = useAuth();
  // Admin/HR users can enter the employee portal when they have an employee
  // profile. They must receive the same branch-based four-punch experience.
  const usesDailyPunches = Boolean(user?.employee);

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [clockLoading, setClockLoading] = useState(false);
  const [profileImgFailed, setProfileImgFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setProfileImgFailed(false);
  }, [data?.employee?.profile_picture]);

  // Mandatory Daily Work Update modal state for clocking out / logging out
  const [isClockOutModalOpen, setIsClockOutModalOpen] = useState(false);
  const [workCompleted, setWorkCompleted] = useState('');
  const [progressPct, setProgressPct] = useState(100);
  const [remainingWork, setRemainingWork] = useState('');
  const [challenges, setChallenges] = useState('');
  const [comments, setComments] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [isSubmittingWorkUpdate, setIsSubmittingWorkUpdate] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await apiClient.get('/employees/dashboard/me');
      setData(res.data.data);
      setApiNotice(null);
    } catch (err) {
      setApiNotice(
        extractApiError(err, 'Unable to load live employee dashboard data from the backend.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useLiveSync(loadDashboard);

  const punchTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(nowMs);
  // The auth response already contains the same branch timing object shown in
  // Admin Profile. Use the dashboard response when available, with auth data
  // as the immediate fallback for Admin employee-portal sessions.
  const officeTiming = data?.officeTiming || user?.branch?.timings || null;
  const timingWindows = getAttendanceTimingWindows(officeTiming);
  const morningClockInDeadline = getMorningClockInDeadline(officeTiming);
  const timingWindow = (start?: string | null, end?: string | null): string =>
    start && end ? `${start}–${end}` : start || end || 'Timing unavailable';
  const punches = [
    { event: 'morning-in', label: 'Morning Clock-In', opens: timingWindows?.morningClockIn.start || '', closes: morningClockInDeadline || '', display: morningClockInDeadline ? `${timingWindows?.morningClockIn.start}–${morningClockInDeadline}` : formatAttendanceTiming(timingWindows?.morningClockIn), time: data?.todayAttendance?.clock_in },
    { event: 'afternoon-in', label: 'Afternoon Clock-In', opens: timingWindows?.afternoonClockIn.start || '', closes: timingWindows?.afternoonClockIn.end || '', display: formatAttendanceTiming(timingWindows?.afternoonClockIn), time: data?.todayAttendance?.afternoon_clock_in },
    { event: 'afternoon-out', label: 'Afternoon Clock-Out', opens: timingWindows?.afternoonClockOut.start || '', closes: timingWindows?.afternoonClockOut.end || '', display: formatAttendanceTiming(timingWindows?.afternoonClockOut), time: data?.todayAttendance?.afternoon_clock_out },
    { event: 'evening-out', label: 'Evening Clock-Out', opens: timingWindows?.eveningClockOut.start || '', closes: timingWindows?.eveningClockOut.end || '', display: formatAttendanceTiming(timingWindows?.eveningClockOut), time: data?.todayAttendance?.clock_out },
  ];
  const afternoonStart = timingWindows?.afternoonClockIn.start || '';
  const afternoonFirstEligible = !data?.todayAttendance?.clock_in && Boolean(afternoonStart) && punchTime >= afternoonStart;
  const afternoonShift = data?.todayAttendance?.shift_type === 'Afternoon' || afternoonFirstEligible;
  // Keep all four cards visible throughout the day. Afternoon employees skip
  // the morning action only for sequence validation; the card itself remains
  // visible so it can show its configured window and missed/completed state.
  const progressionPunches = afternoonShift ? punches.filter((punch) => punch.event !== 'morning-in') : punches;
  const nextPunch = progressionPunches.find((punch) => !punch.time);
  const lastPunch = [...progressionPunches].reverse().find((punch) => punch.time);

  const timerRunning = hasActiveAttendanceTimer(data?.todayAttendance);
  const shiftComplete = Boolean(data?.todayAttendance?.clock_out);

  useEffect(() => {
    if (!timerRunning && (!usesDailyPunches || shiftComplete)) return;
    setNowMs(Date.now());
    if (timerRunning) {
      const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
      return () => window.clearInterval(timer);
    }

    // With no active session, only punch availability needs a clock update.
    let timer: number;
    const scheduleNextMinute = () => {
      timer = window.setTimeout(() => {
        setNowMs(Date.now());
        scheduleNextMinute();
      }, 60000 - Date.now() % 60000);
    };
    scheduleNextMinute();
    return () => window.clearTimeout(timer);
  }, [timerRunning, shiftComplete, usesDailyPunches]);

  const handleClockIn = useCallback(async (event = 'morning-in') => {
    setClockLoading(true);
    try {
      const res = usesDailyPunches
        ? await apiClient.post('/attendance/punch', { event, date: data?.today })
        : await apiClient.post('/attendance/clock-in');
      const clockedInRecord = res.data?.data as AttendanceRecord | undefined;
      if (clockedInRecord) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                todayAttendance: clockedInRecord,
                summary: {
                  ...prev.summary,
                  todayAttendanceStatus: clockedInRecord.status,
                },
              }
            : prev
        );
      }
      showToast(res.data.message || 'Clocked in successfully!', 'success');
      await loadDashboard();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setClockLoading(false);
    }
  }, [data?.today, loadDashboard, showToast, usesDailyPunches]);

  const handleClockOutClick = useCallback(async () => {
    const todayStr = data?.today || new Date().toISOString().split('T')[0];
    const hasTodayUpdate = (data?.recentWorkUpdates || []).some((u) => u.work_date === todayStr);

    if (!hasTodayUpdate) {
      setIsClockOutModalOpen(true);
      return;
    }

    setClockLoading(true);
    try {
      const res = usesDailyPunches
        ? await apiClient.post('/attendance/punch', { event: 'evening-out', date: data?.today })
        : await apiClient.post('/attendance/clock-out');
      const clockedOutRecord = res.data?.data as AttendanceRecord | undefined;
      if (clockedOutRecord) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                todayAttendance: clockedOutRecord,
                summary: {
                  ...prev.summary,
                  todayAttendanceStatus: clockedOutRecord.status,
                  workingHours: Number(clockedOutRecord.working_hours || 0),
                },
              }
            : prev
        );
      }
      showToast(usesDailyPunches ? res.data.message : 'Shift completed and clocked out successfully!', 'success');
      await loadDashboard();
    } catch (err) {
      const errMsg = extractApiError(err);
      if (errMsg.toLowerCase().includes('work update') || errMsg.toLowerCase().includes('mandatory')) {
        setIsClockOutModalOpen(true);
      } else {
        showToast(errMsg, 'error');
      }
    } finally {
      setClockLoading(false);
    }
  }, [data?.recentWorkUpdates, data?.today, loadDashboard, showToast, usesDailyPunches]);

  const handleSubmitWorkUpdateAndClockOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workCompleted.trim()) {
      showToast('Work completed today is required before clocking out.', 'error');
      return;
    }

    setIsSubmittingWorkUpdate(true);
    try {
      const todayStr = data?.today || new Date().toISOString().split('T')[0];
      const formData = new FormData();
      formData.append('work_date', todayStr);
      formData.append('work_description', workCompleted.trim());
      formData.append('progress', String(progressPct));

      const extraNotes: string[] = [];
      if (remainingWork.trim()) extraNotes.push(`Remaining Work: ${remainingWork.trim()}`);
      if (challenges.trim()) extraNotes.push(`Challenges / Blockers: ${challenges.trim()}`);
      if (comments.trim()) extraNotes.push(`Comments: ${comments.trim()}`);
      formData.append('tasks_completed', extraNotes.join(' | ') || 'Daily shift completed');
      formData.append('hours_spent', String(data?.summary.workingHours || 8));

      if (attachment) {
        formData.append('attachment', attachment);
      }

      // 1. Submit Mandatory Daily Work Update
      await apiClient.post('/work-updates', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      // 2. Perform Clock-Out
      const clockOutRes = usesDailyPunches
        ? await apiClient.post('/attendance/punch', { event: 'evening-out', date: data?.today })
        : await apiClient.post('/attendance/clock-out');
      const clockedOutRecord = clockOutRes.data?.data as AttendanceRecord | undefined;
      if (clockedOutRecord) {
        setData((prev) =>
          prev
            ? {
                ...prev,
                todayAttendance: clockedOutRecord,
                summary: {
                  ...prev.summary,
                  todayAttendanceStatus: clockedOutRecord.status,
                  workingHours: Number(clockedOutRecord.working_hours || 0),
                },
              }
            : prev
        );
      }

      showToast(usesDailyPunches ? clockOutRes.data.message : 'Daily work update submitted and clocked out successfully! Shift completed.', 'success');
      setIsClockOutModalOpen(false);
      setWorkCompleted('');
      setRemainingWork('');
      setChallenges('');
      setComments('');
      setAttachment(null);
      await loadDashboard();
    } catch (err) {
      showToast(extractApiError(err, 'Failed to complete clock-out. Please try again.'), 'error');
    } finally {
      setIsSubmittingWorkUpdate(false);
    }
  };

  const {
    employee,
    summary,
    todayAttendance,
    leaveOverview,
    notifications,
  } = data || EMPTY_DASHBOARD_DATA;

  const liveWorkingHoursDisplay = useMemo(() => {
    return formatAttendanceWorkingTimer(todayAttendance, nowMs);
  }, [
    todayAttendance,
    nowMs,
  ]);

  const workspaceCards = useMemo<Array<{
    title: string;
    valueDisplay: string;
    description: string;
    icon: LucideIcon;
    tone: CardTone;
    to: string;
  }>>(() => [
    {
      title: 'Working Hours Today',
      valueDisplay: liveWorkingHoursDisplay,
      description: timerRunning ? 'Live shift timer' : 'Logged today',
      icon: Timer,
      tone: 'blue',
      to: '/employee/attendance',
    },
    {
      title: 'Leave Balance',
      valueDisplay: `${Number(summary.totalLeaveBalance || 0)}`,
      description: 'Available days across types',
      icon: CalendarDays,
      tone: 'green',
      to: '/employee/leaves',
    },
    {
      title: 'Pending Tasks',
      valueDisplay: `${summary.pendingTasksCount}`,
      description: 'Assigned & active',
      icon: CheckSquare,
      tone: 'amber',
      to: '/employee/tasks',
    },
    {
      title: 'Completed Tasks',
      valueDisplay: `${summary.completedTasksCount}`,
      description: 'Delivered milestones',
      icon: CheckCircle2,
      tone: 'cyan',
      to: '/employee/tasks',
    },
    {
      title: 'Pending Updates',
      valueDisplay: `${summary.pendingWorkUpdatesCount}`,
      description: 'Awaiting review',
      icon: FileText,
      tone: 'violet',
      to: '/employee/work-updates',
    },
  ], [liveWorkingHoursDisplay, timerRunning, summary.totalLeaveBalance, summary.pendingTasksCount, summary.completedTasksCount, summary.pendingWorkUpdatesCount]);

  const effectiveLateMinutes = useMemo(() => {
    const stored = Number(todayAttendance?.late_minutes || 0);
    if (todayAttendance?.clock_in && !todayAttendance?.is_corrected && stored === 0) {
      return calculateLateMinutesFromClockIn(todayAttendance.clock_in, stored);
    }
    return stored;
  }, [todayAttendance?.clock_in, todayAttendance?.is_corrected, todayAttendance?.late_minutes]);

  const lateDurationDisplay = useMemo(() => {
    if (
      todayAttendance?.late_duration &&
      effectiveLateMinutes === Number(todayAttendance?.late_minutes || 0)
    ) {
      return todayAttendance.late_duration;
    }
    return formatLateDuration(effectiveLateMinutes);
  }, [todayAttendance?.late_duration, todayAttendance?.late_minutes, effectiveLateMinutes]);

  const actionCards = useMemo<Array<{
    title: string;
    valueDisplay: string;
    description: string;
    icon: LucideIcon;
    tone: CardTone;
    to: string;
  }>>(() => [
    {
      title: 'Pending Leave Requests',
      valueDisplay: `${leaveOverview.pendingRequestsCount}`,
      description: 'Awaiting manager approval',
      icon: ClipboardList,
      tone: 'amber',
      to: '/employee/leaves',
    },
    {
      title: 'Late Duration Today',
      valueDisplay: lateDurationDisplay,
      description: 'Shift punctuality',
      icon: Clock3,
      tone: 'rose',
      to: '/employee/attendance',
    },
    {
      title: 'Unread Notifications',
      valueDisplay: `${notifications.unreadCount}`,
      description: 'Leave decisions & alerts',
      icon: Bell,
      tone: 'blue',
      to: '/employee/notifications',
    },
  ], [leaveOverview.pendingRequestsCount, lateDurationDisplay, notifications.unreadCount]);

  const renderStatCard = useCallback((card: {
    title: string;
    valueDisplay: string;
    description: string;
    icon: LucideIcon;
    tone: CardTone;
    to: string;
  }) => {
    const styles = TONE_STYLES[card.tone];
    const Icon = card.icon;
    return (
      <article
        key={card.title}
        onClick={() => navigate(card.to)}
        className="group relative cursor-pointer scroll-mt-24 overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md sm:p-5"
      >
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 w-[3px] ${styles.accent} opacity-0 transition-opacity group-hover:opacity-100`}
        />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] font-medium leading-5 text-slate-500">{card.title}</p>
            <p className="mt-3 text-[2rem] font-semibold leading-none tracking-tight text-slate-900">
              {card.valueDisplay}
            </p>
          </div>
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] ${styles.icon}`}
          >
            <Icon aria-hidden="true" className="h-[21px] w-[21px]" strokeWidth={1.9} />
          </span>
        </div>
        <p className={`mt-4 text-[11px] font-medium ${styles.label}`}>{card.description}</p>
      </article>
    );
  }, [navigate]);

  if (loading) {
    return <LoadingSpinner label="Loading your dashboard..." />;
  }

  return (
    <div className="space-y-6 sm:space-y-7">
      {apiNotice && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
          {apiNotice}
        </div>
      )}

      {/* Top Page Title & Quick Actions — exact AdminDashboardPage heading typography */}
      <div className="mb-1 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          {employee.profile_picture && !profileImgFailed ? (
            <img
              src={getAssetUrl(employee.profile_picture) || ''}
              alt={employee.full_name}
              className="h-12 w-12 rounded-2xl border border-slate-200 object-cover shadow-sm ring-2 ring-blue-50"
              onError={() => setProfileImgFailed(true)}
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-sm font-bold text-white shadow-sm ring-2 ring-blue-50">
              {employee.full_name
                .split(' ')
                .filter(Boolean)
                .map((n) => n[0])
                .join('')
                .slice(0, 2)
                .toUpperCase() || 'EM'}
            </div>
          )}
          <div>
            <h2
              className="scroll-mt-24 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl"
              id="dashboard-overview"
            >
              Dashboard Overview
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {employee.employee_code} · {employee.department?.name || 'General'} ·{' '}
              {employee.designation?.title || 'Employee'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!usesDailyPunches && (!todayAttendance?.clock_in ? (
            <button
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60"
              disabled={clockLoading}
              onClick={() => void handleClockIn()}
              type="button"
            >
              <LogIn aria-hidden="true" className="h-4 w-4" />
              Clock In Now
            </button>
          ) : !todayAttendance?.clock_out ? (
            <button
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60"
              disabled={clockLoading}
              onClick={handleClockOutClick}
              type="button"
            >
              <LogOut aria-hidden="true" className="h-4 w-4" />
              Clock Out
            </button>
          ) : (
            <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700">
              <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
              Shift Completed ({todayAttendance.working_hours}h)
            </span>
          ))}
          <button
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-blue-200 hover:bg-slate-50 hover:text-blue-700"
            onClick={() => navigate('/employee/work-updates')}
            type="button"
          >
            Submit Daily Update
          </button>
        </div>
      </div>

      <div className="grid gap-x-4 gap-y-6 sm:gap-y-7 lg:grid-cols-2">
        <section className="min-w-0 scroll-mt-24 sm:order-3 h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">Today&apos;s Attendance</p>
              <p className="mt-1 text-xs text-slate-500">Live shift &amp; attendance status</p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Clock3 aria-hidden="true" className="h-[19px] w-[19px]" />
            </span>
          </div>

          {usesDailyPunches ? (
            <>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {punches.map((punch) => {
                  const completed = Boolean(punch.time);
                  const windowClosed = Boolean(punch.closes && punchTime > punch.closes);
                  const missedMorningPunch = afternoonShift && punch.event === 'morning-in' && !completed;
                  const status = completed
                    ? 'Completed'
                    : missedMorningPunch
                      ? 'Missed'
                      : windowClosed
                        ? 'Time window closed'
                        : punch.display;

                  return (
                  <div key={punch.event} className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
                    <p className="text-xs text-slate-500">
                      {punch.time ? `${formatTime(punch.time)} · ${status}` : status}
                    </p>
                    <button
                      type="button"
                      disabled={!data || completed || missedMorningPunch || !punch.opens || !punch.closes || lastPunch?.event === 'evening-out' || nextPunch !== punch || punchTime < punch.opens || punchTime > punch.closes ||
                        clockLoading || isSubmittingWorkUpdate}
                      onClick={() => punch.event === 'evening-out' ? void handleClockOutClick() : void handleClockIn(punch.event)}
                      className="mt-2 w-full rounded-lg bg-blue-600 px-2 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-600"
                    >
                      {completed ? 'Completed' : punch.label}
                    </button>
                  </div>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>Status <strong>{todayAttendance?.status || summary.todayAttendanceStatus}</strong></span>
                <span>Last punch <strong>{formatTime(lastPunch?.time)}</strong></span>
                {todayAttendance?.clock_out && <strong className="text-emerald-700">Attendance completed</strong>}
              </div>
            </>
          ) : (
          <div className="mt-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="text-[11px] font-medium text-slate-500">Clock In</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {formatTime(todayAttendance?.clock_in)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="text-[11px] font-medium text-slate-500">Clock Out</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {formatTime(todayAttendance?.clock_out)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="text-[11px] font-medium text-slate-500">Status</p>
              <p className="mt-1 truncate text-sm font-semibold text-blue-600">
                {todayAttendance?.status || summary.todayAttendanceStatus}
              </p>
            </div>
          </div>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span>Working Hours: <strong className="text-slate-800">{liveWorkingHoursDisplay}</strong></span>
            <span>Late Duration: <strong className="text-slate-800">{lateDurationDisplay}</strong></span>
          </div>
        </section>

        {/* Section 1: Attendance & Workspace Overview (5 metrics — exact Admin 5-col grid) */}
        <section aria-labelledby="workspace-overview-heading" className="scroll-mt-24 sm:order-1 lg:col-span-2" id="workspace-overview">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3
                className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-500"
                id="workspace-overview-heading"
              >
                Attendance &amp; Workspace Overview
              </h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                5 metrics
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {workspaceCards.map(renderStatCard)}
          </div>
        </section>

        {/* Section 2: Personal Requests & Activity (4 items — exact Admin 4-col grid) */}
        <section aria-labelledby="personal-activity-heading" className="scroll-mt-24 sm:order-2 lg:col-span-2" id="personal-activity">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3
                className="text-xs font-semibold uppercase tracking-[0.13em] text-slate-500"
                id="personal-activity-heading"
              >
                Pending Requests &amp; Activity
              </h3>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                3 action items
              </span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {actionCards.map(renderStatCard)}
          </div>
        </section>

        <section className="min-w-0 scroll-mt-24 sm:order-4 h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">Leave Balances</p>
              <p className="mt-1 text-xs text-slate-500">Available allowance across leave types</p>
            </div>
            <button
              className="inline-flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
              onClick={() => navigate('/employee/leaves')}
              type="button"
            >
              Apply leave
            </button>
          </div>

          <div className="mt-5">
            {leaveOverview.balances.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {leaveOverview.balances.map((b) => {
                  const isUnlimited =
                    Boolean(b.is_unlimited) ||
                    b.leaveType?.code === 'EL' ||
                    b.leaveType?.name?.toLowerCase().includes('emergency');
                  const limit =
                    b.monthly_limit ??
                    (b.leaveType?.code === 'CL' ? 1 : b.leaveType?.code === 'SL' ? 2 : Number(b.allocated_days || 0));
                  const used = Number(b.used_days ?? 0);
                  const remaining = Number(b.remaining_days ?? Math.max(0, limit - used));
                  return (
                    <li className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0" key={b.id}>
                      <div>
                        <p className="text-xs font-semibold text-slate-800">
                          {b.leaveType?.name || 'Leave'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {isUnlimited
                            ? `Total Used: ${used} · Admin Approval Required`
                            : `Used ${used} / ${limit} · Remaining ${remaining}`}
                        </p>
                      </div>
                      <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                        {isUnlimited ? `Used: ${used}` : `${used} / ${limit}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="flex min-h-[90px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 text-center">
                <Sparkles aria-hidden="true" className="h-5 w-5 text-slate-400" />
                <p className="mt-2 text-xs font-medium text-slate-600">No leave balances available</p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Mandatory Work Update Modal for Clock-Out / Shift Logout */}
      <Modal
        open={isClockOutModalOpen}
        onClose={() => setIsClockOutModalOpen(false)}
        title="Submit Daily Work Update to Complete Clock Out"
        subtitle="Office Policy requires a daily work summary and progress percentage before concluding your shift."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmitWorkUpdateAndClockOut} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Work Completed Today <span className="text-rose-500">*</span>
            </label>
            <textarea
              required
              rows={3}
              value={workCompleted}
              onChange={(e) => setWorkCompleted(e.target.value)}
              placeholder="Describe tasks completed, milestones achieved, or deliverables today..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Progress Percentage (0% - 100%) <span className="text-rose-500">*</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={progressPct}
                  onChange={(e) => setProgressPct(Number(e.target.value))}
                  className="flex-1 accent-blue-600"
                />
                <span className="w-12 text-right text-xs font-bold text-blue-600">{progressPct}%</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                File Attachment (Optional)
              </label>
              <input
                type="file"
                onChange={(e) => setAttachment(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-blue-50 file:px-2.5 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Remaining Work (Optional)
            </label>
            <textarea
              rows={2}
              value={remainingWork}
              onChange={(e) => setRemainingWork(e.target.value)}
              placeholder="Items queued or carried over for tomorrow..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Challenges / Blockers (Optional)
              </label>
              <input
                type="text"
                value={challenges}
                onChange={(e) => setChallenges(e.target.value)}
                placeholder="Any technical or dependency blockers..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Comments (Optional)
              </label>
              <input
                type="text"
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="Additional notes for HR / Team Lead..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="mt-5 flex justify-end gap-2.5 pt-2">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setIsClockOutModalOpen(false)}
              disabled={isSubmittingWorkUpdate}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              disabled={isSubmittingWorkUpdate}
            >
              {isSubmittingWorkUpdate ? 'Submitting & Clocking Out...' : 'Submit Work Update & Clock Out'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default EmployeeDashboardPage;
