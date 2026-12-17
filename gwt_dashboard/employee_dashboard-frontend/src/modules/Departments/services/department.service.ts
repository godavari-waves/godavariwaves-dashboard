/**
 * Departments Module - Service Layer
 * Enhanced with Multiple Team Leads Management, Safe Removal, and Automatic Deactivation Cascade
 */

import {
  DepartmentActivity,
  DepartmentEmployee,
  DepartmentItem,
  DepartmentName,
  DepartmentSummaryMetrics,
  TeamLeadMember,
} from '../types/department.types';
import {
  INITIAL_DEPARTMENTS,
  DEPARTMENT_ANALYTICS_DATA,
} from '../constants/department.constants';
import { employeeService } from '../../Employee/services/employee.service';
import { Employee } from '../../Employee/types/employee.types';
import notificationService from '../../Notifications/services/notification.service';
import hrmsApi from '../../../services/hrmsApi.service';
import { getStoredToken } from '../../../api/apiClient';
import { getAssetUrl } from '../../../config/env.config';

const DEPARTMENTS_STORAGE_KEY = 'ems_departments_v3';
const DEPT_ACTIVITIES_KEY = 'ems_department_activities_v2';

const buildUnassignedLead = (department: DepartmentName): TeamLeadMember => ({
  id: 'none',
  employeeId: 'EMP-000',
  name: 'Unassigned',
  email: 'none@company.com',
  companyEmail: 'none@company.com',
  avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
  phone: 'N/A',
  designation: 'No Active Lead',
  assignedDate: 'N/A',
  status: 'Inactive',
  department,
});

