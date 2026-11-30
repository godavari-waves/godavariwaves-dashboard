import React, { useEffect } from 'react';
import { useAuth } from './AuthContext';
import socketService from '../services/socket.service';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (isAuthenticated) {
      socketService.connect();
    } else {
      socketService.disconnect();
    }
    return () => {
      socketService.disconnect();
    };
  }, [isAuthenticated]);

  return <>{children}</>;
};

export default SocketProvider;
