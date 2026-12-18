import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  LeaveType,
  LeaveBalance,
  LeaveRequest,
  Holiday,
  Setting,
  Branch,
  Employee,
  Department,
  Designation,
  TeamMember,
  TeamLeaveRule,
  LeaveConflict,
  Attendance,
  EmployeeHistory,
  User,
  Role,
} from '../models';
import { AppError } from '../utils/appError.util';
import { getDateRange, getTodayDateString, isWeekend } from '../utils/dateUtils.util';
import { calculateTeamAvailability } from '../utils/teamAvailabilityCalculator';
import notificationService from './notification.service';
import auditLogService from './auditLog.service';
import emitHrmsSync from '../utils/syncEmitter.util';

export const MONTHLY_LEAVE_LIMIT_ERROR = 'You have reached your monthly leave limit.';

export const getMonthlyLimitErrorMessage = (leaveType?: { code?: string; name?: string } | null): string => {
  const code = (leaveType?.code || '').toUpperCase();
  const name = (leaveType?.name || '').toLowerCase();
  if (code === 'CL' || name.includes('casual')) {
    return 'You have reached your monthly Casual Leave limit.';
  }
  if (code === 'SL' || name.includes('sick')) {
    return 'You have reached your monthly Sick Leave limit.';
  }
  return MONTHLY_LEAVE_LIMIT_ERROR;
};

export const getMonthlyLeavePolicy = (leaveType: { code?: string; name?: string; default_days_per_year?: number }) => {
  const code = (leaveType.code || '').toUpperCase();
  const name = (leaveType.name || '').toLowerCase();
  if (code === 'CL' || name.includes('casual')) {
    return { monthlyLimit: 1, isUnlimited: false, requiresAdminApproval: false };
  }
  if (code === 'SL' || name.includes('sick')) {
    return { monthlyLimit: 2, isUnlimited: false, requiresAdminApproval: false };
  }
  if (code === 'EL' || name.includes('emergency')) {
    return { monthlyLimit: null as number | null, isUnlimited: true, requiresAdminApproval: true };
  }
  const fallback = Math.max(1, Math.round(Number(leaveType.default_days_per_year || 12) / 12));
  return { monthlyLimit: fallback, isUnlimited: false, requiresAdminApproval: false };
};

export class LeaveService {
  private async getWeekendDays(): Promise<number[]> {
    const setting = await Setting.findOne({ where: { key: 'weekend_days' } });
    if (setting) {
      try {
        const parsed = JSON.parse(setting.value);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Fallback to default Sat/Sun
      }
    }
    return [0, 6];
  }

  public async calculateLeaveDays(startDate: string, endDate: string, branchId?: number | null) {
    const allDates = getDateRange(startDate, endDate);
    if (allDates.length === 0) {
      throw new AppError('Invalid leave date range. End date must be on or after start date.', 400);
    }

    const [weekendDays, holidays] = await Promise.all([
      this.getWeekendDays(),
      Holiday.findAll({
        where: {
          date: { [Op.between]: [startDate, endDate] },
          is_optional: false,
          ...(branchId ? { [Op.or]: [{ branch_id: null }, { branch_id: branchId }] } : {}),
        },
      }),
    ]);

    const holidaySet = new Set(holidays.map((h) => h.date));
    const workingDates = allDates.filter((d) => !isWeekend(d, weekendDays) && !holidaySet.has(d));

    return {
      totalCalendarDays: allDates.length,
      workingDates,
      totalDays: workingDates.length,
      excludedHolidays: holidays.map((h) => ({ date: h.date, name: h.name })),
      excludedWeekends: allDates.filter((d) => isWeekend(d, weekendDays)),
    };
  }

  public async evaluateTeamLeaveRules(employeeId: number, workingDates: string[]) {
    const memberships = await TeamMember.findAll({
      where: { employee_id: employeeId, status: 'Active' },
    });
    if (memberships.length === 0 || workingDates.length === 0) {
      return { hasConflict: false, conflicts: [] as Array<{ teamId: number; ruleId: number; date: string; reason: string; conflictingEmployeeId: number; existingLeaveRequestId: number }> };
    }

    const conflicts: Array<{
      teamId: number;
      ruleId: number;
      date: string;
      reason: string;
      conflictingEmployeeId: number;
      existingLeaveRequestId: number;
    }> = [];

    const startDate = workingDates[0];
    const endDate = workingDates[workingDates.length - 1];

    for (const membership of memberships) {
      const rule = await TeamLeaveRule.findOne({
        where: { team_id: membership.team_id, status: 'Active' },
      });
      if (!rule) continue;

      const teamMembers = await TeamMember.findAll({
        where: { team_id: membership.team_id, status: 'Active' },
      });
      const colleagueIds = teamMembers.map((m) => m.employee_id).filter((id) => id !== employeeId);
      if (colleagueIds.length === 0) continue;

      const overlappingLeaves = await LeaveRequest.findAll({
        where: {
          employee_id: { [Op.in]: colleagueIds },
          status: { [Op.in]: ['Approved', 'Pending'] },
          start_date: { [Op.lte]: endDate },
          end_date: { [Op.gte]: startDate },
        },
      });

      for (const date of workingDates) {
        const onLeaveThatDay = overlappingLeaves.filter(
          (lr) => lr.start_date <= date && lr.end_date >= date
        );
        const projectedOnLeave = onLeaveThatDay.length + 1;
        const avail = calculateTeamAvailability(
          { totalTeamMembers: teamMembers.length, approvedLeavesCount: projectedOnLeave },
          Number(rule.min_workforce_percentage)
        );

        if (projectedOnLeave > rule.max_concurrent_leaves || !avail.isMinimumMet) {
          const firstConflict = onLeaveThatDay[0];
          if (firstConflict) {
            const reason =
              projectedOnLeave > rule.max_concurrent_leaves
                ? `Team concurrent leave limit (${rule.max_concurrent_leaves}) exceeded on ${date}.`
                : `Team workforce coverage would drop to ${avail.availabilityPercentage}% (minimum ${rule.min_workforce_percentage}%) on ${date}.`;
            conflicts.push({
              teamId: membership.team_id,
              ruleId: rule.id,
              date,
              reason,
              conflictingEmployeeId: firstConflict.employee_id,
              existingLeaveRequestId: firstConflict.id,
            });
          }
        }
      }
    }

    return { hasConflict: conflicts.length > 0, conflicts };
  }