class DepartmentService {
  private listeners = new Set<() => void>();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    this.listeners.forEach((listener) => listener());
  }

  /**
   * Synchronize departments with live MySQL backend & live employee directory
   */
  public async syncFromBackend(): Promise<DepartmentItem[]> {
    if (!getStoredToken()) return this.getDepartments();
    try {
      await employeeService.syncFromBackend().catch(() => {});
      const apiDepts = await hrmsApi.listDepartments();
      if (!Array.isArray(apiDepts)) {
        return this.getDepartments();
      }
      if (apiDepts.length === 0) {
        localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify([]));
        this.notifyListeners();
        return [];
      }

      const existing = this.readStoredDepartments();
      const synced: DepartmentItem[] = apiDepts.map((raw: Record<string, unknown>) => {
        const name = String(raw.name || '') as DepartmentName;
        const base =
          existing.find((d) => d.name === name) ||
          INITIAL_DEPARTMENTS.find((d) => d.name === name) ||
          INITIAL_DEPARTMENTS[0];

        const rawLeads = Array.isArray(raw.teamLeads) ? (raw.teamLeads as Array<Record<string, unknown>>) : [];
        const mappedLeads: TeamLeadMember[] = rawLeads.map((tl) => {
          const pic = tl.avatar ? getAssetUrl(String(tl.avatar)) || String(tl.avatar) : '';
          return {
            id: String(tl.id || `tl-${tl.employeeId || Date.now()}`),
            employeeId: String(tl.employeeCode || tl.employeeId || ''),
            name: String(tl.name || 'Team Lead'),
            avatar: pic || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
            designation: String(tl.designation || 'Team Lead'),
            email: String(tl.companyEmail || ''),
            companyEmail: String(tl.companyEmail || ''),
            phone: String(tl.phone || 'N/A'),
            assignedDate: tl.assignedDate ? String(tl.assignedDate).slice(0, 10) : '',
            status: tl.status === 'Active' ? 'Active' : 'Inactive',
            department: name,
          };
        });

        const totalEmployees = Number(raw.activeEmployees ?? raw.totalEmployees ?? 0);
        const activeEmployees = Number(raw.activeEmployees ?? totalEmployees);
        const workActiveCount =
          raw.workActiveCount !== undefined ? Number(raw.workActiveCount) : activeEmployees;
        const activeProjectsCount = Number(raw.active_projects_count ?? base.activeProjectsCount ?? 0);

        return {
          ...base,
          backendId: Number(raw.id),
          name,
          description: raw.description ? String(raw.description) : base.description,
          monthlyTarget: raw.monthly_target ? String(raw.monthly_target) : base.monthlyTarget,
          totalEmployees,
          activeEmployees,
          workActiveCount,
          activeProjectsCount,
          teamLeads: mappedLeads,
          teamLeadCount: mappedLeads.length,
          teamLead: mappedLeads[0] || buildUnassignedLead(name),
          status:
            base.status === 'Under Review' || base.status === 'Restructuring'
              ? base.status
              : activeEmployees > 0
              ? 'Active'
              : 'Inactive',
        };
      });

      localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify(synced));
      const computed = this.applyLiveEmployeeStats(synced);
      this.notifyListeners();
      return computed;
    } catch {
      return this.getDepartments();
    }
  }

  private readStoredDepartments(): DepartmentItem[] {
    try {
      const stored = localStorage.getItem(DEPARTMENTS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to template defaults
    }
    return INITIAL_DEPARTMENTS.map((d) => ({
      ...d,
      teamLeads: [],
      teamLeadCount: 0,
      teamLead: buildUnassignedLead(d.name),
      totalEmployees: 0,
      activeEmployees: 0,
      workActiveCount: 0,
      status: 'Inactive',
    }));
  }

  /**
   * Recompute department headcount, active count, active status, work active count, and team leads
   * strictly from live active non-deleted employees.
   */
  private applyLiveEmployeeStats(departments: DepartmentItem[]): DepartmentItem[] {
    const allEmployees: Employee[] = employeeService.getEmployees();

    return departments.map((dept) => {
      const activeEmployeesList = allEmployees.filter(
        (e) => e.department === dept.name && !e.isDeleted && e.status === 'Active'
      );
      const activeCount = activeEmployeesList.length;

      // Keep only active, non-deleted Team Leads belonging to this department
      const leadMap = new Map<string, TeamLeadMember>();
      for (const lead of dept.teamLeads || []) {
        const match = activeEmployeesList.find(
          (e) =>
            (lead.employeeId && e.employeeId === lead.employeeId) ||
            (lead.companyEmail && e.companyEmail === lead.companyEmail) ||
            e.id === lead.employeeId
        );
        if (match) {
          leadMap.set(match.employeeId || match.id, {
            ...lead,
            employeeId: match.employeeId || lead.employeeId,
            name: `${match.firstName} ${match.lastName}`.trim() || lead.name,
            designation: match.designation || lead.designation,
            status: 'Active',
          });
        }
      }

      // Also auto-include any Active employee marked with a Team Lead designation in this department
      for (const emp of activeEmployeesList) {
        if ((emp.designation || '').toLowerCase().includes('team lead')) {
          const key = emp.employeeId || emp.id;
          if (!leadMap.has(key)) {
            leadMap.set(key, {
              id: `desig-${emp.id}`,
              employeeId: emp.employeeId,
              name: `${emp.firstName} ${emp.lastName}`.trim(),
              avatar:
                emp.photoUrl ||
                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
              designation: emp.designation,
              email: emp.companyEmail,
              companyEmail: emp.companyEmail,
              phone: emp.mobileNumber || 'N/A',
              assignedDate: emp.joiningDate || '',
              status: 'Active',
              department: dept.name,
            });
          }
        }
      }

      const validLeads = Array.from(leadMap.values());
      const computedStatus: DepartmentItem['status'] =
        dept.status === 'Under Review' || dept.status === 'Restructuring'
          ? dept.status
          : activeCount > 0
          ? 'Active'
          : 'Inactive';

      const workActiveCount =
        dept.workActiveCount !== undefined
          ? Math.min(Number(dept.workActiveCount), activeCount)
          : activeCount;

      return {
        ...dept,
        totalEmployees: activeCount,
        activeEmployees: activeCount,
        workActiveCount,
        status: computedStatus,
        teamLeads: validLeads,
        teamLeadCount: validLeads.length,
        teamLead: validLeads[0] || buildUnassignedLead(dept.name),
      };
    });
  }

  /**
   * Get all system departments with live employee counts, active counts, and team lead filtering
   */
  public getDepartments(): DepartmentItem[] {
    const base = this.readStoredDepartments();
    return this.applyLiveEmployeeStats(base);
  }

  /**
   * Get single department by ID
   */
  public getDepartmentById(id: string): DepartmentItem | undefined {
    return this.getDepartments().find((d) => d.id === id);
  }

  /**
   * Get single department by Name
   */
  public getDepartmentByName(name: DepartmentName): DepartmentItem | undefined {
    return this.getDepartments().find((d) => d.name === name);
  }

  /**
   * Assign a new Team Lead from the same department
   * VALIDATIONS:
   * 1. Only active employees can become Team Leads
   * 2. Must belong to the selected department
   * 3. Prevent duplicate assignments
   */
  public assignTeamLead(
    departmentId: string,
    employeeId: string,
    adminName = 'Admin User'
  ): { success: boolean; message: string; teamLead?: TeamLeadMember } {
    const departments = this.getDepartments();
    const deptIndex = departments.findIndex((d) => d.id === departmentId);

    if (deptIndex === -1) {
      return { success: false, message: 'Department not found.' };
    }

    const dept = departments[deptIndex];

    // Find employee from department roster or global employee service
    let candidate: DepartmentEmployee | Employee | undefined =
      this.getEmployeesByDepartment(dept.name).find((e) => e.id === employeeId || e.employeeId === employeeId);

    if (!candidate) {
      try {
        const globalEmp = employeeService.getEmployeeById(employeeId);
        if (globalEmp && globalEmp.department === dept.name) {
          candidate = globalEmp;
        }
      } catch {
        // Fallback
      }
    }

    if (!candidate) {
      return {
        success: false,
        message: `Employee not found in ${dept.name}. Team Leads must belong to the same department.`,
      };
    }

    // Validation: Only Active employees can become Team Leads
    if (candidate.status !== 'Active') {
      return {
        success: false,
        message: 'Only active employees can be assigned as Team Leads.',
      };
    }

    // Validation: Prevent duplicate assignments
    const alreadyLead = dept.teamLeads.some(
      (tl) => tl.employeeId === candidate?.employeeId || tl.id === candidate?.id
    );

    if (alreadyLead) {
      return {
        success: false,
        message: `${'firstName' in candidate ? `${candidate.firstName} ${candidate.lastName}` : candidate.name} is already assigned as a Team Lead in this department.`,
      };
    }

    const candidateName =
      'firstName' in candidate
        ? `${candidate.firstName} ${candidate.lastName}`
        : candidate.name;
    const candidateEmail =
      'companyEmail' in candidate ? candidate.companyEmail : candidate.email;
    const candidateAvatar: string =
      'profilePhoto' in candidate && typeof (candidate as any).profilePhoto === 'string'
        ? (candidate as any).profilePhoto
        : 'avatar' in candidate && typeof (candidate as any).avatar === 'string'
        ? (candidate as any).avatar
        : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150';
    const candidatePhone: string =
      'mobileNumber' in candidate && typeof (candidate as any).mobileNumber === 'string'
        ? (candidate as any).mobileNumber
        : 'phone' in candidate && typeof (candidate as any).phone === 'string'
        ? (candidate as any).phone
        : '+91 98765 43210';

    const newTeamLead: TeamLeadMember = {
      id: `tl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      employeeId: candidate.employeeId,
      name: candidateName,
      avatar: candidateAvatar,
      designation: candidate.designation,
      email: candidateEmail,
      companyEmail: candidateEmail,
      phone: candidatePhone,
      assignedDate: new Date().toISOString().slice(0, 10),
      status: 'Active',
      department: dept.name,
    };

    dept.teamLeads.push(newTeamLead);
    dept.teamLeadCount = dept.teamLeads.length;
    dept.teamLead = newTeamLead; // update primary pointer

    departments[deptIndex] = dept;
    localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify(departments));
    this.notifyListeners();

    // Log Activity
    this.addActivity(
      `${candidateName} assigned as Team Lead in ${dept.name} by ${adminName}`,
      dept.name,
      'Approved'
    );

    // Broadcast real-time notification
    notificationService.addNotification({
      title: 'Team Lead Assigned',
      description: `${candidateName} has been assigned as Team Lead for ${dept.name}.`,
      category: 'department',
      priority: 'medium',
      employeeName: candidateName,
      department: dept.name,
      actionUrl: '#departments',
      actionLabel: 'View Department',
    });

    return {
      success: true,
      message: `${candidateName} has been assigned as Team Lead for ${dept.name}.`,
      teamLead: newTeamLead,
    };
  }

  /**
   * Remove a Team Lead assignment
   * Removes ONLY the assignment; DOES NOT delete the employee record.
   */
  public removeTeamLead(
    departmentId: string,
    teamLeadId: string,
    adminName = 'Admin User'
  ): { success: boolean; message: string } {
    const departments = this.getDepartments();
    const deptIndex = departments.findIndex((d) => d.id === departmentId);

    if (deptIndex === -1) {
      return { success: false, message: 'Department not found.' };
    }

    const dept = departments[deptIndex];
    const leadIndex = dept.teamLeads.findIndex((tl) => tl.id === teamLeadId || tl.employeeId === teamLeadId);

    if (leadIndex === -1) {
      return { success: false, message: 'Team Lead assignment not found.' };
    }

    const removedLead = dept.teamLeads[leadIndex];
    dept.teamLeads.splice(leadIndex, 1);
    dept.teamLeadCount = dept.teamLeads.length;

    // Update primary pointer
    dept.teamLead = dept.teamLeads[0] || buildUnassignedLead(dept.name);

    departments[deptIndex] = dept;
    localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify(departments));
    this.notifyListeners();

    // Log Activity
    this.addActivity(
      `${removedLead.name} removed from Team Lead role in ${dept.name} by ${adminName}`,
      dept.name,
      'Completed'
    );

    // Broadcast real-time notification
    notificationService.addNotification({
      title: 'Team Lead Removed',
      description: `${removedLead.name} was removed from Team Lead role in ${dept.name}.`,
      category: 'department',
      priority: 'high',
      employeeName: removedLead.name,
      department: dept.name,
      actionUrl: '#departments',
    });

    return {
      success: true,
      message: `${removedLead.name} removed from Team Lead assignment. (Employee record preserved).`,
    };
  }

  /**
   * Update department parameters
   */
  public updateDepartment(
    id: string,
    updates: Partial<DepartmentItem>,
    adminName = 'Admin User'
  ): { success: boolean; department?: DepartmentItem; message: string } {
    const departments = this.getDepartments();
    const index = departments.findIndex((d) => d.id === id);

    if (index === -1) {
      return { success: false, message: 'Department not found.' };
    }

    const updated: DepartmentItem = {
      ...departments[index],
      ...updates,
    };

    departments[index] = updated;
    localStorage.setItem(DEPARTMENTS_STORAGE_KEY, JSON.stringify(departments));
    this.notifyListeners();

    this.addActivity(
      `${updated.name} parameters updated by ${adminName}`,
      updated.name,
      'Completed'
    );

    return {
      success: true,
      department: updated,
      message: `${updated.name} updated successfully.`,
    };
  }

  /**
   * Get employee roster for a specific department directly from live employees
   */
  public getEmployeesByDepartment(departmentName: DepartmentName): DepartmentEmployee[] {
    return employeeService
      .getEmployees()
      .filter((emp) => emp.department === departmentName && !emp.isDeleted)
      .map((emp) => ({
        id: emp.id,
        employeeId: emp.employeeId,
        name: `${emp.firstName} ${emp.lastName}`.trim(),
        avatar:
          emp.photoUrl ||
          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
        designation: emp.designation,
        department: emp.department as DepartmentName,
        email: emp.companyEmail,
        phone: emp.mobileNumber || 'N/A',
        joiningDate: emp.joiningDate || '-',
        status: emp.status === 'Active' ? 'Active' : 'Inactive',
      }));
  }

  /**
   * Get Dashboard Summary Metrics strictly computed from live employees & departments
   */
  public getSummaryMetrics(): DepartmentSummaryMetrics {
    const departments = this.getDepartments();
    const totalEmployees = departments.reduce((acc, d) => acc + d.totalEmployees, 0);
    const activeEmployees = departments.reduce((acc, d) => acc + (d.activeEmployees ?? 0), 0);
    const activeProjects = departments.reduce((acc, d) => acc + d.activeProjectsCount, 0);
    const totalTeamLeads = departments.reduce((acc, d) => acc + d.teamLeadCount, 0);
    const departmentsWithoutLeads = departments.filter((d) => d.teamLeadCount === 0).length;

    const software = departments.find((d) => d.name === 'Software Development')?.totalEmployees ?? 0;
    const marketing = departments.find((d) => d.name === 'Digital Marketing')?.totalEmployees ?? 0;
    const sales = departments.find((d) => d.name === 'Sales')?.totalEmployees ?? 0;
    const admin = departments.find((d) => d.name === 'Administration')?.totalEmployees ?? 0;

    return {
      totalDepartments: departments.length,
      totalEmployees,
      activeEmployees,
      totalTeamLeads,
      departmentsWithoutLeads,
      activeProjects,
      softwareEmployees: software,
      marketingEmployees: marketing,
      salesEmployees: sales,
      adminEmployees: admin,
    };
  }

  /**
   * Get recent department activities
   */
  public getRecentActivities(): DepartmentActivity[] {
    try {
      const stored = localStorage.getItem(DEPT_ACTIVITIES_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  }

  /**
   * Add a new department activity
   */
  public addActivity(
    activity: string,
    department: DepartmentName,
    status: DepartmentActivity['status'] = 'Completed'
  ): void {
    const activities = this.getRecentActivities();
    const now = new Date().toISOString().replace('T', ' ').slice(0, 16);

    const newActivity: DepartmentActivity = {
      id: `act-d-${Date.now()}`,
      date: now,
      activity,
      department,
      status,
    };

    const updated = [newActivity, ...activities].slice(0, 50);
    localStorage.setItem(DEPT_ACTIVITIES_KEY, JSON.stringify(updated));
  }

  /**
   * Get analytics data
   */
  public getAnalyticsData() {
    return DEPARTMENT_ANALYTICS_DATA;
  }

  /**
   * Shared Backend API Integration Methods (MySQL 8 via Express /api/v1/departments)
   */
  public async fetchDepartmentsFromApi() {
    return hrmsApi.listDepartments();
  }

  public async updateDepartmentOnBackend(id: number, payload: Record<string, unknown>) {
    const res = await hrmsApi.updateDepartment(id, payload);
    await this.syncFromBackend();
    return res;
  }

  public async deleteDepartmentOnBackend(id: number) {
    const res = await hrmsApi.deleteDepartment(id);
    await this.syncFromBackend();
    return res;
  }

  public async assignTeamLeadOnBackend(departmentId: number, employeeId: number) {
    return hrmsApi.assignTeamLead(departmentId, employeeId);
  }

  public async removeTeamLeadOnBackend(departmentId: number, employeeId: number) {
    return hrmsApi.removeTeamLead(departmentId, employeeId);
  }

  public async fetchDesignationsFromApi(departmentId?: number) {
    return hrmsApi.listDesignations(departmentId);
  }

  public async createDesignationOnBackend(payload: { title: string; department_id?: number | null }) {
    return hrmsApi.createDesignation(payload);
  }
}

export const departmentService = new DepartmentService();
