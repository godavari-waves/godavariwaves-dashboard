import { useCallback, useEffect, useState } from 'react';
import { OFFICE_POLICY } from '../constants/attendance.constants';
import { attendanceService } from '../services/attendance.service';
import employeeService from '../../Employee/services/employee.service';
import leaveService from '../../LeaveManagement/services/leave.service';
import { AttendanceCorrectionRequest, AttendanceRow } from '../types/attendance.types';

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
    const timer = window.setInterval(() => {
      void attendanceService.syncFromBackend(date, startDate, endDate).catch(() => {});
      void attendanceService.syncCorrectionsFromBackend().catch(() => {});
      refresh();
    }, OFFICE_POLICY.liveRefreshMilliseconds);

    return () => {
      unsubscribe();
      window.removeEventListener('gw:hrms-sync', syncNow);
      window.clearInterval(timer);
    };
  }, [date, startDate, endDate, refresh]);

  return {
    rows,
    correctionRequests,
    refresh,
  };
};