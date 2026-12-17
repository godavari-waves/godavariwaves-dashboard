import crypto from 'crypto';
import { Op, type Transaction } from 'sequelize';
import { AuditLog, Branch, Employee, Role, User } from '../models';
import { logger } from '../utils/logger.util';
import { formatTime12Hour, getTodayDateString } from '../utils/dateUtils.util';
import { emitSuperAdminActivity } from '../utils/syncEmitter.util';

export interface AuditLogInput {
  userId?: number | null;
  action: string;
  entityType: string;
  entityId?: number | null;
  module?: string | null;
  affectedRecord?: string | null;
  branchId?: number | null;
  oldValues?: unknown;
  newValues?: unknown;
  status?: 'Success' | 'Failed';
  reason?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const parseUserAgent = (userAgent?: string | null) => {
  const ua = userAgent || '';
  const browser =
    /Edg(?:e|A|iOS)?\/([\d.]+)/.exec(ua)?.[0] ||
    /Chrome\/([\d.]+)/.exec(ua)?.[0] ||
    /Firefox\/([\d.]+)/.exec(ua)?.[0] ||
    /Version\/([\d.]+).*Safari/.exec(ua)?.[0] ||
    (/Safari/.test(ua) ? 'Safari' : 'Unknown');
  const operatingSystem =
    /Windows NT [\d.]+/.exec(ua)?.[0] ||
    /Android [\d.]+/.exec(ua)?.[0] ||
    /iPhone OS [\d_]+/.exec(ua)?.[0] ||
    /iPad; CPU OS [\d_]+/.exec(ua)?.[0] ||
    (/Mac OS X [\d_.]+/.exec(ua)?.[0]) ||
    (/Linux/.test(ua) ? 'Linux' : 'Unknown');
  return { browser, operatingSystem };
};

export class AuditLogService {
  private async resolveContext(input: AuditLogInput, transaction?: Transaction) {
    let adminName: string | null = null;
    let affectedEmployee: string | null = null;
    let branchId: number | null = input.branchId ?? null;
    let branchName: string | null = null;
    let officeLocation: string | null = null;

    if (input.userId) {
      const [actorEmp, actorUser] = await Promise.all([
        Employee.findOne({
          where: { user_id: input.userId },
          attributes: ['full_name', 'branch_id', 'office_location'],
          transaction,
        }),
        User.findByPk(input.userId, {
          attributes: ['email', 'branch_id'],
          include: [{ model: Role, as: 'role', attributes: ['name'] }],
          transaction,
        }),
      ]);
      const actorRole = actorUser?.get('role') as Role | undefined;
      adminName = actorEmp?.full_name || (actorRole?.name === 'Super Admin' ? 'Super Admin' : actorUser?.email) || 'Admin';
      if (!branchId) {
        branchId = actorEmp?.branch_id ?? actorUser?.branch_id ?? null;
      }
      if (actorEmp?.office_location) {
        officeLocation = actorEmp.office_location;
      }
    }

    if (input.entityType === 'Employee' && input.entityId) {
      const targetEmp = await Employee.findByPk(input.entityId, {
        attributes: ['full_name', 'employee_code', 'branch_id', 'office_location'],
        transaction,
      });
      if (targetEmp) {
        affectedEmployee = `${targetEmp.full_name} (${targetEmp.employee_code})`;
        if (!branchId && targetEmp.branch_id) branchId = targetEmp.branch_id;
        if (!officeLocation && targetEmp.office_location) officeLocation = targetEmp.office_location;
      }
    }

    if (branchId) {
      const branch = await Branch.findByPk(branchId, { attributes: ['name', 'office_location', 'branch_code'], transaction });
      if (branch) {
        branchName = branch.name;
        if (!officeLocation) officeLocation = branch.office_location;
      }
    }

    return { adminName, affectedEmployee, branchId, branchName, officeLocation };
  }

