import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  User,
  Role,
  Branch,
  BranchTiming,
  Employee,
  EmployeeTransfer,
  Department,
  Designation,
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  Attendance,
  AttendanceLog,
  Task,
  TaskAssignment,
  TaskUpdate,
  WorkUpdate,
  PerformanceReview,
  Announcement,
  CalendarEvent,
  Holiday,
  Notification,
  EmployeeHistory,
  AttendanceCorrection,
  ProfileUpdateRequest,
  TeamMember,
  LeaveConflict,
  AuditLog,
  Setting,
} from '../models';
import { AppError } from '../utils/appError.util';
import { hashPassword } from '../utils/password.util';
import { formatTime12Hour, getOfficeDateParts, getTodayDateString, isWeekend, OFFICE_TIMEZONE, parseTimeToMinutes } from '../utils/dateUtils.util';
import { ADMIN_ROLES, ROLES } from '../constants/roles.constants';
import {
  validateCompanyEmailFormat,
  validatePersonalEmailFormat,
  validatePhoneFormat,
  validateStrongPassword,
  EMAIL_ERRORS,
  PERSONAL_EMAIL_ERRORS,
  PHONE_ERRORS,
  PASSWORD_ERRORS,
} from '../validators/employee.validator';
import auditLogService from './auditLog.service';
import attendanceService from './attendance.service';
import departmentService from './department.service';
import leaveService from './leave.service';
import notificationService from './notification.service';
import emitHrmsSync from '../utils/syncEmitter.util';
import { saveBase64Image } from '../utils/fileStorage.util';

export interface CreateEmployeeDTO {
  employee_code?: string;
  first_name: string;
  last_name: string;
  company_email: string;
  personal_email?: string | null;
  password?: string;
  temporary_password?: string;
  confirm_password?: string;
  confirmPassword?: string;
  phone?: string;
  profile_picture?: string | null;
  profilePicture?: string | null;
  photo_url?: string | null;
  department_id?: number | null;
  department_name?: string;
  designation_id?: number | null;
  designation_title?: string;
  reporting_manager_id?: number | null;
  reporting_manager_type?: 'Admin' | 'None' | string | null;
  role_id?: number;
  role_name?: string;
  dashboard_access?: 'admin' | 'employee' | 'both';
  dashboard_access_enabled?: boolean;
  joining_date?: string;
  date_of_birth?: string | null;
  employment_type?: 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern' | string;
  employment_status?: 'Active' | 'On Leave' | 'Inactive' | 'Terminated';
  gender?: string | null;
  address?: string;
  salary?: number | null;
}

