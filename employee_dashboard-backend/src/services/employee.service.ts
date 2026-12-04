import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  User,
  Role,
  Employee,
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
import { getOfficeDateParts, getTodayDateString, isWeekend } from '../utils/dateUtils.util';
import { ADMIN_ROLES } from '../constants/roles.constants';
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
  public async getMetadata() {
    const [departments, designations, roles, managers] = await Promise.all([
      Department.findAll({ where: { status: 'Active' }, order: [['name', 'ASC']] }),
      Designation.findAll({ where: { status: 'Active' }, order: [['title', 'ASC']] }),
      Role.findAll({ order: [['name', 'ASC']] }),
      Employee.findAll({
        where: { employment_status: 'Active', is_deleted: false },
        attributes: ['id', 'employee_code', 'full_name', 'department_id', 'designation_id'],
        order: [['full_name', 'ASC']],
      }),
    ]);
    return { departments, designations, roles, managers };
  }

  public async listEmployees(filters: {
    search?: string;
    departmentId?: number;
    status?: string;
    includeDeleted?: boolean;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const where: Record<string, unknown> = filters.includeDeleted ? {} : { is_deleted: false };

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

    const { rows, count } = await Employee.findAndCountAll({
      where,
      attributes: { exclude: ['salary'] },
      include: [
        { model: Department, as: 'department' },
        { model: Designation, as: 'designation' },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'role_id', 'dashboard_access', 'is_active', 'last_login_at'],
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

  public async getEmployeeById(id: number, includeSalary = false) {
    const emp = await Employee.findByPk(id, {
      attributes: includeSalary ? undefined : { exclude: ['salary'] },
      include: [
        { model: Department, as: 'department' },
        { model: Designation, as: 'designation' },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'role_id', 'dashboard_access', 'is_active', 'last_login_at'],
          include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
        },
        { model: Employee, as: 'reportingManager', attributes: ['id', 'full_name', 'employee_code'] },
      ],
    });
    if (!emp) throw new AppError('Employee not found.', 404);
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

    // Resolve Department by ID or exact name
    let resolvedDeptId = dto.department_id ?? null;
    if (!resolvedDeptId && dto.department_name?.trim()) {
      const dept = await Department.findOne({ where: { name: dto.department_name.trim() } });
      if (!dept) {
        throw new AppError(`Department "${dto.department_name}" does not exist.`, 400);
      }
      resolvedDeptId = dept.id;
    }

    // Resolve Designation by ID or exact title (within department if provided)
    let resolvedDesigId = dto.designation_id ?? null;
    if (!resolvedDesigId && dto.designation_title?.trim()) {
      const desigWhere: Record<string, unknown> = { title: dto.designation_title.trim() };
      if (resolvedDeptId) desigWhere.department_id = resolvedDeptId;
      let desig = await Designation.findOne({ where: desigWhere });
      if (!desig && resolvedDeptId) {
        desig = await Designation.findOne({ where: { title: dto.designation_title.trim() } });
      }
      if (!desig) {
        throw new AppError(`Designation "${dto.designation_title}" does not exist.`, 400);
      }
      resolvedDesigId = desig.id;
    }

    let role: Role | null = null;
    if (dto.role_id) {
      role = await Role.findByPk(dto.role_id);
    } else if (dto.role_name) {
      role = await Role.findOne({ where: { name: dto.role_name } });
    } else {
      role = await Role.findOne({ where: { name: 'Employee' } });
    }
    if (!role) throw new AppError('Invalid role selected.', 400);

    const passwordHash = await hashPassword(rawPassword as string);
    const resolvedReportingManagerId = await this.resolveReportingManagerId(
      dto.reporting_manager_type,
      dto.reporting_manager_id
    );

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
      newValues: { employee_code: result.employee.employee_code, email, role: result.roleName },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Added',
      `${result.employee.full_name} (${result.employee.employee_code}) joined as ${result.roleName}.`,
      '/employees'
    );

    const fullEmp = await this.getEmployeeById(result.employee.id);
    emitHrmsSync('employee', 'CREATED', { employeeId: result.employee.id });
    return {
      employee: fullEmp,
      generatedCredentials: {
        email,
      },
    };
  }

  public async updateEmployee(id: number, updates: Partial<CreateEmployeeDTO> & { is_active?: boolean }, adminUserId: number) {
    const emp = await Employee.findByPk(id, { include: [{ model: User, as: 'user' }] });
    if (!emp) throw new AppError('Employee not found.', 404);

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

    if (updates.department_id !== undefined) {
      emp.department_id = updates.department_id;
    } else if (updates.department_name?.trim()) {
      const dept = await Department.findOne({ where: { name: updates.department_name.trim() } });
      if (!dept) {
        throw new AppError(`Department "${updates.department_name}" does not exist.`, 400);
      }
      emp.department_id = dept.id;
    }

    if (updates.designation_id !== undefined) {
      emp.designation_id = updates.designation_id;
    } else if (updates.designation_title?.trim()) {
      const desigWhere: Record<string, unknown> = { title: updates.designation_title.trim() };
      if (emp.department_id) desigWhere.department_id = emp.department_id;
      let desig = await Designation.findOne({ where: desigWhere });
      if (!desig && emp.department_id) {
        desig = await Designation.findOne({ where: { title: updates.designation_title.trim() } });
      }
      if (!desig) {
        throw new AppError(`Designation "${updates.designation_title}" does not exist.`, 400);
      }
      emp.designation_id = desig.id;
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

    const user = await User.findByPk(emp.user_id);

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
      if (updates.role_id !== undefined) {
        user.role_id = updates.role_id;
      } else if (updates.role_name) {
        const role = await Role.findOne({ where: { name: updates.role_name } });
        if (!role) throw new AppError('Invalid role selected.', 400);
        user.role_id = role.id;
      }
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

    await auditLogService.log({
      userId: adminUserId,
      action: 'UPDATE_EMPLOYEE',
      entityType: 'Employee',
      entityId: emp.id,
      oldValues: { department_id: oldSnapshot.department_id, designation_id: oldSnapshot.designation_id, status: oldSnapshot.employment_status },
      newValues: { department_id: emp.department_id, designation_id: emp.designation_id, status: emp.employment_status },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Updated',
      `${emp.full_name} (${emp.employee_code}) details were updated.`,
      '/employees'
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id });
    return this.getEmployeeById(emp.id);
  }

  public async activateEmployee(id: number, adminUserId: number) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);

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
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Activated',
      `${emp.full_name} (${emp.employee_code}) was activated.`,
      '/employees'
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id });
    return this.getEmployeeById(emp.id);
  }

  public async deactivateEmployee(id: number, reason: string, adminUserId: number) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);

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
      newValues: { reason: emp.inactivity_reason },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Deactivated',
      `${emp.full_name} (${emp.employee_code}) was deactivated (${emp.inactivity_reason}).`,
      '/employees'
    );

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id });
    return this.getEmployeeById(emp.id);
  }

  public async toggleDashboardAccess(id: number, enabled: boolean, adminUserId: number) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);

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
      newValues: { dashboardAccessEnabled: Boolean(enabled) },
    });

    emitHrmsSync('employee', 'UPDATED', { employeeId: emp.id });
    return this.getEmployeeById(emp.id);
  }

  public async resetEmployeePassword(
    id: number,
    newPassword: string | undefined,
    adminUserId: number,
    confirmPassword?: string
  ) {
    const emp = await Employee.findOne({ where: { id, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);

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
    });

    await notificationService.notifyAdmins(
      'System',
      'Password Reset',
      `Password was reset for ${emp.full_name} (${emp.employee_code}).`,
      '/employees'
    );

    emitHrmsSync('employee', 'PASSWORD_RESET', { employeeId: emp.id });

    return {
      employeeId: emp.id,
      email: emp.company_email,
      passwordReset: true,
    };
  }

  public async softDeleteEmployee(id: number, adminUserId: number) {
    const emp = await Employee.findByPk(id);
    if (!emp) throw new AppError('Employee not found.', 404);
    if (emp.user_id === adminUserId) {
      throw new AppError('You cannot permanently delete your own logged-in admin account.', 400);
    }

    const fullName = emp.full_name;
    const empCode = emp.employee_code;
    const deptId = emp.department_id;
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
      oldValues: { full_name: fullName, employee_code: empCode },
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Permanently Deleted',
      `${fullName} (${empCode}) was permanently removed from the system.`,
      '/employees'
    );

    emitHrmsSync('employee', 'DELETED', { employeeId: id, departmentId: deptId });
    emitHrmsSync('department', 'EMPLOYEE_DELETED', { employeeId: id, departmentId: deptId });
    return { deleted: true, employeeId: id };
  }

  public async restoreEmployee(id: number, adminUserId: number) {
    const emp = await Employee.findOne({ where: { id, is_deleted: true } });
    if (!emp) throw new AppError('Deleted employee not found.', 404);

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
    });

    await notificationService.notifyAdmins(
      'System',
      'Employee Restored',
      `${emp.full_name} (${emp.employee_code}) was restored.`,
      '/employees'
    );

    emitHrmsSync('employee', 'RESTORED', { employeeId: emp.id });
    return this.getEmployeeById(emp.id);
  }

  public async bulkAction(
    ids: number[],
    action: 'activate' | 'deactivate' | 'delete' | 'enableAccess' | 'disableAccess',
    adminUserId: number,
    reason?: string
  ) {
    if (!Array.isArray(ids) || ids.length === 0) {
      throw new AppError('At least one employee ID is required for bulk actions.', 400);
    }
    const processed: number[] = [];
    for (const empId of ids) {
      if (action === 'activate') await this.activateEmployee(empId, adminUserId);
      else if (action === 'deactivate') await this.deactivateEmployee(empId, reason || 'Deactivated', adminUserId);
      else if (action === 'delete') await this.softDeleteEmployee(empId, adminUserId);
      else if (action === 'enableAccess') await this.toggleDashboardAccess(empId, true, adminUserId);
      else if (action === 'disableAccess') await this.toggleDashboardAccess(empId, false, adminUserId);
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

    // Ensure auto-absent rule is reflected if current time >= 11:00 AM on a working day
    let todayAttendance = await Attendance.findOne({ where: { employee_id: employeeId, date: today } });
    if (!todayAttendance && (officeNow.hour > 11 || (officeNow.hour === 11 && officeNow.minute >= 0))) {
      let weekendDays = [0, 6];
      try {
        const weekendSetting = await Setting.findOne({ where: { key: 'weekend_days' } });
        if (weekendSetting?.value) {
          const parsed = JSON.parse(weekendSetting.value);
          if (Array.isArray(parsed)) weekendDays = parsed;
        }
      } catch {
        // Fallback to Sat/Sun
      }

      if (!isWeekend(today, weekendDays)) {
        const holiday = await Holiday.findOne({ where: { date: today } });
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
            notes: 'Auto-marked Absent (Not clocked in by 11:00 AM)',
          });
          const empForNotif = await Employee.findByPk(employeeId);
          await EmployeeHistory.create({
            employee_id: employeeId,
            event_type: 'AutoAbsent',
            title: 'Auto Absent Marked',
            description: `Automatically marked Absent on ${today} (no Clock In before 11:00 AM).`,
            new_value: 'Absent',
          });
          await Promise.all([
            notificationService.notifyEmployee(
              employeeId,
              'Attendance',
              'Auto Absent Marked',
              `You were marked Absent for ${today} because no Clock In was recorded before 11:00 AM.`,
              '/employee/attendance'
            ),
            notificationService.notifyAdmins(
              'Attendance',
              'Auto Absent Alert',
              `${empForNotif?.full_name || 'An employee'} was automatically marked Absent on ${today} (no Clock In before 11:00 AM).`,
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

  public async getAdminDashboardOverview() {
    const today = getTodayDateString();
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
      Employee.count({ where: { is_deleted: false } }),
      Employee.count({ where: { employment_status: 'Active', is_deleted: false } }),
      Attendance.count({ where: { date: today, status: { [Op.in]: ['Present', 'Late', 'Half Day'] } } }),
      Attendance.count({ where: { date: today, status: 'Late' } }),
      Attendance.count({ where: { date: today, status: 'On Leave' } }),
      LeaveRequest.count({ where: { status: 'Pending' } }),
      AttendanceCorrection.count({ where: { status: 'Pending' } }),
      WorkUpdate.count({ where: { status: 'Pending Review' } }),
      ProfileUpdateRequest.count({ where: { status: 'Pending' } }),
      Task.count(),
      Task.count({ where: { status: 'Completed' } }),
      Employee.findAll({
        where: { is_deleted: false },
        attributes: { exclude: ['salary'] },
        include: [
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: Designation, as: 'designation', attributes: ['id', 'title'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      }),
      LeaveRequest.findAll({
        where: { status: 'Pending' },
        include: [
          { model: Employee, as: 'employee', attributes: ['id', 'full_name', 'employee_code'] },
          { model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      }),
      Holiday.findOne({ where: { date: today } }),
      Announcement.findAll({
        where: { status: 'Published' },
        order: [['published_at', 'DESC']],
        limit: 5,
      }).catch(() => []),
      Employee.findAll({
        where: { employment_status: 'Active', is_deleted: false, date_of_birth: { [Op.ne]: null } },
        attributes: ['id', 'full_name', 'date_of_birth'],
        include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
        limit: 20,
      }),
    ]);

    const absentToday = Math.max(0, activeEmployees - presentToday - onLeaveToday);

    return {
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
