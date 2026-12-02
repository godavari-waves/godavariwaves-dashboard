import React, { useEffect } from 'react';
import { useAuth } from './AuthContext';
import socketService from '../services/socket.service';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();

  useEffect(() => {
    if (isAuthenticated && user?.id) {
      socketService.disconnect();
      socketService.connect();
    } else {
      socketService.disconnect();
    }
    return () => {
      socketService.disconnect();
    };
  }, [isAuthenticated, user?.id, user?.lastLoginAt]);

  return <>{children}</>;
};

export default SocketProvider;
