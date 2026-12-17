import { DepartmentType } from '../types/employee.types';
import { DEPARTMENTS, DESIGNATIONS_BY_DEPARTMENT } from '../constants/employee.constants';
import employeeService from './employee.service';
import notificationService from '../../Notifications/services/notification.service';
import hrmsApi from '../../../services/hrmsApi.service';
import { getStoredToken, extractApiError } from '../../../api/apiClient';

const DESIGNATIONS_STORAGE_KEY = 'ems_designations_matrix_v1';

export interface BackendDesignationRecord {
  id: number;
  title: string;
  departmentId: number | null;
  department: DepartmentType;
}

type Listener = (designations: Record<DepartmentType, string[]>) => void;

const buildEmptyMatrix = (): Record<DepartmentType, string[]> => ({
  'Software Development': [],
  'Digital Marketing': [],
  Sales: [],
  Administration: [],
});

class DesignationService {
  private designations: Record<DepartmentType, string[]> = {
    'Software Development': [...DESIGNATIONS_BY_DEPARTMENT['Software Development']],
    'Digital Marketing': [...DESIGNATIONS_BY_DEPARTMENT['Digital Marketing']],
    Sales: [...DESIGNATIONS_BY_DEPARTMENT['Sales']],
    Administration: [...DESIGNATIONS_BY_DEPARTMENT['Administration']],
  };

