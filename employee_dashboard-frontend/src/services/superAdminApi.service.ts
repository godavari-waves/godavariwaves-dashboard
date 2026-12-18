import { apiClient } from '../api/apiClient';
import { BranchTimingInfo } from '../types/user.types';

export interface BranchItem {
  id: number;
  branch_code: string;
  name: string;
  office_location: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  is_default: boolean;
  status: 'Active' | 'Inactive';
  timings?: BranchTimingInfo | null;
  admins?: Array<{
    id: number;
    email: string;
    is_active: boolean;
    employee?: { id: number; full_name: string; employee_code: string } | null;
  }>;
  totalEmployees?: number;
  adminCount?: number;
  activeAdminCount?: number;
  employeesLoggedIn?: number;
  employeesLoggedOut?: number;
  presentEmployees?: number;
  absentEmployees?: number;
  lateEmployees?: number;
  pendingLeaves?: number;
  adminPendingLeaves?: number;
}

export interface SuperAdminDashboardResponse {
  selectedBranchId: number | null;
  summary: {
    totalBranches: number;
    activeBranches: number;
    totalAdmins: number;
    activeAdmins: number;
    branchAdminsCount: number;
    totalEmployees: number;
    inactiveEmployees: number;
    employeesLoggedIn: number;
    employeesLoggedOut: number;
    presentEmployees: number;
    absentEmployees: number;
    lateEmployees: number;
    onLeaveEmployees: number;
    pendingLeaves: number;
    adminPendingLeaves: number;
  };
  branches: BranchItem[];
  admins: AdminAccountItem[];
  pendingLeaveRequests: any[];
  adminPendingLeaveRequests: any[];
  recentActivities: AuditLogEntry[];
}

export interface AdminAccountItem {
  id: number;
  email: string;
  role_id: number;
  branch_id?: number | null;
  dashboard_access: 'admin' | 'employee' | 'both';
  is_active: boolean;
  is_locked?: boolean;
  locked_at?: string | null;
  lock_reason?: string | null;
  must_change_password?: boolean;
  last_login_at?: string | null;
  active_session_id?: string | null;
  managedEmployeesCount?: number;
  role?: { id: number; name: string };
  branch?: BranchItem | null;
  employee?: {
    id: number;
    employee_code: string;
    full_name: string;
    first_name: string;
    last_name: string;
    phone?: string | null;
    office_location?: string | null;
    timezone?: string | null;
  } | null;
}

export interface AuditLogEntry {
  id: number;
  activityId: string;
  adminId?: number | null;
  adminName: string;
  branchId?: number | null;
  branchName: string;
  officeLocation: string;
  module: string;
  action: string;
  affectedRecord: string;
  oldValuesParsed?: unknown;
  newValuesParsed?: Record<string, unknown>;
  date: string;
  time: string;
  status: string;
  reason?: string | null;
}