  public async getLeaveTypes() {
    return LeaveType.findAll({ where: { is_active: true }, order: [['id', 'ASC']] });
  }

  public async upsertLeaveType(dto: {
    id?: number;
    name: string;
    code: string;
    default_days_per_year: number;
    carry_forward_allowed?: boolean;
    requires_attachment?: boolean;
    description?: string;
  }) {
    if (dto.id) {
      const lt = await LeaveType.findByPk(dto.id);
      if (!lt) throw new AppError('Leave type not found.', 404);
      await lt.update(dto);
      emitHrmsSync('leave', 'LEAVE_TYPE_UPDATED', { leaveTypeId: lt.id });
      return lt;
    }
    const created = await LeaveType.create(dto);
    emitHrmsSync('leave', 'LEAVE_TYPE_CREATED', { leaveTypeId: created.id });
    return created;
  }

  public async deleteLeaveType(id: number, adminUserId: number) {
    const lt = await LeaveType.findByPk(id);
    if (!lt) throw new AppError('Leave type not found.', 404);

    const requestCount = await LeaveRequest.count({ where: { leave_type_id: id } });
    if (requestCount > 0) {
      throw new AppError(
        `Cannot delete leave type "${lt.name}" because ${requestCount} leave request record(s) reference it.`,
        409
      );
    }

    await sequelize.transaction(async (t) => {
      await LeaveBalance.destroy({ where: { leave_type_id: id }, transaction: t });
      await lt.destroy({ transaction: t });
    });

    await auditLogService.log({
      userId: adminUserId,
      action: 'DELETE_LEAVE_TYPE',
      entityType: 'LeaveType',
      entityId: id,
      oldValues: { name: lt.name, code: lt.code },
    });

    emitHrmsSync('leave', 'LEAVE_TYPE_DELETED', { leaveTypeId: id });
    return { deleted: true, leaveTypeId: id };
  }

  private async getMonthlyUsageByType(
    employeeId: number,
    year: number,
    month: number,
    leaveTypeId?: number
  ): Promise<Map<number, { approved: number; pending: number }>> {
    const mm = String(month).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    const monthStart = `${year}-${mm}-01`;
    const monthEnd = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
    const prefix = `${year}-${mm}`;

    const where: Record<string, unknown> = {
      employee_id: employeeId,
      status: { [Op.in]: ['Approved', 'Pending'] },
      start_date: { [Op.lte]: monthEnd },
      end_date: { [Op.gte]: monthStart },
    };
    if (leaveTypeId) where.leave_type_id = leaveTypeId;

    const requests = await LeaveRequest.findAll({ where });
    const usage = new Map<number, { approved: number; pending: number }>();

    for (const req of requests) {
      const calc = await this.calculateLeaveDays(req.start_date, req.end_date);
      const daysInMonth = calc.workingDates.filter((d) => d.startsWith(prefix)).length;
      if (daysInMonth <= 0) continue;
      const cur = usage.get(req.leave_type_id) || { approved: 0, pending: 0 };
      if (req.status === 'Approved') cur.approved += daysInMonth;
      else if (req.status === 'Pending') cur.pending += daysInMonth;
      usage.set(req.leave_type_id, cur);
    }

    return usage;
  }

  public async getEmployeeBalances(
    employeeId: number,
    year = new Date().getFullYear(),
    month = new Date().getMonth() + 1
  ) {
    const leaveTypes = await LeaveType.findAll({ where: { is_active: true }, order: [['id', 'ASC']] });
    const usageMap = await this.getMonthlyUsageByType(employeeId, year, month);
    const emergencyHistory = await LeaveRequest.findAll({
      where: { employee_id: employeeId },
      include: [{ model: LeaveType, as: 'leaveType' }],
      order: [['createdAt', 'DESC']],
    });

    const casualLt = leaveTypes.find((lt) => (lt.code || '').toUpperCase() === 'CL' || lt.name.toLowerCase().includes('casual'));
    const sickLt = leaveTypes.find((lt) => (lt.code || '').toUpperCase() === 'SL' || lt.name.toLowerCase().includes('sick'));
    const emergencyLt = leaveTypes.find((lt) => (lt.code || '').toUpperCase() === 'EL' || lt.name.toLowerCase().includes('emergency'));

    const monthlyCasualUsed = casualLt ? (usageMap.get(casualLt.id)?.approved || 0) : 0;
    const monthlySickUsed = sickLt ? (usageMap.get(sickLt.id)?.approved || 0) : 0;
    const emergencyLeaveUsed = emergencyLt
      ? emergencyHistory
          .filter((r) => r.leave_type_id === emergencyLt.id && r.status === 'Approved')
          .reduce((sum, r) => sum + Number(r.total_days || 1), 0)
      : 0;
    const totalLeaveBalance = Number(
      (Math.max(0, 1 - monthlyCasualUsed) + Math.max(0, 2 - monthlySickUsed)).toFixed(1)
    );

    const results: Array<Record<string, unknown>> = [];

    for (const lt of leaveTypes) {
      const policy = getMonthlyLeavePolicy(lt);
      const usage = usageMap.get(lt.id) || { approved: 0, pending: 0 };
      const allocated = policy.isUnlimited ? 0 : policy.monthlyLimit!;
      const usedDaysValue = policy.isUnlimited ? emergencyLeaveUsed : usage.approved;
      const remaining = policy.isUnlimited ? 0 : Math.max(0, allocated - usage.approved);

      const [balance] = await LeaveBalance.findOrCreate({
        where: { employee_id: employeeId, leave_type_id: lt.id, year },
        defaults: {
          employee_id: employeeId,
          leave_type_id: lt.id,
          year,
          month,
          allocated_days: allocated,
          used_days: usedDaysValue,
          pending_days: usage.pending,
          remaining_days: remaining,
          monthly_casual_used: monthlyCasualUsed,
          monthly_sick_used: monthlySickUsed,
          emergency_leave_used: emergencyLeaveUsed,
          total_leave_balance: totalLeaveBalance,
        },
      });

      // Keep DB row synchronized with current month's usage (automatically resets on month rollover)
      if (
        Number(balance.month) !== month ||
        Number(balance.allocated_days) !== allocated ||
        Number(balance.used_days) !== usedDaysValue ||
        Number(balance.pending_days) !== usage.pending ||
        Number(balance.remaining_days) !== remaining ||
        Number(balance.monthly_casual_used) !== monthlyCasualUsed ||
        Number(balance.monthly_sick_used) !== monthlySickUsed ||
        Number(balance.emergency_leave_used) !== emergencyLeaveUsed ||
        Number(balance.total_leave_balance) !== totalLeaveBalance
      ) {
        balance.month = month;
        balance.allocated_days = allocated;
        balance.used_days = usedDaysValue;
        balance.pending_days = usage.pending;
        balance.remaining_days = remaining;
        balance.monthly_casual_used = monthlyCasualUsed;
        balance.monthly_sick_used = monthlySickUsed;
        balance.emergency_leave_used = emergencyLeaveUsed;
        balance.total_leave_balance = totalLeaveBalance;
        await balance.save();
      }

      const ltHistory = policy.isUnlimited
        ? emergencyHistory
            .filter((r) => r.leave_type_id === lt.id)
            .map((r) => ({
              id: r.id,
              start_date: r.start_date,
              end_date: r.end_date,
              total_days: r.total_days,
              status: r.status,
              reason: r.reason,
            }))
        : undefined;

      results.push({
        ...balance.toJSON(),
        month,
        monthly_limit: policy.monthlyLimit,
        is_unlimited: policy.isUnlimited,
        requires_admin_approval: policy.requiresAdminApproval,
        used_days: usedDaysValue,
        pending_days: usage.pending,
        remaining_days: policy.isUnlimited ? null : remaining,
        allocated_days: allocated,
        monthly_casual_used: monthlyCasualUsed,
        monthly_sick_used: monthlySickUsed,
        emergency_leave_used: emergencyLeaveUsed,
        total_leave_balance: totalLeaveBalance,
        emergency_history: ltHistory,
        leaveType: lt.toJSON(),
      });
    }

    return results;
  }

