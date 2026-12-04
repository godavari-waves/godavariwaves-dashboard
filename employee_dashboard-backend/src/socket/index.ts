import { Server as SocketIOServer } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.util';
import { logger } from '../utils/logger.util';

export const registerSocketHandlers = (io: SocketIOServer): void => {
  io.use((socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace('Bearer ', '');
    if (!token) return next();
    try {
      const payload = verifyAccessToken(token);
      socket.data.user = payload;
    } catch {
      // Allow connection but unauthenticated room join skipped
    }
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (user?.userId) {
      socket.join(`user_${user.userId}`);
      if (user.role === 'Super Admin') {
        socket.join('super_admins');
        socket.join('admins');
      } else if (user.role === 'Admin' || user.role === 'HR') {
        socket.join('admins');
        if (user.branchId) {
          socket.join(`branch_${user.branchId}`);
          socket.join(`admins_branch_${user.branchId}`);
        }
      } else if (user.branchId) {
        socket.join(`branch_${user.branchId}`);
      }
      logger.info(`Socket connected: user_${user.userId} (${user.role || 'Unknown'})`);
    }

    socket.on('disconnect', () => {
      // Cleanup handled automatically by Socket.IO
    });
  });
};

export default registerSocketHandlers;
