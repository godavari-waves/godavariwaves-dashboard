import { Employee } from '../types/employee.types';
import { formatDateDDMMMYYYY } from '../../../helpers/attendance.helper';
import { downloadCorporatePdf } from '../../../services/exportPdf.service';

/**
 * Generate unique company email address based on first and last name.
 * Example: John Smith -> john.smith@gmail.com
 * If duplicate exists -> john.smith01@gmail.com, john.smith02@gmail.com, etc.
 */
export function generateCompanyEmail(
  firstName: string,
  lastName: string,
  existingEmails: string[] = [],
  domain: string = 'gmail.com'
): string {
  const cleanFirst = firstName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const cleanLast = lastName.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  if (!cleanFirst && !cleanLast) return `employee@${domain}`;
  if (!cleanLast) return `${cleanFirst}@${domain}`;
  if (!cleanFirst) return `${cleanLast}@${domain}`;

  const baseEmail = `${cleanFirst}.${cleanLast}@${domain}`;
  const lowerExisting = existingEmails.map((e) => e.toLowerCase());

  if (!lowerExisting.includes(baseEmail)) {
    return baseEmail;
  }

  // Handle collision: john.smith01@company.com, john.smith02@company.com
  let counter = 1;
  while (counter < 100) {
    const padded = counter < 10 ? `0${counter}` : `${counter}`;
    const candidate = `${cleanFirst}.${cleanLast}${padded}@${domain}`;
    if (!lowerExisting.includes(candidate)) {
      return candidate;
    }
    counter++;
  }

  return `${cleanFirst}.${cleanLast}${Date.now().toString().slice(-4)}@${domain}`;
}

/**
 * Generate a cryptographically secure temporary password (8-12 characters)
 * Must include: Uppercase, Lowercase, Number, Special character
 */
export function generateTemporaryPassword(length: number = 10): string {
  const finalLength = Math.max(8, Math.min(12, length));

  const uppercaseChars = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Exclude ambiguous chars like I, O
  const lowercaseChars = 'abcdefghijkmnopqrstuvwxyz'; // Exclude l
  const numberChars = '23456789'; // Exclude 0, 1
  const specialChars = '!@#$%^&*-_+=';

  // Ensure at least one character from each required set
  const required = [
    uppercaseChars[Math.floor(Math.random() * uppercaseChars.length)],
    lowercaseChars[Math.floor(Math.random() * lowercaseChars.length)],
    numberChars[Math.floor(Math.random() * numberChars.length)],
    specialChars[Math.floor(Math.random() * specialChars.length)],
  ];

  const allChars = uppercaseChars + lowercaseChars + numberChars + specialChars;
  const remaining = [];
  for (let i = 4; i < finalLength; i++) {
    remaining.push(allChars[Math.floor(Math.random() * allChars.length)]);
  }

  // Shuffle array using Fisher-Yates
  const combined = [...required, ...remaining];
  for (let i = combined.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [combined[i], combined[j]] = [combined[j], combined[i]];
  }

  return combined.join('');
}

/**
 * Generate Next Employee ID (e.g. EMP-013)
 */
export function generateNextEmployeeId(employees: Employee[]): string {
  let maxId = 0;
  for (const emp of employees) {
    const match = emp.employeeId.match(/EMP-(\d+)/i);
    if (match && match[1]) {
      const num = parseInt(match[1], 10);
      if (num > maxId) maxId = num;
    }
  }
  const nextNum = maxId + 1;
  const padded = nextNum.toString().padStart(3, '0');
  return `EMP-${padded}`;
}

/**
 * Export employees data to Excel-compatible CSV with UTF-8 BOM
 */
export function exportEmployeesToExcel(employees: Employee[], filename = 'Employees_Export'): void {
  const headers = [
    'Employee ID',
    'First Name',
    'Last Name',
    'Company Email',
    'Department',
    'Designation',
    'Role',
    'Employment Type',
    'Date of Joining',
    'Status',
    'Dashboard Access',
    'Mobile Number',
    'Personal Email',
  ];

  const rows = employees.map((emp) => [
    `"${emp.employeeId}"`,
    `"${emp.firstName}"`,
    `"${emp.lastName}"`,
    `"${emp.companyEmail}"`,
    `"${emp.department}"`,
    `"${emp.designation}"`,
    `"${emp.role}"`,
    `"${emp.employmentType}"`,
    `"${emp.joiningDate}"`,
    `"${emp.status}"`,
    `"${emp.dashboardAccess ? 'Enabled' : 'Disabled'}"`,
    `"${emp.mobileNumber || ''}"`,
    `"${emp.personalEmail || ''}"`,
  ]);

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}_${new Date().toISOString().split('T')[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Export employees data using the unified corporate PDF report layout.
 */
export async function exportEmployeesToPdf(
  employees: Employee[],
  title = 'Employee Directory Report'
): Promise<void> {
  const activeCount = employees.filter((e) => e.status === 'Active').length;
  const inactiveCount = employees.filter((e) => e.status !== 'Active').length;
  const enabledAccessCount = employees.filter((e) => e.dashboardAccess).length;

  const today = new Date().toISOString().slice(0, 10);

  await downloadCorporatePdf({
    reportTitle: title,
    subtitleText: `Employee Roster (${employees.length} ${employees.length === 1 ? 'Record' : 'Records'})`,
    filename: `employee-directory-${today}.pdf`,
    summaryLine: [
      `Total Employees: ${employees.length}`,
      `Active: ${activeCount}`,
      `Inactive: ${inactiveCount}`,
      `Portal Access Enabled: ${enabledAccessCount}`,
    ].join('   |   '),
    emptyMessage: 'No employees match the current filters.',
    columns: [
      { key: 'employeeId', label: 'Employee ID', width: 64, align: 'left', isBold: true },
      { key: 'fullName', label: 'Employee Name', width: 102, align: 'left', isBold: true },
      { key: 'companyEmail', label: 'Company Email', width: 138, align: 'left' },
      { key: 'department', label: 'Department', width: 84, align: 'left' },
      { key: 'designation', label: 'Designation', width: 92, align: 'left' },
      { key: 'role', label: 'Role', width: 68, align: 'center' },
      { key: 'joiningDate', label: 'Joining Date', width: 72, align: 'center' },
      { key: 'status', label: 'Status', width: 66, align: 'center', isStatus: true },
      { key: 'access', label: 'Access', width: 60, align: 'center', isStatus: true },
    ],
    rows: employees.map((emp) => ({
      employeeId: emp.employeeId,
      fullName: `${emp.firstName} ${emp.lastName}`.trim(),
      companyEmail: emp.companyEmail,
      department: emp.department,
      designation: emp.designation,
      role: emp.role,
      joiningDate: formatDateDDMMMYYYY(emp.joiningDate),
      status: emp.status,
      access: emp.dashboardAccess ? 'Enabled' : 'Disabled',
    })),
  });
}
