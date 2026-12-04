/**
 * Leave Export & Report Utilities
 * Enterprise HRMS Admin Leave Management Dashboard
 */

import { LeaveRequest } from '../types/leave.types';
import leaveService from '../services/leave.service';
import { formatDateDDMMMYYYY } from '../../../helpers/attendance.helper';
import { downloadCorporatePdf } from '../../../services/exportPdf.service';

const getLeaveBalanceExportText = (r: LeaveRequest): { used: string; remaining: string } => {
  if (r.monthlySummary) {
    return r.monthlySummary.isUnlimited
      ? { used: `Used: ${r.monthlySummary.emergencyUsed}`, remaining: 'Unlimited' }
      : {
          used: `${r.monthlySummary.usedCount} / ${r.monthlySummary.monthlyLimit ?? 0}`,
          remaining: `${r.monthlySummary.remainingBalance ?? 0}`,
        };
  }
  const bal = leaveService.getEmployeeLeaveBalance(r.employeeId);
  if (r.leaveType === 'Casual Leave') {
    return { used: `${bal.casualLeaveUsedThisMonth} / 1`, remaining: `${bal.casualLeaveRemainingThisMonth}` };
  }
  if (r.leaveType === 'Sick Leave') {
    return { used: `${bal.sickLeaveUsedThisMonth} / 2`, remaining: `${bal.sickLeaveRemainingThisMonth}` };
  }
  return { used: `Used: ${bal.emergencyLeaveAnnualUsed}`, remaining: 'Unlimited' };
};

export const exportLeaveToExcel = (
  requests: LeaveRequest[],
  fileNamePrefix: string = 'Leave_Requests_Report'
): void => {
  const headers = [
    'Leave ID',
    'Employee ID',
    'Employee Name',
    'Department',
    'Designation',
    'Company Email',
    'Mobile Number',
    'Leave Type',
    'Start Date',
    'End Date',
    'Total Days',
    'Used Leave Count',
    'Remaining Leave Balance',
    'Applied Date',
    'Status',
    'Approved/Rejected By',
    'Decision Date',
    'Reason for Leave',
    'Rejection Reason / Notes',
    'Admin Override Applied',
  ];

  const rows = requests.map((r) => {
    const bal = getLeaveBalanceExportText(r);
    return [
      `"${r.id}"`,
      `"${r.employeeId}"`,
      `"${r.employeeName}"`,
      `"${r.department}"`,
      `"${r.designation}"`,
      `"${r.companyEmail}"`,
      `"${r.mobileNumber}"`,
      `"${r.leaveType}"`,
      `"${r.startDate}"`,
      `"${r.endDate}"`,
      r.totalDays,
      `"${bal.used}"`,
      `"${bal.remaining}"`,
      `"${r.appliedDate}"`,
      `"${r.status}"`,
      `"${r.approvedBy || r.rejectedBy || '-'}"`,
      `"${r.approvedAt || r.rejectedAt || '-'}"`,
      `"${(r.reason || '').replace(/"/g, '""')}"`,
      `"${(r.rejectionReason || r.overrideReason || '').replace(/"/g, '""')}"`,
      `"${r.isOverridden ? 'YES' : 'NO'}"`,
    ];
  });

  const csvContent =
    '\uFEFF' +
    [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  const dateStr = new Date().toISOString().split('T')[0];
  link.setAttribute('download', `${fileNamePrefix}_${dateStr}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportLeaveToPDF = async (
  reportTitle: string,
  requests: LeaveRequest[]
): Promise<void> => {
  const totalDays = requests.reduce((sum, r) => sum + Number(r.totalDays || 0), 0);
  const approvedCount = requests.filter((r) => r.status === 'Approved').length;
  const pendingCount = requests.filter((r) => r.status === 'Pending').length;
  const rejectedCount = requests.filter((r) => r.status === 'Rejected').length;
  const today = new Date().toISOString().slice(0, 10);

  await downloadCorporatePdf({
    reportTitle,
    subtitleText: `Leave Requests & Balance Audit (${requests.length} ${requests.length === 1 ? 'Record' : 'Records'})`,
    filename: `leave-report-${today}.pdf`,
    summaryLine: [
      `Total Records: ${requests.length}`,
      `Total Leave Days: ${totalDays}`,
      `Approved: ${approvedCount}`,
      `Pending: ${pendingCount}`,
      `Rejected: ${rejectedCount}`,
    ].join('   |   '),
    emptyMessage: 'No leave requests match the selected filters.',
    columns: [
      { key: 'employeeId', label: 'Employee ID', width: 58, align: 'left', isBold: true },
      { key: 'employeeName', label: 'Employee Name', width: 92, align: 'left', isBold: true },
      { key: 'department', label: 'Department', width: 68, align: 'left' },
      { key: 'designation', label: 'Designation', width: 72, align: 'left' },
      { key: 'leaveType', label: 'Leave Type', width: 66, align: 'left' },
      { key: 'period', label: 'Leave Dates', width: 100, align: 'center' },
      { key: 'totalDays', label: 'Days', width: 42, align: 'center', isBold: true },
      { key: 'used', label: 'Used', width: 54, align: 'center' },
      { key: 'remaining', label: 'Remaining', width: 56, align: 'center' },
      { key: 'status', label: 'Status', width: 60, align: 'center', isStatus: true },
      { key: 'reviewedBy', label: 'Reviewed By', width: 78, align: 'left' },
    ],
    rows: requests.map((r) => {
      const bal = getLeaveBalanceExportText(r);
      const startFmt = formatDateDDMMMYYYY(r.startDate);
      const endFmt = formatDateDDMMMYYYY(r.endDate);
      return {
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        department: r.department,
        designation: r.designation,
        leaveType: r.leaveType,
        period: r.startDate === r.endDate ? startFmt : `${startFmt} to ${endFmt}`,
        totalDays: `${r.totalDays}d`,
        used: bal.used,
        remaining: bal.remaining,
        status: r.status,
        reviewedBy: r.approvedBy || r.rejectedBy || '-',
      };
    }),
  });
};
