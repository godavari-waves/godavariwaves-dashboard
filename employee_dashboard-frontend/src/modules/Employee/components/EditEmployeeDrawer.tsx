import React, { useState, useEffect, useRef } from 'react';
import { X, Edit2, Building, ShieldCheck, CheckCircle2 } from 'lucide-react';
import {
  ROLES,
  EMPLOYMENT_TYPES,
  GENDERS,
} from '../constants/employee.constants';
import { useEmployeeDesignations } from '../hooks/useEmployeeDesignations';
import { Employee, DepartmentType, RoleType, EmploymentType, GenderType, EmployeeStatusType } from '../types/employee.types';
import {
  validateCompanyEmail,
  validatePersonalEmail,
  validatePhoneNumber,
  validateRequiredText,
} from '../utils/employeeValidation';
import DashboardAccessToggle from './DashboardAccessToggle';

interface EditEmployeeDrawerProps {
  isOpen: boolean;
  employee: Employee | null;
  onClose: () => void;
  onSave: (id: string, updates: Partial<Employee>) => Promise<boolean> | boolean | void;
  existingEmployees: Employee[];
}

export const EditEmployeeDrawer: React.FC<EditEmployeeDrawerProps> = ({
  isOpen,
  employee,
  onClose,
  onSave,
  existingEmployees,
}) => {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [gender, setGender] = useState<GenderType>('Male');
  const [mobileNumber, setMobileNumber] = useState('');
  const [personalEmail, setPersonalEmail] = useState('');
  const [address, setAddress] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [joiningDate, setJoiningDate] = useState('');

  // Company Information
  const [companyEmail, setCompanyEmail] = useState('');
  const [department, setDepartment] = useState<DepartmentType>('Software Development');
  const [designation, setDesignation] = useState('');
  const [reportingManagerId, setReportingManagerId] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('Full-time');
  const [role, setRole] = useState<RoleType>('Employee');
  const [status, setStatus] = useState<EmployeeStatusType>('Active');
  const [dashboardAccess, setDashboardAccess] = useState(true);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !employee) {
      initializedKeyRef.current = null;
      return;
    }
    const key = String(employee.id || employee.employeeId || '');
    if (initializedKeyRef.current === key) return;
    initializedKeyRef.current = key;

    setFirstName(employee.firstName || '');
    setLastName(employee.lastName || '');
    setEmployeeId(employee.employeeId || '');
    setGender(employee.gender || 'Male');
    setMobileNumber(employee.mobileNumber || '');
    setPersonalEmail(employee.personalEmail || '');
    setAddress(employee.address || '');
    setDateOfBirth(employee.dateOfBirth || '');
    setJoiningDate(employee.joiningDate || '');
    setCompanyEmail(employee.companyEmail || '');

    setDepartment(employee.department as DepartmentType);
    setDesignation(employee.designation || '');
    setReportingManagerId(employee.reportingManagerId ? 'Admin' : '');
    setEmploymentType(employee.employmentType || 'Full-time');
    setRole(employee.role || 'Employee');
    setStatus(employee.status || 'Active');
    setDashboardAccess(employee.dashboardAccess);
    setTouched({
      firstName: true,
      lastName: true,
      mobileNumber: true,
      personalEmail: true,
      companyEmail: true,
    });
    setIsSubmitting(false);
  }, [employee, isOpen]);

  const { departments, options, departmentId, loading, error } = useEmployeeDesignations(isOpen, department);
  const selectedDesignation = options.find((option) => option.title === designation);
  const selectedTitle = selectedDesignation?.title || (designation ? '' : options[0]?.title || '');
  const designationId = selectedTitle ? options.find((option) => option.title === selectedTitle)?.id : undefined;

  const handleDepartmentChange = (newDept: DepartmentType) => {
    setDepartment(newDept);
    setDesignation('');
  };

  const markTouched = (field: string) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  };

  const firstNameError = validateRequiredText(firstName, 'First Name');
  const lastNameError = validateRequiredText(lastName, 'Last Name');
  const mobileNumberError = validatePhoneNumber(mobileNumber, existingEmployees, employee?.id);
  const personalEmailError = validatePersonalEmail(personalEmail, existingEmployees, employee?.id);
  const companyEmailError = validateCompanyEmail(companyEmail, existingEmployees, employee?.id);
  const departmentError = !department ? 'Department is required.' : null;
  const designationError = !selectedTitle ? (error || 'Designation is required.') : null;

  const isFormValid =
    !firstNameError &&
    !lastNameError &&
    !mobileNumberError &&
    !personalEmailError &&
    !companyEmailError &&
    !departmentError &&
    !designationError;

  const getFieldBorderClass = (field: string, error: string | null) => {
    if (!touched[field]) return 'border-slate-300 focus:ring-blue-600';
    return error
      ? 'border-rose-500 focus:ring-rose-500'
      : 'border-emerald-500 focus:ring-emerald-500';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;
    setTouched({
      firstName: true,
      lastName: true,
      mobileNumber: true,
      personalEmail: true,
      companyEmail: true,
    });
    if (!isFormValid || isSubmitting) return;

    setIsSubmitting(true);

    try {
      const result = await onSave(employee.id, {
        employeeId: employeeId.trim(),
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        gender,
        mobileNumber: mobileNumber.trim(),
        personalEmail: personalEmail.trim().toLowerCase(),
        address: address.trim(),
        dateOfBirth,
        joiningDate,
        companyEmail: companyEmail.trim().toLowerCase(),
        department,
        designation: selectedTitle,
        departmentId,
        designationId,
        reportingManagerId: reportingManagerId === 'Admin' ? 'Admin' : undefined,
        reportingManagerName: reportingManagerId === 'Admin' ? 'Admin' : undefined,
        employmentType,
        role,
        status,
        dashboardAccess: status === 'Inactive' ? false : dashboardAccess,
        updatedBy: 'Admin',
      });

      if (result !== false) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !employee) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-2xl h-full shadow-2xl flex flex-col border-l border-slate-200 animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-white">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Edit2 className="w-5 h-5 text-blue-600" /> Edit Employee
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {employee.firstName} {employee.lastName} &middot;{' '}
              <span className="font-mono font-semibold">{employee.employeeId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const tag = (e.target as HTMLElement | null)?.tagName;
              if (tag === 'INPUT' || tag === 'SELECT') {
                e.preventDefault();
              }
            }
          }}
          className="flex-1 overflow-y-auto p-6 space-y-6"
        >
          {/* Read-only system notice */}
          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-blue-900">
            <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <p>
              Administrative privileges active. Employees cannot edit their own company credentials or department information directly.
            </p>
          </div>

          {/* Section: Personal Info */}
          <div className="space-y-4">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider pb-1 border-b border-slate-100">
              Personal Information
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Employee ID <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={30}
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  First Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value);
                    markTouched('firstName');
                  }}
                  onBlur={() => markTouched('firstName')}
                  className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 ${getFieldBorderClass(
                    'firstName',
                    firstNameError
                  )}`}
                />
                {touched.firstName && firstNameError && (
                  <p className="mt-1 text-xs text-rose-600">{firstNameError}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Last Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => {
                    setLastName(e.target.value);
                    markTouched('lastName');
                  }}
                  onBlur={() => markTouched('lastName')}
                  className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 ${getFieldBorderClass(
                    'lastName',
                    lastNameError
                  )}`}
                />
                {touched.lastName && lastNameError && (
                  <p className="mt-1 text-xs text-rose-600">{lastNameError}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {GENDERS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mobile Number <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  placeholder="9876543210"
                  value={mobileNumber}
                  onChange={(e) => {
                    setMobileNumber(e.target.value);
                    markTouched('mobileNumber');
                  }}
                  onBlur={() => markTouched('mobileNumber')}
                  className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 ${getFieldBorderClass(
                    'mobileNumber',
                    mobileNumberError
                  )}`}
                />
                {touched.mobileNumber && mobileNumberError && (
                  <p className="mt-1 text-xs text-rose-600">{mobileNumberError}</p>
                )}
                {touched.mobileNumber && !mobileNumberError && (
                  <p className="mt-1 text-[11px] text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Valid 10-digit mobile number
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Personal Email <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="employee.personal@gmail.com"
                  value={personalEmail}
                  onChange={(e) => {
                    setPersonalEmail(e.target.value);
                    markTouched('personalEmail');
                  }}
                  onBlur={() => markTouched('personalEmail')}
                  className={`w-full px-3 py-2 border rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 ${getFieldBorderClass(
                    'personalEmail',
                    personalEmailError
                  )}`}
                />
                {touched.personalEmail && personalEmailError && (
                  <p className="mt-1 text-xs text-rose-600">{personalEmailError}</p>
                )}
                {touched.personalEmail && !personalEmailError && (
                  <p className="mt-1 text-[11px] text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Valid Gmail address
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Section: Organization Details */}
          <div className="space-y-4 pt-4 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider pb-1 border-b border-slate-100 flex items-center gap-2">
              <Building className="w-4 h-4 text-blue-600" /> Organization & Role Assignment
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Company Email <span className="text-rose-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  placeholder="employee@gmail.com"
                  value={companyEmail}
                  onChange={(e) => {
                    setCompanyEmail(e.target.value);
                    markTouched('companyEmail');
                  }}
                  onBlur={() => markTouched('companyEmail')}
                  className={`w-full px-3 py-2 border rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 ${getFieldBorderClass(
                    'companyEmail',
                    companyEmailError
                  )}`}
                />
                {touched.companyEmail && companyEmailError && (
                  <p className="mt-1 text-xs text-rose-600">{companyEmailError}</p>
                )}
                {touched.companyEmail && !companyEmailError && (
                  <p className="mt-1 text-[11px] text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Valid Gmail address
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
                <select
                  value={department}
                  required
                  onChange={(e) => handleDepartmentChange(e.target.value as DepartmentType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {!departments.includes(department) && <option value={department} disabled>{department}</option>}
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
                <select
                  value={selectedTitle}
                  disabled={!options.length}
                  required
                  onChange={(e) => setDesignation(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {!options.length && (
                    <option value="">{error || (loading ? 'Loading designations?' : 'No designations available')}</option>
                  )}
                  {options.length > 0 && !selectedTitle && <option value="" disabled>Select a designation</option>}
                  {options.map(({ title: d }) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Reporting Manager (Super Admin Transfer Only)
                </label>
                <input
                  type="text"
                  readOnly
                  value={employee?.reportingManagerName || 'Branch Admin'}
                  className="w-full px-3 py-2 border border-slate-200 bg-slate-50 rounded-lg text-sm text-slate-600 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Employment Type</label>
                <select
                  value={employmentType}
                  onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {EMPLOYMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Joining Date</label>
                <input
                  type="date"
                  required
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as RoleType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Account Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EmployeeStatusType)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </div>

            <div className="pt-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Dashboard Access
              </label>
              <DashboardAccessToggle
                enabled={dashboardAccess}
                disabled={status === 'Inactive'}
                onChange={setDashboardAccess}
                label={dashboardAccess ? 'Access Enabled' : 'Access Disabled'}
              />
              {status === 'Inactive' && (
                <p className="text-[11px] text-amber-700 mt-1">
                  Access is automatically disabled while employee status is Inactive.
                </p>
              )}
            </div>
          </div>

          {/* Drawer Actions */}
          <div className="flex items-center justify-end gap-3 pt-6 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-md transition"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default EditEmployeeDrawer;
