import { getIO } from '../config/socket.config';

export type SyncModule =
  | 'employee'
  | 'department'
  | 'attendance'
  | 'leave'
  | 'task'
  | 'work_update'
  | 'notification'
  | 'history'
  | 'audit'
  | 'branch'
  | 'settings'
  | 'super_admin'
  | 'all';

export function emitHrmsSync(
  module: SyncModule,
  action: string,
  meta?: Record<string, unknown>
): void {
  try {
    const io = getIO();
    if (!io) return;

    const payload = {
      module,
      action,
      meta: meta || {},
      timestamp: new Date().toISOString(),
    };

    const branchId = meta?.branchId ? Number(meta.branchId) : null;
    if (branchId && !Number.isNaN(branchId)) {
      // Strictly scope branch events to Super Admin + same-branch admins/users
      io.to('super_admins')
        .to(`branch_${branchId}`)
        .to(`admins_branch_${branchId}`)
        .emit('hrms:sync', payload);
      return;
    }

    io.emit('hrms:sync', payload);
  } catch {
    // Non-blocking real-time broadcast
  }
}

export function emitSuperAdminActivity(activity: Record<string, unknown>): void {
  try {
    const io = getIO();
    if (!io) return;
    io.to('super_admins').emit('superadmin:activity', {
      activity,
      timestamp: new Date().toISOString(),
    });
  } catch {
    // Non-blocking real-time broadcast
  }
}

export default emitHrmsSync;
