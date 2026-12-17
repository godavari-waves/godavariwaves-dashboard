import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LoadingSpinner } from '../components/common/UI';

function ProtectedRoute() {
  const { isAuthenticated, isSuperAdmin, isAdmin, loading, user } = useAuth();
  if (loading) return <LoadingSpinner label="Verifying Admin session..." />;
  if (!isAuthenticated) return <Navigate replace to="/admin/login" />;
  if (user?.mustChangePassword) return <Navigate replace to="/change-password-required" />;
  if (isSuperAdmin) return <Navigate replace to="/super-admin" />;
  if (!isAdmin) return <Navigate replace to="/forbidden" />;
  return <Outlet />;
}

export default ProtectedRoute;