  public async updateEmployeeBalance(
    employeeId: number,
    leaveTypeId: number,
    allocatedDays: number,
    year = new Date().getFullYear()
  ) {
    const [balance] = await LeaveBalance.findOrCreate({
      where: { employee_id: employeeId, leave_type_id: leaveTypeId, year },
      defaults: {
        employee_id: employeeId,
        leave_type_id: leaveTypeId,
        year,
        allocated_days: allocatedDays,
        used_days: 0,
        pending_days: 0,
        remaining_days: allocatedDays,
      },
    });
    const used = Number(balance.used_days || 0);
    balance.allocated_days = allocatedDays;
    balance.remaining_days = Math.max(0, Number((allocatedDays - used).toFixed(1)));
    await balance.save();
    return balance;
  }

  public async applyLeave(
    employeeId: number,
    userId: number,
    dto: {
      leave_type_id: number;
      start_date: string;
      end_date: string;
      reason: string;
      attachment_url?: string | null;
    }
  ) {
    if (!dto.leave_type_id || !dto.start_date || !dto.end_date || !dto.reason?.trim()) {
      throw new AppError('Leave type, start date, end date, and reason are required.', 400);
    }

    const leaveType = await LeaveType.findByPk(dto.leave_type_id);
    if (!leaveType || !leaveType.is_active) {
      throw new AppError('Selected leave type is invalid or inactive.', 400);
    }

    if (leaveType.requires_attachment && !dto.attachment_url) {
      throw new AppError(`${leaveType.name} requires a supporting attachment.`, 400);
    }

    // 1. Calculate valid working days (excluding weekends & company holidays)
    const calc = await this.calculateLeaveDays(dto.start_date, dto.end_date);
    if (calc.totalDays <= 0) {
      throw new AppError(
        'The selected date range falls entirely on weekends or company holidays. No leave days required.',
        400
      );
    }

    // 2. Prevent overlapping or duplicate leave submissions
    const overlapping = await LeaveRequest.findOne({
      where: {
        employee_id: employeeId,
        status: { [Op.in]: ['Pending', 'Approved'] },
        start_date: { [Op.lte]: dto.end_date },
        end_date: { [Op.gte]: dto.start_date },
      },
    });
    if (overlapping) {
      throw new AppError(
        `You already have a ${overlapping.status.toLowerCase()} leave request overlapping ${overlapping.start_date} to ${overlapping.end_date}.`,
        409
      );
    }

    // 3. Validate monthly leave limit policy (CL: 1/month, SL: 2/month, EL: Unlimited)
    const policy = getMonthlyLeavePolicy(leaveType);
    const year = parseInt(dto.start_date.slice(0, 4), 10) || new Date().getFullYear();
    const startMonth = parseInt(dto.start_date.slice(5, 7), 10) || new Date().getMonth() + 1;

    if (!policy.isUnlimited && policy.monthlyLimit !== null) {
      const daysByMonth = new Map<string, number>();
      for (const wd of calc.workingDates) {
        const ym = wd.slice(0, 7);
        daysByMonth.set(ym, (daysByMonth.get(ym) || 0) + 1);
      }

      for (const [ym, requestedDays] of daysByMonth.entries()) {
        const [yStr, mStr] = ym.split('-');
        const usageMap = await this.getMonthlyUsageByType(
          employeeId,
          Number(yStr),
          Number(mStr),
          dto.leave_type_id
        );
        const curUsage = usageMap.get(dto.leave_type_id) || { approved: 0, pending: 0 };
        if (curUsage.approved + curUsage.pending + requestedDays > policy.monthlyLimit) {
          throw new AppError(getMonthlyLimitErrorMessage(leaveType), 400);
        }
      }
    }

    await this.getEmployeeBalances(employeeId, year, startMonth);
    const balance = await LeaveBalance.findOne({
      where: { employee_id: employeeId, leave_type_id: dto.leave_type_id, year },
    });
    if (!balance) {
      throw new AppError('Leave balance record could not be initialized.', 500);
    }

    // 4. Evaluate Team Leave Rules
    const teamCheck = await this.evaluateTeamLeaveRules(employeeId, calc.workingDates);
    if (teamCheck.hasConflict) {
      // Check if any violated rule forbids admin override
      const ruleIds = [...new Set(teamCheck.conflicts.map((c) => c.ruleId))];
      const blockingRule = await TeamLeaveRule.findOne({
        where: { id: { [Op.in]: ruleIds }, allow_admin_override: false },
      });
      if (blockingRule) {
        throw new AppError(teamCheck.conflicts[0].reason, 409);
      }
    }

    // 5. Create Pending Leave Request & reserve pending_days (deduct used/remaining ONLY on approval!)
    const leaveRequest = await sequelize.transaction(async (t) => {
      const created = await LeaveRequest.create(
        {
          employee_id: employeeId,
          leave_type_id: dto.leave_type_id,
          start_date: dto.start_date,
          end_date: dto.end_date,
          total_days: calc.totalDays,
          reason: dto.reason.trim(),
          attachment_url: dto.attachment_url || null,
          status: 'Pending',
          has_team_conflict: teamCheck.hasConflict,
          conflict_summary: teamCheck.hasConflict ? teamCheck.conflicts.map((c) => c.reason).join(' | ') : null,
        },
        { transaction: t }
      );

      balance.pending_days = Number((Number(balance.pending_days) + calc.totalDays).toFixed(1));
      await balance.save({ transaction: t });

      if (teamCheck.hasConflict) {
        for (const c of teamCheck.conflicts) {
          await LeaveConflict.create(
            {
              team_id: c.teamId,
              rule_id: c.ruleId,
              leave_request_id: created.id,
              conflicting_employee_id: c.conflictingEmployeeId,
              existing_leave_request_id: c.existingLeaveRequestId,
              conflict_date: c.date,
              reason: c.reason,
              status: 'Detected',
            },
            { transaction: t }
          );
        }
      }

      return created;
    });

    const emp = await Employee.findByPk(employeeId);
    await notificationService.notifyAdmins(
      'Leave',
      'New Leave Application',
      `${emp?.full_name || 'An employee'} applied for ${calc.totalDays} day(s) of ${leaveType.name} (${dto.start_date} to ${dto.end_date}).`,
      '/admin/leaves',
      emp?.branch_id ?? null
    );

    await auditLogService.log({
      userId,
      action: 'APPLY_LEAVE',
      entityType: 'LeaveRequest',
      entityId: leaveRequest.id,
      module: 'Leave Management',
      affectedRecord: `${emp?.full_name || 'Employee'} (${leaveType.name})`,
      branchId: emp?.branch_id ?? null,
      newValues: { leaveType: leaveType.name, startDate: dto.start_date, endDate: dto.end_date, totalDays: calc.totalDays },
    });

    emitHrmsSync('leave', 'APPLIED', {
      employeeId,
      branchId: emp?.branch_id ?? null,
      leaveRequestId: leaveRequest.id,
    });
    return LeaveRequest.findByPk(leaveRequest.id, {
      include: [{ model: LeaveType, as: 'leaveType' }],
    });
  }

