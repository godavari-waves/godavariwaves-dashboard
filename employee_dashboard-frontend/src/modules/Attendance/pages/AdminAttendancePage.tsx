import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  Download,
  FileClock,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import AttendanceMetricWidget from '../components/AttendanceMetricWidget';
import AttendanceStatsCard from '../components/AttendanceStatsCard';
import AttendanceTable from '../components/AttendanceTable';
import {
  ATTENDANCE_DEPARTMENTS,
  OFFICE_POLICY,
} from '../constants/attendance.constants';
import { useAdminAttendanceReport } from '../hooks/useAttendance';
import { attendanceService } from '../services/attendance.service';
import { apiClient, extractApiError } from '../../../api/apiClient';
import { downloadAdminAttendancePdf } from '../../../services/exportPdf.service';
import {
  formatDateDDMMMYYYY,
  formatDateDisplay,
  formatLateDuration,
  formatTime12Hour,
  formatWorkingDuration,
  toTimeInputHHMM,
} from '../../../helpers/attendance.helper';
import {
  AttendanceCorrectionRequest,
  AttendanceRow,
  AttendanceStatus,
  AttendanceSummaryFilter,
  AttendanceSummaryMetric,
} from '../types/attendance.types';
import employeeService from '../../Employee/services/employee.service';

type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'last-month' | 'custom' | 'year' | 'date';
type DrawerMode = 'details' | 'history';

const toISODate = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const todayString = (): string => toISODate(new Date());

const resolvePresetBounds = (
  preset: DatePreset,
  anchorDate: string,
  customStart: string,
  customEnd: string
): { startDate: string; endDate: string; label: string } => {
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  if (preset === 'today') {
    const d = toISODate(today);
    return { startDate: d, endDate: d, label: 'Today' };
  }
  if (preset === 'yesterday') {
    const y = new Date(today);
    y.setDate(today.getDate() - 1);
    const d = toISODate(y);
    return { startDate: d, endDate: d, label: 'Yesterday' };
  }
  if (preset === 'week') {
    const offset = (today.getDay() + 6) % 7;
    const start = new Date(today);
    start.setDate(today.getDate() - offset);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return { startDate: toISODate(start), endDate: toISODate(end), label: 'This Week' };
  }
  if (preset === 'month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1, 12);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
    return { startDate: toISODate(start), endDate: toISODate(end), label: 'This Month' };
  }
  if (preset === 'last-month') {
    const start = new Date(today.getFullYear(), today.getMonth() - 1, 1, 12);
    const end = new Date(today.getFullYear(), today.getMonth(), 0, 12);
    return { startDate: toISODate(start), endDate: toISODate(end), label: 'Last Month' };
  }
  if (preset === 'year') {
    const start = new Date(today.getFullYear(), 0, 1, 12);
    const end = new Date(today.getFullYear(), 11, 31, 12);
    return { startDate: toISODate(start), endDate: toISODate(end), label: 'This Year' };
  }
  if (preset === 'custom') {
    const s = customStart || anchorDate || toISODate(today);
    const e = customEnd || s;
    return s <= e
      ? { startDate: s, endDate: e, label: 'Custom' }
      : { startDate: e, endDate: s, label: 'Custom' };
  }
  const cleanDate = anchorDate || toISODate(today);
  return {
    startDate: cleanDate,
    endDate: cleanDate,
    label: cleanDate === toISODate(today) ? 'Today' : 'Selected Date',
  };
};

const getMonthDates = (month: string): string[] => {
  const [year, monthNumber] = month.split('-').map(Number);
  const count = new Date(year, monthNumber, 0).getDate();
  return Array.from({ length: count }, (_, index) =>
    `${year}-${String(monthNumber).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`
  );
};

const percentOf = (count: number, total: number): number =>
  total === 0 ? 0 : Math.min(100, Math.round((count / total) * 100));

interface AttendanceDrawerProps {
  row: AttendanceRow;
  mode: DrawerMode;
  onClose: () => void;
  onCorrect: (row: AttendanceRow) => void;
}

