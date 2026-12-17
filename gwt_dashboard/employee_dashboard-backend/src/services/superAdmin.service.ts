import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  Attendance,
  Branch,
  BranchTiming,
  Department,
  Designation,
  Employee,
  EmployeeHistory,
  EmployeeTransfer,
  Holiday,
  LeaveRequest,
  LeaveType,
  Role,
  Setting,
  User,
} from '../models';
import { AppError } from '../utils/appError.util';
import { hashPassword } from '../utils/password.util';
import { generateSecurePassword } from '../helpers/passwordGenerator.helper';
import { formatDateDDMMMYYYY, formatGeneratedDateTime, getTodayDateString } from '../utils/dateUtils.util';
import { ROLES, BRANCH_ADMIN_ROLES } from '../constants/roles.constants';
import { validatePhoneFormat } from '../validators/employee.validator';
import { validateAdminEmail, validateAdminPassword } from '../validators/auth.validator';
import auditLogService from './auditLog.service';
import attendanceService from './attendance.service';
import leaveService from './leave.service';
import notificationService from './notification.service';
import emitHrmsSync from '../utils/syncEmitter.util';
import { generateCorporatePdfBuffer } from '../utils/corporatePdf.util';

export interface AdminAuditContext {
  ipAddress?: string;
  userAgent?: string;
}