  public async getMyLeaveRequests(employeeId: number, status?: string) {
    const where: Record<string, unknown> = { employee_id: employeeId };
    if (status && status !== 'All') where.status = status;

    return LeaveRequest.findAll({
      where,
      include: [{ model: LeaveType, as: 'leaveType' }],
      order: [['createdAt', 'DESC']],
    });
  }

  public async cancelMyLeaveRequest(leaveRequestId: number, employeeId: number, userId: number) {
    const request = await LeaveRequest.findOne({
      where: { id: leaveRequestId, employee_id: employeeId },
    });
    if (!request) throw new AppError('Leave request not found.', 404);
    if (request.status !== 'Pending') {
      throw new AppError('Only pending leave requests can be cancelled.', 400);
    }

    const year = parseInt(request.start_date.slice(0, 4), 10) || new Date().getFullYear();
    const month = parseInt(request.start_date.slice(5, 7), 10) || new Date().getMonth() + 1;
    await sequelize.transaction(async (t) => {
      request.status = 'Cancelled';
      await request.save({ transaction: t });

      const balance = await LeaveBalance.findOne({
        where: { employee_id: employeeId, leave_type_id: request.leave_type_id, year },
        transaction: t,
      });
      if (balance) {
        balance.pending_days = Math.max(0, Number((Number(balance.pending_days) - Number(request.total_days)).toFixed(1)));
        await balance.save({ transaction: t });
      }
    });

    await this.getEmployeeBalances(employeeId, year, month);

    await auditLogService.log({
      userId,
      action: 'CANCEL_LEAVE',
      entityType: 'LeaveRequest',
      entityId: request.id,
    });

    emitHrmsSync('leave', 'CANCELLED', {
      employeeId: request.employee_id,
      leaveRequestId: request.id,
      status: 'Cancelled',
    });
    return request;
  }