const AttendanceDrawer: React.FC<AttendanceDrawerProps> = ({ row, mode, onClose, onCorrect }) => {
  const monthDates = useMemo(() => getMonthDates(row.date.slice(0, 7)), [row.date]);
  const monthRows = useMemo(
    () =>
      monthDates
        .map((date) =>
          attendanceService
            .getAttendanceForDate(date)
            .find((entry) => entry.employee.id === row.employee.id)
        )
        .filter((entry): entry is AttendanceRow => Boolean(entry)),
    [monthDates, row.employee.id]
  );
  const monthlyCount = (status: AttendanceStatus) =>
    monthRows.filter((entry) => entry.status === status).length;
  const events = [
    { label: 'Login', time: row.loginTime ? formatTime12Hour(row.loginTime, '') : null, color: 'bg-emerald-500' },
    { label: 'Break', time: null, color: 'bg-slate-300' },
    { label: 'Resume', time: null, color: 'bg-slate-300' },
    { label: 'Logout', time: row.logoutTime ? formatTime12Hour(row.logoutTime, '') : null, color: 'bg-blue-500' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
      <button type="button" className="absolute inset-0 cursor-default" onClick={onClose} aria-label="Close attendance details" />
      <aside className="relative flex h-full w-full max-w-xl flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
              {mode === 'history' ? 'Attendance history' : 'Employee attendance'}
            </p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {row.employee.firstName} {row.employee.lastName}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">{row.employee.employeeId} · {row.employee.department}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <section className="flex items-center gap-4 rounded-2xl bg-slate-50 p-4">
            {row.employee.photoUrl ? (
              <img src={row.employee.photoUrl} alt="" className="h-14 w-14 rounded-full object-cover" />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-800">
                {row.employee.firstName[0]}{row.employee.lastName[0]}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-bold text-slate-900">{row.employee.designation}</p>
              <p className="truncate text-xs text-slate-500">{row.employee.companyEmail}</p>
              <p className="mt-1 text-[11px] text-slate-500">Date: {row.date}</p>
            </div>
          </section>

          {mode === 'details' ? (
            <>
              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Attendance details</h3>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['Login Time', formatTime12Hour(row.loginTime, '—')],
                    ['Logout Time', formatTime12Hour(row.logoutTime, '—')],
                    ['Working Hours', row.workingHoursText || attendanceService.formatWorkingHours(row.workingMinutes)],
                    ['Late Duration', row.loginTime ? (row.lateDuration || formatLateDuration(row.lateMinutes)) : '—'],
                    ['Status', row.status],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-xl border border-slate-200 p-3">
                      <p className="text-[10px] font-medium text-slate-500">{label}</p>
                      <p className="mt-1 text-sm font-bold text-slate-900">{value}</p>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Monthly summary</h3>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {[
                    ['Present', monthlyCount('Present'), 'text-emerald-700'],
                    ['Late', monthlyCount('Late'), 'text-orange-700'],
                    ['Half Day', monthlyCount('Half Day'), 'text-amber-700'],
                    ['Leave', monthlyCount('On Leave'), 'text-purple-700'],
                    ['Absent', monthlyCount('Absent'), 'text-rose-700'],
                  ].map(([label, count, color]) => (
                    <div key={String(label)} className="rounded-xl bg-slate-50 p-2 text-center">
                      <p className={`text-lg font-bold ${color}`}>{count}</p>
                      <p className="text-[9px] text-slate-500">{label}</p>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Attendance timeline</h3>
                <div className="space-y-3">
                  {events.map((event) => (
                    <div key={event.label} className="flex items-center gap-3 text-xs">
                      <span className={`h-2.5 w-2.5 rounded-full ${event.color}`} />
                      <span className="w-16 font-semibold text-slate-700">{event.label}</span>
                      <span className="text-slate-500">{event.time ?? (event.label === 'Break' || event.label === 'Resume' ? 'Future feature' : 'Not recorded')}</span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <section>
              <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Monthly attendance history</h3>
              <div className="overflow-hidden rounded-xl border border-slate-200">
                {monthRows.map((entry) => (
                  <div key={entry.date} className="grid grid-cols-4 gap-2 border-b border-slate-100 px-3 py-2 text-[11px] last:border-0">
                    <span className="font-medium text-slate-700">{entry.date}</span>
                    <span className="text-slate-500">{formatTime12Hour(entry.loginTime, '—')} / {formatTime12Hour(entry.logoutTime, '—')}</span>
                    <span className="text-slate-500">{attendanceService.formatWorkingHours(entry.workingMinutes)}</span>
                    <span className="font-semibold text-slate-700">{entry.status}</span>
                  </div>
                ))}
                {monthRows.length === 0 && <p className="p-5 text-center text-xs text-slate-500">No attendance history for this month.</p>}
              </div>
            </section>
          )}
        </div>
        <div className="flex justify-end border-t border-slate-200 p-4">
          <button type="button" onClick={() => onCorrect(row)} disabled={row.status === 'On Leave' || row.status === 'Weekend' || row.status === 'Holiday'} className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            Correct Attendance
          </button>
        </div>
      </aside>
    </div>
  );
};

interface CorrectionModalProps {
  row: AttendanceRow;
  onClose: () => void;
  onSave: (row: AttendanceRow, times: { morningClockIn: string; afternoonClockIn: string; afternoonClockOut: string; eveningClockOut: string }, reason: string) => void;
}

const CorrectionModal: React.FC<CorrectionModalProps> = ({ row, onClose, onSave }) => {
  const [morningClockIn, setMorningClockIn] = useState(toTimeInputHHMM(row.loginTime));
  const [afternoonClockIn, setAfternoonClockIn] = useState(toTimeInputHHMM(row.afternoonClockIn));
  const [afternoonClockOut, setAfternoonClockOut] = useState(toTimeInputHHMM(row.afternoonClockOut));
  const [eveningClockOut, setEveningClockOut] = useState(toTimeInputHHMM(row.logoutTime));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [correctionTiming, setCorrectionTiming] = useState<NonNullable<AttendanceRow['correctionTiming']> | null>(null);
  const [timingLoading, setTimingLoading] = useState(true);
  const [timingError, setTimingError] = useState('');

  useEffect(() => {
    let active = true;
    setTimingLoading(true);
    setTimingError('');
    void attendanceService.fetchCorrectionTiming(row.employee.id)
      .then((timing) => {
        if (active) setCorrectionTiming(timing);
      })
      .catch((err: any) => {
        if (active) setTimingError(err?.response?.data?.message || err?.message || 'Unable to load saved branch attendance timings.');
      })
      .finally(() => {
        if (active) setTimingLoading(false);
      });
    return () => {
      active = false;
    };
  }, [row.employee.id]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (timingLoading || timingError || !correctionTiming) {
      setError(timingError || 'Attendance timings are still loading. Try again after the configuration is available.');
      return;
    }
    if (!reason.trim() || ![morningClockIn, afternoonClockIn, afternoonClockOut, eveningClockOut].some(Boolean)) {
      setError('Enter at least one corrected attendance time and a reason.');
      return;
    }
    if (afternoonClockIn && !morningClockIn && row.shiftType !== 'Afternoon') {
      setError('Morning Clock-In is required before Afternoon Clock-In.');
      return;
    }
    if (afternoonClockOut && (!afternoonClockIn || afternoonClockOut < afternoonClockIn)) {
      setError('Afternoon Clock-Out must follow Afternoon Clock-In.');
      return;
    }
    if (eveningClockOut && (!afternoonClockOut || eveningClockOut < afternoonClockOut)) {
      setError('Evening Clock-Out must follow Afternoon Clock-Out.');
      return;
    }
    onSave(row, { morningClockIn, afternoonClockIn, afternoonClockOut, eveningClockOut }, reason.trim());
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <form onSubmit={handleSubmit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Correct Attendance</h2>
            <p className="mt-1 text-xs text-slate-500">{row.employee.firstName} {row.employee.lastName} · {row.date}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close correction form" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold text-slate-700">
            Morning Clock-In
            <span className="ml-1 font-normal text-slate-500">{timingLoading ? '(Loading saved timing...)' : timingError ? '(Timing configuration unavailable)' : `(Expected: ${correctionTiming?.morningClockIn.start}–${correctionTiming?.morningClockIn.end})`}</span>
            <input type="time" value={morningClockIn} onChange={(event) => setMorningClockIn(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Evening Clock-Out
            <span className="ml-1 font-normal text-slate-500">{timingLoading ? '(Loading saved timing...)' : timingError ? '(Timing configuration unavailable)' : `(Expected: ${correctionTiming?.eveningClockOut.start}–${correctionTiming?.eveningClockOut.end})`}</span>
            <input type="time" value={eveningClockOut} onChange={(event) => setEveningClockOut(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Afternoon Clock-In
            <span className="ml-1 font-normal text-slate-500">{timingLoading ? '(Loading saved timing...)' : timingError ? '(Timing configuration unavailable)' : `(Expected: ${correctionTiming?.afternoonClockIn.start}–${correctionTiming?.afternoonClockIn.end})`}</span>
            <input type="time" value={afternoonClockIn} onChange={(event) => setAfternoonClockIn(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Afternoon Clock-Out
            <span className="ml-1 font-normal text-slate-500">{timingLoading ? '(Loading saved timing...)' : timingError ? '(Timing configuration unavailable)' : `(Expected: ${correctionTiming?.afternoonClockOut.start}–${correctionTiming?.afternoonClockOut.end})`}</span>
            <input type="time" value={afternoonClockOut} onChange={(event) => setAfternoonClockOut(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
        </div>
        <label className="block text-xs font-semibold text-slate-700">
          Correction Reason
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Explain why this attendance needs correction" />
        </label>
        {timingError && <p role="alert" className="text-xs font-medium text-rose-600">{timingError}</p>}
        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
          <button type="submit" disabled={timingLoading || Boolean(timingError) || !correctionTiming} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
            <Check className="h-4 w-4" /> Save Correction
          </button>
        </div>
      </form>
    </div>
  );
};

export const AdminAttendancePage: React.FC = () => {
  const [selectedDate, setSelectedDate] = useState(todayString);
  const [datePreset, setDatePreset] = useState<DatePreset>('today');
  const [customStartDate, setCustomStartDate] = useState(todayString);
  const [customEndDate, setCustomEndDate] = useState(todayString);
  const [activeSummary, setActiveSummary] = useState<AttendanceSummaryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [designationFilter, setDesignationFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<AttendanceStatus | ''>('');
  const [selectedDrawer, setSelectedDrawer] = useState<{ row: AttendanceRow; mode: DrawerMode } | null>(null);
  const [correctionRow, setCorrectionRow] = useState<AttendanceRow | null>(null);
  const [notice, setNotice] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [reportType, setReportType] = useState('daily');

  const resolvedBounds = useMemo(
    () => resolvePresetBounds(datePreset, selectedDate, customStartDate, customEndDate),
    [customEndDate, customStartDate, datePreset, selectedDate]
  );

  const dateRangeDisplay = useMemo(() => {
    const startFmt = formatDateDDMMMYYYY(resolvedBounds.startDate);
    const endFmt = formatDateDDMMMYYYY(resolvedBounds.endDate);
    const span =
      resolvedBounds.startDate === resolvedBounds.endDate ? startFmt : `${startFmt} to ${endFmt}`;
    return `${resolvedBounds.label} (${span})`;
  }, [resolvedBounds]);

  const {
    report,
    rows: reportRows,
    correctionRequests,
    loading,
    refresh,
  } = useAdminAttendanceReport({
    startDate: resolvedBounds.startDate,
    endDate: resolvedBounds.endDate,
    dateRangeLabel: resolvedBounds.label,
    department: departmentFilter,
    designation: designationFilter,
    status: statusFilter,
    search: searchQuery,
    reportType,
    activeSummary,
  });

  const pendingCorrections = useMemo(
    () => correctionRequests.filter((request) => request.status === 'Pending'),
    [correctionRequests]
  );

  const metrics = useMemo<AttendanceSummaryMetric[]>(() => {
    const summary = report?.scopeSummary;
    const totalEmployees = summary?.totalEmployees ?? 0;
    const totalRecords = summary?.totalRecords ?? 0;
    const isSingleDay = resolvedBounds.startDate === resolvedBounds.endDate;
    const denominator = Math.max(totalRecords, totalEmployees);

    const definitions: Array<{
      key: AttendanceSummaryFilter;
      label: string;
      count: number;
      description: string;
    }> = [
      {
        key: 'all',
        label: 'Total Employees',
        count: totalEmployees,
        description: isSingleDay
          ? 'Active employee roster'
          : `${totalRecords} records in period`,
      },
      {
        key: 'present',
        label: isSingleDay ? 'Present' : 'Present Records',
        count: summary?.present ?? 0,
        description: 'Checked in on time',
      },
      {
        key: 'late',
        label: isSingleDay ? 'Late Employees' : 'Late Arrivals',
        count: summary?.late ?? 0,
        description: 'Checked in after 9:45 AM',
      },
      {
        key: 'absent',
        label: isSingleDay ? 'Absent Employees' : 'Absent Records',
        count: summary?.absent ?? 0,
        description: 'No login by 11:00 AM',
      },
      {
        key: 'leave',
        label: isSingleDay ? 'Employees On Leave' : 'Leave Records',
        count: summary?.leave ?? 0,
        description: 'Approved leave in range',
      },
      {
        key: 'half-day',
        label: isSingleDay ? 'Half Day Employees' : 'Half Day Records',
        count: summary?.halfDay ?? 0,
        description: '4h 30m – 8h 59m worked',
      },
      {
        key: 'not-logged-in',
        label: 'Not Checked In',
        count: summary?.notLoggedIn ?? 0,
        description: 'No clock-in recorded yet',
      },
      {
        key: 'corrections',
        label: 'Correction Requests',
        count: pendingCorrections.length,
        description: 'Awaiting admin review',
      },
    ];
    return definitions.map((item) => ({
      ...item,
      percentage:
        item.key === 'all'
          ? totalEmployees
            ? 100
            : 0
          : percentOf(item.count, denominator),
    }));
  }, [pendingCorrections.length, report?.scopeSummary, resolvedBounds.endDate, resolvedBounds.startDate]);

  const departments = useMemo(() => {
    const dynamic = report?.departmentBreakdown?.map((d) => d.department) ?? [];
    return Array.from(new Set([...ATTENDANCE_DEPARTMENTS, ...dynamic])).sort();
  }, [report?.departmentBreakdown]);

  const designations = useMemo(
    () =>
      report?.designations && report.designations.length > 0
        ? report.designations
        : Array.from(new Set(reportRows.map((row) => row.employee.designation))).sort(),
    [report?.designations, reportRows]
  );

  const handleSelectDate = (date: string) => {
    setSelectedDate(date);
    setDatePreset(date === todayString() ? 'today' : 'date');
    setActiveSummary('all');
  };

  const handleQuickFilter = (
    filter: 'today' | 'yesterday' | 'week' | 'month' | 'last-month' | 'custom'
  ) => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    if (filter === 'yesterday') {
      const y = new Date(today);
      y.setDate(today.getDate() - 1);
      setSelectedDate(toISODate(y));
    } else {
      setSelectedDate(toISODate(today));
    }
    if (filter === 'custom') {
      if (!customStartDate) setCustomStartDate(toISODate(today));
      if (!customEndDate) setCustomEndDate(toISODate(today));
    }
    setDatePreset(filter);
    setActiveSummary('all');
  };

  const resetFilters = () => {
    const today = todayString();
    setSearchQuery('');
    setDepartmentFilter('');
    setDesignationFilter('');
    setStatusFilter('');
    setReportType('daily');
    setDatePreset('today');
    setSelectedDate(today);
    setCustomStartDate(today);
    setCustomEndDate(today);
    setActiveSummary('all');
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const filename = await downloadAdminAttendancePdf({
        startDate: resolvedBounds.startDate,
        endDate: resolvedBounds.endDate,
        dateRangeLabel: resolvedBounds.label,
        department: departmentFilter || undefined,
        designation: designationFilter || undefined,
        status: statusFilter || undefined,
        search: searchQuery.trim() || undefined,
        reportType: reportType || undefined,
        activeSummary: activeSummary || 'all',
      });
      showNotice(`Attendance PDF exported (${filename}).`);
    } catch (err) {
      showNotice(extractApiError(err, 'Failed to export Attendance PDF report.'));
    } finally {
      setExportingPdf(false);
    }
  };

  const showNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3500);
  };

  const exportRows = async (format: 'csv' | 'excel') => {
    const formattedRows = reportRows.map((row) => ({
      date: row.date,
      employeeId: row.employee.employeeId,
      employeeName: `${row.employee.firstName} ${row.employee.lastName}`,
      department: row.employee.department,
      designation: row.employee.designation,
      loginTime: formatTime12Hour(row.loginTime, '-'),
      logoutTime: formatTime12Hour(row.logoutTime, '-'),
      workingMinutes: row.workingMinutes,
      lateMinutes: row.lateMinutes,
      status: row.status,
    }));

    if (format === 'excel') {
      try {
        const res = await apiClient.post(
          '/attendance/admin/export',
          { rows: formattedRows },
          { responseType: 'blob' }
        );
        const url = URL.createObjectURL(new Blob([res.data]));
        const link = document.createElement('a');
        link.href = url;
        link.download = `attendance-${reportType}-${selectedDate}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        showNotice('Attendance Excel (.xlsx) report exported.');
        return;
      } catch {
        // Fallback to formatted UTF-8 BOM CSV if backend is unreachable
      }
    }

    const headers = ['Date', 'Employee ID', 'Employee Name', 'Department', 'Designation', 'Clock In', 'Clock Out', 'Working Hours', 'Late Duration', 'Status'];
    const lines = reportRows.map((row) => {
      const workingDisplay =
        row.loginTime && !row.logoutTime && row.status !== 'Absent'
          ? 'In Progress'
          : formatWorkingDuration(row.workingMinutes, 0, '-');
      return [
        formatDateDisplay(row.date),
        row.employee.employeeId,
        `${row.employee.firstName} ${row.employee.lastName}`,
        row.employee.department,
        row.employee.designation,
        formatTime12Hour(row.loginTime, '-'),
        formatTime12Hour(row.logoutTime, '-'),
        workingDisplay,
        formatLateDuration(row.lateMinutes),
        row.status,
      ];
    });
    const escape = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [headers, ...lines].map((line) => line.map(escape).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-${reportType}-${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showNotice(`${format === 'excel' ? 'Excel-compatible CSV' : 'CSV'} report exported.`);
  };

  const handleCorrectAttendance = async (
    row: AttendanceRow,
    times: { morningClockIn: string; afternoonClockIn: string; afternoonClockOut: string; eveningClockOut: string },
    reason: string
  ) => {
    try {
      // 1. Sync directly to backend database
      await apiClient.post('/attendance/admin/correct', {
        employee_id: Number(row.employee.id),
        date: row.date,
        morning_clock_in: times.morningClockIn,
        afternoon_clock_in: times.afternoonClockIn,
        afternoon_clock_out: times.afternoonClockOut,
        evening_clock_out: times.eveningClockOut,
        reason,
      });

      // 2. Also update local attendance service state in 12-hour format and re-sync backend
      attendanceService.correctAttendance(
        row.employee.id,
        row.date,
        times.morningClockIn ? formatTime12Hour(times.morningClockIn, times.morningClockIn) : '',
        times.eveningClockOut ? formatTime12Hour(times.eveningClockOut, times.eveningClockOut) : '',
        reason
      );
      await Promise.all([
        attendanceService.syncFromBackend(
          selectedDate,
          resolvedBounds.startDate,
          resolvedBounds.endDate
        ),
        attendanceService.syncCorrectionsFromBackend(),
      ]);
      await refresh();

      setCorrectionRow(null);
      setSelectedDrawer(null);
      showNotice('Attendance correction was applied and synced to database.');
    } catch (err) {
      showNotice(extractApiError(err, 'Failed to save attendance correction to database.'));
    }
  };

  const handleApproveCorrection = async (request: AttendanceCorrectionRequest) => {
    try {
      if (typeof request.id === 'number' || !isNaN(Number(request.id))) {
        await apiClient.patch(`/attendance-corrections/${request.id}/approve`);
      }
      attendanceService.approveCorrection(String(request.id));
      await Promise.all([
        attendanceService.syncFromBackend(
          selectedDate,
          resolvedBounds.startDate,
          resolvedBounds.endDate
        ),
        attendanceService.syncCorrectionsFromBackend(),
      ]);
      await refresh();
      showNotice('Correction approved and attendance updated in database.');
    } catch (err) {
      showNotice(extractApiError(err, 'Failed to approve correction in database.'));
    }
  };

  const handleRejectCorrection = async (request: AttendanceCorrectionRequest) => {
    try {
      if (typeof request.id === 'number' || !isNaN(Number(request.id))) {
        await apiClient.patch(`/attendance-corrections/${request.id}/reject`, {
          rejection_reason: 'Admin rejected request',
        });
      }
      attendanceService.rejectCorrection(String(request.id));
      await attendanceService.syncCorrectionsFromBackend();
      showNotice('Correction request rejected.');
    } catch (err) {
      showNotice(extractApiError(err, 'Failed to reject correction in database.'));
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {notice && (
        <div role="status" className="fixed right-5 top-20 z-[70] flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-3 text-xs font-semibold text-slate-800 shadow-lg">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />{notice}
        </div>
      )}

      <header className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-blue-700">
            <ShieldCheck className="h-3.5 w-3.5" /> Admin Workspace
          </div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Attendance Management</h1>
          <p className="mt-1 max-w-2xl text-xs text-slate-500">
            Monitor daily attendance, review exceptions, and manage employee time records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm">
            <FileClock className="h-4 w-4 text-blue-600" />
            Report
            <select
              value={reportType}
              onChange={(event) => {
                const nextReportType = event.target.value;
                setReportType(nextReportType);
                if (nextReportType === 'daily') setDatePreset('today');
                else if (nextReportType === 'weekly') setDatePreset('week');
                else if (nextReportType === 'monthly') setDatePreset('month');
              }}
              className="bg-transparent text-xs font-semibold text-slate-800 outline-none"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="department">Department</option>
              <option value="employee">Employee</option>
              <option value="late">Late Arrival</option>
              <option value="absent">Absent</option>
              <option value="hours">Working Hours</option>
            </select>
          </label>
          <button type="button" onClick={() => exportRows('excel')} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            Excel CSV
          </button>
          <button type="button" onClick={() => exportRows('csv')} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
            <span className="inline-flex items-center gap-1.5"><Download className="h-3.5 w-3.5" /> CSV</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exportingPdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {exportingPdf ? 'Exporting PDF...' : 'Export PDF'}
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-xs shadow-sm">
        <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-800">
          <CalendarDays className="h-4 w-4 text-blue-600" />
          <span className="text-slate-900">Attendance Report</span>
          <span className="text-slate-400">·</span>
          <span className="font-bold text-blue-800">Date Range: {dateRangeDisplay}</span>
        </div>
        <span className="text-[11px] font-medium text-slate-600">
          {loading ? 'Refreshing live records...' : `${reportRows.length} attendance ${reportRows.length === 1 ? 'record' : 'records'} shown`}
        </span>
      </div>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8">
        {metrics.map((metric, index) => {
          const iconAndColor = [
            [Users, 'bg-blue-50 text-blue-700'],
            [UserCheck, 'bg-emerald-50 text-emerald-700'],
            [Clock3, 'bg-orange-50 text-orange-700'],
            [UserMinus, 'bg-rose-50 text-rose-700'],
            [CalendarDays, 'bg-purple-50 text-purple-700'],
            [Activity, 'bg-amber-50 text-amber-700'],
            [Clock3, 'bg-slate-100 text-slate-700'],
            [FileClock, 'bg-indigo-50 text-indigo-700'],
          ] as const;
          const [Icon, color] = iconAndColor[index];
          return (
            <AttendanceStatsCard
              key={metric.key}
              metric={metric}
              icon={Icon}
              color={color}
              active={activeSummary === metric.key}
              onClick={() => setActiveSummary(metric.key)}
            />
          );
        })}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <label className="relative min-w-56 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search name, employee ID, email, department, designation..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex">
            <input type="date" value={selectedDate} onChange={(event) => event.target.value && handleSelectDate(event.target.value)} aria-label="Attendance date" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700" />
            <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)} aria-label="Department filter" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              <option value="">All Departments</option>
              {departments.map((department) => <option key={department}>{department}</option>)}
            </select>
            <select value={designationFilter} onChange={(event) => setDesignationFilter(event.target.value)} aria-label="Designation filter" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              <option value="">All Designations</option>
              {designations.map((designation) => <option key={designation}>{designation}</option>)}
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as AttendanceStatus | '')} aria-label="Attendance status filter" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              <option value="">All Statuses</option>
              {['Present', 'Late', 'Half Day', 'On Leave', 'Absent', 'Work From Home', 'Holiday', 'Weekend', 'Not Logged In'].map((status) => <option key={status}>{status}</option>)}
            </select>
            <select
              value={datePreset}
              onChange={(event) => {
                const next = event.target.value as DatePreset;
                if (next === 'date') {
                  setDatePreset('date');
                } else if (next === 'year') {
                  setDatePreset('year');
                } else {
                  handleQuickFilter(next as 'today' | 'yesterday' | 'week' | 'month' | 'last-month' | 'custom');
                }
              }}
              aria-label="Date range"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="week">This Week</option>
              <option value="month">This Month</option>
              <option value="last-month">Last Month</option>
              <option value="custom">Custom Range</option>
              <option value="year">This Year</option>
              {datePreset === 'date' && <option value="date">Selected Date</option>}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => { setActiveSummary('all'); void refresh(); }} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700">
              <Filter className="h-3.5 w-3.5" /> Apply Filters
            </button>
            <button type="button" onClick={resetFilters} aria-label="Reset filters" className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50">
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>
        {datePreset === 'custom' && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
            <span className="font-semibold text-slate-700">Custom Date Range:</span>
            <label className="flex items-center gap-2 text-slate-600">
              From
              <input
                type="date"
                value={customStartDate}
                onChange={(event) => event.target.value && setCustomStartDate(event.target.value)}
                aria-label="Custom start date"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              />
            </label>
            <label className="flex items-center gap-2 text-slate-600">
              To
              <input
                type="date"
                value={customEndDate}
                onChange={(event) => event.target.value && setCustomEndDate(event.target.value)}
                aria-label="Custom end date"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              />
            </label>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="mr-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Quick filters</span>
          {[
            ['Today', 'today'],
            ['Yesterday', 'yesterday'],
            ['This Week', 'week'],
            ['This Month', 'month'],
            ['Last Month', 'last-month'],
            ['Custom Date', 'custom'],
          ].map(([label, key]) => {
            const active = datePreset === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() =>
                  handleQuickFilter(
                    key as 'today' | 'yesterday' | 'week' | 'month' | 'last-month' | 'custom'
                  )
                }
                className={`rounded-full border px-3 py-1 text-[10px] font-semibold transition ${
                  active
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 text-slate-600 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700'
                }`}
              >
                {label}
              </button>
            );
          })}
          <span className="ml-auto text-[10px] font-medium text-slate-500">
            Date Range: {dateRangeDisplay}
          </span>
        </div>
      </section>

      <AttendanceMetricWidget
        rows={reportRows}
        departmentBreakdown={report?.departmentBreakdown}
        activeDepartment={departmentFilter}
        onSelectDepartment={setDepartmentFilter}
      />

      {activeSummary === 'corrections' && (
        <section className="rounded-2xl border border-indigo-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <FileClock className="h-4 w-4 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">Pending Correction Requests</h2>
            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">{pendingCorrections.length}</span>
          </div>
          {pendingCorrections.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500">No attendance correction requests are awaiting review.</p>
          ) : (
            <div className="space-y-2">
              {pendingCorrections.map((request) => {
                const employee = employeeService.getEmployeeById(request.employeeKey);
                return (
                  <div key={request.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-bold text-slate-900">{employee ? `${employee.firstName} ${employee.lastName}` : request.employeeKey} · {request.date}</p>
                      <p className="mt-1 text-[11px] text-slate-500">Morning: {formatTime12Hour(request.morningClockIn || request.loginTime, '—')} · Afternoon In: {formatTime12Hour(request.afternoonClockIn, '—')} · Afternoon Out: {formatTime12Hour(request.afternoonClockOut, '—')} · Evening: {formatTime12Hour(request.eveningClockOut || request.logoutTime, '—')}</p>
                      <p className="mt-1 text-[11px] text-slate-600">{request.reason}</p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => handleApproveCorrection(request)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700">Approve</button>
                      <button type="button" onClick={() => handleRejectCorrection(request)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-bold text-rose-700 hover:bg-rose-50">Reject</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Attendance Register</h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {reportRows.length} records · refreshed every {OFFICE_POLICY.liveRefreshMilliseconds / 1000}s
            </p>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Online</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-400" />Offline</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-orange-500" />Late</span>
          </div>
        </div>
        <AttendanceTable
          rows={reportRows}
          onViewDetails={(row) => setSelectedDrawer({ row, mode: 'details' })}
          onCorrect={(row) => setCorrectionRow(row)}
          onViewHistory={(row) => setSelectedDrawer({ row, mode: 'history' })}
        />
      </section>

      {selectedDrawer && (
        <AttendanceDrawer
          row={selectedDrawer.row}
          mode={selectedDrawer.mode}
          onClose={() => setSelectedDrawer(null)}
          onCorrect={(row) => {
            setSelectedDrawer(null);
            setCorrectionRow(row);
          }}
        />
      )}
      {correctionRow && (
        <CorrectionModal
          row={correctionRow}
          onClose={() => setCorrectionRow(null)}
          onSave={handleCorrectAttendance}
        />
      )}
    </div>
  );
};

export default AdminAttendancePage;
