import { Op } from 'sequelize';
import { Notification, User, Role, Employee } from '../models';
import { getIO } from '../config/socket.config';
import { ADMIN_ROLES, BRANCH_ADMIN_ROLES } from '../constants/roles.constants';
import { NotificationAttributes } from '../models/Notification.model';
import { AppError } from '../utils/appError.util';
import emitHrmsSync from '../utils/syncEmitter.util';

export interface CreateNotificationInput {
  userId: number;
  employeeId?: number | null;
  category: NotificationAttributes['category'];
  title: string;
  message: string;
  linkUrl?: string | null;
  metadata?: Record<string, unknown>;
}

export class NotificationService {
  public async create(input: CreateNotificationInput): Promise<Notification> {
    const notification = await Notification.create({
      user_id: input.userId,
      employee_id: input.employeeId ?? null,
      category: input.category,
      title: input.title,
      message: input.message,
      link_url: input.linkUrl ?? null,
      metadata: input.metadata ? JSON.stringify(input.metadata) : null,
      is_read: false,
    });

    const io = getIO();
    if (io) {
      io.to(`user_${input.userId}`).emit('notification:new', notification.toJSON());
    }
    emitHrmsSync('notification', 'CREATED', { userId: input.userId, category: input.category });
    return notification;
  }

  public async notifyAdmins(
    category: NotificationAttributes['category'],
    title: string,
    message: string,
    linkUrl?: string,
    branchId?: number | null
  ): Promise<void> {
    const roleNames = branchId ? [...BRANCH_ADMIN_ROLES] : [...ADMIN_ROLES];
    const adminRoles = await Role.findAll({ where: { name: { [Op.in]: roleNames } } });
    const roleIds = adminRoles.map((r) => r.id);
    if (roleIds.length === 0) return;

    const adminWhere: Record<string, unknown> = {
      role_id: { [Op.in]: roleIds },
      is_active: true,
    };
    if (branchId) {
      adminWhere.branch_id = branchId;
    }

    const admins = await User.findAll({ where: adminWhere });
    await Promise.all(
      admins.map((admin) =>
        this.create({
          userId: admin.id,
          category,
          title,
          message,
          linkUrl: linkUrl || null,
          metadata: { audience: 'admins', ...(branchId ? { branchId } : {}) },
        })
      )
    );
    const io = getIO();
    if (io) {
      const payload = { category, title, message, link_url: linkUrl || null };
      if (branchId) {
        io.to(`admins_branch_${branchId}`).to('super_admins').emit('notification:new', payload);
      } else {
        io.to('admins').emit('notification:new', payload);
      }
    }
  }

  public async syncAdminNotificationHistory(adminUserId: number): Promise<void> {
    const shared = await Notification.findAll({
      where: { metadata: { [Op.like]: '%"audience":"admins"%' } },
      order: [['createdAt', 'DESC']],
      limit: 100,
    });
    if (shared.length === 0) return;

    const existingMine = await Notification.findAll({
      where: { user_id: adminUserId },
      attributes: ['title', 'message'],
    });
    const seen = new Set(existingMine.map((n) => `${n.title}::${n.message}`));
    const missingByKey = new Map<string, Notification>();

    for (const item of shared) {
      const key = `${item.title}::${item.message}`;
      if (!seen.has(key) && !missingByKey.has(key)) {
        missingByKey.set(key, item);
      }
    }

    if (missingByKey.size > 0) {
      await Notification.bulkCreate(
        Array.from(missingByKey.values()).map((item) => ({
          user_id: adminUserId,
          employee_id: item.employee_id ?? null,
          category: item.category,
          title: item.title,
          message: item.message,
          link_url: item.link_url ?? null,
          metadata: item.metadata ?? JSON.stringify({ audience: 'admins' }),
          is_read: false,
        }))
      );
    }
  }

  public async notifyEmployee(
    employeeId: number,
    category: NotificationAttributes['category'],
    title: string,
    message: string,
    linkUrl?: string
  ): Promise<void> {
    const emp = await Employee.findByPk(employeeId);
    if (!emp) return;
    await this.create({
      userId: emp.user_id,
      employeeId: emp.id,
      category,
      title,
      message,
      linkUrl: linkUrl || null,
    });
  }

  public async getForUser(
    userId: number,
    filters: { isRead?: string; category?: string; page?: number; limit?: number } = {}
  ) {
    const user = await User.findByPk(userId, { include: [{ model: Role, as: 'role', attributes: ['name'] }] });
    const roleName = (user?.get('role') as Role | undefined)?.name;
    if (roleName && (ADMIN_ROLES as readonly string[]).includes(roleName)) {
      await this.syncAdminNotificationHistory(userId);
    }

    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const where: Record<string, unknown> = { user_id: userId };

    if (filters.isRead === 'true') where.is_read = true;
    if (filters.isRead === 'false') where.is_read = false;
    if (filters.category && filters.category !== 'All') where.category = filters.category;

    const { rows, count } = await Notification.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      offset: (page - 1) * limit,
      limit,
    });

    const unreadCount = await Notification.count({ where: { user_id: userId, is_read: false } });
    return {
      notifications: rows,
      unreadCount,
      pagination: { total: count, page, limit, totalPages: Math.ceil(count / limit) },
    };
  }

  public async markAsRead(notificationId: number, userId: number): Promise<Notification> {
    const notification = await Notification.findOne({
      where: { id: notificationId, user_id: userId },
    });
    if (!notification) {
      throw new AppError('Notification not found.', 404);
    }
    notification.is_read = true;
    notification.read_at = new Date();
    await notification.save();
    return notification;
  }

  public async markAllAsRead(userId: number): Promise<number> {
    const [updated] = await Notification.update(
      { is_read: true, read_at: new Date() },
      { where: { user_id: userId, is_read: false } }
    );
    return updated;
  }
}

export default new NotificationService();