export class EmployeeService {
  private ensureEmployeeBranchScope(emp: Employee, branchIdScope?: number | null) {
    if (branchIdScope && Number(emp.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot access or modify employees from another branch.', 403);
    }
  }

  private async resolveCreatorBranchContext(adminUserId: number) {
    const adminUser = await User.findByPk(adminUserId, {
      include: [
        { model: Employee, as: 'employee', attributes: ['id', 'full_name', 'branch_id'] },
        { model: Branch, as: 'branch' },
      ],
    });
    const adminEmp = adminUser?.get('employee') as Employee | undefined;
    let branch = adminUser?.get('branch') as Branch | undefined;
    const branchId = adminEmp?.branch_id ?? adminUser?.branch_id ?? branch?.id ?? null;
    if (!branch && branchId) {
      branch = (await Branch.findByPk(branchId)) || undefined;
    }
    if (!branch) {
      branch = (await Branch.findOne({ where: { is_default: true }, order: [['id', 'ASC']] })) || undefined;
    }
    const managerName =
      adminEmp?.full_name || adminUser?.email?.split('@')[0] || 'Branch Admin';
    return {
      branchId: branch?.id ?? branchId ?? null,
      officeLocation: branch?.office_location || null,
      timezone: branch?.timezone || 'Asia/Kolkata',
      managerEmpId: adminEmp?.id ?? null,
      managerName,
    };
  }

  private async resolveDesignationId(
    departmentId: number | null | undefined,
    selection: { designation_id?: number | null; designation_title?: string }
  ): Promise<number | null> {
    const title = selection.designation_title?.trim();
    if (selection.designation_id === null || (selection.designation_id === undefined && !title)) return null;
    if (!departmentId) throw new AppError('Select a department before choosing a designation.', 400);

    const designation = await Designation.findOne({
      where: {
        department_id: departmentId,
        status: 'Active',
        ...(selection.designation_id !== undefined ? { id: selection.designation_id } : { title }),
      },
    });
    if (!designation) throw new AppError('Select an active designation in the selected department.', 400);
    return designation.id;
  }

  private async assertDepartmentBranch(departmentId: number, branchId?: number | null) {
    const department = await Department.findByPk(departmentId);
    if (!department) throw new AppError('Selected department not found.', 404);
    if (branchId != null && Number(department.branch_id) !== Number(branchId)) {
      throw new AppError('Select a department from the employee’s branch.', 403);
    }
  }

  public async getMetadata(branchId?: number | null) {
    const deptWhere: Record<string, unknown> = { status: 'Active' };
    const desigWhere: Record<string, unknown> = { status: 'Active' };
    const mgrWhere: Record<string, unknown> = { employment_status: 'Active', is_deleted: false };
    if (branchId) {
      deptWhere.branch_id = branchId;
      desigWhere.branch_id = branchId;
      mgrWhere.branch_id = branchId;
    }
    const [departments, designations, roles, managers] = await Promise.all([
      Department.findAll({ where: deptWhere, order: [['name', 'ASC']] }),
      Designation.findAll({ where: desigWhere, order: [['title', 'ASC']] }),
      Role.findAll({ where: { name: { [Op.ne]: ROLES.SUPER_ADMIN } }, order: [['name', 'ASC']] }),
      Employee.findAll({
        where: mgrWhere,
        attributes: ['id', 'employee_code', 'full_name', 'department_id', 'designation_id', 'branch_id'],
        order: [['full_name', 'ASC']],
      }),
    ]);
    return { departments, designations, roles, managers };
  }

  public async listEmployees(filters: {
    search?: string;
    departmentId?: number;
    branchId?: number | null;
    adminId?: number | null;
    status?: string;
    includeDeleted?: boolean;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const where: Record<string, unknown> = filters.includeDeleted ? {} : { is_deleted: false };

    if (filters.branchId) where.branch_id = filters.branchId;
    if (filters.adminId) where.admin_id = filters.adminId;
    if (filters.departmentId) where.department_id = filters.departmentId;
    if (filters.status && filters.status !== 'All') where.employment_status = filters.status;
    if (filters.search) {
      const q = `%${filters.search.trim()}%`;
      where[Op.or as unknown as string] = [
        { full_name: { [Op.like]: q } },
        { company_email: { [Op.like]: q } },
        { employee_code: { [Op.like]: q } },
      ];
    }

    const superAdminRole = await Role.findOne({ where: { name: ROLES.SUPER_ADMIN } });

    const { rows, count } = await Employee.findAndCountAll({
      where,
      attributes: { exclude: ['salary'] },
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'branch_code', 'name', 'office_location', 'city', 'state', 'timezone'] },
        { model: Department, as: 'department' },
        { model: Designation, as: 'designation' },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'role_id', 'branch_id', 'dashboard_access', 'is_active', 'last_login_at'],
          where: superAdminRole ? { role_id: { [Op.ne]: superAdminRole.id } } : undefined,
          include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
        },
        { model: Employee, as: 'reportingManager', attributes: ['id', 'full_name', 'employee_code'] },
      ],
      order: [['createdAt', 'DESC']],
      offset: (page - 1) * limit,
      limit,
    });

    return {
      employees: rows,
      pagination: { total: count, page, limit, totalPages: Math.ceil(count / limit) },
    };
  }

  public async getEmployeeById(id: number, includeSalary = false, branchIdScope?: number | null) {
    const emp = await Employee.findByPk(id, {
      attributes: includeSalary ? undefined : { exclude: ['salary'] },
      include: [
        { model: Branch, as: 'branch', include: [{ model: BranchTiming, as: 'timings' }] },
        { model: Department, as: 'department' },
        { model: Designation, as: 'designation' },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'role_id', 'branch_id', 'dashboard_access', 'is_active', 'last_login_at'],
          include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
        },
        { model: Employee, as: 'reportingManager', attributes: ['id', 'full_name', 'employee_code'] },
      ],
    });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);
    return emp;
  }

  private async resolveReportingManagerId(
    reportingManagerType?: string | null,
    reportingManagerId?: number | null
  ): Promise<number | null> {
    if (reportingManagerType === 'None') {
      return null;
    }
    if (reportingManagerType === 'Admin') {
      const adminRole = await Role.findOne({ where: { name: 'Admin' } });
      if (adminRole) {
        const adminUser = await User.findOne({ where: { role_id: adminRole.id, is_active: true } });
        if (adminUser) {
          const adminEmp = await Employee.findOne({ where: { user_id: adminUser.id, is_deleted: false } });
          if (adminEmp) return adminEmp.id;
        }
      }
      const fallbackAdmin = await Employee.findOne({ where: { is_deleted: false }, order: [['id', 'ASC']] });
      return fallbackAdmin ? fallbackAdmin.id : null;
    }
    return reportingManagerId || null;
  }

  public async createEmployee(dto: CreateEmployeeDTO, adminUserId: number) {
    const emailErr = validateCompanyEmailFormat(dto.company_email);
    if (emailErr) {
      throw new AppError(emailErr, 400);
    }

    const personalEmailErr = validatePersonalEmailFormat(dto.personal_email);
    if (personalEmailErr) {
      throw new AppError(personalEmailErr, 400);
    }

    const phoneErr = validatePhoneFormat(dto.phone);
    if (phoneErr) {
      throw new AppError(phoneErr, 400);
    }

    const rawPassword = dto.password !== undefined ? dto.password : dto.temporary_password;
    const passErr = validateStrongPassword(rawPassword);
    if (passErr) {
      throw new AppError(passErr, 400);
    }

    const rawConfirm =
      dto.confirm_password !== undefined ? dto.confirm_password : dto.confirmPassword;
    if (rawConfirm !== undefined && rawConfirm !== rawPassword) {
      throw new AppError(PASSWORD_ERRORS.MISMATCH, 400);
    }

    const email = dto.company_email.trim().toLowerCase();
    const personalEmail = (dto.personal_email as string).trim().toLowerCase();
    const phone = dto.phone!;

    const [existingUser, existingEmpEmail, existingPersonalEmail, existingEmpPhone] = await Promise.all([
      User.findOne({ where: { email } }),
      Employee.findOne({ where: { company_email: email } }),
      Employee.findOne({ where: { personal_email: personalEmail, is_deleted: false } }),
      Employee.findOne({ where: { phone, is_deleted: false } }),
    ]);
    if (existingUser || existingEmpEmail) {
      throw new AppError(EMAIL_ERRORS.ALREADY_REGISTERED, 409);
    }
    if (existingPersonalEmail) {
      throw new AppError(PERSONAL_EMAIL_ERRORS.ALREADY_EXISTS, 409);
    }
    if (existingEmpPhone) {
      throw new AppError(PHONE_ERRORS.ALREADY_REGISTERED, 409);
    }

    // Resolve or generate Employee Code and strictly prevent duplicates
    let employeeCode = dto.employee_code?.trim();
    if (employeeCode) {
      const duplicateCode = await Employee.findOne({ where: { employee_code: employeeCode } });
      if (duplicateCode) {
        throw new AppError(`Employee ID "${employeeCode}" already exists.`, 409);
      }
    } else {
      const employeeCount = await Employee.count();
      employeeCode = `GW-EMP-${1001 + employeeCount + Math.floor(Math.random() * 50)}`;
    }

    // Resolve Creator Branch & Logged-in Admin Reporting Manager
    const creatorCtx = await this.resolveCreatorBranchContext(adminUserId);

    // Resolve Department by ID or exact name within creator's branch first
    let resolvedDeptId = dto.department_id ?? null;
    if (!resolvedDeptId && dto.department_name?.trim()) {
      const dept =
        (creatorCtx.branchId
          ? await Department.findOne({ where: { name: dto.department_name.trim(), branch_id: creatorCtx.branchId } })
          : null) ||
        (await Department.findOne({ where: { name: dto.department_name.trim() } }));
      if (!dept) {
        throw new AppError(`Department "${dto.department_name}" does not exist.`, 400);
      }
      resolvedDeptId = dept.id;
    }

    if (resolvedDeptId != null) await this.assertDepartmentBranch(resolvedDeptId, creatorCtx.branchId);
    const resolvedDesigId = await this.resolveDesignationId(resolvedDeptId, dto);

    let role: Role | null = null;
    if (dto.role_id) {
      role = await Role.findByPk(dto.role_id);
    } else if (dto.role_name) {
      role = await Role.findOne({ where: { name: dto.role_name } });
    } else {
      role = await Role.findOne({ where: { name: 'Employee' } });
    }
    if (!role || role.name === ROLES.SUPER_ADMIN) {
      throw new AppError('Invalid role selected.', 400);
    }
    if (ADMIN_ROLES.includes(role.name) && role.name !== ROLES.SUPER_ADMIN) {
      const creator = await User.findByPk(adminUserId, {
        include: [{ model: Role, as: 'role', attributes: ['name'] }],
      });
      const creatorRole = creator?.get('role') as Role | undefined;
      if (creatorRole?.name !== ROLES.SUPER_ADMIN) {
        throw new AppError('Only a Super Admin can create Admin accounts.', 403);
      }
    }

    const passwordHash = await hashPassword(rawPassword as string);
    // Strict Enterprise Rule: Logged-in Admin is ALWAYS the automatic Reporting Manager
    const resolvedReportingManagerId = creatorCtx.managerEmpId;
    const resolvedReportingManagerName = creatorCtx.managerName;

    const empStatus = dto.employment_status || 'Active';
    const isUserActive =
      empStatus === 'Active' && (dto.dashboard_access_enabled !== undefined ? Boolean(dto.dashboard_access_enabled) : true);

    const normalizeEmpType = (raw?: string): 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern' => {
      const v = (raw || '').toLowerCase();
      if (v === 'part-time') return 'Part-Time';
      if (v === 'contract') return 'Contract';
      if (v === 'intern') return 'Intern';
      return 'Full-Time';
    };

    const result = await sequelize.transaction(async (t) => {
      const user = await User.create(
        {
          email,
          password_hash: passwordHash,
          role_id: role!.id,
          branch_id: creatorCtx.branchId,
          created_by_user_id: adminUserId,
          dashboard_access: dto.dashboard_access || (role!.name === 'Admin' ? 'both' : 'employee'),
          is_active: isUserActive,
        },
        { transaction: t }
      );

      const fullName = `${dto.first_name.trim()} ${dto.last_name.trim()}`.trim();
      const savedProfilePic = saveBase64Image(dto.photo_url || dto.profile_picture || dto.profilePicture);
      const employee = await Employee.create(
        {
          user_id: user.id,
          employee_code: employeeCode!,
          first_name: dto.first_name.trim(),
          last_name: dto.last_name.trim(),
          full_name: fullName,
          company_email: email,
          personal_email: personalEmail,
          phone,
          profile_picture: savedProfilePic,
          department_id: resolvedDeptId,
          designation_id: resolvedDesigId,
          reporting_manager_id: resolvedReportingManagerId,
          reporting_manager_name: resolvedReportingManagerName,
          branch_id: creatorCtx.branchId,
          admin_id: adminUserId,
          office_location: creatorCtx.officeLocation,
          timezone: creatorCtx.timezone,
          date_of_birth: dto.date_of_birth || null,
          joining_date: dto.joining_date || getTodayDateString(),
          employment_type: normalizeEmpType(dto.employment_type),
          employment_status: empStatus,
          gender: dto.gender || null,
          is_deleted: false,
          address: dto.address || null,
          salary: dto.salary ?? null,
        },
        { transaction: t }
      );

      const currentYear = new Date().getFullYear();
      const leaveTypes = await LeaveType.findAll({ where: { is_active: true }, transaction: t });
      for (const lt of leaveTypes) {
        await LeaveBalance.create(
          {
            employee_id: employee.id,
            leave_type_id: lt.id,
            year: currentYear,
            allocated_days: Number(lt.default_days_per_year),
            used_days: 0,
            pending_days: 0,
            remaining_days: Number(lt.default_days_per_year),
          },
          { transaction: t }
        );
      }

      await EmployeeHistory.create(
        {
          employee_id: employee.id,
          event_type: 'Joined',
          title: 'Employee Account Created',
          description: `Onboarded as ${fullName} (${employeeCode}) with ${role!.name} role.`,
          performed_by: adminUserId,
        },
        { transaction: t }
      );

      return { employee, user, roleName: role!.name };
    });

    if ((ADMIN_ROLES as readonly string[]).includes(result.roleName)) {
      await notificationService.syncAdminNotificationHistory(result.user.id);
    }

    await auditLogService.log({
      userId: adminUserId,
      action: 'CREATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: result.employee.id,
      module: 'Employee Management',
      affectedRecord: `${result.employee.full_name} (${result.employee.employee_code})`,
      branchId: creatorCtx.branchId,
      newValues: { employee_code: result.employee.employee_code, email, role: result.roleName },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Added',
      `${result.employee.full_name} (${result.employee.employee_code}) joined as ${result.roleName}.`,
      '/employees',
      creatorCtx.branchId
    );

    const fullEmp = await this.getEmployeeById(result.employee.id);
    emitHrmsSync('employee', 'CREATED', { employeeId: result.employee.id, branchId: creatorCtx.branchId });
    return {
      employee: fullEmp,
      generatedCredentials: {
        email,
      },
    };
  }

  public async updateEmployee(
    id: number,
    updates: Partial<CreateEmployeeDTO> & { is_active?: boolean },
    adminUserId: number,
    branchIdScope?: number | null
  ) {
    const emp = await Employee.findByPk(id, { include: [{ model: User, as: 'user' }] });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    if (updates.employee_code !== undefined) {
      const employeeCode = String(updates.employee_code).trim();
      if (!employeeCode) throw new AppError('Employee ID is required.', 400);
      if (employeeCode.length > 30) throw new AppError('Employee ID cannot exceed 30 characters.', 400);
      const duplicateCode = await Employee.findOne({
        where: { employee_code: employeeCode, id: { [Op.ne]: emp.id } },
      });
      if (duplicateCode) throw new AppError('Employee ID is already in use.', 409);
      emp.employee_code = employeeCode;
    }

    const user = await User.findByPk(emp.user_id);
    const targetRole = user ? await Role.findByPk(user.role_id) : null;
    let requestedRole: Role | null = null;
    if (updates.role_id !== undefined) {
      requestedRole = await Role.findByPk(updates.role_id);
    } else if (updates.role_name) {
      requestedRole = await Role.findOne({ where: { name: updates.role_name } });
    }
    if ((updates.role_id !== undefined || updates.role_name) && !requestedRole) {
      throw new AppError('Invalid role selected.', 400);
    }
    if (
      requestedRole &&
      (requestedRole.name === ROLES.SUPER_ADMIN ||
        (requestedRole.name === ROLES.ADMIN && targetRole?.name !== ROLES.ADMIN) ||
        (targetRole?.name === ROLES.ADMIN && requestedRole.name !== ROLES.ADMIN))
    ) {
      throw new AppError('Admin and Super Admin accounts must be managed through the Super Admin module.', 403);
    }

    const oldSnapshot = emp.toJSON();
    if (updates.first_name !== undefined) emp.first_name = updates.first_name.trim();
    if (updates.last_name !== undefined) emp.last_name = updates.last_name.trim();
    emp.full_name = `${emp.first_name} ${emp.last_name}`.trim();
    if (updates.gender !== undefined) emp.gender = updates.gender;

    if (updates.phone !== undefined) {
      const phoneErr = validatePhoneFormat(updates.phone);
      if (phoneErr) {
        throw new AppError(phoneErr, 400);
      }
      const existingPhone = await Employee.findOne({
        where: { phone: updates.phone, is_deleted: false, id: { [Op.ne]: emp.id } },
      });
      if (existingPhone) {
        throw new AppError(PHONE_ERRORS.ALREADY_REGISTERED, 409);
      }
      emp.phone = updates.phone;
    }

    if (targetRole?.name === ROLES.ADMIN) {
      if (updates.department_id !== undefined && Number(updates.department_id) !== Number(emp.department_id)) {
        const requestedDepartment =
          updates.department_id === null ? null : await Department.findByPk(updates.department_id);
        if (requestedDepartment?.name !== 'Administration') {
          throw new AppError('An Admin must remain in the Administration department.', 400);
        }
      }
      if (updates.department_name?.trim() && updates.department_name.trim() !== 'Administration') {
        throw new AppError('An Admin must remain in the Administration department.', 400);
      }
      const adminDepartment =
        (emp.branch_id
          ? await Department.findOne({ where: { name: 'Administration', branch_id: emp.branch_id } })
          : null) || (await Department.findOne({ where: { name: 'Administration' } }));
      if (!adminDepartment) {
        throw new AppError('Administration department could not be found for this Admin.', 500);
      }
      emp.department_id = adminDepartment.id;
    } else if (updates.department_id !== undefined) {
      emp.department_id = updates.department_id;
    } else if (updates.department_name?.trim()) {
      const dept =
        (emp.branch_id
          ? await Department.findOne({ where: { name: updates.department_name.trim(), branch_id: emp.branch_id } })
          : null) ||
        (await Department.findOne({ where: { name: updates.department_name.trim() } }));
      if (!dept) {
        throw new AppError(`Department "${updates.department_name}" does not exist.`, 400);
      }
      emp.department_id = dept.id;
    }

    if (emp.department_id != null && Number(emp.department_id) !== Number(oldSnapshot.department_id)) {
      await this.assertDepartmentBranch(emp.department_id, emp.branch_id);
    }
    if (updates.designation_id !== undefined || updates.designation_title?.trim()) {
      emp.designation_id = await this.resolveDesignationId(emp.department_id, updates);
    } else if (emp.department_id !== oldSnapshot.department_id) {
      emp.designation_id = null;
    }

    if (updates.personal_email !== undefined) {
      const pEmailErr = validatePersonalEmailFormat(updates.personal_email);
      if (pEmailErr) {
        throw new AppError(pEmailErr, 400);
      }
      const newPersonalEmail = (updates.personal_email as string).trim().toLowerCase();
      const existingPersonal = await Employee.findOne({
        where: { personal_email: newPersonalEmail, is_deleted: false, id: { [Op.ne]: emp.id } },
      });
      if (existingPersonal) {
        throw new AppError(PERSONAL_EMAIL_ERRORS.ALREADY_EXISTS, 409);
      }
      emp.personal_email = newPersonalEmail;
    }

    if (updates.reporting_manager_type !== undefined) {
      emp.reporting_manager_id = await this.resolveReportingManagerId(
        updates.reporting_manager_type,
        updates.reporting_manager_id
      );
    } else if (updates.reporting_manager_id !== undefined) {
      emp.reporting_manager_id = updates.reporting_manager_id;
    }
    if (updates.employment_type !== undefined) {
      const v = String(updates.employment_type).toLowerCase();
      emp.employment_type =
        v === 'part-time' ? 'Part-Time' : v === 'contract' ? 'Contract' : v === 'intern' ? 'Intern' : 'Full-Time';
    }
    if (updates.employment_status !== undefined) emp.employment_status = updates.employment_status;
    if (updates.joining_date !== undefined) emp.joining_date = updates.joining_date;
    if (updates.date_of_birth !== undefined) emp.date_of_birth = updates.date_of_birth;
    if (updates.address !== undefined) emp.address = updates.address;
    if (updates.photo_url !== undefined || updates.profile_picture !== undefined || updates.profilePicture !== undefined) {
      const pic = updates.photo_url || updates.profile_picture || updates.profilePicture;
      emp.profile_picture = saveBase64Image(pic);
    }

    if (updates.company_email !== undefined) {
      const emailErr = validateCompanyEmailFormat(updates.company_email);
      if (emailErr) {
        throw new AppError(emailErr, 400);
      }
      const newEmail = updates.company_email.toLowerCase();
      if (newEmail !== emp.company_email.toLowerCase()) {
        const [existingUser, existingEmp] = await Promise.all([
          User.findOne({ where: { email: newEmail, id: { [Op.ne]: emp.user_id } } }),
          Employee.findOne({ where: { company_email: newEmail, id: { [Op.ne]: emp.id } } }),
        ]);
        if (existingUser || existingEmp) {
          throw new AppError(EMAIL_ERRORS.ALREADY_REGISTERED, 409);
        }
        emp.company_email = newEmail;
        if (user) {
          user.email = newEmail;
        }
      }
    }

    await emp.save();
    if (
      oldSnapshot.department_id !== emp.department_id ||
      emp.employment_status === 'Inactive'
    ) {
      await departmentService.purgeTeamLeadForEmployee(emp.id);
    }
    if (user) {
      if (requestedRole) user.role_id = requestedRole.id;
      if (updates.dashboard_access !== undefined) user.dashboard_access = updates.dashboard_access;
      if (updates.is_active !== undefined) user.is_active = updates.is_active;
      else if (updates.dashboard_access_enabled !== undefined) {
        user.is_active = emp.employment_status !== 'Inactive' && Boolean(updates.dashboard_access_enabled);
      }
      if (updates.password !== undefined) {
        const passErr = validateStrongPassword(updates.password);
        if (passErr) {
          throw new AppError(passErr, 400);
        }
        const rawConfirm =
          updates.confirm_password !== undefined ? updates.confirm_password : updates.confirmPassword;
        if (rawConfirm !== undefined && rawConfirm !== updates.password) {
          throw new AppError(PASSWORD_ERRORS.MISMATCH, 400);
        }
        user.password_hash = await hashPassword(updates.password);
        user.refresh_token_hash = null;
      }
      await user.save();
    }

    if (emp.branch_id) {
      await this.ensureEmployeeBranchScope(emp, emp.branch_id);
    }
    await auditLogService.log({
      userId: adminUserId,
      action: 'UPDATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: emp.id,
      module: 'Employee Management',
      affectedRecord: `${emp.full_name} (${emp.employee_code})`,
      branchId: emp.branch_id ?? null,
      oldValues: { employee_code: oldSnapshot.employee_code, department_id: oldSnapshot.department_id, designation_id: oldSnapshot.designation_id, status: oldSnapshot.employment_status },
      newValues: { employee_code: emp.employee_code, department_id: emp.department_id, designation_id: emp.designation_id, status: emp.employment_status },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Updated',
      `${emp.full_name} (${emp.employee_code}) details were updated.`,
      '/employees',
      emp.branch_id
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id, branchId: emp.branch_id });
    return this.getEmployeeById(emp.id);
  }

  public async activateEmployee(id: number, adminUserId: number, branchIdScope?: number | null) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    emp.employment_status = 'Active';
    emp.inactivity_reason = null;
    await emp.save();

    await User.update(
      { is_active: true },
      { where: { id: emp.user_id } }
    );

    await EmployeeHistory.create({
      employee_id: emp.id,
      event_type: 'StatusChanged',
      title: 'Employee Account Activated',
      description: 'Active status and dashboard login restored by Admin.',
      new_value: 'Active',
      performed_by: adminUserId,
    });

    await notificationService.notifyEmployee(
      emp.id,
      'System',
      'Account Activated',
      'Your employee account has been activated.',
      '/employee/dashboard'
    );

    await auditLogService.log({
      userId: adminUserId,
      action: 'ACTIVATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: emp.id,
      module: 'Employee Management',
      affectedRecord: `${emp.full_name} (${emp.employee_code})`,
      branchId: emp.branch_id ?? null,
      oldValues: { employment_status: 'Inactive' },
      newValues: { employment_status: 'Active' },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Activated',
      `${emp.full_name} (${emp.employee_code}) was activated.`,
      '/employees',
      emp.branch_id
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id, branchId: emp.branch_id });
    return this.getEmployeeById(emp.id);
  }

  public async deactivateEmployee(id: number, reason: string, adminUserId: number, branchIdScope?: number | null) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    emp.employment_status = 'Inactive';
    emp.inactivity_reason = reason?.trim() || 'Deactivated';
    await emp.save();

    await User.update(
      { is_active: false, refresh_token_hash: null, active_session_id: null },
      { where: { id: emp.user_id } }
    );

    // Automatic business rule: remove deactivated employee from Department Team Leads
    await departmentService.purgeTeamLeadForEmployee(emp.id);

    await EmployeeHistory.create({
      employee_id: emp.id,
      event_type: 'StatusChanged',
      title: 'Employee Account Deactivated',
      description: `Deactivated (${emp.inactivity_reason}). Active team lead assignments revoked.`,
      new_value: 'Inactive',
      performed_by: adminUserId,
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'DEACTIVATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: emp.id,
      module: 'Employee Management',
      affectedRecord: `${emp.full_name} (${emp.employee_code})`,
      branchId: emp.branch_id ?? null,
      oldValues: { employment_status: 'Active' },
      newValues: { employment_status: 'Inactive', reason: emp.inactivity_reason },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Deactivated',
      `${emp.full_name} (${emp.employee_code}) was deactivated (${emp.inactivity_reason}).`,
      '/employees',
      emp.branch_id
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id, branchId: emp.branch_id });
    return this.getEmployeeById(emp.id);
  }

  public async toggleDashboardAccess(id: number, enabled: boolean, adminUserId: number, branchIdScope?: number | null) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    const user = await User.findByPk(emp.user_id);
    if (!user) throw new AppError('Associated user account not found.', 404);

    user.is_active = Boolean(enabled);
    if (!enabled) {
      user.refresh_token_hash = null;
      user.active_session_id = null;
    }
    await user.save();

    await auditLogService.log({
      userId: adminUserId,
      action: enabled ? 'GRANT_DASHBOARD_ACCESS' : 'REVOKE_DASHBOARD_ACCESS',
      entityType: 'Employee',
      entityId: emp.id,
      module: 'Employee Security',
      affectedRecord: `${emp.full_name} (${emp.employee_code})`,
      branchId: emp.branch_id ?? null,
      newValues: { dashboardAccessEnabled: Boolean(enabled) },
    });

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id, branchId: emp.branch_id });
    return this.getEmployeeById(emp.id);
  }

  public async resetEmployeePassword(
    id: number,
    newPassword: string | undefined,
    adminUserId: number,
    confirmPassword?: string,
    branchIdScope?: number | null
  ) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    const passErr = validateStrongPassword(newPassword);
    if (passErr) {
      throw new AppError(passErr, 400);
    }
    if (confirmPassword !== undefined && confirmPassword !== newPassword) {
      throw new AppError(PASSWORD_ERRORS.MISMATCH, 400);
    }

    await User.update(
      { password_hash: await hashPassword(newPassword as string), refresh_token_hash: null, active_session_id: null },
      { where: { id: emp.user_id } }
    );

    await auditLogService.log({
      userId: adminUserId,
      action: 'RESET_EMPLOYEE_PASSWORD',
      entityType: 'Employee',
      entityId: emp.id,
      module: 'Employee Security',
      affectedRecord: `${emp.full_name} (${emp.employee_code})`,
      branchId: emp.branch_id ?? null,
    });

    await notificationService.notifyAdmins(
      'System',
      'Password Reset',
      `Password was reset for ${emp.full_name} (${emp.employee_code}).`,
      '/employees',
      emp.branch_id
    );

    emitHrmsSync('employee', 'PASSWORD_RESET', { employeeId: emp.id, branchId: emp.branch_id });

    return {
      employeeId: emp.id,
      email: emp.company_email,
      passwordReset: true,
    };
  }

  public async softDeleteEmployee(id: number, adminUserId: number, branchIdScope?: number | null) {
    const emp = await Employee.findByPk(id);
    if (!emp) throw new AppError('Employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);
    if (emp.user_id === adminUserId) {
      throw new AppError('You cannot permanently delete your own logged-in admin account.', 400);
    }

    const fullName = emp.full_name;
    const empCode = emp.employee_code;
    const deptId = emp.department_id;
    const branchId = emp.branch_id ?? null;
    const targetUserId = emp.user_id;

    await sequelize.transaction(async (t) => {
      await Employee.update(
        { reporting_manager_id: null },
        { where: { reporting_manager_id: id }, transaction: t }
      );
      await AuditLog.update({ user_id: null }, { where: { user_id: targetUserId }, transaction: t });
      await AttendanceCorrection.update(
        { reviewed_by: null },
        { where: { reviewed_by: targetUserId }, transaction: t }
      );
      await LeaveRequest.update(
        { reviewed_by: null },
        { where: { reviewed_by: targetUserId }, transaction: t }
      );
      await WorkUpdate.update(
        { reviewed_by: null },
        { where: { reviewed_by: targetUserId }, transaction: t }
      );
      await ProfileUpdateRequest.update(
        { reviewed_by: null },
        { where: { reviewed_by: targetUserId }, transaction: t }
      );
      await LeaveConflict.update(
        { resolved_by: null },
        { where: { resolved_by: targetUserId }, transaction: t }
      );
      await CalendarEvent.update(
        { created_by: null },
        { where: { created_by: targetUserId }, transaction: t }
      );

      await Announcement.update(
        { created_by: adminUserId },
        { where: { created_by: targetUserId }, transaction: t }
      );
      await Task.update(
        { assigned_by: adminUserId },
        { where: { assigned_by: targetUserId }, transaction: t }
      );
      await PerformanceReview.update(
        { reviewer_id: adminUserId },
        { where: { reviewer_id: targetUserId }, transaction: t }
      );

      const empTasks = await Task.findAll({
        where: { assigned_to: id },
        attributes: ['id'],
        transaction: t,
      });
      const empTaskIds = empTasks.map((tk) => tk.id);
      if (empTaskIds.length > 0) {
        await TaskUpdate.destroy({ where: { task_id: { [Op.in]: empTaskIds } }, transaction: t });
        await TaskAssignment.destroy({ where: { task_id: { [Op.in]: empTaskIds } }, transaction: t });
      }
      await TaskUpdate.destroy({ where: { employee_id: id }, transaction: t });
      await TaskAssignment.destroy({ where: { employee_id: id }, transaction: t });
      await Task.destroy({ where: { assigned_to: id }, transaction: t });

      await AttendanceLog.destroy({ where: { employee_id: id }, transaction: t });
      await AttendanceCorrection.destroy({ where: { employee_id: id }, transaction: t });
      await Attendance.destroy({ where: { employee_id: id }, transaction: t });

      const empLeaves = await LeaveRequest.findAll({
        where: { employee_id: id },
        attributes: ['id'],
        transaction: t,
      });
      const empLeaveIds = empLeaves.map((lr) => lr.id);
      await LeaveConflict.destroy({
        where: {
          [Op.or]: [
            { conflicting_employee_id: id },
            ...(empLeaveIds.length
              ? [
                  { leave_request_id: { [Op.in]: empLeaveIds } },
                  { existing_leave_request_id: { [Op.in]: empLeaveIds } },
                ]
              : []),
          ],
        },
        transaction: t,
      });
      await LeaveRequest.destroy({ where: { employee_id: id }, transaction: t });
      await LeaveBalance.destroy({ where: { employee_id: id }, transaction: t });

      await WorkUpdate.destroy({ where: { employee_id: id }, transaction: t });
      await PerformanceReview.destroy({ where: { employee_id: id }, transaction: t });
      await ProfileUpdateRequest.destroy({ where: { employee_id: id }, transaction: t });
      await EmployeeTransfer.destroy({ where: { employee_id: id }, transaction: t });
      await EmployeeHistory.destroy({ where: { employee_id: id }, transaction: t });
      await TeamMember.destroy({ where: { employee_id: id }, transaction: t });
      await Notification.destroy({
        where: { [Op.or]: [{ employee_id: id }, { user_id: targetUserId }] },
        transaction: t,
      });

      await emp.destroy({ transaction: t });
      await User.destroy({ where: { id: targetUserId }, transaction: t });
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'DELETE_EMPLOYEE_PERMANENT',
      entityType: 'Employee',
      entityId: id,
      module: 'Employee Management',
      affectedRecord: `${fullName} (${empCode})`,
      branchId,
      oldValues: { full_name: fullName, employee_code: empCode },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Permanently Deleted',
      `${fullName} (${empCode}) was permanently removed from the system.`,
      '/employees',
      branchId
    );

    emitHrmsSync('employee', 'DELETED', { employeeId: id, departmentId: deptId, branchId });
    emitHrmsSync('department', 'EMPLOYEE_DELETED', { employeeId: id, departmentId: deptId, branchId });
    return { deleted: true, employeeId: id };
  }

  public async restoreEmployee(id: number, adminUserId: number, branchIdScope?: number | null) {
    const emp = await Employee.findOne({ where: { id, is_deleted: true } });
    if (!emp) throw new AppError('Deleted employee not found.', 404);
    this.ensureEmployeeBranchScope(emp, branchIdScope);

    emp.is_deleted = false;
    emp.deleted_at = null;
    emp.employment_status = 'Active';
    emp.inactivity_reason = null;
    await emp.save();

    await User.update(
      { is_active: true },
      { where: { id: emp.user_id } }
    );

    await EmployeeHistory.create({
      employee_id: emp.id,
      event_type: 'StatusChanged',
      title: 'Employee Account Restored',
      description: 'Soft-deleted employee record restored by Admin.',
      new_value: 'Active',
      performed_by: adminUserId,
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'RESTORE_EMPLOYEE',
      entityType: 'Employee',
      entityId: emp.id,
      branchId: emp.branch_id ?? null,
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Restored',
      `${emp.full_name} (${emp.employee_code}) was restored.`,
      '/employees',
      emp.branch_id
    );

    emitHrmsSync('employee', 'RESTORED', { employeeId: emp.id, branchId: emp.branch_id });
    return this.getEmployeeById(emp.id);
  }

  public async bulkAction(
    ids: number[],
    action: 'activate' | 'deactivate' | 'delete' | 'enableAccess' | 'disableAccess',
    adminUserId: number,
    reason?: string,
    branchIdScope?: number | null
  ) {
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new AppError('At least one employee ID is required for bulk actions.', 400);
    }
    const processed: number[] = [];
    for (const empId of ids) {
      if (action === 'activate') await this.activateEmployee(empId, adminUserId, branchIdScope);
      else if (action === 'deactivate') await this.deactivateEmployee(empId, reason || 'Deactivated', adminUserId, branchIdScope);
      else if (action === 'delete') await this.softDeleteEmployee(empId, adminUserId, branchIdScope);
      else if (action === 'enableAccess') await this.toggleDashboardAccess(empId, true, adminUserId, branchIdScope);
      else if (action === 'disableAccess') await this.toggleDashboardAccess(empId, false, adminUserId, branchIdScope);
      else throw new AppError(`Unsupported bulk action: ${action}`, 400);
      processed.push(empId);
    }
    return { action, processedCount: processed.length, processedIds: processed };
  }

  public async getEmployeeDashboardOverview(employeeId: number, userId: number) {
    const today = getTodayDateString();
    const currentYear = new Date().getFullYear();
    const now = new Date();
    const officeNow = getOfficeDateParts(now);

    const [empRecord, userRecord] = await Promise.all([
      Employee.findByPk(employeeId, { attributes: ['id', 'branch_id', 'department_id'] }),
      User.findByPk(userId, { attributes: ['id', 'branch_id'] }),
    ]);
    // Admin users entering the employee portal can have the authoritative
    // branch on users.branch_id even when a legacy employee row is unassigned.
    const resolvedBranchId = empRecord?.branch_id ?? userRecord?.branch_id ?? null;
    const branchTiming = resolvedBranchId
      ? await BranchTiming.findOne({ where: { branch_id: resolvedBranchId } })
      : null;
    const absentTimeStr = branchTiming?.absent_time || null;
    const absentTimeDisplay = absentTimeStr ? formatTime12Hour(absentTimeStr) : 'the configured branch cutoff';
    const absentMinutesThreshold = branchTiming
      ? Math.max(
          absentTimeStr ? parseTimeToMinutes(absentTimeStr) : 0,
          parseTimeToMinutes(branchTiming.morning_clock_out_end)
        )
      : Number.MAX_SAFE_INTEGER;

    // Ensure auto-absent rule is reflected using the employee's branch absent time
    let todayAttendance = await Attendance.findOne({ where: { employee_id: employeeId, date: today } });
    if (!todayAttendance && officeNow.minutesOfDay >= absentMinutesThreshold) {
      let weekendDays = [0, 6];
      try {
        if (branchTiming?.weekend_days) {
          const parsed = JSON.parse(branchTiming.weekend_days);
          if (Array.isArray(parsed)) weekendDays = parsed;
        } else {
          const weekendSetting = await Setting.findOne({ where: { key: 'weekend_days' } });
          if (weekendSetting?.value) {
            const parsed = JSON.parse(weekendSetting.value);
            if (Array.isArray(parsed)) weekendDays = parsed;
          }
        }
      } catch {
        // Fallback to Sat/Sun
      }

      if (!isWeekend(today, weekendDays)) {
        const holiday = await Holiday.findOne({
          where: {
            date: today,
            ...(resolvedBranchId
              ? { [Op.or]: [{ branch_id: null }, { branch_id: resolvedBranchId }] }
              : {}),
          },
        });
        const approvedLeave = await LeaveRequest.findOne({
          where: {
            employee_id: employeeId,
            status: 'Approved',
            start_date: { [Op.lte]: today },
            end_date: { [Op.gte]: today },
          },
        });
        if (!holiday && !approvedLeave) {
          todayAttendance = await Attendance.create({
            employee_id: employeeId,
            date: today,
            status: 'Absent',
            clock_in: null,
            clock_out: null,
            working_hours: 0,
            working_minutes: 0,
            late_minutes: 0,
            notes: `Auto-marked Absent (Not clocked in by ${absentTimeDisplay})`,
          });
          const empForNotif = await Employee.findByPk(employeeId);
          await EmployeeHistory.create({
            employee_id: employeeId,
            event_type: 'AutoAbsent',
            title: 'Auto Absent Marked',
            description: `Automatically marked Absent on ${today} (no Clock In before ${absentTimeDisplay}).`,
            new_value: 'Absent',
          });
          await Promise.all([
            notificationService.notifyEmployee(
              employeeId,
              'Attendance',
              'Auto Absent Marked',
              `You were marked Absent for ${today} because no Clock In was recorded before ${absentTimeDisplay}.`,
              '/employee/attendance'
            ),
            notificationService.notifyAdmins(
              'Attendance',
              'Auto Absent Alert',
              `${empForNotif?.full_name || 'An employee'} was automatically marked Absent on ${today} (no Clock In before ${absentTimeDisplay}).`,
              '/attendance'
            ),
            auditLogService.log({
              userId: null,
              action: 'AUTO_ABSENT_MARKED',
              entityType: 'Attendance',
              entityId: employeeId,
              newValues: { employeeId, date: today, status: 'Absent' },
            }),
          ]);
        } else if (approvedLeave) {
          todayAttendance = await Attendance.create({
            employee_id: employeeId,
            date: today,
            status: 'On Leave',
            clock_in: null,
            clock_out: null,
            working_hours: 0,
            working_minutes: 0,
            late_minutes: 0,
            notes: 'Approved Leave',
          });
        }
      }
    }

    const employee = await this.getEmployeeById(employeeId);

    const [
      leaveBalances,
      pendingLeavesCount,
      tasks,
      pendingWorkUpdatesCount,
      recentWorkUpdates,
      announcements,
      upcomingHolidays,
      upcomingEvents,
      recentNotifications,
      unreadNotificationsCount,
      birthdays,
    ] = await Promise.all([
      leaveService.getEmployeeBalances(employeeId, currentYear, now.getMonth() + 1),
      LeaveRequest.count({ where: { employee_id: employeeId, status: 'Pending' } }),
      Task.findAll({
        where: { assigned_to: employeeId },
        include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
        order: [['due_date', 'ASC']],
      }),
      WorkUpdate.count({
        where: { employee_id: employeeId, status: { [Op.in]: ['Pending Review', 'Revision Required'] } },
      }),
      WorkUpdate.findAll({
        where: { employee_id: employeeId },
        order: [['work_date', 'DESC']],
        limit: 5,
      }),
      Announcement.findAll({
        where: {
          status: 'Published',
          [Op.or]: [
            { target_audience: 'All' },
            ...(employee.department_id ? [{ target_audience: 'Department', department_id: employee.department_id }] : []),
          ],
        },
        order: [['published_at', 'DESC']],
        limit: 5,
      }).catch(() => []),
      Holiday.findAll({
        where: { date: { [Op.gte]: today } },
        order: [['date', 'ASC']],
        limit: 5,
      }),
      CalendarEvent.findAll({
        where: {
          end_date: { [Op.gte]: today },
          [Op.or]: [
            { department_id: null },
            ...(employee.department_id ? [{ department_id: employee.department_id }] : []),
          ],
        },
        order: [['start_date', 'ASC']],
        limit: 5,
      }).catch(() => []),
      Notification.findAll({
        where: { user_id: userId },
        order: [['createdAt', 'DESC']],
        limit: 6,
      }),
      Notification.count({ where: { user_id: userId, is_read: false } }),
      Employee.findAll({
        where: { employment_status: 'Active', date_of_birth: { [Op.ne]: null } },
        attributes: ['id', 'full_name', 'date_of_birth'],
        limit: 10,
      }),
    ]);

    const pendingTasks = tasks.filter((t) => t.status === 'Pending' || t.status === 'In Progress');
    const completedTasks = tasks.filter((t) => t.status === 'Completed');
    const totalLeaveBalance = leaveBalances.reduce(
      (sum, lb: any) => sum + (lb.is_unlimited ? 0 : Number(lb.remaining_days || 0)),
      0
    );

    // Combine upcoming events (Holidays + Calendar Events + Birthdays this month)
    const currentMonth = new Date().getMonth() + 1;
    const birthdayEvents = birthdays
      .filter((b) => b.date_of_birth && parseInt(b.date_of_birth.split('-')[1], 10) === currentMonth)
      .map((b) => ({
        id: `bday-${b.id}`,
        title: `${b.full_name}'s Birthday`,
        type: 'Birthday',
        date: `${currentYear}-${b.date_of_birth!.slice(5)}`,
        description: 'Employee Birthday',
      }));

    const combinedUpcomingEvents = [
      ...upcomingHolidays.map((h) => ({
        id: `hol-${h.id}`,
        title: h.name,
        type: 'Holiday',
        date: h.date,
        description: h.description || `${h.type} Holiday`,
      })),
      ...upcomingEvents.map((e) => ({
        id: `ev-${e.id}`,
        title: e.title,
        type: e.event_type,
        date: e.start_date,
        description: e.description || e.location || '',
      })),
      ...birthdayEvents,
    ]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 6);

    const serializedTodayAttendance = attendanceService.serializeAttendanceRecord(todayAttendance);
    return {
      employee,
      today,
      summary: {
        todayAttendanceStatus: String(serializedTodayAttendance?.status || 'Not Checked In'),
        workingHours: Number(serializedTodayAttendance?.working_hours || 0),
        lateMinutes: Number(serializedTodayAttendance?.late_minutes || 0),
        lateDuration: String(serializedTodayAttendance?.late_duration || '0 Minutes'),
        totalLeaveBalance,
        pendingTasksCount: pendingTasks.length,
        completedTasksCount: completedTasks.length,
        pendingWorkUpdatesCount,
      },
      todayAttendance: serializedTodayAttendance,
      // Resolve timing from the employee's current branch on every dashboard
      // request. This prevents a stale/default schedule from being cached in
      // the dashboard response after Super Admin updates BranchTiming.
      officeTimezone:
        (employee.get('branch') as Branch | undefined)?.timezone ||
        (userRecord?.branch_id ? (await Branch.findByPk(userRecord.branch_id))?.timezone : null) ||
        OFFICE_TIMEZONE,
      officeTiming: branchTiming?.toJSON() || null,
      todayTasks: pendingTasks.slice(0, 6),
      leaveOverview: {
        balances: leaveBalances,
        pendingRequestsCount: pendingLeavesCount,
      },
      announcements,
      upcomingEvents: combinedUpcomingEvents,
      notifications: {
        items: recentNotifications,
        unreadCount: unreadNotificationsCount,
      },
      recentWorkUpdates,
    };
  }

  public async getAdminDashboardOverview(branchId?: number | null) {
    const today = getTodayDateString();
    const empWhere: Record<string, unknown> = { is_deleted: false };
    const activeEmpWhere: Record<string, unknown> = { employment_status: 'Active', is_deleted: false };
    if (branchId) {
      empWhere.branch_id = branchId;
      activeEmpWhere.branch_id = branchId;
    }

    const branchEmployees = await Employee.findAll({
      where: empWhere,
      attributes: ['id', 'employment_status'],
    });
    const branchEmpIds = branchEmployees.map((e) => e.id);
    const hasScopedIds = branchId ? branchEmpIds : null;
    const empScopeFilter = hasScopedIds ? { employee_id: hasScopedIds } : {};
    const taskScopeFilter = hasScopedIds ? { assigned_to: hasScopedIds } : {};

    const [
      totalEmployees,
      activeEmployees,
      presentToday,
      lateToday,
      onLeaveToday,
      pendingLeaves,
      pendingCorrections,
      pendingWorkUpdates,
      pendingProfileRequests,
      totalTasks,
      completedTasks,
      recentEmployees,
      recentLeaves,
      todayHoliday,
      recentAnnouncements,
      employeesWithDob,
    ] = await Promise.all([
      Employee.count({ where: empWhere }),
      Employee.count({ where: activeEmpWhere }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : Attendance.count({ where: { ...empScopeFilter, date: today, status: { [Op.in]: ['Present', 'Late', 'Half Day'] } } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : Attendance.count({ where: { ...empScopeFilter, date: today, status: 'Late' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : Attendance.count({ where: { ...empScopeFilter, date: today, status: 'On Leave' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : LeaveRequest.count({ where: { ...empScopeFilter, status: 'Pending' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : AttendanceCorrection.count({ where: { ...empScopeFilter, status: 'Pending' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : WorkUpdate.count({ where: { ...empScopeFilter, status: 'Pending Review' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : ProfileUpdateRequest.count({ where: { ...empScopeFilter, status: 'Pending' } }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : Task.count({ where: taskScopeFilter }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve(0)
        : Task.count({ where: { ...taskScopeFilter, status: 'Completed' } }),
      Employee.findAll({
        where: empWhere,
        attributes: { exclude: ['salary'] },
        include: [
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: Designation, as: 'designation', attributes: ['id', 'title'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      }),
      hasScopedIds && hasScopedIds.length === 0
        ? Promise.resolve([])
        : LeaveRequest.findAll({
            where: { ...empScopeFilter, status: 'Pending' },
            include: [
              { model: Employee, as: 'employee', attributes: ['id', 'full_name', 'employee_code'] },
              { model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] },
            ],
            order: [['createdAt', 'DESC']],
            limit: 5,
          }),
      Holiday.findOne({
        where: {
          date: today,
          ...(branchId ? { [Op.or]: [{ branch_id: null }, { branch_id: branchId }] } : {}),
        },
      }),
      Announcement.findAll({
        where: { status: 'Published' },
        order: [['published_at', 'DESC']],
        limit: 5,
      }).catch(() => []),
      Employee.findAll({
        where: { ...activeEmpWhere, date_of_birth: { [Op.ne]: null } },
        attributes: ['id', 'full_name', 'date_of_birth'],
        include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
        limit: 20,
      }),
    ]);

    const absentToday = Math.max(0, activeEmployees - presentToday - onLeaveToday);
    const branchTiming = branchId
      ? await BranchTiming.findOne({ where: { branch_id: branchId } })
      : null;

    return {
      officeTiming: branchTiming?.toJSON() || null,
      stats: {
        totalEmployees,
        activeEmployees,
        presentToday,
        absentToday,
        lateToday,
        employeesOnLeave: onLeaveToday,
        pendingLeaves,
        pendingCorrections,
        pendingWorkUpdates,
        pendingProfileRequests,
        totalTasks,
        completedTasks,
      },
      todayHoliday,
      recentAnnouncements,
      upcomingBirthdays: employeesWithDob,
      recentEmployees,
      pendingLeaveRequests: recentLeaves,
    };
  }
}

export default new EmployeeService();
