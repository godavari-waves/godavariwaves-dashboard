import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  Attendance,
  Announcement,
  CalendarEvent,
  Department,
  Designation,
  Employee,
  EmployeeHistory,
  Task,
  Team,
  TeamLeaveRule,
  TeamMember,
  AuditLog,
} from '../models';
import { AppError } from '../utils/appError.util';
import { getTodayDateString } from '../utils/dateUtils.util';
import emitHrmsSync from '../utils/syncEmitter.util';
import auditLogService from './auditLog.service';
import notificationService from './notification.service';

export class DepartmentService {
  private ensureDeptBranchScope(dept: Department, branchIdScope?: number | null) {
    if (branchIdScope && Number(dept.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot access or modify departments from another branch.', 403);
    }
  }

  private async ensureDepartmentTeam(dept: Department): Promise<Team> {
    const existing = await Team.findOne({ where: { department_id: dept.id } });
    if (existing) return existing;

    const code = `DEPT-${dept.branch_id ? `B${dept.branch_id}-` : ''}${dept.code || dept.id}`.slice(0, 30);
    const [team] = await Team.findOrCreate({
      where: { code },
      defaults: {
        name: `${dept.name} Team`,
        code,
        department_id: dept.id,
        description: `Primary team for ${dept.name}`,
        status: 'Active',
      },
    });
    return team;
  }

  public async listDepartments(branchId?: number | null) {
    const today = getTodayDateString();
    const deptWhere: Record<string, unknown> = {};
    const empWhere: Record<string, unknown> = { is_deleted: false, employment_status: 'Active' };
    if (branchId) {
      deptWhere.branch_id = branchId;
      empWhere.branch_id = branchId;
    }

    const [departments, todayAttendance] = await Promise.all([
      Department.findAll({
        where: deptWhere,
        include: [
          { model: Designation, as: 'designations', where: { status: 'Active' }, required: false },
          {
            model: Employee,
            as: 'employees',
            where: empWhere,
            required: false,
            attributes: ['id', 'employee_code', 'full_name', 'company_email', 'phone', 'profile_picture', 'employment_status', 'designation_id', 'department_id', 'joining_date'],
            include: [{ model: Designation, as: 'designation', attributes: ['id', 'title'] }],
          },
          {
            model: Team,
            as: 'teams',
            required: false,
            include: [
              {
                model: TeamMember,
                as: 'members',
                where: { is_lead: true, status: 'Active' },
                required: false,
                include: [
                  {
                    model: Employee,
                    as: 'employee',
                    where: { is_deleted: false, employment_status: 'Active' },
                    required: true,
                    attributes: ['id', 'employee_code', 'full_name', 'company_email', 'phone', 'profile_picture', 'employment_status', 'department_id'],
                    include: [{ model: Designation, as: 'designation', attributes: ['id', 'title'] }],
                  },
                ],
              },
            ],
          },
        ],
        order: [['id', 'ASC']],
      }),
      Attendance.findAll({
        where: {
          date: today,
          clock_in: { [Op.ne]: null },
          status: { [Op.ne]: 'Absent' },
        },
        attributes: ['employee_id'],
      }),
    ]);

    const clockedInEmployeeIds = new Set(todayAttendance.map((a) => Number(a.employee_id)));

    return departments.map((d) => {
      const json = d.toJSON() as unknown as Record<string, unknown>;
      const teams = (d.get('teams') as Array<Team & { members?: Array<TeamMember & { employee?: Employee & { designation?: Designation } }> }>) || [];
      const leadMap = new Map<number, Record<string, unknown>>();

      for (const t of teams) {
        for (const m of t.members || []) {
          if (
            m.employee &&
            Number(m.employee.department_id) === Number(d.id) &&
            !leadMap.has(Number(m.employee.id))
          ) {
            leadMap.set(Number(m.employee.id), {
              id: m.id,
              employeeId: m.employee.id,
              employeeCode: m.employee.employee_code,
              name: m.employee.full_name,
              companyEmail: m.employee.company_email,
              phone: m.employee.phone,
              avatar: m.employee.profile_picture,
              designation: m.employee.designation?.title || m.role_in_team || 'Team Lead',
              assignedDate: m.createdAt,
              status: m.employee.employment_status,
            });
          }
        }
      }

      const activeEmployeesList = ((d.get('employees') as Array<Employee & { designation?: Designation }>) || []).filter(
        (e) => e.employment_status === 'Active'
      );

      for (const emp of activeEmployeesList) {
        const desigTitle = (emp.designation?.title || '').toLowerCase();
        if (desigTitle.includes('team lead') && !leadMap.has(Number(emp.id))) {
          leadMap.set(Number(emp.id), {
            id: `desig-${emp.id}`,
            employeeId: emp.id,
            employeeCode: emp.employee_code,
            name: emp.full_name,
            companyEmail: emp.company_email,
            phone: emp.phone,
            avatar: emp.profile_picture,
            designation: emp.designation?.title || 'Team Lead',
            assignedDate: emp.joining_date || null,
            status: emp.employment_status,
          });
        }
      }

      const teamLeads = Array.from(leadMap.values());
      const workActiveCount = activeEmployeesList.filter((e) =>
        clockedInEmployeeIds.has(Number(e.id))
      ).length;

      return {
        ...json,
        totalEmployees: activeEmployeesList.length,
        activeEmployees: activeEmployeesList.length,
        workActiveCount,
        teamLeads,
        teamLeadCount: teamLeads.length,
        teamLead: teamLeads[0] || null,
      };
    });
  }

  public async getDepartmentById(id: number, branchIdScope?: number | null) {
    const all = await this.listDepartments(branchIdScope);
    const dept = all.find((d) => Number((d as Record<string, unknown>).id) === Number(id));
    if (!dept) throw new AppError('Department not found.', 404);
    return dept;
  }

  public async createDepartment(
    adminUserId: number,
    dto: {
      name: string;
      code?: string;
      description?: string;
      monthly_target?: string;
      active_projects_count?: number;
      status?: 'Active' | 'Inactive';
      branch_id?: number | null;
    },
    branchIdScope?: number | null
  ) {
    if (!dto.name?.trim()) throw new AppError('Department name is required.', 400);
    const branchId = branchIdScope ?? dto.branch_id ?? null;
    const code = (dto.code?.trim() || dto.name.trim().replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() || `D${Date.now() % 1000}`);

    const dupDept = await Department.findOne({
      where: {
        branch_id: branchId,
        [Op.or]: [{ name: dto.name.trim() }, { code }],
      },
    });
    if (dupDept) {
      throw new AppError(`Department "${dto.name}" or code "${code}" already exists in this branch.`, 409);
    }

    const dept = await Department.create({
      branch_id: branchId,
      created_by_user_id: adminUserId,
      name: dto.name.trim(),
      code,
      description: dto.description?.trim() || null,
      monthly_target: dto.monthly_target?.trim() || null,
      active_projects_count: Number(dto.active_projects_count || 0),
      status: dto.status || 'Active',
    });

    await this.ensureDepartmentTeam(dept);

    await auditLogService.log({
      userId: adminUserId,
      action: 'CREATE_DEPARTMENT',
      entityType: 'Department',
      entityId: dept.id,
      module: 'Departments',
      affectedRecord: `${dept.name} (${dept.code})`,
      branchId,
      newValues: { name: dept.name, code: dept.code },
    });

    emitHrmsSync('department', 'CREATED', { departmentId: dept.id, branchId });
    return this.getDepartmentById(dept.id, branchId);
  }

  public async updateDepartment(
    id: number,
    adminUserId: number,
    dto: Partial<{
      name: string;
      description: string;
      monthly_target: string;
      active_projects_count: number;
      status: 'Active' | 'Inactive';
    }>,
    branchIdScope?: number | null
  ) {
    const dept = await Department.findByPk(id);
    if (!dept) throw new AppError('Department not found.', 404);
    this.ensureDeptBranchScope(dept, branchIdScope);

    const oldVal = { name: dept.name, description: dept.description, monthly_target: dept.monthly_target, status: dept.status };
    if (dto.name !== undefined) dept.name = dto.name.trim();
    if (dto.description !== undefined) dept.description = dto.description.trim();
    if (dto.monthly_target !== undefined) dept.monthly_target = dto.monthly_target.trim();
    if (dto.active_projects_count !== undefined) dept.active_projects_count = Number(dto.active_projects_count);
    if (dto.status !== undefined) dept.status = dto.status;
    await dept.save();

    await auditLogService.log({
      userId: adminUserId,
      action: 'UPDATE_DEPARTMENT',
      entityType: 'Department',
      entityId: dept.id,
      module: 'Departments',
      affectedRecord: `${dept.name} (${dept.code})`,
      branchId: dept.branch_id ?? null,
      oldValues: oldVal,
      newValues: dto,
    });

    emitHrmsSync('department', 'UPDATED', { departmentId: dept.id, branchId: dept.branch_id });
    return this.getDepartmentById(dept.id, dept.branch_id);
  }

  public async deleteDepartment(id: number, adminUserId: number, branchIdScope?: number | null) {
    const dept = await Department.findByPk(id);
    if (!dept) throw new AppError('Department not found.', 404);
    this.ensureDeptBranchScope(dept, branchIdScope);

    const assignedCount = await Employee.count({
      where: { department_id: id, is_deleted: false },
    });
    if (assignedCount > 0) {
      throw new AppError(
        `Cannot delete department "${dept.name}" because ${assignedCount} employee(s) are assigned to it.`,
        409
      );
    }

    const deptName = dept.name;

    await sequelize.transaction(async (t) => {
      await Announcement.update({ department_id: null }, { where: { department_id: id }, transaction: t });
      await CalendarEvent.update({ department_id: null }, { where: { department_id: id }, transaction: t });
      await Task.update({ department_id: null }, { where: { department_id: id }, transaction: t });

      const teams = await Team.findAll({ where: { department_id: id }, attributes: ['id'], transaction: t });
      const teamIds = teams.map((tm) => tm.id);
      if (teamIds.length > 0) {
        await TeamLeaveRule.destroy({ where: { team_id: { [Op.in]: teamIds } }, transaction: t });
        await TeamMember.destroy({ where: { team_id: { [Op.in]: teamIds } }, transaction: t });
        await Team.destroy({ where: { id: { [Op.in]: teamIds } }, transaction: t });
      }
      await TeamLeaveRule.destroy({ where: { department_id: id }, transaction: t });
      await Designation.destroy({ where: { department_id: id }, transaction: t });
      await dept.destroy({ transaction: t });
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'DELETE_DEPARTMENT',
      entityType: 'Department',
      entityId: id,
      module: 'Departments',
      affectedRecord: deptName,
      branchId: dept.branch_id ?? null,
      oldValues: { name: deptName },
    });

    emitHrmsSync('department', 'DELETED', { departmentId: id, branchId: dept.branch_id });
    emitHrmsSync('employee', 'DEPARTMENT_DELETED', { departmentId: id, branchId: dept.branch_id });
    return { deleted: true, departmentId: id };
  }

  /**
   * Assign an active employee as a Team Lead for their department (reusing Team + TeamMember).
   * Enforces: active status, same department, no duplicate lead assignment.
   */
  public async assignTeamLead(
    departmentId: number,
    employeeId: number,
    adminUserId: number,
    branchIdScope?: number | null
  ) {
    const dept = await Department.findByPk(departmentId);
    if (!dept) throw new AppError('Department not found.', 404);
    this.ensureDeptBranchScope(dept, branchIdScope);

    const emp = await Employee.findOne({ where: { id: employeeId, is_deleted: false } });
    if (!emp) throw new AppError('Employee not found.', 404);
    if (emp.employment_status !== 'Active') {
      throw new AppError('Only active employees can be assigned as Team Lead.', 400);
    }
    if (Number(emp.department_id) !== Number(departmentId)) {
      throw new AppError(`Employee must belong to ${dept.name} to be assigned as its Team Lead.`, 400);
    }

    const team = await this.ensureDepartmentTeam(dept);
    const existing = await TeamMember.findOne({
      where: { team_id: team.id, employee_id: emp.id },
    });

    if (existing && existing.is_lead && existing.status === 'Active') {
      throw new AppError(`${emp.full_name} is already assigned as a Team Lead for ${dept.name}.`, 409);
    }

    if (existing) {
      existing.is_lead = true;
      existing.status = 'Active';
      existing.role_in_team = 'Team Lead';
      await existing.save();
    } else {
      await TeamMember.create({
        team_id: team.id,
        employee_id: emp.id,
        role_in_team: 'Team Lead',
        is_lead: true,
        status: 'Active',
      });
    }

    await notificationService.notifyEmployee(
      emp.id,
      'System',
      'Assigned as Department Team Lead',
      `You have been assigned as a Team Lead for ${dept.name}.`,
      '/employee/profile'
    );

    await auditLogService.log({
      userId: adminUserId,
      action: 'ASSIGN_TEAM_LEAD',
      entityType: 'Department',
      entityId: dept.id,
      module: 'Departments',
      affectedRecord: `${emp.full_name} -> ${dept.name}`,
      branchId: dept.branch_id ?? null,
      newValues: { employeeId: emp.id, employeeName: emp.full_name, department: dept.name },
    });

    emitHrmsSync('department', 'UPDATED', { departmentId: dept.id, branchId: dept.branch_id });
    return this.getDepartmentById(dept.id, dept.branch_id);
  }

  public async removeTeamLead(
    departmentId: number,
    employeeId: number,
    adminUserId: number,
    branchIdScope?: number | null
  ) {
    const dept = await Department.findByPk(departmentId);
    if (!dept) throw new AppError('Department not found.', 404);
    this.ensureDeptBranchScope(dept, branchIdScope);

    const teams = await Team.findAll({ where: { department_id: departmentId } });
    const teamIds = teams.map((t) => t.id);

    if (teamIds.length > 0) {
      await TeamMember.update(
        { is_lead: false },
        { where: { team_id: { [Op.in]: teamIds }, employee_id: employeeId } }
      );
    }

    await auditLogService.log({
      userId: adminUserId,
      action: 'REMOVE_TEAM_LEAD',
      entityType: 'Department',
      entityId: departmentId,
      module: 'Departments',
      affectedRecord: `${dept.name}`,
      branchId: dept.branch_id ?? null,
      oldValues: { employeeId },
    });

    emitHrmsSync('department', 'UPDATED', { departmentId, branchId: dept.branch_id });
    return this.getDepartmentById(departmentId, dept.branch_id);
  }

  /**
   * Cascade helper: automatically revokes active Team Lead assignments when an employee is deactivated or soft-deleted.
   */
  public async purgeTeamLeadForEmployee(employeeId: number) {
    await TeamMember.update(
      { is_lead: false, status: 'Inactive' },
      { where: { employee_id: employeeId } }
    );
  }

  // ---- Designations CRUD ----
  public async listDesignations(departmentId?: number, branchId?: number | null) {
    const where: Record<string, unknown> = { status: 'Active' };
    if (departmentId !== undefined) where.department_id = departmentId;
    return Designation.findAll({
      where,
      include: [{
        model: Department,
        as: 'department',
        attributes: ['id', 'name', 'code'],
        required: true,
        where: branchId ? { branch_id: branchId } : undefined,
      }],
      order: [['department_id', 'ASC'], ['title', 'ASC']],
    });
  }

  public async createDesignation(
    adminUserId: number,
    dto: { title: string; department_id?: number | null; level?: string; description?: string; branch_id?: number | null },
    branchIdScope?: number | null
  ) {
    if (typeof dto.title !== 'string' || !dto.title.trim()) throw new AppError('Designation title is required.', 400);
    if (!Number.isSafeInteger(dto.department_id) || !dto.department_id || dto.department_id < 1) {
      throw new AppError('A valid department ID is required.', 400);
    }
    const department = await Department.findByPk(dto.department_id);
    if (!department) throw new AppError('Selected department not found.', 404);
    const resolvedBranchId = department.branch_id ?? null;
    if (branchIdScope != null && resolvedBranchId !== branchIdScope) {
      throw new AppError('Forbidden: Cannot add designations to a department in another branch.', 403);
    }

    const existing = await Designation.findOne({
      where: {
        title: dto.title.trim(),
        department_id: dto.department_id,
        branch_id: resolvedBranchId,
        status: 'Active',
      },
    });
    if (existing) {
      throw new AppError('This designation already exists in the selected department.', 409);
    }

    const designation = await Designation.create({
      branch_id: resolvedBranchId,
      created_by_user_id: adminUserId,
      title: dto.title.trim(),
      department_id: dto.department_id,
      level: dto.level || null,
      description: dto.description || null,
      status: 'Active',
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'CREATE_DESIGNATION',
      entityType: 'Designation',
      entityId: designation.id,
      module: 'Designations',
      affectedRecord: designation.title,
      branchId: resolvedBranchId,
      newValues: { title: designation.title, department_id: designation.department_id },
    });

    emitHrmsSync('department', 'DESIGNATION_CREATED', {
      designationId: designation.id,
      departmentId: designation.department_id,
      branchId: resolvedBranchId,
    });
    return designation;
  }

  public async updateDesignation(
    id: number,
    adminUserId: number,
    dto: Partial<{ title: string; department_id: number | null; level: string; description: string; status: 'Active' | 'Inactive' }>,
    branchIdScope?: number | null
  ) {
    const designation = await Designation.findByPk(id);
    if (!designation) throw new AppError('Designation not found.', 404);
    if (branchIdScope && Number(designation.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot modify designations from another branch.', 403);
    }
    if (dto.department_id !== undefined &&
        (!Number.isSafeInteger(dto.department_id) || !dto.department_id || dto.department_id < 1)) {
      throw new AppError('A valid department ID is required.', 400);
    }
    if (dto.title !== undefined && (typeof dto.title !== 'string' || !dto.title.trim())) {
      throw new AppError('Designation title is required.', 400);
    }

    const oldTitle = designation.title;
    const oldDepartmentId = designation.department_id;
    const department = await Department.findByPk(dto.department_id ?? oldDepartmentId);
    if (!department) throw new AppError('Selected department not found.', 404);
    if ((department.branch_id ?? null) !== (designation.branch_id ?? null)) {
      throw new AppError('Forbidden: Cannot move a designation to another branch.', 403);
    }

    const title = dto.title?.trim() ?? oldTitle;
    await sequelize.transaction(async (transaction) => {
      const duplicate = await Designation.findOne({
        where: { id: { [Op.ne]: id }, title, department_id: department.id, status: 'Active' },
        transaction,
      });
      if (duplicate && (title !== oldTitle || department.id !== oldDepartmentId || dto.status === 'Active')) {
        throw new AppError('This designation already exists in the selected department.', 409);
      }

      if (department.id !== oldDepartmentId) {
        const [employee, rule] = await Promise.all([
          Employee.findOne({ where: { designation_id: id }, transaction }),
          TeamLeaveRule.findOne({ where: { designation_id: id }, transaction }),
        ]);
        if (employee || rule) {
          throw new AppError('Reassign employees and leave rules before moving this designation.', 409);
        }
      }

      designation.title = title;
      designation.department_id = department.id;
      if (dto.level !== undefined) designation.level = dto.level;
      if (dto.description !== undefined) designation.description = dto.description;
      if (dto.status !== undefined) designation.status = dto.status;
      await designation.save({ transaction });
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'UPDATE_DESIGNATION',
      entityType: 'Designation',
      entityId: designation.id,
      module: 'Designations',
      affectedRecord: designation.title,
      branchId: designation.branch_id ?? null,
      oldValues: { title: oldTitle, department_id: oldDepartmentId },
      newValues: { title: designation.title, department_id: designation.department_id },
    });

    emitHrmsSync('department', 'DESIGNATION_UPDATED', {
      designationId: designation.id,
      departmentId: designation.department_id,
      branchId: designation.branch_id,
    });
    emitHrmsSync('employee', 'DESIGNATION_UPDATED', { designationId: designation.id, branchId: designation.branch_id });
    return designation;
  }

  public async deleteDesignation(
    id: number,
    adminUserId: number,
    reassignToId?: number,
    branchIdScope?: number | null
  ) {
    const designation = await Designation.findByPk(id);
    if (!designation) throw new AppError('Designation not found.', 404);
    if (branchIdScope && Number(designation.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot delete designations from another branch.', 403);
    }

    const title = designation.title;
    const deptId = designation.department_id;
    const branchId = designation.branch_id ?? null;
    let reassignedCount = 0;

    await sequelize.transaction(async (t) => {
      const assignedEmployees = await Employee.findAll({
        where: { designation_id: id, is_deleted: false },
        transaction: t,
      });

      if (assignedEmployees.length > 0) {
        if (!reassignToId || reassignToId === id) {
          throw new AppError(
            `Cannot delete designation "${title}" because ${assignedEmployees.length} active employee(s) hold it. Select a replacement designation.`,
            409
          );
        }
        const replacement = await Designation.findByPk(reassignToId, { transaction: t });
        if (!replacement) {
          throw new AppError('Replacement designation not found.', 404);
        }
        if (replacement.department_id !== deptId || replacement.status !== 'Active') {
          throw new AppError('Select an active replacement designation in the same department.', 400);
        }

        await Employee.update(
          { designation_id: replacement.id },
          { where: { designation_id: id }, transaction: t }
        );
        await TeamLeaveRule.update(
          { designation_id: replacement.id },
          { where: { designation_id: id }, transaction: t }
        );

        await Promise.all(
          assignedEmployees.map((emp) =>
            EmployeeHistory.create(
              {
                employee_id: emp.id,
                event_type: 'StatusChanged',
                title: 'Designation Reassigned',
                description: `Designation "${title}" was permanently removed; reassigned to "${replacement.title}".`,
                old_value: title,
                new_value: replacement.title,
                performed_by: adminUserId,
              },
              { transaction: t }
            )
          )
        );
        reassignedCount = assignedEmployees.length;
      } else {
        await Employee.update(
          { designation_id: null },
          { where: { designation_id: id }, transaction: t }
        );
        await TeamLeaveRule.update(
          { designation_id: null },
          { where: { designation_id: id }, transaction: t }
        );
      }

      await designation.destroy({ transaction: t });
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'DELETE_DESIGNATION',
      entityType: 'Designation',
      entityId: id,
      module: 'Designations',
      affectedRecord: title,
      branchId,
      oldValues: { title, department_id: deptId, reassignedCount },
    });

    await notificationService.notifyAdmins(
      'System',
      'Designation Deleted',
      `Designation "${title}" was permanently deleted.${
        reassignedCount > 0 ? ` Reassigned ${reassignedCount} employee(s).` : ''
      }`,
      '/employees',
      branchId
    );

    emitHrmsSync('department', 'DESIGNATION_DELETED', { designationId: id, departmentId: deptId, branchId });
    emitHrmsSync('employee', 'DESIGNATION_DELETED', { designationId: id, departmentId: deptId, branchId });
    return { deleted: true, designationId: id, reassignedCount };
  }

  public async getDepartmentActivities(limit = 25, branchId?: number | null) {
    return AuditLog.findAll({
      where: {
        entity_type: { [Op.in]: ['Department', 'Designation'] },
        ...(branchId ? { branch_id: branchId } : {}),
      },
      order: [['createdAt', 'DESC']],
      limit,
    });
  }
}

export default new DepartmentService();
