import { io, Socket } from 'socket.io-client';
import envConfig from '../config/env.config';
import { getStoredToken } from '../api/apiClient';
import eventBus from './eventBus.service';

class SocketService {
  private socket: Socket | null = null;

  public connect(): void {
    const token = getStoredToken();
    if (!token || this.socket?.connected) return;

    this.socket = io(envConfig.socketUrl, {
      auth: { token },
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
    });

    this.socket.on('hrms:sync', (payload) => {
      eventBus.emit('hrms:sync', payload);
    });

    this.socket.on('notification:new', (payload) => {
      eventBus.emit('notification:new', payload);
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