  public async adminListLeaveRequests(filters: {
    status?: string;
    departmentId?: number;
    employeeId?: number;
    branchId?: number | null;
  }) {
    const where: Record<string, unknown> = {};
    if (filters.status && filters.status !== 'All') where.status = filters.status;
    if (filters.employeeId) where.employee_id = filters.employeeId;

    const empWhere: Record<string, unknown> = { is_deleted: false };
    if (filters.departmentId) empWhere.department_id = filters.departmentId;
    if (filters.branchId) empWhere.branch_id = filters.branchId;

    const requests = await LeaveRequest.findAll({
      where,
      include: [
        { model: LeaveType, as: 'leaveType' },
        {
          model: Employee,
          as: 'employee',
          where: empWhere,
          attributes: ['id', 'user_id', 'employee_code', 'full_name', 'company_email', 'phone', 'department_id', 'designation_id', 'branch_id', 'office_location', 'profile_picture'],
          include: [
            { model: Branch, as: 'branch', attributes: ['id', 'name', 'branch_code'] },
            { model: Department, as: 'department', attributes: ['id', 'name'] },
            { model: Designation, as: 'designation', attributes: ['id', 'title'] },
          ],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    const now = new Date();
    const fallbackYear = now.getFullYear();
    const fallbackMonth = now.getMonth() + 1;
    const balanceKeys = new Map<string, { empId: number; year: number; month: number }>();
    for (const r of requests) {
      const reqYear = r.start_date ? parseInt(r.start_date.slice(0, 4), 10) || fallbackYear : fallbackYear;
      const reqMonth = r.start_date ? parseInt(r.start_date.slice(5, 7), 10) || fallbackMonth : fallbackMonth;
      const key = `${r.employee_id}:${reqYear}-${reqMonth}`;
      if (!balanceKeys.has(key)) {
        balanceKeys.set(key, { empId: r.employee_id, year: reqYear, month: reqMonth });
      }
    }
    const balanceCache = new Map<string, any[]>();
    await Promise.all(
      Array.from(balanceKeys.entries()).map(async ([key, { empId, year, month }]) => {
        const bals = await this.getEmployeeBalances(empId, year, month);
        balanceCache.set(key, bals);
      })
    );

    return requests.map((r) => {
      const plain = r.toJSON() as unknown as Record<string, unknown>;
      const reqYear = r.start_date ? parseInt(r.start_date.slice(0, 4), 10) || fallbackYear : fallbackYear;
      const reqMonth = r.start_date ? parseInt(r.start_date.slice(5, 7), 10) || fallbackMonth : fallbackMonth;
      const empBals = balanceCache.get(`${r.employee_id}:${reqYear}-${reqMonth}`) || [];
      const matchingBal = empBals.find((b: any) => Number(b.leave_type_id) === Number(r.leave_type_id));
      const casualBal = empBals.find((b: any) => b.leaveType?.code === 'CL');
      const sickBal = empBals.find((b: any) => b.leaveType?.code === 'SL');
      const emergencyBal = empBals.find((b: any) => b.leaveType?.code === 'EL');

      return {
        ...plain,
        monthlySummary: {
          usedCount: Number(matchingBal?.used_days ?? 0),
          monthlyLimit: matchingBal?.is_unlimited ? null : Number(matchingBal?.monthly_limit ?? matchingBal?.allocated_days ?? 0),
          remainingBalance: matchingBal?.is_unlimited ? null : Number(matchingBal?.remaining_days ?? 0),
          isUnlimited: Boolean(matchingBal?.is_unlimited),
          casualUsed: Number(casualBal?.used_days ?? 0),
          casualLimit: 1,
          casualRemaining: Number(casualBal?.remaining_days ?? 1),
          sickUsed: Number(sickBal?.used_days ?? 0),
          sickLimit: 2,
          sickRemaining: Number(sickBal?.remaining_days ?? 2),
          emergencyUsed: Number(emergencyBal?.used_days ?? 0),
          totalLeaveBalance: Number(casualBal?.total_leave_balance ?? sickBal?.total_leave_balance ?? 3),
        },
      };
    });
  }

  /**
   * Builds the employee-wise CL/LOP allocation from approved leave requests.
   * The existing leave policy is monthly (one CL per calendar month), so the
   * entitlement is applied independently for each employee and month. Pending,
   * rejected and cancelled requests never enter this calculation.
   */
  public async getApprovedLeaveAllocations(employeeIds?: number[]) {
    const requests = await LeaveRequest.findAll({
      where: {
        status: 'Approved',
        ...(employeeIds?.length ? { employee_id: { [Op.in]: employeeIds } } : {}),
      },
      include: [{ model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] }],
      order: [['start_date', 'ASC'], ['id', 'ASC']],
    });

    const cycleUsage = new Map<string, number>();
    const allocations = [] as Array<{
      requestId: number;
      employeeId: number;
      startDate: string;
      endDate: string;
      totalDays: number;
      clDays: number;
      lopDays: number;
      classification: 'CL' | 'LOP' | 'CL/LOP';
      leaveType: { id: number; name: string; code: string } | null;
    }>;

    for (const request of requests) {
      const totalDays = Number(request.total_days || 0);
      let remaining = totalDays;
      let clDays = 0;
      let lopDays = 0;
      const workingDates = (await this.calculateLeaveDays(request.start_date, request.end_date)).workingDates;
      const months = Array.from(new Set(workingDates.map((date) => date.slice(0, 7))));

      // Preserve half-day support by allocating the request's decimal value
      // across the working months in chronological order.
      for (const month of months) {
        const monthUnits = Math.min(remaining, workingDates.filter((date) => date.startsWith(month)).length);
        if (monthUnits <= 0) continue;
        const key = `${request.employee_id}:${month}`;
        const consumed = cycleUsage.get(key) || 0;
        const eligible = Math.max(0, Math.min(monthUnits, 1 - consumed));
        clDays += eligible;
        lopDays += monthUnits - eligible;
        cycleUsage.set(key, consumed + monthUnits);
        remaining -= monthUnits;
      }

      // Fall back to the stored total for records created by older versions
      // that did not persist working-day details.
      if (remaining > 0) {
        const month = request.start_date.slice(0, 7);
        const key = `${request.employee_id}:${month}`;
        const consumed = cycleUsage.get(key) || 0;
        const eligible = Math.min(remaining, Math.max(0, 1 - consumed));
        clDays += eligible;
        lopDays += remaining - eligible;
        cycleUsage.set(key, consumed + remaining);
      }

      allocations.push({
        requestId: request.id,
        employeeId: request.employee_id,
        startDate: request.start_date,
        endDate: request.end_date,
        totalDays,
        clDays: Number(clDays.toFixed(1)),
        lopDays: Number(lopDays.toFixed(1)),
        classification: clDays > 0 && lopDays > 0 ? 'CL/LOP' : clDays > 0 ? 'CL' : 'LOP',
        leaveType: (request.get('leaveType') as any) || null,
      });
    }
    return allocations;
  }

  public async getSuperAdminLeaveManagement(filters: {
    branchId?: number;
    departmentId?: number;
    search?: string;
    startDate?: string;
    endDate?: string;
    status?: string;
  }) {
    const employeeWhere: any = { is_deleted: false };
    if (filters.branchId) employeeWhere.branch_id = filters.branchId;
    if (filters.departmentId) employeeWhere.department_id = filters.departmentId;
    const search = filters.search?.trim();
    if (search) employeeWhere[Op.or] = [
      { full_name: { [Op.like]: `%${search}%` } },
      { employee_code: { [Op.like]: `%${search}%` } },
    ];

    const employees = await Employee.findAll({
      where: employeeWhere,
      attributes: ['id', 'employee_code', 'full_name', 'branch_id', 'department_id', 'company_email'],
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
        { model: Department, as: 'department', attributes: ['id', 'name'] },
      ],
      order: [['full_name', 'ASC']],
    });
    const employeeIds = employees.map((employee) => Number(employee.id));
    const requests = await LeaveRequest.findAll({
      where: {
        ...(filters.status && filters.status !== 'All' ? { status: filters.status } : {}),
        ...(filters.startDate ? { end_date: { [Op.gte]: filters.startDate } } : {}),
        ...(filters.endDate ? { start_date: { [Op.lte]: filters.endDate } } : {}),
        ...(employeeIds.length ? { employee_id: { [Op.in]: employeeIds } } : { employee_id: -1 }),
      },
      include: [{ model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] }],
      order: [['start_date', 'DESC'], ['id', 'DESC']],
    });
    const allocations = employeeIds.length ? await this.getApprovedLeaveAllocations(employeeIds) : [];
    const allocationByRequest = new Map(allocations.map((allocation) => [allocation.requestId, allocation]));
    const employeeById = new Map(employees.map((employee) => [Number(employee.id), employee]));
    const rows = requests.map((request) => {
      const employee = employeeById.get(Number(request.employee_id));
      const allocation = allocationByRequest.get(Number(request.id));
      const totalDays = Number(request.total_days || 0);
      return {
        id: request.id,
        employeeInternalId: employee?.id,
        employeeId: employee?.employee_code || String(request.employee_id),
        employeeName: employee?.full_name || 'Unknown employee',
        branch: (employee?.get('branch') as any)?.name || 'Head Office',
        department: (employee?.get('department') as any)?.name || 'General',
        leaveType: ((request.get('leaveType') as any)?.code || (request.get('leaveType') as any)?.name || 'Leave'),
        fromDate: request.start_date,
        toDate: request.end_date,
        totalDays,
        status: request.status,
        classification: allocation?.classification || null,
        clDays: allocation?.clDays || 0,
        lopDays: allocation?.lopDays || 0,
        reason: request.reason,
      };
    });
    const approved = rows.filter((row) => row.status === 'Approved');
    const summary = {
      totalEmployeesOnLeave: new Set(approved.filter((row) => row.fromDate <= (filters.endDate || '9999-12-31') && row.toDate >= (filters.startDate || '0000-01-01')).map((row) => row.employeeId)).size,
      pendingRequests: rows.filter((row) => row.status === 'Pending').length,
      totalCLDays: Number(approved.reduce((sum, row) => sum + row.clDays, 0).toFixed(1)),
      totalLOPDays: Number(approved.reduce((sum, row) => sum + row.lopDays, 0).toFixed(1)),
    };
    const departments = Array.from(new Map(
      employees
        .map((employee) => employee.get('department') as any)
        .filter(Boolean)
        .map((department) => [Number(department.id), { id: Number(department.id), name: department.name }])
    ).values()).sort((a, b) => a.name.localeCompare(b.name));
    return { rows, summary, departments, policy: { cycle: 'monthly', clEntitlement: 1 } };
  }

  public async getEmployeeLeaveSummary(employeeId: number) {
    const employee = await Employee.findByPk(employeeId, {
      include: [
        { model: Branch, as: 'branch', attributes: ['id', 'name'] },
        { model: Department, as: 'department', attributes: ['id', 'name'] },
      ],
    });
    if (!employee) throw new AppError('Employee not found.', 404);
    const requests = await LeaveRequest.findAll({
      where: { employee_id: employeeId },
      include: [{ model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] }],
      order: [['start_date', 'DESC'], ['id', 'DESC']],
    });
    const allocations = await this.getApprovedLeaveAllocations([employeeId]);
    const allocationMap = new Map(allocations.map((allocation) => [allocation.requestId, allocation]));
    const history = requests.map((request) => {
      const allocation = allocationMap.get(Number(request.id));
      return {
        id: request.id,
        fromDate: request.start_date,
        toDate: request.end_date,
        totalDays: Number(request.total_days || 0),
        status: request.status,
        leaveType: (request.get('leaveType') as any)?.code || (request.get('leaveType') as any)?.name || 'Leave',
        classification: allocation?.classification || null,
        clDays: allocation?.clDays || 0,
        lopDays: allocation?.lopDays || 0,
      };
    });
    const approved = history.filter((item) => item.status === 'Approved');
    return {
      employee: {
        id: employee.id,
        employeeId: employee.employee_code,
        name: employee.full_name,
        branch: (employee.get('branch') as any)?.name || 'Head Office',
        department: (employee.get('department') as any)?.name || 'General',
      },
      summary: {
        totalRequests: history.length,
        approvedDays: Number(approved.reduce((sum, item) => sum + item.totalDays, 0).toFixed(1)),
        pendingDays: Number(history.filter((item) => item.status === 'Pending').reduce((sum, item) => sum + item.totalDays, 0).toFixed(1)),
        rejectedDays: Number(history.filter((item) => item.status === 'Rejected').reduce((sum, item) => sum + item.totalDays, 0).toFixed(1)),
        totalCLEntitlement: 1,
        clConsumed: Number(approved.reduce((sum, item) => sum + item.clDays, 0).toFixed(1)),
        remainingCL: Number(Math.max(0, 1 - approved.reduce((sum, item) => sum + item.clDays, 0)).toFixed(1)),
        totalLOPDays: Number(approved.reduce((sum, item) => sum + item.lopDays, 0).toFixed(1)),
      },
      history,
    };
  }

