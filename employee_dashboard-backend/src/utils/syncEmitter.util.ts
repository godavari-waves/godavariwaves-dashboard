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
  | 'all';

export function emitHrmsSync(
  module: SyncModule,
  action: string,
  meta?: Record<string, unknown>
): void {
  try {
    const io = getIO();
    if (io) {
      io.emit('hrms:sync', {
        module,
        action,
        meta: meta || {},
        timestamp: new Date().toISOString(),
      });
    }
  } catch {
    // Non-blocking real-time broadcast
  }
}

export default emitHrmsSync;
