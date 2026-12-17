import React, { useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  LogIn,
  LogOut,
  Download,
} from 'lucide-react';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { useToast } from '../../../providers/ToastProvider';
import { useAuth } from '../../../context/AuthContext';
import { useLiveSync } from '../../../hooks/useLiveSync';
import { useWorkingHoursClock } from '../hooks/useWorkingHoursClock';
import {
  calculateLateMinutesFromClockIn,
  formatLateDuration,
  formatTime12Hour,
  formatAttendanceWorkingTimer,
  hasActiveAttendanceTimer,
} from '../../../helpers/attendance.helper';
import {
  PageTransition,
  Card,
  Button,
  StatusBadge,
  Modal,
  LoadingSpinner,
  EmptyState,
} from '../../../components/common/UI';
import { AttendanceRecord, BranchTimingInfo } from '../../../types/user.types';

export const EmployeeAttendancePage: React.FC = () => {
  const { showToast } = useToast();
  const { user } = useAuth();
  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [officeTiming, setOfficeTiming] = useState<BranchTimingInfo | null>(user?.branch?.timings || null);
  const [history, setHistory] = useState<AttendanceRecord[]>([]);
  const [monthlySummary, setMonthlySummary] = useState({
    present: 0,
    late: 0,
    halfDay: 0,
    absent: 0,
    onLeave: 0,
    totalWorkingHours: 0,
    totalLateMinutes: 0,
  });

  const now = new Date();
  const [year] = useState(now.getFullYear());
  const [month] = useState(now.getMonth() + 1);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const nowMs = useWorkingHoursClock(hasActiveAttendanceTimer(todayRecord));

  // Mandatory Daily Work Update modal for Clock Out
  const [clockOutModalOpen, setClockOutModalOpen] = useState(false);
  const [workCompleted, setWorkCompleted] = useState('');
  const [progressPct, setProgressPct] = useState(100);
  const [submittingClockOut, setSubmittingClockOut] = useState(false);

  const fetchAll = useCallback(async () => {
    try {
      const [todayRes, monthlyRes, histRes, dashboardRes] = await Promise.all([
        apiClient.get('/attendance/today'),
        apiClient.get(`/attendance/monthly?year=${year}&month=${month}`),
        apiClient.get(
          `/attendance/history?limit=31${statusFilter !== 'All' ? `&status=${encodeURIComponent(statusFilter)}` : ''}`
        ),
        apiClient.get('/employees/dashboard/me'),
      ]);
      setTodayRecord(todayRes.data.data);
      setOfficeTiming(dashboardRes.data?.data?.officeTiming || user?.branch?.timings || null);
      setMonthlySummary(monthlyRes.data.data.summary || {});
      setHistory(histRes.data.data.records || []);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [year, month, statusFilter, showToast, user]);

  useLiveSync(fetchAll);

  const handleClockIn = async () => {
    setActionLoading(true);
    try {
      const res = await apiClient.post('/attendance/clock-in');
      if (res.data?.data) {
        setTodayRecord(res.data.data);
      }
      showToast('Clocked in successfully.', 'success');
      await fetchAll();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleClockOut = async () => {
    setActionLoading(true);
    try {
      const res = await apiClient.post('/attendance/clock-out');
      if (res.data?.data) {
        setTodayRecord(res.data.data);
      }
      showToast('Clocked out successfully.', 'success');
      await fetchAll();
    } catch (err) {
      const msg = extractApiError(err);
      if (msg.toLowerCase().includes('work update') || msg.toLowerCase().includes('mandatory')) {
        setClockOutModalOpen(true);
      } else {
        showToast(msg, 'error');
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleSubmitWorkUpdateAndClockOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workCompleted.trim()) {
      showToast('Work Completed Today is required before clocking out.', 'error');
      return;
    }
    setSubmittingClockOut(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      await apiClient.post('/work-updates', {
        work_date: todayStr,
        work_description: workCompleted.trim(),
        progress: progressPct,
        hours_spent: Number(todayRecord?.working_hours || 8),
      });
      const clockOutRes = await apiClient.post('/attendance/clock-out');
      if (clockOutRes.data?.data) {
        setTodayRecord(clockOutRes.data.data);
      }
      showToast('Daily work update submitted and clocked out successfully.', 'success');
      setClockOutModalOpen(false);
      setWorkCompleted('');
      setProgressPct(100);
      await fetchAll();
    } catch (err) {
      showToast(extractApiError(err, 'Failed to submit work update and clock out.'), 'error');
    } finally {
      setSubmittingClockOut(false);
    }
  };

  const handleExport = async () => {
    try {
      const res = await apiClient.get('/attendance/export', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance_${year}_${String(month).padStart(2, '0')}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      showToast('Attendance exported to Excel.', 'success');
    } catch (err) {
      showToast(extractApiError(err, 'Export failed.'), 'error');
    }
  };

  const formatTime = (iso?: string | null) => formatTime12Hour(iso, '--:--');

  if (loading) return <LoadingSpinner label="Loading attendance records..." />;

  const effectiveTodayLateMinutes =
    todayRecord?.clock_in && !todayRecord?.is_corrected && Number(todayRecord?.late_minutes || 0) === 0
      ? calculateLateMinutesFromClockIn(todayRecord.clock_in, todayRecord.late_minutes, officeTiming?.office_start_time)
      : Number(todayRecord?.late_minutes || 0);
  const todayLateDurationText =
    todayRecord?.late_duration && effectiveTodayLateMinutes === Number(todayRecord?.late_minutes || 0)
      ? todayRecord.late_duration
      : formatLateDuration(effectiveTodayLateMinutes);

  const workingDisplay = formatAttendanceWorkingTimer(todayRecord, nowMs);

  return (
    <PageTransition className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold text-[#111827]">Attendance</h1>
          <p className="text-[14px] text-[#6B7280]">
            Track daily clock-in/out times, working hours, and attendance history.
          </p>
        </div>
        <Button variant="secondary" onClick={handleExport}>
          <Download className="w-4 h-4" />
          Export Excel
        </Button>
      </div>

      {/* Inherited Branch & Office Timings Banner */}
      {user?.branch && (
        <Card className="p-4 bg-[#EFF6FF]/60 border-[#BFDBFE]">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
            <div>
              <span className="font-bold text-[#1E3A8A]">{user.branch.name}</span>
              <span className="mx-2 text-slate-300">|</span>
              <span className="text-slate-600">{user.branch.officeLocation} ({user.branch.timezone})</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-medium text-slate-700">
              <span>Shift: {user.branch.timings?.office_start_time || 'Timing unavailable'} – {user.branch.timings?.office_end_time || 'Timing unavailable'}</span>
              <span>Late Mark: {user.branch.timings?.late_mark_time || 'Timing unavailable'} (Grace {user.branch.timings?.grace_period_minutes ?? '—'}m)</span>
              <span>Manager: {user.employee?.reportingManagerName || 'Branch Admin'}</span>
            </div>
          </div>
        </Card>
      )}

      {officeTiming && (
        <Card className="p-4 bg-white border-slate-200">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Configured attendance timings</h2>
              <p className="text-xs text-slate-500">Latest branch configuration from Super Admin · Grace period: {officeTiming.grace_period_minutes} minutes</p>
            </div>
            <span className="text-xs font-medium text-slate-500">Asia/Kolkata</span>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            {[
              ['Morning Clock-In', officeTiming.morning_clock_in_start, officeTiming.morning_clock_in_end],
              ['Afternoon Clock-In', officeTiming.morning_clock_out_start, officeTiming.morning_clock_out_end],
              ['Afternoon Clock-Out', officeTiming.afternoon_clock_in_start, officeTiming.afternoon_clock_in_end],
              ['Evening Clock-Out', officeTiming.afternoon_clock_out_start, officeTiming.afternoon_clock_out_end],
            ].map(([label, start, end]) => (
              <div key={label} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <p className="font-semibold text-slate-700">{label}</p>
                <p className="mt-1 font-bold text-slate-900">{start} – {end}</p>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Today's Action Banner */}
      <Card className="p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
            <div className="p-4 rounded-[14px] bg-[#F8FAFC] border border-[#F1F5F9]">
              <p className="text-[12px] text-[#6B7280] font-medium">Status</p>
              <div className="mt-1.5">
                <StatusBadge status={todayRecord?.status || 'Not Checked In'} />
              </div>
            </div>
            <div className="p-4 rounded-[14px] bg-[#F8FAFC] border border-[#F1F5F9]">
              <p className="text-[12px] text-[#6B7280] font-medium">Clock In</p>
              <p className="text-[18px] font-bold text-[#111827] mt-1">
                {formatTime(todayRecord?.clock_in)}
              </p>
            </div>
            <div className="p-4 rounded-[14px] bg-[#F8FAFC] border border-[#F1F5F9]">
              <p className="text-[12px] text-[#6B7280] font-medium">Clock Out</p>
              <p className="text-[18px] font-bold text-[#111827] mt-1">
                {formatTime(todayRecord?.clock_out)}
              </p>
            </div>
            <div className="p-4 rounded-[14px] bg-[#F8FAFC] border border-[#F1F5F9]">
              <p className="text-[12px] text-[#6B7280] font-medium">Working Hours / Late Duration</p>
              <p className="text-[18px] font-bold text-[#2563EB] mt-1">
                {workingDisplay}
                <span className="block text-[12px] font-medium text-[#6B7280] mt-0.5">
                  {todayRecord?.clock_in
                    ? effectiveTodayLateMinutes > 0
                      ? `${todayLateDurationText} late`
                      : todayLateDurationText
                    : 'Not Checked In'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user?.role === 'Employee' ? (
              <Link className="text-sm font-semibold text-blue-700 underline" to="/employee/dashboard">
                Open today’s attendance
              </Link>
            ) : (
              <>
                <Button
                  onClick={handleClockIn}
                  disabled={Boolean(todayRecord?.clock_in)}
                  loading={actionLoading}
                >
                  <LogIn className="w-4 h-4" />
                  Clock In
                </Button>
                <Button
                  variant="danger"
                  onClick={handleClockOut}
                  disabled={!todayRecord?.clock_in || Boolean(todayRecord?.clock_out)}
                  loading={actionLoading}
                >
                  <LogOut className="w-4 h-4" />
                  Clock Out
                </Button>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Monthly Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {[
          { label: 'Present', val: monthlySummary.present, cls: 'text-[#10B981]' },
          { label: 'Late', val: monthlySummary.late, cls: 'text-[#F59E0B]' },
          { label: 'Half Day', val: monthlySummary.halfDay, cls: 'text-[#0EA5E9]' },
          { label: 'Absent', val: monthlySummary.absent, cls: 'text-[#EF4444]' },
          { label: 'On Leave', val: monthlySummary.onLeave, cls: 'text-[#2563EB]' },
          { label: 'Total Hours', val: `${monthlySummary.totalWorkingHours}h`, cls: 'text-[#111827]' },
        ].map((item) => (
          <Card key={item.label} className="p-4 text-center">
            <p className="text-[12px] font-semibold text-[#6B7280] uppercase">{item.label}</p>
            <p className={`text-[24px] font-bold mt-1 ${item.cls}`}>{item.val}</p>
          </Card>
        ))}
      </div>

      {/* Attendance History Table */}
      <Card className="overflow-hidden">
        <div className="p-6 border-b border-[#F1F5F9] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[18px] font-semibold text-[#111827]">Attendance History</h2>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="gw-input w-auto min-w-[160px]"
          >
            <option value="All">All Statuses</option>
            <option value="Present">Present</option>
            <option value="Late">Late</option>
            <option value="Half Day">Half Day</option>
            <option value="Absent">Absent</option>
            <option value="On Leave">On Leave</option>
          </select>
        </div>

        {history.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-7 h-7" />}
            title="No Attendance Records Found"
            description="Clock in to start tracking your daily attendance history."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr>
                  <th className="gw-table-th px-6 py-3.5">Date</th>
                  <th className="gw-table-th px-6 py-3.5">Morning Clock-In</th>
                  <th className="gw-table-th px-6 py-3.5">Afternoon Clock-In</th>
                  <th className="gw-table-th px-6 py-3.5">Afternoon Clock-Out</th>
                  <th className="gw-table-th px-6 py-3.5">Evening Clock-Out</th>
                  <th className="gw-table-th px-6 py-3.5">Working Hours</th>
                  <th className="gw-table-th px-6 py-3.5">Late Duration</th>
                  <th className="gw-table-th px-6 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {history.map((r) => (
                  <tr key={r.id} className="hover:bg-[#F8FAFC] transition">
                    <td className="px-6 py-4 font-semibold text-[#111827]">{r.date}</td>
                    <td className="px-6 py-4 text-[#374151]">{formatTime(r.clock_in)}</td>
                    <td className="px-6 py-4 text-[#374151]">{formatTime(r.afternoon_clock_in)}</td>
                    <td className="px-6 py-4 text-[#374151]">{formatTime(r.afternoon_clock_out)}</td>
                    <td className="px-6 py-4 text-[#374151]">{formatTime(r.clock_out)}</td>
                    <td className="px-6 py-4 font-medium text-[#2563EB]">
                      {formatAttendanceWorkingTimer(r, r.date === todayRecord?.date ? nowMs : undefined)}
                    </td>
                    <td className="px-6 py-4 text-[#6B7280]">
                      {r.clock_in
                        ? formatLateDuration(r.late_minutes ?? 0)
                        : '—'}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={r.status} />
                        {r.is_corrected && (
                          <span className="text-[11px] font-semibold text-[#0EA5E9]">Corrected</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={clockOutModalOpen}
        onClose={() => setClockOutModalOpen(false)}
        title="Submit Daily Work Update to Clock Out"
        subtitle="Office Policy requires Work Completed Today and Progress Percentage before clocking out."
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
              placeholder="Summarize your completed tasks today..."
              className="gw-input"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-700 mb-1">
              <label>
                Progress Percentage <span className="text-rose-500">*</span>
              </label>
              <span className="text-blue-600">{progressPct}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={progressPct}
              onChange={(e) => setProgressPct(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setClockOutModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submittingClockOut}>
              Submit &amp; Clock Out
            </Button>
          </div>
        </form>
      </Modal>
    </PageTransition>
  );
};

export default EmployeeAttendancePage;