export const superAdminApi = {
  getDashboard: async (branchId?: number | null): Promise<SuperAdminDashboardResponse> => {
    const res = await apiClient.get('/super-admin/dashboard', {
      params: branchId ? { branchId } : undefined,
    });
    return res.data.data;
  },

  listBranches: async (): Promise<BranchItem[]> => {
    const res = await apiClient.get('/super-admin/branches');
    return res.data.data || [];
  },

  createBranch: async (payload: Record<string, unknown>) => {
    const res = await apiClient.post('/super-admin/branches', payload);
    return res.data.data;
  },

  updateBranch: async (id: number, payload: Record<string, unknown>) => {
    const res = await apiClient.put(`/super-admin/branches/${id}`, payload);
    return res.data.data;
  },

  deleteBranch: async (id: number) => {
    const res = await apiClient.delete(`/super-admin/branches/${id}`);
    return res.data.data;
  },

  updateBranchTimings: async (branchId: number, payload: Record<string, unknown>) => {
    const res = await apiClient.put(`/super-admin/branches/${branchId}/timings`, payload);
    return res.data.data;
  },

  listAdmins: async (branchId?: number | null): Promise<AdminAccountItem[]> => {
    const res = await apiClient.get('/super-admin/admins', {
      params: branchId ? { branchId } : undefined,
    });
    return res.data.data || [];
  },

  createAdmin: async (payload: Record<string, unknown>) => {
    const res = await apiClient.post('/super-admin/admins', payload);
    return res.data.data;
  },

  updateAdmin: async (id: number, payload: Record<string, unknown>) => {
    const res = await apiClient.put(`/super-admin/admins/${id}`, payload);
    return res.data.data;
  },

  activateAdmin: async (id: number) => {
    const res = await apiClient.patch(`/super-admin/admins/${id}/activate`);
    return res.data.data;
  },

  deactivateAdmin: async (id: number, reason?: string) => {
    const res = await apiClient.patch(`/super-admin/admins/${id}/deactivate`, { reason });
    return res.data.data;
  },

  lockAdmin: async (id: number, reason?: string) => {
    const res = await apiClient.patch(`/super-admin/admins/${id}/lock`, { reason });
    return res.data.data;
  },

  unlockAdmin: async (id: number) => {
    const res = await apiClient.patch(`/super-admin/admins/${id}/unlock`);
    return res.data.data;
  },

  resetAdminPassword: async (id: number, newPassword?: string) => {
    const res = await apiClient.post(`/super-admin/admins/${id}/reset-password`, {
      password: newPassword,
    });
    return res.data.data;
  },

  deleteAdmin: async (id: number) => {
    const res = await apiClient.delete(`/super-admin/admins/${id}`);
    return res.data.data;
  },

  listEmployees: async (params?: { branchId?: number; adminId?: number; status?: string; search?: string }) => {
    const res = await apiClient.get('/super-admin/employees', { params });
    return res.data.data || [];
  },

  transferEmployee: async (
    employeeId: number,
    payload: {
      toBranchId: number;
      toAdminUserId: number;
      toDepartmentId?: number | null;
      effectiveDate?: string;
      reason?: string;
    }
  ) => {
    const res = await apiClient.post(`/super-admin/employees/${employeeId}/transfer`, payload);
    return res.data.data;
  },

  getTransferHistory: async (employeeId?: number) => {
    const res = await apiClient.get('/super-admin/transfers', {
      params: employeeId ? { employeeId } : undefined,
    });
    return res.data.data || [];
  },

  getAttendanceReport: async (params?: {
    branchId?: number;
    date?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
    search?: string;
  }) => {
    const res = await apiClient.get('/super-admin/attendance', { params });
    return res.data.data;
  },

  exportAttendancePdf: async (params: { branchId?: number; month: number; year: number }) => {
    const res = await apiClient.get('/super-admin/attendance/export-pdf', {
      params,
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `super-admin-attendance-${params.year}-${String(params.month).padStart(2, '0')}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
  },

  listLeaves: async (params?: { branchId?: number; status?: string; onlyAdminLeaves?: boolean }) => {
    const res = await apiClient.get('/super-admin/leaves', { params });
    return res.data.data || [];
  },

  getLeaveManagement: async (params?: {
    branchId?: number;
    departmentId?: number;
    search?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  }) => {
    const res = await apiClient.get('/super-admin/leave-management', { params });
    return res.data.data;
  },

  getEmployeeLeaveSummary: async (employeeId: number) => {
    const res = await apiClient.get(`/super-admin/leave-management/employees/${employeeId}`);
    return res.data.data;
  },

  getCurrentlyOnLeave: async (params?: { branchId?: number; search?: string }) => {
    const res = await apiClient.get('/super-admin/leave-management/currently-on-leave', { params });
    return res.data.data;
  },

  reviewLeave: async (id: number, action: 'Approved' | 'Rejected', reason?: string) => {
    const res = await apiClient.patch(`/super-admin/leaves/${id}/review`, { action, reason });
    return res.data.data;
  },

  listAuditLogs: async (params?: {
    branchId?: number;
    adminId?: number;
    module?: string;
    action?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
    limit?: number;
  }): Promise<AuditLogEntry[]> => {
    const res = await apiClient.get('/super-admin/audit-logs', { params });
    return res.data.data || [];
  },

  exportAuditLogsPdf: async (params?: Record<string, unknown>) => {
    const res = await apiClient.post('/super-admin/audit-logs/export-pdf', params || {}, {
      responseType: 'blob',
    });
    const blob = new Blob([res.data], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `enterprise-audit-logs-${new Date().toISOString().slice(0, 10)}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  getSettings: async () => {
    const res = await apiClient.get('/super-admin/settings');
    return res.data.data;
  },

  updateSettings: async (items: Array<{ key: string; value: string; group?: string; description?: string }>) => {
    const res = await apiClient.put('/super-admin/settings', { items });
    return res.data.data;
  },

  createHoliday: async (payload: { name: string; date: string; type?: string; branch_id?: number | null; description?: string }) => {
    const res = await apiClient.post('/holidays', payload);
    return res.data.data;
  },

  deleteHoliday: async (id: number) => {
    const res = await apiClient.delete(`/holidays/${id}`);
    return res.data.data;
  },
};

export default superAdminApi;