export class SuperAdminService {
  private buildBranchTimingPayload(dto: Record<string, any>, branchId: number, actorUserId: number) {
    const requiredTime = (key: string, alternateKey?: string): string => {
      const value = dto[key] ?? (alternateKey ? dto[alternateKey] : undefined);
      if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
        throw new AppError(`A valid ${key.replace(/_/g, ' ')} is required.`, 422);
      }
      return value;
    };
    const officeStartTime = requiredTime('office_start_time', 'officeStartTime');
    const officeEndTime = requiredTime('office_end_time', 'officeEndTime');
    const morningClockInStart = requiredTime('morning_clock_in_start', 'morningClockInStart');
    const morningClockInEnd = requiredTime('morning_clock_in_end', 'morningClockInEnd');
    const afternoonClockInStart = requiredTime('morning_clock_out_start', 'afternoonClockInStart');
    const afternoonClockInEnd = requiredTime('morning_clock_out_end', 'afternoonClockInEnd');
    const afternoonClockOutStart = requiredTime('afternoon_clock_in_start', 'afternoonClockOutStart');
    const afternoonClockOutEnd = requiredTime('afternoon_clock_in_end', 'afternoonClockOutEnd');
    const eveningClockOutStart = requiredTime('afternoon_clock_out_start', 'eveningClockOutStart');
    const eveningClockOutEnd = requiredTime('afternoon_clock_out_end', 'eveningClockOutEnd');
    const gracePeriodMinutes = Number(dto.grace_period_minutes ?? dto.gracePeriodMinutes);
    if (!Number.isInteger(gracePeriodMinutes) || gracePeriodMinutes < 0 || gracePeriodMinutes > 120) {
      throw new AppError('Grace period must be a whole number between 0 and 120 minutes.', 422);
    }
    const officeStartMinutes = Number(officeStartTime.slice(0, 2)) * 60 + Number(officeStartTime.slice(3, 5));
    const lateMarkMinutes = (officeStartMinutes + gracePeriodMinutes) % (24 * 60);
    const calculatedLateMarkTime = `${String(Math.floor(lateMarkMinutes / 60)).padStart(2, '0')}:${String(lateMarkMinutes % 60).padStart(2, '0')}`;
    return {
      branch_id: branchId,
      office_start_time: officeStartTime,
      office_end_time: officeEndTime,
      morning_clock_in_start: morningClockInStart,
      morning_clock_in_end: morningClockInEnd,
      morning_clock_out_start: afternoonClockInStart,
      morning_clock_out_end: afternoonClockInEnd,
      afternoon_clock_in_start: afternoonClockOutStart,
      afternoon_clock_in_end: afternoonClockOutEnd,
      afternoon_clock_out_start: eveningClockOutStart,
      afternoon_clock_out_end: eveningClockOutEnd,
      grace_period_minutes: gracePeriodMinutes,
      late_mark_time: calculatedLateMarkTime,
      half_day_hours: Number(dto.half_day_hours ?? dto.halfDayHours ?? 4.5),
      full_day_hours: Number(dto.full_day_hours ?? dto.fullDayHours ?? 9.0),
      half_day_time: dto.half_day_time || dto.halfDayTime || officeStartTime,
      absent_time: dto.absent_time || dto.absentTime || officeStartTime,
      weekend_days:
        typeof dto.weekend_days === 'string'
          ? dto.weekend_days
          : JSON.stringify(Array.isArray(dto.weekend_days) ? dto.weekend_days : [0, 6]),
      holiday_rules:
        dto.holiday_rules ||
        dto.holidayRules ||
        'Company and branch holidays excluded from absent and leave deductions',
      attendance_rules:
        typeof dto.attendance_rules === 'string'
          ? dto.attendance_rules
          : JSON.stringify(
              dto.attendance_rules || {
                autoAbsentEnabled: true,
                mandatoryWorkUpdateOnLogout: true,
                allowOvertime: false,
              }
            ),
      updated_by_user_id: actorUserId,
    };
  }

  private async ensureDefaultBranchCatalog(branch: Branch, adminUserId: number, transaction?: any) {
    const deptSeeds = [
      {
        branch_id: branch.id,
        created_by_user_id: adminUserId,
        name: 'Software Development',
        code: 'SWD',
        description: `Software engineering & product delivery for ${branch.name}`,
        monthly_target: 'Product Sprints & Releases',
        active_projects_count: 0,
      },
      {
        branch_id: branch.id,
        created_by_user_id: adminUserId,
        name: 'Administration',
        code: 'ADM',
        description: `Branch operations & compliance for ${branch.name}`,
        monthly_target: '100% Workforce Compliance',
        active_projects_count: 0,
      },
    ];
    for (const ds of deptSeeds) {
      const [dept] = await Department.findOrCreate({
        where: { branch_id: branch.id, name: ds.name },
        defaults: ds,
        transaction,
      });
      const titles =
        ds.code === 'ADM'
          ? ['Administrator', 'Office Executive']
          : ['Junior Developer', 'Software Engineer', 'Senior Software Engineer', 'Team Lead'];
      for (const title of titles) {
        await Designation.findOrCreate({
          where: { branch_id: branch.id, department_id: dept.id, title },
          defaults: {
            branch_id: branch.id,
            created_by_user_id: adminUserId,
            department_id: dept.id,
            title,
            status: 'Active',
          },
          transaction,
        });
      }
    }
  }

  public async getDashboardOverview(branchIdFilter?: number) {
    const today = getTodayDateString();
    const superAdminRole = await Role.findOne({ where: { name: ROLES.SUPER_ADMIN } });
    const adminRoles = await Role.findAll({ where: { name: { [Op.in]: [...BRANCH_ADMIN_ROLES] } } });
    const adminRoleIds = adminRoles.map((r) => r.id);

    const [branches, allAdmins, allEmployees, todayAttendance, pendingLeaves, recentLogs] =
      await Promise.all([
        Branch.findAll({
          include: [{ model: BranchTiming, as: 'timings' }],
          order: [['is_default', 'DESC'], ['id', 'ASC']],
        }),
        User.findAll({
          where: { role_id: { [Op.in]: adminRoleIds } },
          attributes: ['id', 'email', 'role_id', 'branch_id', 'is_active', 'last_login_at', 'active_session_id'],
          include: [
            { model: Role, as: 'role', attributes: ['id', 'name'] },
            { model: Branch, as: 'branch', attributes: ['id', 'name', 'branch_code', 'office_location'] },
            { model: Employee, as: 'employee', attributes: ['id', 'full_name', 'employee_code', 'phone'] },
          ],
          order: [['id', 'ASC']],
        }),
        Employee.findAll({
          where: { is_deleted: false },
          include: [
            {
              model: User,
              as: 'user',
              attributes: ['id', 'role_id', 'is_active', 'active_session_id', 'last_login_at'],
              where: superAdminRole ? { role_id: { [Op.ne]: superAdminRole.id } } : undefined,
              required: false,
            },
          ],
        }),
        Attendance.findAll({ where: { date: today } }),
        LeaveRequest.findAll({
          where: { status: 'Pending' },
          include: [
            { model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] },
            {
              model: Employee,
              as: 'employee',
              attributes: ['id', 'user_id', 'employee_code', 'full_name', 'branch_id', 'office_location'],
              include: [
                {
                  model: User,
                  as: 'user',
                  attributes: ['id', 'role_id'],
                  include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
                },
                { model: Branch, as: 'branch', attributes: ['id', 'name'] },
              ],
            },
          ],
          order: [['createdAt', 'DESC']],
        }),
        auditLogService.listLogs({ limit: 25, ...(branchIdFilter ? { branchId: branchIdFilter } : {}) }),
      ]);

    const adminUserIdSet = new Set(allAdmins.map((a) => a.id));
    const scopedEmployees = allEmployees.filter((emp) => {
      if (!emp.user_id) return true;
      const empUser = emp.get('user') as User | undefined;
      if (superAdminRole && empUser?.role_id === superAdminRole.id) return false;
      if (branchIdFilter && Number(emp.branch_id) !== Number(branchIdFilter)) return false;
      return true;
    });

    const activeEmployees = scopedEmployees.filter((e) => e.employment_status === 'Active');
    const scopedEmpIds = new Set(activeEmployees.map((e) => e.id));
    const attendanceByEmp = new Map<number, Attendance>();
    for (const rec of todayAttendance) {
      if (scopedEmpIds.has(rec.employee_id)) {
        attendanceByEmp.set(rec.employee_id, rec);
      }
    }

    let employeesLoggedIn = 0;
    let presentEmployees = 0;
    let lateEmployees = 0;
    let onLeaveEmployees = 0;

    for (const emp of activeEmployees) {
      const u = emp.get('user') as User | undefined;
      const att = attendanceByEmp.get(emp.id);
      if (u?.active_session_id || (att?.clock_in && !att?.clock_out)) {
        employeesLoggedIn++;
      }
      if (att) {
        if (['Present', 'Late', 'Half Day'].includes(att.status)) {
          presentEmployees++;
        }
        if (att.status === 'Late') {
          lateEmployees++;
        }
        if (att.status === 'On Leave') {
          onLeaveEmployees++;
        }
      }
    }

    const employeesLoggedOut = Math.max(0, activeEmployees.length - employeesLoggedIn);
    const absentEmployees = Math.max(0, activeEmployees.length - presentEmployees - onLeaveEmployees);

    const scopedPendingLeaves = pendingLeaves.filter((lr) => {
      const emp = lr.get('employee') as Employee | undefined;
      if (!emp) return false;
      if (branchIdFilter && Number(emp.branch_id) !== Number(branchIdFilter)) return false;
      return true;
    });
    const adminOnlyPendingLeaves = scopedPendingLeaves.filter((lr) => {
      const emp = lr.get('employee') as (Employee & { user?: User & { role?: Role } }) | undefined;
      return emp?.user_id ? adminUserIdSet.has(emp.user_id) : false;
    });

    const branchSummaries = branches.map((b) => {
      const bEmps = allEmployees.filter(
        (e) => Number(e.branch_id) === Number(b.id) && e.employment_status === 'Active'
      );
      const bAdmins = allAdmins.filter((a) => Number(a.branch_id) === Number(b.id));
      const bEmpIds = new Set(bEmps.map((e) => e.id));
      let bLoggedIn = 0;
      let bPresent = 0;
      let bLate = 0;
      let bOnLeave = 0;
      for (const e of bEmps) {
        const u = e.get('user') as User | undefined;
        const att = todayAttendance.find((a) => Number(a.employee_id) === Number(e.id));
        if (u?.active_session_id || (att?.clock_in && !att?.clock_out)) bLoggedIn++;
        if (att && ['Present', 'Late', 'Half Day'].includes(att.status)) bPresent++;
        if (att && att.status === 'Late') bLate++;
        if (att && att.status === 'On Leave') bOnLeave++;
      }
      const bPendingLeaves = pendingLeaves.filter((lr) => {
        const emp = lr.get('employee') as Employee | undefined;
        return emp ? Number(emp.branch_id) === Number(b.id) : false;
      }).length;
      const bAdminPendingLeaves = pendingLeaves.filter((lr) => {
        const emp = lr.get('employee') as Employee | undefined;
        return emp && Number(emp.branch_id) === Number(b.id) && bEmpIds.has(emp.id) && adminUserIdSet.has(emp.user_id);
      }).length;

      return {
        ...b.toJSON(),
        adminCount: bAdmins.length,
        activeAdminCount: bAdmins.filter((a) => a.is_active).length,
        totalEmployees: bEmps.length,
        employeesLoggedIn: bLoggedIn,
        employeesLoggedOut: Math.max(0, bEmps.length - bLoggedIn),
        presentEmployees: bPresent,
        absentEmployees: Math.max(0, bEmps.length - bPresent - bOnLeave),
        lateEmployees: bLate,
        pendingLeaves: bPendingLeaves,
        adminPendingLeaves: bAdminPendingLeaves,
      };
    });

    const filteredAdmins = branchIdFilter
      ? allAdmins.filter((a) => Number(a.branch_id) === Number(branchIdFilter))
      : allAdmins;

    return {
      selectedBranchId: branchIdFilter || null,
      summary: {
        totalBranches: branches.length,
        activeBranches: branches.filter((b) => b.status === 'Active').length,
        totalAdmins: allAdmins.length,
        activeAdmins: allAdmins.filter((a) => a.is_active).length,
        branchAdminsCount: filteredAdmins.length,
        totalEmployees: activeEmployees.length,
        inactiveEmployees: scopedEmployees.filter((e) => e.employment_status !== 'Active').length,
        employeesLoggedIn,
        employeesLoggedOut,
        presentEmployees,
        absentEmployees,
        lateEmployees,
        onLeaveEmployees,
        pendingLeaves: scopedPendingLeaves.length,
        adminPendingLeaves: adminOnlyPendingLeaves.length,
      },
      branches: branchSummaries,
      admins: filteredAdmins,
      pendingLeaveRequests: scopedPendingLeaves,
      adminPendingLeaveRequests: adminOnlyPendingLeaves,
      recentActivities: recentLogs,
    };
  }

  public async listBranches() {
    const branches = await Branch.findAll({
      include: [{ model: BranchTiming, as: 'timings' }],
      order: [['is_default', 'DESC'], ['id', 'ASC']],
    });
    const adminRoles = await Role.findAll({ where: { name: { [Op.in]: [...BRANCH_ADMIN_ROLES] } } });
    const adminRoleIds = adminRoles.map((r) => r.id);

    const [admins, employees] = await Promise.all([
      User.findAll({
        where: { role_id: { [Op.in]: adminRoleIds } },
        attributes: ['id', 'email', 'branch_id', 'is_active'],
        include: [{ model: Employee, as: 'employee', attributes: ['id', 'full_name', 'employee_code'] }],
      }),
      Employee.findAll({
        where: { is_deleted: false },
        attributes: ['id', 'branch_id', 'employment_status'],
      }),
    ]);

    return branches.map((b) => ({
      ...b.toJSON(),
      admins: admins.filter((a) => Number(a.branch_id) === Number(b.id)),
      totalEmployees: employees.filter((e) => Number(e.branch_id) === Number(b.id) && e.employment_status === 'Active').length,
    }));
  }

  public async createBranch(dto: Record<string, any>, superAdminUserId: number) {
    if (!dto.name?.trim() || !dto.office_location?.trim() || !dto.city?.trim() || !dto.state?.trim()) {
      throw new AppError('Branch name, office location, city, and state are required.', 400);
    }

    const name = dto.name.trim();
    const branchCode = (
      dto.branch_code?.trim() ||
      `${dto.city.trim().slice(0, 3).toUpperCase()}-${Math.floor(10 + Math.random() * 89)}`
    ).toUpperCase();

    const duplicate = await Branch.findOne({
      where: { [Op.or]: [{ name }, { branch_code: branchCode }] },
    });
    if (duplicate) {
      throw new AppError('A branch with this name or code already exists.', 409);
    }

    const branch = await sequelize.transaction(async (t) => {
      const created = await Branch.create(
        {
          branch_code: branchCode,
          name,
          office_location: dto.office_location.trim(),
          city: dto.city.trim(),
          state: dto.state.trim(),
          country: dto.country?.trim() || 'India',
          timezone: dto.timezone?.trim() || 'Asia/Kolkata',
          is_default: false,
          status: dto.status === 'Inactive' ? 'Inactive' : 'Active',
          created_by_user_id: superAdminUserId,
        },
        { transaction: t }
      );
      await BranchTiming.create(this.buildBranchTimingPayload(dto, created.id, superAdminUserId), {
        transaction: t,
      });
      await this.ensureDefaultBranchCatalog(created, superAdminUserId, t);
      return created;
    });

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'CREATE_BRANCH',
      entityType: 'Branch',
      entityId: branch.id,
      module: 'Branch Management',
      affectedRecord: `${branch.name} (${branch.branch_code})`,
      branchId: branch.id,
      newValues: branch.toJSON(),
    });

    emitHrmsSync('branch', 'CREATED', { branchId: branch.id });
    return Branch.findByPk(branch.id, { include: [{ model: BranchTiming, as: 'timings' }] });
  }

  public async updateBranch(branchId: number, dto: Record<string, any>, superAdminUserId: number) {
    const branch = await Branch.findByPk(branchId);
    if (!branch) throw new AppError('Branch not found.', 404);
    const oldValues = branch.toJSON();

    if (dto.name?.trim()) branch.name = dto.name.trim();
    if (dto.branch_code?.trim()) branch.branch_code = dto.branch_code.trim().toUpperCase();
    if (dto.office_location?.trim()) branch.office_location = dto.office_location.trim();
    if (dto.city?.trim()) branch.city = dto.city.trim();
    if (dto.state?.trim()) branch.state = dto.state.trim();
    if (dto.country?.trim()) branch.country = dto.country.trim();
    if (dto.timezone?.trim()) branch.timezone = dto.timezone.trim();
    if (dto.status === 'Active' || dto.status === 'Inactive') branch.status = dto.status;

    await branch.save();

    await Employee.update(
      { office_location: branch.office_location, timezone: branch.timezone },
      { where: { branch_id: branch.id } }
    );

    if (
      dto.office_start_time ||
      dto.office_end_time ||
      dto.grace_period_minutes !== undefined ||
      dto.late_mark_time
    ) {
      await this.updateBranchTimings(branch.id, dto, superAdminUserId);
    }

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'UPDATE_BRANCH',
      entityType: 'Branch',
      entityId: branch.id,
      module: 'Branch Management',
      affectedRecord: `${branch.name} (${branch.branch_code})`,
      branchId: branch.id,
      oldValues,
      newValues: branch.toJSON(),
    });

    emitHrmsSync('branch', 'UPDATED', { branchId: branch.id });
    return Branch.findByPk(branch.id, { include: [{ model: BranchTiming, as: 'timings' }] });
  }

  public async deleteBranch(branchId: number, superAdminUserId: number) {
    const branch = await Branch.findByPk(branchId);
    if (!branch) throw new AppError('Branch not found.', 404);
    if (branch.is_default) {
      throw new AppError('Cannot delete the primary default company branch.', 400);
    }
    const assignedEmployees = await Employee.count({ where: { branch_id: branchId, is_deleted: false } });
    if (assignedEmployees > 0) {
      throw new AppError(
        `Cannot delete branch while ${assignedEmployees} active employee(s) or admin(s) are assigned. Transfer or delete them first.`,
        409
      );
    }
    const snapshot = branch.toJSON();
    await sequelize.transaction(async (t) => {
      await BranchTiming.destroy({ where: { branch_id: branchId }, transaction: t });
      await Designation.destroy({ where: { branch_id: branchId }, transaction: t });
      await Department.destroy({ where: { branch_id: branchId }, transaction: t });
      await Holiday.destroy({ where: { branch_id: branchId }, transaction: t });
      await branch.destroy({ transaction: t });
    });

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'DELETE_BRANCH',
      entityType: 'Branch',
      entityId: branchId,
      module: 'Branch Management',
      affectedRecord: `${snapshot.name} (${snapshot.branch_code})`,
      oldValues: snapshot,
    });
    emitHrmsSync('branch', 'DELETED', { deletedBranchId: branchId });
    return { deleted: true };
  }

  public async updateBranchTimings(branchId: number, dto: Record<string, any>, superAdminUserId: number) {
    const branch = await Branch.findByPk(branchId);
    if (!branch) throw new AppError('Branch not found.', 404);

    let timing = await BranchTiming.findOne({ where: { branch_id: branchId } });
    const oldValues = timing ? timing.toJSON() : null;
    const payload = this.buildBranchTimingPayload(dto, branchId, superAdminUserId);

    if (timing) {
      await timing.update(payload);
    } else {
      timing = await BranchTiming.create(payload);
    }

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'UPDATE_BRANCH_OFFICE_TIMINGS',
      entityType: 'BranchTiming',
      entityId: timing.id,
      module: 'Office Timings',
      affectedRecord: `${branch.name} (${branch.branch_code})`,
      branchId: branch.id,
      oldValues,
      newValues: timing.toJSON(),
    });

    await notificationService.notifyAdmins(
      'System',
      'Office Timings Updated',
      `Super Admin updated office timings for ${branch.name} (${timing.office_start_time} - ${timing.office_end_time}).`,
      '/admin/profile',
      branch.id
    );

    emitHrmsSync('branch', 'TIMINGS_UPDATED', { branchId: branch.id });
    emitHrmsSync('attendance', 'POLICY_UPDATED', { branchId: branch.id });
    emitHrmsSync('settings', 'TIMINGS_UPDATED', { branchId: branch.id });

    return timing;
  }

  public async listAdmins(branchId?: number) {
    const adminRoles = await Role.findAll({ where: { name: { [Op.in]: [...BRANCH_ADMIN_ROLES] } } });
    const where: Record<string, unknown> = {
      role_id: { [Op.in]: adminRoles.map((r) => r.id) },
    };
    if (branchId) where.branch_id = branchId;

    const admins = await User.findAll({
      where,
      attributes: ['id', 'email', 'role_id', 'branch_id', 'dashboard_access', 'is_active', 'is_locked', 'locked_at', 'lock_reason', 'must_change_password', 'last_login_at', 'active_session_id', 'createdAt'],
      include: [
        { model: Role, as: 'role', attributes: ['id', 'name'] },
        { model: Branch, as: 'branch', include: [{ model: BranchTiming, as: 'timings' }] },
        { model: Employee, as: 'employee', attributes: ['id', 'employee_code', 'full_name', 'first_name', 'last_name', 'phone', 'office_location', 'timezone'] },
      ],
      order: [['createdAt', 'DESC']],
    });

    const empCounts = await Employee.findAll({
      where: { is_deleted: false },
      attributes: ['id', 'admin_id', 'branch_id'],
    });

    return admins.map((a) => ({
      ...a.toJSON(),
      managedEmployeesCount: empCounts.filter(
        (e) => Number(e.admin_id) === Number(a.id) && Number(e.branch_id) === Number(a.branch_id)
      ).length,
    }));
  }

  public async createAdmin(
    dto: Record<string, any>,
    superAdminUserId: number,
    auditContext: AdminAuditContext = {}
  ) {
    const fullName = String(dto.name || dto.full_name || `${dto.first_name || ''} ${dto.last_name || ''}`).trim();
    const email = String(dto.email || dto.company_email || '').trim().toLowerCase();
    const providedPassword = typeof dto.password === 'string' && dto.password.length > 0
      ? dto.password
      : null;
    const password = providedPassword || generateSecurePassword();
    const phone = String(dto.phone || '').trim();

    if (!fullName || !email || !phone) {
      throw new AppError('Admin name, company email, and mobile number are required.', 400);
    }
    const emailError = validateAdminEmail(email);
    if (emailError) throw new AppError(emailError, 400);
    const phoneError = validatePhoneFormat(phone);
    if (phoneError) throw new AppError(phoneError, 400);
    const passErr = validateAdminPassword(password);
    if (passErr) throw new AppError(passErr, 400);

    const [dupUser, duplicatePhone] = await Promise.all([
      User.findOne({ where: { email } }),
      Employee.findOne({ where: { phone, is_deleted: false } }),
    ]);
    if (dupUser) throw new AppError(`An account with email "${email}" already exists.`, 409);
    if (duplicatePhone) throw new AppError('This mobile number is already assigned to an employee.', 409);

    const adminRole = await Role.findOne({ where: { name: ROLES.ADMIN } });
    if (!adminRole) throw new AppError('Admin role not initialized.', 500);

    const passwordHash = await hashPassword(password);
    const nameParts = fullName.split(/\s+/);
    const firstName = nameParts[0] || fullName;
    const lastName = nameParts.slice(1).join(' ') || 'Admin';

    const createdResult = await sequelize.transaction(async (t) => {
      let branch: Branch | null = null;
      if (dto.branch_id || dto.branchId) {
        branch = await Branch.findByPk(Number(dto.branch_id || dto.branchId), { transaction: t });
        if (!branch) throw new AppError('Selected branch not found.', 404);
        if (branch.status !== 'Active') throw new AppError('Cannot assign an Admin to an inactive branch.', 400);
      } else {
        const bName = String(dto.branch_name || dto.branchName || '').trim();
        const officeLocation = String(dto.office_location || dto.officeLocation || '').trim();
        const city = String(dto.city || '').trim();
        const state = String(dto.state || '').trim();
        if (!bName || !officeLocation || !city || !state) {
          throw new AppError(
            'Either select an existing branch or provide Branch Name, Office Location, City, and State.',
            400
          );
        }
        const bCode = (
          dto.branch_code?.trim() ||
          `${city.slice(0, 3).toUpperCase()}-${Math.floor(100 + Math.random() * 899)}`
        ).toUpperCase();
        const dupBranch = await Branch.findOne({
          where: { [Op.or]: [{ name: bName }, { branch_code: bCode }] },
          transaction: t,
        });
        if (dupBranch) {
          throw new AppError(`Branch "${bName}" or code "${bCode}" already exists.`, 409);
        }
        branch = await Branch.create(
          {
            branch_code: bCode,
            name: bName,
            office_location: officeLocation,
            city,
            state,
            country: String(dto.country || 'India').trim(),
            timezone: String(dto.timezone || 'Asia/Kolkata').trim(),
            is_default: false,
            status: 'Active',
            created_by_user_id: superAdminUserId,
          },
          { transaction: t }
        );
        await BranchTiming.create(this.buildBranchTimingPayload(dto, branch.id, superAdminUserId), {
          transaction: t,
        });
      }
      await this.ensureDefaultBranchCatalog(branch, superAdminUserId, t);

      const user = await User.create(
        {
          email,
          password_hash: passwordHash,
          role_id: adminRole.id,
          branch_id: branch.id,
          created_by_user_id: superAdminUserId,
          dashboard_access: 'both',
          is_active: true,
          must_change_password: true,
        },
        { transaction: t }
      );

      const adminDept = await Department.findOne({
        where: { branch_id: branch.id, name: 'Administration' },
        transaction: t,
      });
      if (!adminDept) {
        throw new AppError('Administration department could not be initialized for the assigned branch.', 500);
      }
      const adminDesig = adminDept
        ? await Designation.findOne({ where: { department_id: adminDept.id, title: 'Administrator' }, transaction: t })
        : null;
      if (!adminDesig) {
        throw new AppError('Administrator designation could not be initialized for the assigned branch.', 500);
      }

      const empCode = `GW-ADM-${String(user.id).padStart(3, '0')}`;
      const emp = await Employee.create(
        {
          user_id: user.id,
          employee_code: empCode,
          first_name: firstName,
          last_name: lastName,
          full_name: fullName,
          company_email: email,
          phone: phone || null,
          department_id: adminDept.id,
          designation_id: adminDesig.id,
          branch_id: branch.id,
          admin_id: user.id,
          office_location: branch.office_location,
          timezone: branch.timezone,
          joining_date: getTodayDateString(),
          employment_type: 'Full-Time',
          employment_status: 'Active',
          is_deleted: false,
        },
        { transaction: t }
      );

      return { user, branch, employee: emp };
    });

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'CREATE_ADMIN',
      entityType: 'User',
      entityId: createdResult.user.id,
      module: 'Admin Management',
      affectedRecord: `${fullName} (${email})`,
      branchId: createdResult.branch.id,
      newValues: {
        adminName: fullName,
        email,
        adminId: createdResult.user.id,
        employeeId: createdResult.employee.employee_code,
        branchId: createdResult.branch.id,
        branchName: createdResult.branch.name,
        officeLocation: createdResult.branch.office_location,
      },
      ...auditContext,
    });

    emitHrmsSync('super_admin', 'ADMIN_CREATED', {
      branchId: createdResult.branch.id,
      adminUserId: createdResult.user.id,
    });
    return {
      user: {
        id: createdResult.user.id,
        email: createdResult.user.email,
      },
      branch: {
        id: createdResult.branch.id,
        name: createdResult.branch.name,
        branch_code: createdResult.branch.branch_code,
        office_location: createdResult.branch.office_location,
        city: createdResult.branch.city,
        state: createdResult.branch.state,
        country: createdResult.branch.country,
        timezone: createdResult.branch.timezone,
      },
      employee: {
        id: createdResult.employee.id,
        employee_code: createdResult.employee.employee_code,
        full_name: createdResult.employee.full_name,
        phone: createdResult.employee.phone,
      },
      temporaryPassword: password,
    };
  }

  public async updateAdmin(
    adminUserId: number,
    dto: Record<string, any>,
    superAdminUserId: number,
    auditContext: AdminAuditContext = {}
  ) {
    const user = await User.findByPk(adminUserId, {
      include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }],
    });
    if (!user || !BRANCH_ADMIN_ROLES.includes((user.get('role') as Role | undefined)?.name || '')) {
      throw new AppError('Admin not found.', 404);
    }
    const emp = user.get('employee') as Employee | undefined;
    const oldValues = {
      email: user.email,
      phone: emp?.phone ?? null,
      branch_id: user.branch_id,
      is_active: user.is_active,
    };
    if (dto.email !== undefined) {
      const nextEmail = String(dto.email).trim().toLowerCase();
      const emailError = validateAdminEmail(nextEmail);
      if (emailError) throw new AppError(emailError, 400);
      if (nextEmail !== user.email) {
        const dup = await User.findOne({ where: { email: nextEmail, id: { [Op.ne]: user.id } } });
        if (dup) throw new AppError(`Email "${nextEmail}" is already in use.`, 409);
        user.email = nextEmail;
        if (emp) emp.company_email = nextEmail;
      }
    }

    if (dto.phone !== undefined) {
      const nextPhone = String(dto.phone).trim();
      const phoneError = validatePhoneFormat(nextPhone);
      if (phoneError) throw new AppError(phoneError, 400);
      if (emp) {
        const duplicatePhone = await Employee.findOne({
          where: { phone: nextPhone, is_deleted: false, id: { [Op.ne]: emp.id } },
        });
        if (duplicatePhone) throw new AppError('This mobile number is already assigned to an employee.', 409);
        emp.phone = nextPhone;
      }
    }

    let nextBranch: Branch | null = null;
    if (dto.branch_id || dto.branchId) {
      nextBranch = await Branch.findByPk(Number(dto.branch_id || dto.branchId));
      if (!nextBranch) throw new AppError('Target branch not found.', 404);
      if (nextBranch.status !== 'Active') throw new AppError('Cannot assign an Admin to an inactive branch.', 400);
      if (Number(nextBranch.id) !== Number(user.branch_id)) {
        const managedEmployees = await Employee.count({
          where: {
            admin_id: adminUserId,
            user_id: { [Op.ne]: adminUserId },
            is_deleted: false,
          },
        });
        if (managedEmployees > 0) {
          throw new AppError(
            `Transfer this Admin's ${managedEmployees} employee(s) to the target branch first.`,
            409
          );
        }
      }
      user.branch_id = nextBranch.id;
    }

    await user.save();

    if (emp) {
      if (dto.name?.trim() || dto.full_name?.trim()) {
        const fullName = String(dto.name || dto.full_name).trim();
        const parts = fullName.split(/\s+/);
        emp.first_name = parts[0] || fullName;
        emp.last_name = parts.slice(1).join(' ') || emp.last_name;
        emp.full_name = fullName;
      }
      if (nextBranch) {
        emp.branch_id = nextBranch.id;
        emp.office_location = nextBranch.office_location;
        emp.timezone = nextBranch.timezone;
      }
      await emp.save();
    }

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'UPDATE_ADMIN',
      entityType: 'User',
      entityId: user.id,
      module: 'Admin Management',
      affectedRecord: `${emp?.full_name || user.email}`,
      branchId: user.branch_id,
      oldValues,
      newValues: { email: user.email, phone: emp?.phone ?? null, branch_id: user.branch_id, name: emp?.full_name },
      ...auditContext,
    });

    emitHrmsSync('super_admin', 'ADMIN_UPDATED', { branchId: user.branch_id, adminUserId: user.id });
    return this.listAdmins();
  }

  public async setAdminStatus(
    adminUserId: number,
    active: boolean,
    superAdminUserId: number,
    reason?: string,
    auditContext: AdminAuditContext = {}
  ) {
    const user = await User.findByPk(adminUserId, {
      include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }],
    });
    if (!user || !BRANCH_ADMIN_ROLES.includes((user.get('role') as Role | undefined)?.name || '')) {
      throw new AppError('Admin not found.', 404);
    }
    const emp = user.get('employee') as Employee | undefined;

    user.is_active = active;
    if (!active) {
      user.active_session_id = null;
      user.refresh_token_hash = null;
    }
    await user.save();

    if (emp) {
      emp.employment_status = active ? 'Active' : 'Inactive';
      emp.inactivity_reason = active ? null : reason || 'Deactivated by Super Admin';
      await emp.save();
    }

    await auditLogService.log({
      userId: superAdminUserId,
      action: active ? 'ACTIVATE_ADMIN' : 'DEACTIVATE_ADMIN',
      entityType: 'User',
      entityId: user.id,
      module: 'Admin Management',
      affectedRecord: `${emp?.full_name || user.email}`,
      branchId: user.branch_id,
      reason: reason || null,
      newValues: { is_active: active },
      ...auditContext,
    });

    emitHrmsSync('super_admin', active ? 'ADMIN_ACTIVATED' : 'ADMIN_DEACTIVATED', {
      branchId: user.branch_id,
      adminUserId: user.id,
    });
    return { updated: true, is_active: active };
  }

  public async setAdminLock(
    adminUserId: number,
    locked: boolean,
    superAdminUserId: number,
    reason: string | undefined,
    auditContext: AdminAuditContext = {}
  ) {
    const user = await User.findByPk(adminUserId, {
      include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }],
    });
    if (!user || !BRANCH_ADMIN_ROLES.includes((user.get('role') as Role | undefined)?.name || '')) {
      throw new AppError('Admin not found.', 404);
    }

    const employee = user.get('employee') as Employee | undefined;
    user.is_locked = locked;
    user.locked_at = locked ? new Date() : null;
    user.lock_reason = locked ? reason?.trim() || 'Locked by Super Admin' : null;
    if (locked) {
      user.active_session_id = null;
      user.refresh_token_hash = null;
    }
    await user.save();

    await auditLogService.log({
      userId: superAdminUserId,
      action: locked ? 'LOCK_ADMIN_ACCOUNT' : 'UNLOCK_ADMIN_ACCOUNT',
      entityType: 'User',
      entityId: user.id,
      module: 'Admin Security',
      affectedRecord: `${employee?.full_name || user.email}`,
      branchId: user.branch_id,
      reason: locked ? user.lock_reason : reason || null,
      newValues: { is_locked: locked },
      ...auditContext,
    });

    emitHrmsSync('super_admin', locked ? 'ADMIN_LOCKED' : 'ADMIN_UNLOCKED', {
      branchId: user.branch_id,
      adminUserId: user.id,
    });
    return { updated: true, is_locked: locked };
  }

  public async resetAdminPassword(
    adminUserId: number,
    newPassword: string | undefined,
    superAdminUserId: number,
    auditContext: AdminAuditContext = {}
  ) {
    const password = newPassword || generateSecurePassword();
    const passErr = validateAdminPassword(password);
    if (passErr) throw new AppError(passErr, 400);

    const user = await User.findByPk(adminUserId, {
      include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }],
    });
    if (!user || !BRANCH_ADMIN_ROLES.includes((user.get('role') as Role | undefined)?.name || '')) {
      throw new AppError('Admin not found.', 404);
    }
    const emp = user.get('employee') as Employee | undefined;

    user.password_hash = await hashPassword(password);
    user.must_change_password = true;
    user.active_session_id = null;
    user.refresh_token_hash = null;
    await user.save();

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'RESET_ADMIN_PASSWORD',
      entityType: 'User',
      entityId: user.id,
      module: 'Admin Security',
      affectedRecord: `${emp?.full_name || user.email}`,
      branchId: user.branch_id,
      newValues: { resetAt: new Date().toISOString() },
      ...auditContext,
    });

    return { reset: true, temporaryPassword: password, email: user.email, adminId: user.id };
  }

  public async deleteAdmin(
    adminUserId: number,
    superAdminUserId: number,
    auditContext: AdminAuditContext = {}
  ) {
    if (Number(adminUserId) === Number(superAdminUserId)) {
      throw new AppError('Cannot delete the active Super Admin account.', 400);
    }
    const user = await User.findByPk(adminUserId, {
      include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }],
    });
    if (!user || !BRANCH_ADMIN_ROLES.includes((user.get('role') as Role | undefined)?.name || '')) {
      throw new AppError('Admin not found.', 404);
    }
    const emp = user.get('employee') as Employee | undefined;

    const assignedEmployees = await Employee.count({
      where: {
        admin_id: adminUserId,
        user_id: { [Op.ne]: adminUserId },
        is_deleted: false,
      },
    });
    if (assignedEmployees > 0) {
      throw new AppError(
        `Cannot delete this Admin while ${assignedEmployees} employee(s) report to them. Transfer those employees first.`,
        409
      );
    }

    const oldSnapshot = { email: user.email, branch_id: user.branch_id, name: emp?.full_name };
    if (emp) {
      await Employee.update({ reporting_manager_id: null }, { where: { reporting_manager_id: emp.id } });
      await emp.destroy();
    }
    await user.destroy();

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'DELETE_ADMIN',
      entityType: 'User',
      entityId: adminUserId,
      module: 'Admin Management',
      affectedRecord: `${oldSnapshot.name || oldSnapshot.email}`,
      branchId: oldSnapshot.branch_id,
      oldValues: oldSnapshot,
      ...auditContext,
    });

    emitHrmsSync('super_admin', 'ADMIN_DELETED', { branchId: oldSnapshot.branch_id, adminUserId });
    return { deleted: true };
  }

  public async listAllEmployees(filters: {
    branchId?: number;
    adminId?: number;
    status?: string;
    search?: string;
  }) {
    const superAdminRole = await Role.findOne({ where: { name: ROLES.SUPER_ADMIN } });
    const where: Record<string, unknown> = { is_deleted: false };
    if (filters.branchId) where.branch_id = filters.branchId;
    if (filters.adminId) where.admin_id = filters.adminId;
    if (filters.status && filters.status !== 'All') where.employment_status = filters.status;
    if (filters.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where[Op.or as unknown as string] = [
        { full_name: { [Op.like]: q } },
        { company_email: { [Op.like]: q } },
        { employee_code: { [Op.like]: q } },
      ];
    }

    const rows = await Employee.findAll({
      where,
      attributes: { exclude: ['salary'] },
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'branch_code', 'name', 'office_location', 'city', 'state', 'timezone'] },
        { model: Department, as: 'department', attributes: ['id', 'name'] },
        { model: Designation, as: 'designation', attributes: ['id', 'title'] },
        { model: Employee, as: 'reportingManager', attributes: ['id', 'full_name', 'employee_code'] },
        {
          model: User,
          as: 'user',
          attributes: ['id', 'email', 'role_id', 'is_active', 'active_session_id', 'last_login_at'],
          where: superAdminRole ? { role_id: { [Op.ne]: superAdminRole.id } } : undefined,
          include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    return rows;
  }

  public async transferEmployee(
    employeeId: number,
    dto: {
      toBranchId: number;
      toAdminUserId: number;
      toDepartmentId?: number | null;
      effectiveDate?: string;
      reason?: string;
    },
    superAdminUserId: number
  ) {
    if (!dto.toBranchId || !dto.toAdminUserId) {
      throw new AppError('Target branch and target branch Admin are required for transfer.', 400);
    }

    const [employee, targetBranch, targetAdminUser] = await Promise.all([
      Employee.findByPk(employeeId, { include: [{ model: Branch, as: 'branch' }] }),
      Branch.findByPk(dto.toBranchId),
      User.findByPk(dto.toAdminUserId, { include: [{ model: Employee, as: 'employee' }, { model: Role, as: 'role' }] }),
    ]);

    if (!employee || employee.is_deleted) throw new AppError('Employee not found.', 404);
    if (!targetBranch) throw new AppError('Target branch not found.', 404);
    if (!targetAdminUser || !targetAdminUser.is_active) {
      throw new AppError('Target Admin account is invalid or inactive.', 400);
    }
    if (Number(targetAdminUser.branch_id) !== Number(targetBranch.id)) {
      throw new AppError('Target Admin does not belong to the selected target branch.', 400);
    }

    const targetAdminEmp = targetAdminUser.get('employee') as Employee | undefined;
    const fromBranchId = employee.branch_id || null;
    const fromAdminUserId = employee.admin_id || null;
    const fromManagerId = employee.reporting_manager_id || null;
    const fromDeptId = employee.department_id || null;
    const oldBranchName = (employee.get('branch') as Branch | undefined)?.name || 'Previous Branch';

    let nextDeptId = employee.department_id || null;
    if (dto.toDepartmentId) {
      nextDeptId = Number(dto.toDepartmentId);
    } else if (employee.department_id) {
      const oldDept = await Department.findByPk(employee.department_id);
      if (oldDept) {
        const matchingDept = await Department.findOne({
          where: { branch_id: targetBranch.id, name: oldDept.name },
        });
        nextDeptId = matchingDept?.id || null;
      }
    }

    let nextDesigId = employee.designation_id || null;
    if (employee.designation_id) {
      const oldDesig = await Designation.findByPk(employee.designation_id);
      if (oldDesig) {
        const matchingDesig = await Designation.findOne({
          where: {
            branch_id: targetBranch.id,
            title: oldDesig.title,
            ...(nextDeptId ? { department_id: nextDeptId } : {}),
          },
        });
        nextDesigId = matchingDesig?.id || null;
      }
    }

    const targetManagerName =
      targetAdminEmp?.full_name || targetAdminUser.email.split('@')[0] || 'Branch Admin';
    const effectiveDate = dto.effectiveDate || getTodayDateString();

    await sequelize.transaction(async (t) => {
      employee.branch_id = targetBranch.id;
      employee.admin_id = targetAdminUser.id;
      employee.reporting_manager_id = targetAdminEmp?.id ?? null;
      employee.reporting_manager_name = targetManagerName;
      employee.office_location = targetBranch.office_location;
      employee.timezone = targetBranch.timezone;
      employee.department_id = nextDeptId;
      employee.designation_id = nextDesigId;
      await employee.save({ transaction: t });

      await User.update({ branch_id: targetBranch.id }, { where: { id: employee.user_id }, transaction: t });

      await EmployeeTransfer.create(
        {
          employee_id: employee.id,
          from_branch_id: fromBranchId,
          to_branch_id: targetBranch.id,
          from_admin_user_id: fromAdminUserId,
          to_admin_user_id: targetAdminUser.id,
          from_reporting_manager_id: fromManagerId,
          to_reporting_manager_id: targetAdminEmp?.id ?? null,
          from_department_id: fromDeptId,
          to_department_id: nextDeptId,
          reason: dto.reason?.trim() || 'Branch transfer approved by Super Admin',
          effective_date: effectiveDate,
          transferred_by: superAdminUserId,
        },
        { transaction: t }
      );

      await EmployeeHistory.create(
        {
          employee_id: employee.id,
          event_type: 'Transferred',
          title: `Transferred to ${targetBranch.name}`,
          description: `Transferred from ${oldBranchName} to ${targetBranch.name} (${targetBranch.office_location}). New Reporting Manager: ${targetManagerName}.`,
          old_value: oldBranchName,
          new_value: `${targetBranch.name} • Manager: ${targetManagerName}`,
          performed_by: superAdminUserId,
        },
        { transaction: t }
      );
    });

    await Promise.all([
      auditLogService.log({
        userId: superAdminUserId,
        action: 'TRANSFER_EMPLOYEE',
        entityType: 'Employee',
        entityId: employee.id,
        module: 'Employee Transfer',
        affectedRecord: `${employee.full_name} (${employee.employee_code})`,
        branchId: targetBranch.id,
        oldValues: { branchId: fromBranchId, branchName: oldBranchName, adminUserId: fromAdminUserId },
        newValues: {
          branchId: targetBranch.id,
          branchName: targetBranch.name,
          adminUserId: targetAdminUser.id,
          reportingManagerName: targetManagerName,
          effectiveDate,
        },
        reason: dto.reason || null,
      }),
      notificationService.notifyEmployee(
        employee.id,
        'System',
        'Branch Transfer Notice',
        `You have been transferred to ${targetBranch.name} (${targetBranch.office_location}). Reporting Manager: ${targetManagerName}. Branch timings and holidays updated.`,
        '/employee/profile'
      ),
      notificationService.notifyAdmins(
        'System',
        'Employee Transferred In',
        `${employee.full_name} (${employee.employee_code}) transferred into ${targetBranch.name}.`,
        '/employees',
        targetBranch.id
      ),
    ]);

    if (fromBranchId) {
      emitHrmsSync('employee', 'TRANSFERRED_OUT', { branchId: fromBranchId, employeeId: employee.id });
    }
    emitHrmsSync('employee', 'TRANSFERRED_IN', { branchId: targetBranch.id, employeeId: employee.id });
    emitHrmsSync('super_admin', 'EMPLOYEE_TRANSFERRED', { employeeId: employee.id, toBranchId: targetBranch.id });

    return this.getTransferHistory(employee.id);
  }

  public async getTransferHistory(employeeId?: number) {
    const where: Record<string, unknown> = {};
    if (employeeId) where.employee_id = employeeId;
    return EmployeeTransfer.findAll({
      where,
      include: [
        { model: Employee, as: 'employee', attributes: ['id', 'employee_code', 'full_name', 'company_email'] },
        { model: Branch, as: 'fromBranch', attributes: ['id', 'name', 'branch_code'] },
        { model: Branch, as: 'toBranch', attributes: ['id', 'name', 'branch_code', 'office_location'] },
        {
          model: User,
          as: 'toAdmin',
          attributes: ['id', 'email'],
          include: [{ model: Employee, as: 'employee', attributes: ['id', 'full_name'] }],
        },
      ],
      order: [['createdAt', 'DESC']],
    });
  }

  public async listOrgLeaves(filters: {
    branchId?: number;
    status?: string;
    onlyAdminLeaves?: boolean;
  }) {
    const requests = await leaveService.adminListLeaveRequests({
      status: filters.status,
      branchId: filters.branchId,
    });
    if (!filters.onlyAdminLeaves) return requests;

    const adminRoles = await Role.findAll({ where: { name: { [Op.in]: [...BRANCH_ADMIN_ROLES] } } });
    const adminUsers = await User.findAll({
      where: { role_id: { [Op.in]: adminRoles.map((r) => r.id) } },
      attributes: ['id'],
    });
    const adminUserIds = new Set(adminUsers.map((u) => u.id));
    return requests.filter((r: any) => r.employee?.user_id && adminUserIds.has(Number(r.employee.user_id)));
  }

  public async exportAuditLogsPdf(
    filters: {
      branchId?: number;
      adminId?: number;
      module?: string;
      action?: string;
      startDate?: string;
      endDate?: string;
      search?: string;
    },
    superAdminUserId: number
  ) {
    const [logs, companySetting] = await Promise.all([
      auditLogService.listLogs({ ...filters, limit: 500 }),
      Setting.findOne({ where: { key: 'company_name', group: { [Op.in]: ['general', 'company'] } } }),
    ]);

    const companyName = companySetting?.value || 'Godavari Wave Technologies Pvt. Ltd.';
    const startFmt = filters.startDate ? formatDateDDMMMYYYY(filters.startDate) : 'All Dates';
    const endFmt = filters.endDate ? formatDateDDMMMYYYY(filters.endDate) : '';
    const subtitle = endFmt && filters.startDate !== filters.endDate
      ? `Audit Scope: ${startFmt} to ${endFmt}`
      : `Audit Scope: ${startFmt}`;

    const rows = logs.map((l: any) => ({
      activityId: l.activityId || `ACT-${l.id}`,
      dateTime: `${l.date} ${l.time}`,
      adminName: l.adminName || 'System',
      branchName: l.branchName || 'Organization',
      module: l.module || l.entity_type,
      action: l.action,
      affectedRecord: l.affectedRecord || '-',
      status: l.status || 'Success',
    }));

    const buffer = await generateCorporatePdfBuffer({
      companyName,
      reportTitle: 'Enterprise Admin Audit Log Report',
      subtitleText: subtitle,
      generatedDateTime: formatGeneratedDateTime(new Date()),
      generatedBy: 'Super Admin',
      summaryLine: `Total Logged Activities: ${rows.length}`,
      columns: [
        { label: 'Activity ID', key: 'activityId', widthWeight: 1.0 },
        { label: 'Date & Time', key: 'dateTime', widthWeight: 1.25 },
        { label: 'Admin', key: 'adminName', widthWeight: 1.1 },
        { label: 'Branch', key: 'branchName', widthWeight: 1.15 },
        { label: 'Module', key: 'module', widthWeight: 1.0 },
        { label: 'Action', key: 'action', widthWeight: 1.3 },
        { label: 'Affected Record', key: 'affectedRecord', widthWeight: 1.85 },
        { label: 'Status', key: 'status', widthWeight: 0.75, align: 'center', isStatus: true },
      ],
      rows,
    });

    await auditLogService.log({
      userId: superAdminUserId,
      action: 'EXPORT_AUDIT_LOGS_PDF',
      entityType: 'AuditLog',
      module: 'Audit & Governance',
      affectedRecord: `${rows.length} log entries`,
      branchId: filters.branchId || null,
    });

    return {
      buffer,
      filename: `enterprise-audit-logs-${getTodayDateString()}.pdf`,
    };
  }
}

export default new SuperAdminService();
