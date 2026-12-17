import { useEffect, useState } from 'react';
import { getStoredToken } from '../../../api/apiClient';
import hrmsApi from '../../../services/hrmsApi.service';
import { DEPARTMENTS } from '../constants/employee.constants';
import designationService from '../services/designation.service';

interface DepartmentOption {
  id: number;
  name: string;
}

interface DesignationOption {
  id?: number;
  title: string;
}

export function useEmployeeDesignations(isOpen: boolean, department: string) {
  const authenticated = Boolean(getStoredToken());
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [result, setResult] = useState<{ departmentId: number; options: DesignationOption[] }>();
  const [departmentError, setDepartmentError] = useState('');
  const [designationError, setDesignationError] = useState('');
  const departmentId = departments.find((option) => option.name === department)?.id;

  useEffect(() => {
    if (!isOpen || !authenticated) return;
    let request = 0;
    const load = async () => {
      const current = ++request;
      try {
        const rows: DepartmentOption[] = await hrmsApi.listDepartments();
        if (current === request) {
          setDepartments(rows);
          setDepartmentError('');
        }
      } catch {
        if (current === request) setDepartmentError('Could not load departments.');
      }
    };
    void load();
    const onSync = (event: Event) => {
      const { module, action } = (event as CustomEvent).detail ?? {};
      if (module === 'all' || (module === 'department' && !action?.startsWith('DESIGNATION_'))) {
        void load();
      }
    };
    window.addEventListener('gw:hrms-sync', onSync);
    return () => {
      request++;
      window.removeEventListener('gw:hrms-sync', onSync);
    };
  }, [authenticated, isOpen]);

  useEffect(() => {
    if (!isOpen || !departmentId || !authenticated) return;
    let request = 0;
    const load = async () => {
      const current = ++request;
      setDesignationError('');
      setResult(undefined);
      try {
        const rows: Array<DesignationOption & { department_id: number }> =
          await hrmsApi.listDesignations(departmentId);
        if (current === request) {
          setResult({ departmentId, options: rows.filter((row) => row.department_id === departmentId) });
        }
      } catch {
        if (current === request) setDesignationError('Could not load designations.');
      }
    };
    void load();
    const onSync = (event: Event) => {
      const { module } = (event as CustomEvent).detail ?? {};
      if (module === 'all' || module === 'department') void load();
    };
    window.addEventListener('gw:hrms-sync', onSync);
    return () => {
      request++;
      window.removeEventListener('gw:hrms-sync', onSync);
    };
  }, [authenticated, departmentId, isOpen]);

  const options: DesignationOption[] = authenticated
    ? (result && result.departmentId === departmentId ? result.options : [])
    : designationService.getByDepartment(department).map((title) => ({ title }));

  return {
    departments: authenticated ? departments.map((option) => option.name) : DEPARTMENTS,
    options,
    departmentId,
    error: departmentError || (departmentId ? designationError : ''),
    loading: authenticated && Boolean(departmentId) && result?.departmentId !== departmentId && !designationError,
  };
}
