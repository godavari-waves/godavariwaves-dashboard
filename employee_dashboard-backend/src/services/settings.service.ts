import { Setting, PerformanceReview, Employee, Department, Attendance, LeaveRequest, Task } from '../models';
import { AppError } from '../utils/appError.util';
import { getTodayDateString } from '../utils/dateUtils.util';
import emitHrmsSync from '../utils/syncEmitter.util';
import auditLogService from './auditLog.service';

const SUPER_ADMIN_ONLY_SETTING_KEYS = new Set([
  'office_start_time',
  'office_end_time',
  'grace_period_minutes',
  'late_threshold_time',
  'half_day_hours',
  'full_day_hours',
  'auto_absent_time',
  'weekend_days',
  'morning_clock_in_start',
  'morning_clock_in_end',
  'morning_clock_out_start',
  'morning_clock_out_end',
  'afternoon_clock_in_start',
  'afternoon_clock_in_end',
  'afternoon_clock_out_start',
  'afternoon_clock_out_end',
]);

export class SettingsService {
  public async getAllSettings() {
    const rows = await Setting.findAll({ order: [['group', 'ASC'], ['key', 'ASC']] });
    return rows;
  }

  public async updateSettings(
    items: Array<{ key: string; value: string; group?: string; description?: string }>,
    actorUserId?: number,
    isSuperAdmin = false
  ) {
    if (!isSuperAdmin) {
      const restricted = items.find(
        (i) =>
          SUPER_ADMIN_ONLY_SETTING_KEYS.has(i.key) ||
          i.group === 'office_policy'
      );
      if (restricted) {
        throw new AppError(
          'Forbidden: Only Super Admin can modify office timings and attendance rules.',
          403
        );
      }
    }

    const oldMap = new Map<string, string>();
    for (const item of items) {
      const [setting, created] = await Setting.findOrCreate({
        where: { key: item.key },
        defaults: {
          key: item.key,
          value: String(item.value),
          group: item.group || 'general',
          description: item.description || null,
        },
      });
      if (!created) oldMap.set(item.key, setting.value);
      setting.value = String(item.value);
      await setting.save();
    }

    await auditLogService.log({
      userId: actorUserId ?? null,
      action: 'UPDATE_SETTINGS',
      entityType: 'Setting',
      module: 'Settings',
      affectedRecord: `${items.length} setting(s)`,
      oldValues: Object.fromEntries(oldMap),
      newValues: Object.fromEntries(items.map((i) => [i.key, i.value])),
    });

    emitHrmsSync('settings', 'SETTINGS_UPDATED', { count: items.length });
    return this.getAllSettings();
  }

  public async createPerformanceReview(
    reviewerId: number,
    dto: {
      employee_id: number;
      review_period: string;
      rating: number;
      goals_achieved?: string;
      strengths?: string;
      areas_for_improvement?: string;
      comments?: string;
    }
  ) {
    if (!dto.employee_id || !dto.review_period || dto.rating === undefined) {
      throw new AppError('Employee, review period, and rating are required.', 400);
    }
    const created = await PerformanceReview.create({
      employee_id: dto.employee_id,
      reviewer_id: reviewerId,
      review_period: dto.review_period,
      rating: Number(dto.rating),
      goals_achieved: dto.goals_achieved || null,
      strengths: dto.strengths || null,
      areas_for_improvement: dto.areas_for_improvement || null,
      comments: dto.comments || null,
      status: 'Completed',
      review_date: getTodayDateString(),
    });
    emitHrmsSync('all', 'PERFORMANCE_CREATED', { reviewId: created.id, employeeId: dto.employee_id });
    return created;
  }

  public async deletePerformanceReview(id: number) {
    const deleted = await PerformanceReview.destroy({ where: { id } });
    if (!deleted) throw new AppError('Performance review not found.', 404);
    emitHrmsSync('all', 'PERFORMANCE_DELETED', { reviewId: id });
    return { deleted: true };
  }

  public async getMyPerformanceReviews(employeeId: number) {
    return PerformanceReview.findAll({
      where: { employee_id: employeeId },
      order: [['review_date', 'DESC']],
    });
  }

  public async getReportsSummary(branchId?: number | null) {
    const empWhere: Record<string, unknown> = { is_deleted: false };
    const deptWhere: Record<string, unknown> = {};
    if (branchId) {
      empWhere.branch_id = branchId;
      deptWhere.branch_id = branchId;
    }

    const branchEmployees = await Employee.findAll({
      where: empWhere,
      attributes: ['id'],
    });
    const branchEmpIds = branchEmployees.map((e) => e.id);
    const empFilter = branchId ? { employee_id: branchEmpIds } : undefined;

    const [attendance, leaves, tasks, departments] = await Promise.all([
      branchId && branchEmpIds.length === 0 ? Promise.resolve([]) : Attendance.findAll({ where: empFilter }),
      branchId && branchEmpIds.length === 0 ? Promise.resolve([]) : LeaveRequest.findAll({ where: empFilter }),
      branchId && branchEmpIds.length === 0 ? Promise.resolve([]) : Task.findAll({ where: branchId ? { assigned_to: branchEmpIds } : undefined }),
      Department.findAll({
        where: deptWhere,
        include: [{ model: Employee, as: 'employees', where: empWhere, required: false, attributes: ['id'] }],
      }),
    ]);

    return {
      totalEmployees: branchEmployees.length,
      attendanceStats: {
        totalRecords: attendance.length,
        present: attendance.filter((a) => a.status === 'Present').length,
        late: attendance.filter((a) => a.status === 'Late').length,
        halfDay: attendance.filter((a) => a.status === 'Half Day').length,
        absent: attendance.filter((a) => a.status === 'Absent').length,
        onLeave: attendance.filter((a) => a.status === 'On Leave').length,
      },
      leaveStats: {
        total: leaves.length,
        pending: leaves.filter((l) => l.status === 'Pending').length,
        approved: leaves.filter((l) => l.status === 'Approved').length,
        rejected: leaves.filter((l) => l.status === 'Rejected').length,
      },
      taskStats: {
        total: tasks.length,
        pending: tasks.filter((t) => t.status === 'Pending').length,
        inProgress: tasks.filter((t) => t.status === 'In Progress').length,
        completed: tasks.filter((t) => t.status === 'Completed').length,
      },
      departmentBreakdown: departments.map((d) => ({
        id: d.id,
        name: d.name,
        code: d.code,
        employeeCount: ((d.get('employees') as Employee[]) || []).length,
      })),
    };
  }
}

export default new SettingsService();
