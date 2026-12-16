import { Employee } from '../../Employee/types/employee.types';

export type AttendanceStatus =
  | 'Present'
  | 'Present (Afternoon Shift)'
  | 'Late'
  | 'Half Day'
  | 'On Leave'
  | 'Absent'
  | 'Work From Home'
  | 'Holiday'
  | 'Weekend'
  | 'Not Logged In';

export type CorrectionStatus = 'Pending' | 'Approved' | 'Rejected';

export type AttendanceSummaryFilter =
  | 'all'
  | 'present'
  | 'late'
  | 'absent'
  | 'leave'
  | 'half-day'
  | 'not-logged-in'
  | 'corrections';

export interface AttendanceRecord {
  afternoonClockIn?: string | null;
  afternoonClockOut?: string | null;
  id: string;
  employeeKey: string;
  date: string;
  loginTime: string | null;
  logoutTime: string | null;
  workingMinutes: number;
  lateMinutes: number;
  lateDuration?: string;
  status: AttendanceStatus;
  updatedAt: string;
}

export interface AttendanceRow {
  shiftType?: 'Morning' | 'Afternoon';
  correctionTiming?: {
    morningClockIn: { start: string; end: string };
    afternoonClockIn: { start: string; end: string };
    afternoonClockOut: { start: string; end: string };
    eveningClockOut: { start: string; end: string };
  } | null;
  afternoonClockIn?: string | null;
  afternoonClockOut?: string | null;
  employee: Employee;
  date: string;
  dateFormatted?: string;
  loginTime: string | null;
  logoutTime: string | null;
  workingMinutes: number;
  workingHoursText?: string;
  workingTimerStartedAt?: string | null;
  lateMinutes: number;
  lateDuration?: string;
  status: AttendanceStatus;
  remarks?: string;
  isOnline: boolean;
  hasPendingCorrection?: boolean;
}

export interface DepartmentBreakdownItem {
  department: string;
  total: number;
  present: number;
  late: number;
  absent: number;
  leave: number;
  halfDay: number;
}

export interface AttendanceReportSummary {
  totalEmployees: number;
  totalRecords: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  leave: number;
  notLoggedIn: number;
  pendingCorrections: number;
  totalWorkingMinutes: number;
}

export interface AdminAttendanceReportResponse {
  companyName: string;
  dateRange: {
    startDate: string;
    endDate: string;
    label: string;
    formattedSpan: string;
    dateRangeText: string;
  };
  scopeSummary: AttendanceReportSummary;
  filteredSummary: AttendanceReportSummary;
  departmentBreakdown: DepartmentBreakdownItem[];
  designations: string[];
  rows: AttendanceRow[];
}

export interface AttendanceCorrectionRequest {
  id: string;
  employeeKey: string;
  date: string;
  loginTime: string | null;
  logoutTime: string | null;
  morningClockIn?: string | null;
  afternoonClockIn?: string | null;
  afternoonClockOut?: string | null;
  eveningClockOut?: string | null;
  reason: string;
  status: CorrectionStatus;
  submittedAt: string;
  reviewedAt?: string;
}

export interface AttendanceSummaryMetric {
  key: AttendanceSummaryFilter;
  label: string;
  count: number;
  description: string;
  percentage: number;
}
