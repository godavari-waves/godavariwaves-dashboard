import { generateCorporatePdfBuffer, PdfTableColumn } from './corporatePdf.util';

export interface AttendancePdfRow {
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  attendanceDate: string;
  checkInTime: string;
  checkOutTime: string;
  workingHours: string;
  status: string;
  lateMinutes: number;
  remarks: string;
}

export interface AttendancePdfPayload {
  companyName: string;
  reportTitle: string;
  dateRangeText: string;
  generatedDateTime: string;
  generatedBy: string;
  activeFilterNote?: string;
  summary: {
    totalEmployees: number;
    present: number;
    absent: number;
    late: number;
    halfDay: number;
    leave: number;
  };
  rows: AttendancePdfRow[];
}

const ATTENDANCE_COLUMNS: PdfTableColumn[] = [
  { key: 'employeeCode', label: 'Employee ID', width: 58, align: 'left', isBold: true },
  { key: 'employeeName', label: 'Employee Name', width: 96, align: 'left', isBold: true },
  { key: 'department', label: 'Department', width: 72, align: 'left' },
  { key: 'designation', label: 'Designation', width: 76, align: 'left' },
  { key: 'attendanceDate', label: 'Attendance Date', width: 76, align: 'center' },
  { key: 'checkInTime', label: 'Check-In', width: 54, align: 'center' },
  { key: 'checkOutTime', label: 'Check-Out', width: 54, align: 'center' },
  { key: 'workingHours', label: 'Working Hours', width: 74, align: 'center' },
  { key: 'status', label: 'Status', width: 64, align: 'center', isStatus: true },
  { key: 'lateMinutesText', label: 'Late Mins', width: 50, align: 'right', highlightNonZero: true },
  { key: 'remarks', label: 'Remarks', width: 112, align: 'left' },
];

export const generateAttendancePdfBuffer = async (
  payload: AttendancePdfPayload
): Promise<Buffer> => {
  const summaryLine = [
    `Total Employees: ${payload.summary.totalEmployees}`,
    `Present: ${payload.summary.present}`,
    `Absent: ${payload.summary.absent}`,
    `Late: ${payload.summary.late}`,
    `Half Day: ${payload.summary.halfDay}`,
    `Leave: ${payload.summary.leave}`,
  ].join('   |   ');

  const mappedRows = payload.rows.map((row) => ({
    ...row,
    lateMinutesText: `${Math.max(0, Number(row.lateMinutes || 0))} mins`,
  }));

  return generateCorporatePdfBuffer({
    companyName: payload.companyName,
    reportTitle: payload.reportTitle,
    subtitleText: `Date Range: ${payload.dateRangeText}`,
    generatedDateTime: payload.generatedDateTime,
    generatedBy: payload.generatedBy,
    exportedCount: payload.rows.length,
    summaryLine,
    activeFilterNote: payload.activeFilterNote,
    emptyMessage: 'No attendance records match the selected date range and filters.',
    columns: ATTENDANCE_COLUMNS,
    rows: mappedRows,
  });
};