  public async getCurrentlyOnLeave(filters: { branchId?: number; search?: string }) {
    const today = getTodayDateString();
    const employeeWhere: Record<string, unknown> = { is_deleted: false };
    if (filters.branchId) employeeWhere.branch_id = filters.branchId;
    if (filters.search?.trim()) {
      employeeWhere[Op.or as any] = [
        { full_name: { [Op.like]: `%${filters.search.trim()}%` } },
        { employee_code: { [Op.like]: `%${filters.search.trim()}%` } },
      ];
    }

    const requests = await LeaveRequest.findAll({
      where: {
        status: 'Approved',
        start_date: { [Op.lte]: today },
        end_date: { [Op.gte]: today },
      },
      include: [{
        model: Employee,
        as: 'employee',
        where: employeeWhere,
        attributes: ['id', 'employee_code', 'full_name', 'branch_id', 'department_id', 'user_id'],
        include: [
          { model: Branch, as: 'branch', attributes: ['id', 'name'] },
          { model: Department, as: 'department', attributes: ['id', 'name'] },
          { model: User, as: 'user', attributes: ['id'], include: [{ model: Role, as: 'role', attributes: ['id', 'name'] }] },
        ],
      }, { model: LeaveType, as: 'leaveType', attributes: ['id', 'name', 'code'] }],
      order: [['start_date', 'ASC'], ['id', 'ASC']],
    });

    const rows = await Promise.all(requests.map(async (request) => {
      const employee = request.get('employee') as any;
      const leaveType = request.get('leaveType') as any;
      const roleName = String(employee?.user?.role?.name || 'Employee');
      const role = ['Admin', 'HR', 'Super Admin'].includes(roleName) ? 'Admin' : 'Employee';
      const completedCalc = await this.calculateLeaveDays(request.start_date, today, Number(employee?.branch_id) || undefined);
      const totalDays = Number(request.total_days || 0);
      const daysCompleted = Number(Math.min(totalDays, completedCalc.totalDays).toFixed(1));
      return {
        id: request.id,
        name: employee?.full_name || 'Unknown',
        employeeId: employee?.employee_code || String(employee?.user_id || request.employee_id),
        role,
        branch: employee?.branch?.name || 'Head Office',
        department: employee?.department?.name || 'General',
        leaveType: leaveType?.code || leaveType?.name || 'Leave',
        fromDate: request.start_date,
        toDate: request.end_date,
        totalDays,
        daysCompleted,
        remainingDays: Number(Math.max(0, totalDays - daysCompleted).toFixed(1)),
        status: 'Currently On Leave',
      };
    }));

    return {
      rows: rows.filter((row) => !filters.search || `${row.name} ${row.employeeId}`.toLowerCase().includes(filters.search.trim().toLowerCase())),
      summary: {
        employeesCurrentlyOnLeave: rows.filter((row) => row.role === 'Employee').length,
        adminsCurrentlyOnLeave: rows.filter((row) => row.role === 'Admin').length,
        totalPeopleCurrentlyOnLeave: rows.length,
      },
      date: today,
    };
  }

