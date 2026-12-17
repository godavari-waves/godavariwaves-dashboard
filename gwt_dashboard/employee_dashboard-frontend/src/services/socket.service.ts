import { io, Socket } from 'socket.io-client';
import envConfig from '../config/env.config';
import { getStoredToken } from '../api/apiClient';
import eventBus from './eventBus.service';

class SocketService {
  private socket: Socket | null = null;
  private hasConnectedOnce = false;

  public connect(): void {
    const token = getStoredToken();
    if (!token || this.socket?.connected) return;

    this.hasConnectedOnce = false;
    this.socket = io(envConfig.socketUrl, {
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    this.socket.on('connect', () => {
      if (this.hasConnectedOnce) {
        eventBus.emit('hrms:sync', { module: 'all', action: 'SOCKET_RECONNECT' });
      }
      this.hasConnectedOnce = true;
    });

    this.socket.on('hrms:sync', (payload) => {
      eventBus.emit('hrms:sync', payload);
    });

    this.socket.on('notification:new', (payload) => {
      eventBus.emit('notification:new', payload);
    });

    this.socket.on('superadmin:activity', (payload) => {
      eventBus.emit('superadmin:activity', payload);
    });
  }

  public disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

export const socketService = new SocketService();
export default socketService;
