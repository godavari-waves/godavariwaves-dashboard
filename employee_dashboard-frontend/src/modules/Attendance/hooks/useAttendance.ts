import { useCallback, useEffect, useState } from 'react';
import { OFFICE_POLICY } from '../constants/attendance.constants';
import { attendanceService } from '../services/attendance.service';
import employeeService from '../../Employee/services/employee.service';
import leaveService from '../../LeaveManagement/services/leave.service';
import {
  AdminAttendanceReportResponse,
  AttendanceCorrectionRequest,
  AttendanceRow,
} from '../types/attendance.types';

export const useAttendance = (date: string, startDate?: string, endDate?: string) => {
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);

  const refresh = useCallback(() => {
    setRows(attendanceService.getAttendanceForDate(date));
    setCorrectionRequests(attendanceService.getCorrectionRequests());
  }, [date]);

  useEffect(() => {
    const syncAll = () => {
      void employeeService.syncFromBackend().catch(() => {});
      void leaveService.syncFromBackend().catch(() => {});
      void attendanceService.syncFromBackend(date, startDate, endDate).catch(() => {});
      void attendanceService.syncCorrectionsFromBackend().catch(() => {});
    };

    syncAll();
    refresh();
    const unsubscribe = attendanceService.subscribe(refresh);
    const syncNow = () => {
      syncAll();
      refresh();
    };
    window.addEventListener('gw:hrms-sync', syncNow);
    window.addEventListener('focus', syncNow);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(() => {
      void attendanceService.syncFromBackend(date, startDate, endDate).catch(() => {});
      void attendanceService.syncCorrectionsFromBackend().catch(() => {});
      refresh();
    }, OFFICE_POLICY.liveRefreshMilliseconds);

    return () => {
      unsubscribe();
      window.removeEventListener('gw:hrms-sync', syncNow);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [date, startDate, endDate, refresh]);

  return {
    rows,
    correctionRequests,
    refresh,
  };
};

export interface AdminAttendanceReportFilters {
  startDate: string;
  endDate: string;
  dateRangeLabel: string;
  department: string;
  designation: string;
  status: string;
  search: string;
  reportType: string;
  activeSummary: string;
}

export const useAdminAttendanceReport = (filters: AdminAttendanceReportFilters) => {
  const [report, setReport] = useState<AdminAttendanceReportResponse | null>(null);
  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const {
    startDate,
    endDate,
    dateRangeLabel,
    department,
    designation,
    status,
    search,
    reportType,
    activeSummary,
  } = filters;

  const fetchLive = useCallback(async () => {
    setLoading(true);
    try {
      const [liveReport, corrections] = await Promise.all([
        attendanceService.fetchAdminReport({
          startDate,
          endDate,
          dateRangeLabel,
          department,
          designation,
          status,
          search,
          reportType,
          activeSummary,
        }),
        attendanceService.syncCorrectionsFromBackend(),
      ]);
      setReport(liveReport);
      setCorrectionRequests(corrections);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Unable to fetch attendance records from server.');
    } finally {
      setLoading(false);
    }
  }, [
    startDate,
    endDate,
    dateRangeLabel,
    department,
    designation,
    status,
    search,
    reportType,
    activeSummary,
  ]);

  useEffect(() => {
    void fetchLive();

    const syncNow = () => {
      void fetchLive();
    };
    window.addEventListener('gw:hrms-sync', syncNow);
    window.addEventListener('focus', syncNow);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncNow();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(syncNow, OFFICE_POLICY.liveRefreshMilliseconds);

    return () => {
      window.removeEventListener('gw:hrms-sync', syncNow);
      window.removeEventListener('focus', syncNow);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [fetchLive]);

  return {
    report,
    rows: report?.rows ?? [],
    correctionRequests,
    loading,
    error,
    refresh: fetchLive,
  };
};