  private backendRecords: BackendDesignationRecord[] = [];
  private departmentIdMap: Partial<Record<DepartmentType, number>> = {};
  private syncRequest = 0;
  private listeners: Set<Listener> = new Set();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    try {
      const stored = localStorage.getItem(DESIGNATIONS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') {
          this.designations = {
            'Software Development': Array.isArray(parsed['Software Development'])
              ? parsed['Software Development']
              : [...DESIGNATIONS_BY_DEPARTMENT['Software Development']],
            'Digital Marketing': Array.isArray(parsed['Digital Marketing'])
              ? parsed['Digital Marketing']
              : [...DESIGNATIONS_BY_DEPARTMENT['Digital Marketing']],
            Sales: Array.isArray(parsed['Sales'])
              ? parsed['Sales']
              : [...DESIGNATIONS_BY_DEPARTMENT['Sales']],
            Administration: Array.isArray(parsed['Administration'])
              ? parsed['Administration']
              : [...DESIGNATIONS_BY_DEPARTMENT['Administration']],
          };
        }
      }
    } catch (e) {
      console.error('Failed to load designations from cache', e);
    }
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(DESIGNATIONS_STORAGE_KEY, JSON.stringify(this.designations));
      this.notifyListeners();
    } catch (e) {
      console.error('Failed to persist designations cache', e);
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(): void {
    const current = this.getDesignations();
    this.listeners.forEach((listener) => {
      try {
        listener(current);
      } catch (err) {
        console.error('Error notifying designation listener', err);
      }
    });
  }

  /**
   * Synchronize all designations directly from MySQL.
   * DB is the single source of truth — deleted rows never return from cache.
   */
  public async syncFromBackend(): Promise<Record<DepartmentType, string[]>> {
    if (!getStoredToken()) return this.getDesignations();

    const request = ++this.syncRequest;
    try {
      const [apiDepts, apiDesignations] = await Promise.all([
        hrmsApi.listDepartments(),
        hrmsApi.listDesignations(),
      ]);

      if (request !== this.syncRequest) return this.getDesignations();

      const deptIdToName = new Map<number, DepartmentType>();
      if (Array.isArray(apiDepts)) {
        const nextDeptMap: Partial<Record<DepartmentType, number>> = {};
        apiDepts.forEach((d: any) => {
          const name = String(d.name || '') as DepartmentType;
          const id = Number(d.id);
          if (name && Number.isFinite(id)) {
            deptIdToName.set(id, name);
            nextDeptMap[name] = id;
          }
        });
        this.departmentIdMap = nextDeptMap;
      }

      if (Array.isArray(apiDesignations)) {
        const matrix = buildEmptyMatrix();
        const records: BackendDesignationRecord[] = [];

        apiDesignations.forEach((row: any) => {
          const id = Number(row.id);
          const title = String(row.title || '').trim();
          if (!title) return;

          const deptId = Number(row.department_id);
          const deptName = deptIdToName.get(deptId);
          if (!deptName) return;

          if (!matrix[deptName]) {
            matrix[deptName] = [];
          }
          if (!matrix[deptName].includes(title)) {
            matrix[deptName].push(title);
          }
          if (Number.isFinite(id)) {
            records.push({
              id,
              title,
              departmentId: deptId,
              department: deptName,
            });
          }
        });

        this.designations = matrix;
        this.backendRecords = records;
        this.saveToStorage();
      }
    } catch (err) {
      console.warn('Failed to sync designations from backend:', err);
    }

    return this.getDesignations();
  }

  private findRecord(department: DepartmentType, title: string): BackendDesignationRecord | undefined {
    const clean = title.trim().toLowerCase();
    const departmentId = this.departmentIdMap[department];
    return this.backendRecords.find(
      (r) => r.departmentId === departmentId && r.title.trim().toLowerCase() === clean
    );
  }

  public getDepartmentNames(): DepartmentType[] {
    return getStoredToken()
      ? Object.keys(this.departmentIdMap) as DepartmentType[]
      : DEPARTMENTS;
  }

  public getDesignations(): Record<DepartmentType, string[]> {
    const result: Record<string, string[]> = {};
    DEPARTMENTS.forEach((dept) => {
      result[dept] = [...(this.designations[dept] || [])];
    });
    Object.keys(this.designations).forEach((dept) => {
      if (!result[dept]) {
        result[dept] = [...(this.designations[dept as DepartmentType] || [])];
      }
    });
    return result as Record<DepartmentType, string[]>;
  }

  public getByDepartment(department: string): string[] {
    return [...(this.designations[department as DepartmentType] || [])];
  }

  public getAllDesignations(): string[] {
    const all: string[] = [];
    Object.values(this.designations).forEach((list) => {
      list.forEach((desig) => {
        if (!all.includes(desig)) all.push(desig);
      });
    });
    return all;
  }

  public async addDesignationOnBackend(
    department: DepartmentType,
    title: string
  ): Promise<{ success: boolean; message?: string }> {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      return { success: false, message: 'Designation title cannot be empty.' };
    }

    if (!getStoredToken()) {
      return this.addDesignation(department, cleanTitle);
    }

    try {
      const departmentId = this.departmentIdMap[department];
      if (!departmentId) {
        return { success: false, message: 'Select a department from the current branch.' };
      }
      await hrmsApi.createDesignation({
        title: cleanTitle,
        department_id: departmentId,
      });
      await this.syncFromBackend();
      window.dispatchEvent(
        new CustomEvent('gw:hrms-sync', { detail: { module: 'department', action: 'DESIGNATION_CREATED' } })
      );
      return { success: true };
    } catch (err) {
      return {
        success: false,
        message: extractApiError(err, `Failed to add "${cleanTitle}" in ${department}.`),
      };
    }
  }

  public async updateDesignationOnBackend(
    department: DepartmentType,
    oldTitle: string,
    newTitle: string,
    destination = department
  ): Promise<{ success: boolean; message?: string; affectedCount?: number }> {
    const cleanNewTitle = newTitle.trim();
    if (!cleanNewTitle) {
      return { success: false, message: 'Designation title cannot be empty.' };
    }
    if (oldTitle === cleanNewTitle && destination === department) {
      return { success: true, affectedCount: 0 };
    }

    if (!getStoredToken()) {
      if (destination === department) return this.updateDesignation(department, oldTitle, cleanNewTitle);

      const assigned = employeeService.getEmployees().some(
        (employee) => employee.department === department && employee.designation === oldTitle
      );
      if (assigned) return { success: false, message: 'Reassign employees before moving this designation.' };

      const result = this.addDesignation(destination, cleanNewTitle);
      if (result.success) {
        this.designations[department] = this.getByDepartment(department).filter((title) => title !== oldTitle);
        this.saveToStorage();
      }
      return result;
    }

    try {
      let record = this.findRecord(department, oldTitle);
      if (!record) {
        await this.syncFromBackend();
        record = this.findRecord(department, oldTitle);
      }
      if (!record) {
        return { success: false, message: `Designation "${oldTitle}" not found in database.` };
      }

      const departmentId = this.departmentIdMap[destination];
      if (!departmentId) {
        return { success: false, message: 'Select a department from the current branch.' };
      }
      await hrmsApi.updateDesignation(record.id, { title: cleanNewTitle, department_id: departmentId });
      await Promise.all([this.syncFromBackend(), employeeService.syncFromBackend().catch(() => [])]);
      window.dispatchEvent(
        new CustomEvent('gw:hrms-sync', { detail: { module: 'department', action: 'DESIGNATION_UPDATED' } })
      );

      const affectedCount = employeeService
        .getEmployees()
        .filter((e) => e.department === destination && e.designation === cleanNewTitle).length;
      return { success: true, affectedCount };
    } catch (err) {
      return {
        success: false,
        message: extractApiError(err, `Failed to rename "${oldTitle}".`),
      };
    }
  }

  public async deleteDesignationOnBackend(
    department: DepartmentType,
    title: string,
    reassignTo?: string
  ): Promise<{ success: boolean; message?: string; affectedCount?: number }> {
    if (!getStoredToken()) {
      return this.deleteDesignation(department, title, reassignTo);
    }

    try {
      let record = this.findRecord(department, title);
      if (!record) {
        await this.syncFromBackend();
        record = this.findRecord(department, title);
      }
      if (!record) {
        return { success: false, message: `"${title}" was not found in database.` };
      }

      const replacementRecord = reassignTo ? this.findRecord(department, reassignTo) : undefined;
      const result = await hrmsApi.deleteDesignation(record.id, replacementRecord?.id);

      await Promise.all([this.syncFromBackend(), employeeService.syncFromBackend().catch(() => [])]);
      window.dispatchEvent(
        new CustomEvent('gw:hrms-sync', { detail: { module: 'department', action: 'DESIGNATION_DELETED' } })
      );
      window.dispatchEvent(new Event('gw:notifications-updated'));

      return {
        success: true,
        affectedCount: Number(result?.reassignedCount || 0),
      };
    } catch (err) {
      return {
        success: false,
        message: extractApiError(err, `Cannot delete "${title}".`),
      };
    }
  }

  public addDesignation(
    department: DepartmentType,
    title: string
  ): { success: boolean; message?: string } {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      return { success: false, message: 'Designation title cannot be empty.' };
    }

    const currentList = this.designations[department] || [];
    const exists = currentList.some((d) => d.toLowerCase() === cleanTitle.toLowerCase());
    if (exists) {
      return { success: false, message: `"${cleanTitle}" already exists in ${department}.` };
    }

    this.designations[department] = [...currentList, cleanTitle];
    this.saveToStorage();

    notificationService.addNotification({
      title: 'New Designation Added',
      description: `Added "${cleanTitle}" under ${department} department.`,
      category: 'employee',
      priority: 'low',
      department,
      actionUrl: '#employees',
    });

    return { success: true };
  }

  public updateDesignation(
    department: DepartmentType,
    oldTitle: string,
    newTitle: string
  ): { success: boolean; message?: string; affectedCount?: number } {
    const cleanNewTitle = newTitle.trim();
    if (!cleanNewTitle) {
      return { success: false, message: 'Designation title cannot be empty.' };
    }

    if (oldTitle === cleanNewTitle) {
      return { success: true, affectedCount: 0 };
    }

    const currentList = this.designations[department] || [];
    const exists = currentList.some(
      (d) => d.toLowerCase() === cleanNewTitle.toLowerCase() && d.toLowerCase() !== oldTitle.toLowerCase()
    );
    if (exists) {
      return { success: false, message: `"${cleanNewTitle}" already exists in ${department}.` };
    }

    this.designations[department] = currentList.map((d) => (d === oldTitle ? cleanNewTitle : d));
    this.saveToStorage();

    const affectedCount = employeeService.batchUpdateDesignation(department, oldTitle, cleanNewTitle);

    notificationService.addNotification({
      title: 'Designation Updated',
      description: `Renamed "${oldTitle}" to "${cleanNewTitle}" in ${department}.${
        affectedCount > 0 ? ` Updated ${affectedCount} employee profile(s).` : ''
      }`,
      category: 'employee',
      priority: 'medium',
      department,
      actionUrl: '#employees',
    });

    return { success: true, affectedCount };
  }

  public deleteDesignation(
    department: DepartmentType,
    title: string,
    reassignTo?: string
  ): { success: boolean; message?: string; affectedCount?: number } {
    const currentList = this.designations[department] || [];
    if (!currentList.includes(title)) {
      return { success: false, message: `"${title}" not found in ${department}.` };
    }

    const employees = employeeService.getEmployees();
    const assignedEmployees = employees.filter(
      (e) => e.department === department && e.designation === title
    );

    let affectedCount = 0;
    if (assignedEmployees.length > 0) {
      const targetDesignation = reassignTo || currentList.find((d) => d !== title);
      if (!targetDesignation) {
        return {
          success: false,
          message: `Cannot remove "${title}" because employees are assigned and no fallback designation was found.`,
        };
      }
      affectedCount = employeeService.batchUpdateDesignation(department, title, targetDesignation);
    }

    this.designations[department] = currentList.filter((d) => d !== title);
    this.saveToStorage();

    notificationService.addNotification({
      title: 'Designation Removed',
      description: `Removed "${title}" from ${department}.${
        affectedCount > 0 ? ` Reassigned ${affectedCount} employee(s) to ${reassignTo || 'default role'}.` : ''
      }`,
      category: 'employee',
      priority: 'high',
      department,
      actionUrl: '#employees',
    });

    return { success: true, affectedCount };
  }

  public resetToDefaults(): void {
    this.designations = {
      'Software Development': [...DESIGNATIONS_BY_DEPARTMENT['Software Development']],
      'Digital Marketing': [...DESIGNATIONS_BY_DEPARTMENT['Digital Marketing']],
      Sales: [...DESIGNATIONS_BY_DEPARTMENT['Sales']],
      Administration: [...DESIGNATIONS_BY_DEPARTMENT['Administration']],
    };
    this.saveToStorage();
  }
}

export const designationService = new DesignationService();
export default designationService;