  public async reviewLeaveRequest(
    leaveRequestId: number,
    adminUserId: number,
    action: 'Approved' | 'Rejected',
    rejectionReason?: string,
    branchIdScope?: number | null
  ) {
    const request = await LeaveRequest.findByPk(leaveRequestId, {
      include: [{ model: LeaveType, as: 'leaveType' }],
    });
    if (!request) throw new AppError('Leave request not found.', 404);
    const targetEmpCheck = await Employee.findByPk(request.employee_id, { attributes: ['id', 'full_name', 'branch_id'] });
    if (branchIdScope && targetEmpCheck && Number(targetEmpCheck.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot review leave requests from another branch.', 403);
    }
    if (request.status !== 'Pending') {
      throw new AppError(`This leave request is already ${request.status.toLowerCase()}.`, 400);
    }

    // Prevent self-approval: an employee cannot approve or reject their own leave request
    const reviewerEmp = await Employee.findOne({ where: { user_id: adminUserId } });
    if (reviewerEmp && Number(reviewerEmp.id) === Number(request.employee_id)) {
      throw new AppError('Forbidden: you cannot approve or reject your own leave request.', 403);
    }
    if (action === 'Rejected' && !rejectionReason?.trim()) {
      throw new AppError('Please provide a rejection reason.', 400);
    }

    const year = parseInt(request.start_date.slice(0, 4), 10) || new Date().getFullYear();
    const month = parseInt(request.start_date.slice(5, 7), 10) || new Date().getMonth() + 1;
    const leaveTypeObj = request.get('leaveType') as LeaveType | undefined;

    await sequelize.transaction(async (t) => {
      const balance = await LeaveBalance.findOne({
        where: { employee_id: request.employee_id, leave_type_id: request.leave_type_id, year },
        transaction: t,
        lock: t.LOCK.UPDATE,
      });

      const days = Number(request.total_days);
      const policy = leaveTypeObj
        ? getMonthlyLeavePolicy(leaveTypeObj)
        : { monthlyLimit: null, isUnlimited: true, requiresAdminApproval: true };

      if (action === 'Approved') {
        // CL requests are intentionally allowed beyond the one-day monthly
        // entitlement; the excess is classified as LOP by the reporting
        // allocation. Other configured monthly leave limits remain enforced.
        const isCasualLeave = (leaveTypeObj?.code || '').toUpperCase() === 'CL' || leaveTypeObj?.name?.toLowerCase().includes('casual');
        if (!isCasualLeave && !policy.isUnlimited && policy.monthlyLimit !== null) {
          const calcCheck = await this.calculateLeaveDays(request.start_date, request.end_date);
          const daysByMonth = new Map<string, number>();
          for (const wd of calcCheck.workingDates) {
            const ym = wd.slice(0, 7);
            daysByMonth.set(ym, (daysByMonth.get(ym) || 0) + 1);
          }
          for (const [ym, reqDays] of daysByMonth.entries()) {
            const [yStr, mStr] = ym.split('-');
            const usageMap = await this.getMonthlyUsageByType(
              request.employee_id,
              Number(yStr),
              Number(mStr),
              request.leave_type_id
            );
            const cur = usageMap.get(request.leave_type_id) || { approved: 0, pending: 0 };
            if (cur.approved + reqDays > policy.monthlyLimit) {
              throw new AppError(getMonthlyLimitErrorMessage(leaveTypeObj), 400);
            }
          }
        }
        if (balance) {
          balance.used_days = Number((Number(balance.used_days) + days).toFixed(1));
          balance.pending_days = Math.max(0, Number((Number(balance.pending_days) - days).toFixed(1)));
          if (!policy.isUnlimited && policy.monthlyLimit !== null) {
            balance.remaining_days = Math.max(0, Number((policy.monthlyLimit - Number(balance.used_days)).toFixed(1)));
          }
          await balance.save({ transaction: t });
        }

        // Mark approved leave dates in Attendance
        const calc = await this.calculateLeaveDays(request.start_date, request.end_date);
        for (const d of calc.workingDates) {
          const [att] = await Attendance.findOrCreate({
            where: { employee_id: request.employee_id, date: d },
            defaults: {
              employee_id: request.employee_id,
              date: d,
              status: 'On Leave',
              working_hours: 0,
              working_minutes: 0,
              late_minutes: 0,
              notes: `Approved ${leaveTypeObj?.name || 'Leave'}`,
              is_approved: true,
            },
            transaction: t,
          });
          if (!att.clock_in) {
            att.status = 'On Leave';
            att.is_approved = true;
            await att.save({ transaction: t });
          }
        }

        if (request.has_team_conflict) {
          await LeaveConflict.update(
            { status: 'Overridden', resolved_by: adminUserId, resolution_notes: 'Approved by Admin override' },
            { where: { leave_request_id: request.id }, transaction: t }
          );
        }

        await EmployeeHistory.create(
          {
            employee_id: request.employee_id,
            event_type: 'LeaveApproved',
            title: `${leaveTypeObj?.name || 'Leave'} Approved`,
            description: `${days} day(s) from ${request.start_date} to ${request.end_date}`,
            performed_by: adminUserId,
          },
          { transaction: t }
        );
      } else {
        if (balance) {
          balance.pending_days = Math.max(0, Number((Number(balance.pending_days) - days).toFixed(1)));
          await balance.save({ transaction: t });
        }
        if (request.has_team_conflict) {
          await LeaveConflict.update(
            { status: 'Rejected', resolved_by: adminUserId, resolution_notes: rejectionReason || 'Rejected' },
            { where: { leave_request_id: request.id }, transaction: t }
          );
        }
        await EmployeeHistory.create(
          {
            employee_id: request.employee_id,
            event_type: 'LeaveRejected',
            title: `${leaveTypeObj?.name || 'Leave'} Rejected`,
            description: `${days} day(s) from ${request.start_date} to ${request.end_date}. Reason: ${rejectionReason}`,
            performed_by: adminUserId,
          },
          { transaction: t }
        );
      }

      request.status = action;
      request.reviewed_by = adminUserId;
      request.reviewed_at = new Date();
      request.rejection_reason = action === 'Rejected' ? rejectionReason!.trim() : null;
      await request.save({ transaction: t });
    });

    await this.getEmployeeBalances(request.employee_id, year, month);

    await notificationService.notifyEmployee(
      request.employee_id,
      'Leave',
      `Leave Request ${action}`,
      action === 'Approved'
        ? `Your ${leaveTypeObj?.name || 'leave'} request (${request.start_date} to ${request.end_date}) has been approved.`
        : `Your ${leaveTypeObj?.name || 'leave'} request (${request.start_date} to ${request.end_date}) was rejected. Reason: ${rejectionReason}`,
      '/employee/leaves'
    );

    const targetEmp = await Employee.findByPk(request.employee_id, { attributes: ['full_name', 'branch_id'] });
    await notificationService.notifyAdmins(
      'Leave',
      `Leave ${action}`,
      `${targetEmp?.full_name || 'Employee'}'s ${leaveTypeObj?.name || 'leave'} (${request.start_date} to ${request.end_date}) was ${action.toLowerCase()}.`,
      '/leaves',
      targetEmp?.branch_id ?? null
    );

    await auditLogService.log({
      userId: adminUserId,
      action: `LEAVE_${action.toUpperCase()}`,
      entityType: 'LeaveRequest',
      entityId: request.id,
      module: 'Leave Management',
      affectedRecord: `${targetEmp?.full_name || 'Employee'} (${request.start_date} - ${request.end_date})`,
      branchId: targetEmp?.branch_id ?? null,
      newValues: { status: action, rejectionReason },
    });

    emitHrmsSync('leave', `REVIEWED_${action.toUpperCase()}`, {
      employeeId: request.employee_id,
      branchId: targetEmp?.branch_id ?? null,
      leaveRequestId: request.id,
      status: action,
    });
    return request;
  }

  public async adminRevokeLeave(
    leaveRequestId: number,
    adminUserId: number,
    reason?: string,
    branchIdScope?: number | null
  ) {
    const request = await LeaveRequest.findByPk(leaveRequestId, {
      include: [{ model: LeaveType, as: 'leaveType' }],
    });
    if (!request) throw new AppError('Leave request not found.', 404);
    const revokeTargetEmp = await Employee.findByPk(request.employee_id, { attributes: ['id', 'full_name', 'branch_id'] });
    if (branchIdScope && revokeTargetEmp && Number(revokeTargetEmp.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot revoke leave requests from another branch.', 403);
    }
    if (request.status !== 'Approved') {
      throw new AppError('Only approved leave requests can be cancelled or revoked.', 400);
    }

    const year = parseInt(request.start_date.slice(0, 4), 10) || new Date().getFullYear();
    const month = parseInt(request.start_date.slice(5, 7), 10) || new Date().getMonth() + 1;
    const leaveTypeObj = request.get('leaveType') as LeaveType | undefined;
    const revokeReason = reason?.trim() || 'Cancelled/Revoked by Admin';
    const days = Number(request.total_days);

    await sequelize.transaction(async (t) => {
      request.status = 'Cancelled';
      request.reviewed_by = adminUserId;
      request.reviewed_at = new Date();
      request.rejection_reason = revokeReason;
      await request.save({ transaction: t });

      const calc = await this.calculateLeaveDays(request.start_date, request.end_date);
      if (calc.workingDates.length > 0) {
        await Attendance.destroy({
          where: {
            employee_id: request.employee_id,
            date: { [Op.in]: calc.workingDates },
            status: 'On Leave',
            clock_in: null,
          },
          transaction: t,
        });
      }

      await EmployeeHistory.create(
        {
          employee_id: request.employee_id,
          event_type: 'LeaveCancelled',
          title: `${leaveTypeObj?.name || 'Leave'} Cancelled/Revoked`,
          description: `${days} day(s) from ${request.start_date} to ${request.end_date}. Reason: ${revokeReason}`,
          performed_by: adminUserId,
        },
        { transaction: t }
      );
    });

    await this.getEmployeeBalances(request.employee_id, year, month);

    await notificationService.notifyEmployee(
      request.employee_id,
      'Leave',
      'Approved Leave Cancelled',
      `Your approved ${leaveTypeObj?.name || 'leave'} (${request.start_date} to ${request.end_date}) has been cancelled. Reason: ${revokeReason}`,
      '/employee/leaves'
    );

    const targetEmpRevoke = await Employee.findByPk(request.employee_id, { attributes: ['full_name', 'branch_id'] });
    await notificationService.notifyAdmins(
      'Leave',
      'Leave Cancelled',
      `${targetEmpRevoke?.full_name || 'Employee'}'s approved ${leaveTypeObj?.name || 'leave'} (${request.start_date} to ${request.end_date}) was cancelled.`,
      '/leaves',
      targetEmpRevoke?.branch_id ?? null
    );

    await auditLogService.log({
      userId: adminUserId,
      action: 'LEAVE_REVOKED',
      entityType: 'LeaveRequest',
      entityId: request.id,
      module: 'Leave Management',
      affectedRecord: `${targetEmpRevoke?.full_name || 'Employee'} (${request.start_date} - ${request.end_date})`,
      branchId: targetEmpRevoke?.branch_id ?? null,
      newValues: { status: 'Cancelled', reason: revokeReason },
    });

    emitHrmsSync('leave', 'REVOKED', {
      employeeId: request.employee_id,
      branchId: targetEmpRevoke?.branch_id ?? null,
      leaveRequestId: request.id,
      status: 'Cancelled',
    });
    return request;
  }
}

export default new LeaveService();
