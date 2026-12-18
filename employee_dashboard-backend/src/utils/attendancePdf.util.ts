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

export interface SuperAdminMonthlyAttendancePdfRow {
  employeeId: string;
  employeeName: string;
  branch: string;
  department: string;
  morningIn: string;
  afternoonIn: string;
  afternoonOut: string;
  eveningOut: string;
  workingHours: string;
  lateDuration: string;
  presentDays: number;
  absentDays: number;
  casualLeave: number;
  lop: number;
  status: string;
}

const SUPER_ADMIN_MONTHLY_COLUMNS: PdfTableColumn[] = [
  { key: 'employeeId', label: 'Employee ID', width: 58, align: 'left', isBold: true },
  { key: 'employeeName', label: 'Employee Name', width: 92, align: 'left', isBold: true },
  { key: 'branch', label: 'Branch', width: 68, align: 'left' },
  { key: 'department', label: 'Department', width: 68, align: 'left' },
  { key: 'morningIn', label: 'Morning In', width: 68, align: 'center' },
  { key: 'afternoonIn', label: 'Afternoon In', width: 68, align: 'center' },
  { key: 'afternoonOut', label: 'Afternoon Out', width: 68, align: 'center' },
  { key: 'eveningOut', label: 'Evening Out', width: 68, align: 'center' },
  { key: 'workingHours', label: 'Working Hours', width: 66, align: 'center' },
  { key: 'lateDuration', label: 'Late Duration', width: 66, align: 'center' },
  { key: 'presentDays', label: 'Present Days', width: 48, align: 'center' },
  { key: 'absentDays', label: 'Absent Days', width: 48, align: 'center' },
  { key: 'casualLeave', label: 'Casual Leave (CL)', width: 50, align: 'center' },
  { key: 'lop', label: 'Loss of Pay (LOP)', width: 50, align: 'center' },
  { key: 'status', label: 'Status', width: 70, align: 'center', isStatus: true },
];

export const generateSuperAdminMonthlyAttendancePdfBuffer = async (
  payload: {
    companyName: string;
    branchName: string;
    monthLabel: string;
    year: number;
    generatedDateTime: string;
    generatedBy: string;
    rows: SuperAdminMonthlyAttendancePdfRow[];
  }
): Promise<Buffer> => {
  const presentDays = payload.rows.reduce((sum, row) => sum + Number(row.presentDays || 0), 0);
  const absentDays = payload.rows.reduce((sum, row) => sum + Number(row.absentDays || 0), 0);
  const casualLeave = payload.rows.reduce((sum, row) => sum + Number(row.casualLeave || 0), 0);
  const lop = payload.rows.reduce((sum, row) => sum + Number(row.lop || 0), 0);

  return generateCorporatePdfBuffer({
    companyName: payload.companyName,
    reportTitle: 'Monthly Attendance Report',
    subtitleText: `Branch: ${payload.branchName}  |  Month: ${payload.monthLabel}  |  Year: ${payload.year}`,
    generatedDateTime: payload.generatedDateTime,
    generatedBy: payload.generatedBy,
    logoMode: 'icon',
    exportedCount: payload.rows.length,
    summaryLine: `Employees: ${payload.rows.length}   |   Present Days: ${presentDays}   |   Absent Days: ${absentDays}   |   CL: ${casualLeave}   |   LOP: ${lop}`,
    emptyMessage: 'No employees match the selected branch and month.',
    columns: SUPER_ADMIN_MONTHLY_COLUMNS,
    rows: payload.rows as unknown as Array<Record<string, unknown>>,
  });
};
