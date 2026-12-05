export interface HrmsSyncPayload {
  module:
    | 'employee'
    | 'department'
    | 'attendance'
    | 'leave'
    | 'work_update'
    | 'notification'
    | 'history'
    | 'audit'
    | 'branch'
    | 'settings'
    | 'super_admin'
    | 'all';
  action: string;
  meta?: Record<string, unknown>;
  timestamp?: string;
}

type EventHandler = (payload?: unknown) => void;

class EventBusService {
  private handlers = new Map<string, Set<EventHandler>>();

  public on(event: string, handler: EventHandler): () => void {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, new Set());
    }
    this.handlers.get(event)!.add(handler);
    return () => {
      this.handlers.get(event)?.delete(handler);
    };
  }

  public emit(event: string, payload?: unknown): void {
    this.handlers.get(event)?.forEach((fn) => {
      try {
        fn(payload);
      } catch {
        // Ignore listener error
      }
    });

    if (typeof window !== 'undefined') {
      if (event === 'hrms:sync') {
        window.dispatchEvent(new CustomEvent('gw:hrms-sync', { detail: payload }));
      }
      if (event === 'notification:new' || event === 'hrms:sync') {
        window.dispatchEvent(new Event('gw:notifications-updated'));
      }
      if (event === 'superadmin:activity') {
        window.dispatchEvent(new CustomEvent('gw:superadmin-activity', { detail: payload }));
      }
    }
  }
}

export const eventBus = new EventBusService();
export default eventBus;
