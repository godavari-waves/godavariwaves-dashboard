import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import axios from 'axios';
import { apiClient, clearAuthTokens, clearHrmsDataCache, getStoredToken, saveAuthTokens } from '../api/apiClient';
import { AuthUser } from '../types/user.types';
import { useToast } from '../providers/ToastProvider';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isAuthenticated: boolean;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isEmployee: boolean;
  login: (email: string, password: string, remember?: boolean, portal?: 'admin' | 'employee') => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { showToast } = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const lastSyncRef = useRef<number>(0);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      lastSyncRef.current = Date.now();
      const res = await apiClient.get('/auth/me');
      setUser(res.data.data);
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 401 || status === 403) {
        clearAuthTokens();
        clearHrmsDataCache();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
    const handleExpired = () => {
      clearAuthTokens();
      clearHrmsDataCache();
      setUser(null);
    };
    const handleSyncImmediate = () => {
      if (!getStoredToken()) return;
      void refreshUser();
    };
    const handleSyncOrFocus = () => {
      if (!getStoredToken()) return;
      if (Date.now() - lastSyncRef.current < 4000) return;
      void refreshUser();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleSyncOrFocus();
      }
    };
    window.addEventListener('gw:auth-expired', handleExpired);
    window.addEventListener('gw:hrms-sync', handleSyncImmediate);
    window.addEventListener('focus', handleSyncOrFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('gw:auth-expired', handleExpired);
      window.removeEventListener('gw:hrms-sync', handleSyncImmediate);
      window.removeEventListener('focus', handleSyncOrFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [refreshUser]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      remember = true,
      portal?: 'admin' | 'employee'
    ): Promise<AuthUser> => {
      const res = await apiClient.post('/auth/login', { email, password, portal });
      const { accessToken, refreshToken, user: loggedInUser } = res.data.data;
      clearHrmsDataCache();
      saveAuthTokens(accessToken, refreshToken, remember);
      setUser(loggedInUser);
      window.dispatchEvent(new CustomEvent('gw:hrms-sync', { detail: { module: 'all', action: 'LOGIN' } }));
      window.dispatchEvent(new Event('gw:notifications-updated'));
      return loggedInUser;
    },
    []
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Ignore network errors during logout
    } finally {
      clearAuthTokens();
      clearHrmsDataCache();
      setUser(null);
      showToast('Logged out successfully.', 'success');
    }
  }, [showToast]);

  const isSuperAdmin = Boolean(user && user.role === 'Super Admin');

  const isAdmin = Boolean(
    user &&
      (user.role === 'Admin' || user.role === 'HR') &&
      (user.dashboardAccess === 'admin' || user.dashboardAccess === 'both')
  );

  const isEmployee = Boolean(
    user &&
      user.employee &&
      (user.dashboardAccess === 'employee' ||
        user.dashboardAccess === 'both' ||
        user.role === 'Admin' ||
        user.role === 'HR')
  );

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      isSuperAdmin,
      isAdmin,
      isEmployee,
      login,
      logout,
      refreshUser,
    }),
    [user, loading, isSuperAdmin, isAdmin, isEmployee, login, logout, refreshUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

export default AuthContext;