  public async log(input: AuditLogInput, transaction?: Transaction): Promise<void> {
    try {
      const now = new Date();
      const { adminName, affectedEmployee, branchId, branchName, officeLocation } =
        await this.resolveContext(input, transaction);

      const baseValues =
        input.newValues && typeof input.newValues === 'object' && !Array.isArray(input.newValues)
          ? (input.newValues as Record<string, unknown>)
          : input.newValues !== undefined
          ? { value: input.newValues }
          : {};

      const activityId = `ACT-${now.getTime().toString(36).toUpperCase()}-${crypto
        .randomBytes(2)
        .toString('hex')
        .toUpperCase()}`;

      const dateStr = String(baseValues.date || getTodayDateString(now));
      const timeStr = String(baseValues.time || formatTime12Hour(now));
      const resolvedAffectedRecord =
        input.affectedRecord ||
        affectedEmployee ||
        (input.entityId ? `${input.entityType} #${input.entityId}` : input.entityType);
      const resolvedModule = input.module || input.entityType;
      const resolvedStatus = input.status || (input.action.includes('FAILED') || input.action.includes('LOCKED') ? 'Failed' : 'Success');
      const isAdminAccountAction = /^(CREATE|UPDATE|ACTIVATE|DEACTIVATE|DELETE|RESET|LOCK|UNLOCK)_ADMIN/.test(input.action);
      const { browser, operatingSystem } = parseUserAgent(input.userAgent);

      const enrichedNewValues: Record<string, unknown> = {
        ...baseValues,
        ...(adminName
          ? {
              ...(isAdminAccountAction
                ? { superAdminName: adminName, superAdminId: input.userId }
                : { adminName, adminId: input.userId }),
            }
          : {}),
        ...(isAdminAccountAction
          ? {
              adminId: input.entityId,
              adminName: baseValues.adminName || input.affectedRecord || 'Unknown Admin',
            }
          : {}),
        ...(input.userAgent ? { browser, operatingSystem } : {}),
        ...(affectedEmployee && !baseValues.affectedEmployee ? { affectedEmployee } : {}),
        ...(branchId ? { branchId, branchName, officeLocation } : {}),
        activityId,
        actionPerformed: input.action,
        date: dateStr,
        time: timeStr,
      };

      const created = await AuditLog.create({
        activity_id: activityId,
        user_id: input.userId ?? null,
        admin_name: adminName || 'System',
        branch_id: branchId,
        branch_name: branchName,
        office_location: officeLocation,
        module: resolvedModule,
        affected_record: resolvedAffectedRecord,
        action: input.action,
        entity_type: input.entityType,
        entity_id: input.entityId ?? null,
        old_values: input.oldValues !== undefined ? JSON.stringify(input.oldValues) : null,
        new_values: JSON.stringify(enrichedNewValues),
        status: resolvedStatus,
        reason: input.reason ?? null,
        ip_address: input.ipAddress ?? null,
        user_agent: input.userAgent ?? null,
      }, { transaction });

      const publishActivity = () => emitSuperAdminActivity({
        id: created.id,
        activityId,
        adminId: created.user_id,
        adminName: created.admin_name,
        branchId: created.branch_id,
        branchName: created.branch_name || 'Global / Organization',
        officeLocation: created.office_location || '-',
        action: created.action,
        module: created.module || created.entity_type,
        affectedRecord: created.affected_record || '-',
        oldValues: input.oldValues ?? null,
        newValues: enrichedNewValues,
        date: dateStr,
        time: timeStr,
        status: created.status || 'Success',
      });
      if (transaction) transaction.afterCommit(publishActivity);
      else publishActivity();
    } catch (err) {
      if (transaction) throw err;
      logger.warn('Failed to write audit log', err);
    }
  }

  public async listLogs(filters?: {
    limit?: number;
    entityType?: string;
    module?: string;
    branchId?: number;
    adminId?: number;
    action?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) {
    const limit = Math.min(500, Math.max(1, Number(filters?.limit) || 100));
    const where: Record<string, unknown> = {};
    if (filters?.entityType) where.entity_type = filters.entityType;
    if (filters?.module && filters.module !== 'All') {
      where[Op.or as unknown as string] = [
        { module: filters.module },
        { entity_type: filters.module },
      ];
    }
    if (filters?.branchId) where.branch_id = filters.branchId;
    if (filters?.adminId) where.user_id = filters.adminId;
    if (filters?.action && filters.action !== 'All') {
      where.action = { [Op.like]: `%${filters.action.trim()}%` };
    }
    if (filters?.startDate || filters?.endDate) {
      const start = filters.startDate ? new Date(`${filters.startDate}T00:00:00`) : new Date('2020-01-01');
      const end = filters.endDate ? new Date(`${filters.endDate}T23:59:59`) : new Date();
      where.createdAt = { [Op.between]: [start, end] };
    }
    if (filters?.search?.trim()) {
      const q = `%${filters.search.trim()}%`;
      where[Op.and as unknown as string] = [
        {
          [Op.or]: [
            { admin_name: { [Op.like]: q } },
            { branch_name: { [Op.like]: q } },
            { action: { [Op.like]: q } },
            { affected_record: { [Op.like]: q } },
            { module: { [Op.like]: q } },
            { activity_id: { [Op.like]: q } },
          ],
        },
      ];
    }

    const logs = await AuditLog.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit,
    });

    return logs.map((row) => {
      let parsedOld: unknown = null;
      let parsedNew: Record<string, unknown> = {};
      try {
        parsedOld = row.old_values ? JSON.parse(row.old_values) : null;
      } catch {
        parsedOld = row.old_values || null;
      }
      try {
        parsedNew = row.new_values ? JSON.parse(row.new_values) : {};
      } catch {
        parsedNew = {};
      }
      return {
        ...row.toJSON(),
        activityId: row.activity_id || `ACT-${row.id}`,
        adminId: row.user_id,
        adminName: row.admin_name || parsedNew.adminName || (row.user_id ? `Admin #${row.user_id}` : 'System'),
        branchId: row.branch_id ?? (parsedNew.branchId as number | undefined) ?? null,
        branchName: row.branch_name || (parsedNew.branchName as string | undefined) || 'Organization',
        officeLocation: row.office_location || (parsedNew.officeLocation as string | undefined) || '-',
        module: row.module || row.entity_type,
        affectedRecord: row.affected_record || parsedNew.affectedEmployee || (row.entity_id ? `${row.entity_type} #${row.entity_id}` : '-'),
        oldValuesParsed: parsedOld,
        newValuesParsed: parsedNew,
        affectedEmployee: parsedNew.affectedEmployee || null,
        date: parsedNew.date || getTodayDateString(row.createdAt),
        time: parsedNew.time || formatTime12Hour(row.createdAt),
        status: row.status || 'Success',
      };
    });
  }
}

export default new AuditLogService();
