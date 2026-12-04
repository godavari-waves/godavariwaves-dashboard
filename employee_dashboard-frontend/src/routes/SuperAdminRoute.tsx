import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LoadingSpinner } from '../components/common/UI';

export function SuperAdminRoute() {
  const { isAuthenticated, isSuperAdmin, isAdmin, loading, user } = useAuth();
  if (loading) return <LoadingSpinner label="Verifying Super Admin session..." />;
  if (!isAuthenticated) return <Navigate replace to="/admin/login" />;
  if (user?.mustChangePassword) return <Navigate replace to="/change-password-required" />;
  if (!isSuperAdmin) {
    return <Navigate replace to={isAdmin ? '/admin' : '/employee/dashboard'} />;
  }
  return <Outlet />;
}

export default SuperAdminRoute;
