import { AuditLog, Employee, User } from '../models';
import { logger } from '../utils/logger.util';
import { formatTime12Hour, getTodayDateString } from '../utils/dateUtils.util';

export interface AuditLogInput {
  userId?: number | null;
  action: string;
  entityType: string;
  entityId?: number | null;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export class AuditLogService {
  private async resolveActorAndTarget(input: AuditLogInput) {
    let adminName: string | null = null;
    let affectedEmployee: string | null = null;

    if (input.userId) {
      const [actorEmp, actorUser] = await Promise.all([
        Employee.findOne({ where: { user_id: input.userId }, attributes: ['full_name'] }),
        User.findByPk(input.userId, { attributes: ['email'] }),
      ]);
      adminName = actorEmp?.full_name || actorUser?.email || 'Admin';
    }

    if (input.entityType === 'Employee' && input.entityId) {
      const targetEmp = await Employee.findByPk(input.entityId, {
        attributes: ['full_name', 'employee_code'],
      });
      if (targetEmp) {
        affectedEmployee = `${targetEmp.full_name} (${targetEmp.employee_code})`;
      }
    }

    return { adminName, affectedEmployee };
  }

  public async log(input: AuditLogInput): Promise<void> {
    try {
      const now = new Date();
      const { adminName, affectedEmployee } = await this.resolveActorAndTarget(input);
      const baseValues =
        input.newValues && typeof input.newValues === 'object' && !Array.isArray(input.newValues)
          ? (input.newValues as Record<string, unknown>)
          : input.newValues !== undefined
          ? { value: input.newValues }
          : {};

      const enrichedNewValues: Record<string, unknown> = {
        ...baseValues,
        ...(adminName ? { adminName, adminId: input.userId } : {}),
        ...(affectedEmployee && !baseValues.affectedEmployee ? { affectedEmployee } : {}),
        actionPerformed: input.action,
        date: baseValues.date || getTodayDateString(now),
        time: baseValues.time || formatTime12Hour(now),
      };

      await AuditLog.create({
        user_id: input.userId ?? null,
        action: input.action,
        entity_type: input.entityType,
        entity_id: input.entityId ?? null,
        old_values: input.oldValues !== undefined ? JSON.stringify(input.oldValues) : null,
        new_values: JSON.stringify(enrichedNewValues),
        ip_address: input.ipAddress ?? null,
        user_agent: input.userAgent ?? null,
      });
    } catch (err) {
      logger.warn('Failed to write audit log', err);
    }
  }

  public async listLogs(limit = 50, entityType?: string) {
    const where: Record<string, unknown> = {};
    if (entityType) where.entity_type = entityType;

    const logs = await AuditLog.findAll({
      where,
      order: [['createdAt', 'DESC']],
      limit: Math.min(200, Math.max(1, limit)),
    });

    return logs.map((row) => {
      let parsedNew: Record<string, unknown> = {};
      try {
        parsedNew = row.new_values ? JSON.parse(row.new_values) : {};
      } catch {
        parsedNew = {};
      }
      return {
        ...row.toJSON(),
        adminId: row.user_id,
        adminName: parsedNew.adminName || (row.user_id ? `Admin #${row.user_id}` : 'System'),
        affectedEmployee: parsedNew.affectedEmployee || null,
        date: parsedNew.date || getTodayDateString(row.createdAt),
        time: parsedNew.time || formatTime12Hour(row.createdAt),
      };
    });
  }
}

export default new AuditLogService();
