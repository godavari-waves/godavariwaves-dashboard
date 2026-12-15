import { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/appError.util';
import { ADMIN_ROLES, ROLES } from '../constants/roles.constants';
import { AuthenticatedUser } from './auth.middleware';

export const requireRole = (...allowedRoles: string[]) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Forbidden: insufficient role permissions.', 403));
    }
    next();
  };
};

export const requireSuperAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }
  if (req.user.role !== ROLES.SUPER_ADMIN) {
    return next(new AppError('Forbidden: Super Admin privileges are required for this action.', 403));
  }
  next();
};

export const requireAdmin = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }
  const hasAdminRole = ADMIN_ROLES.includes(req.user.role);
  const hasAdminDashboard = req.user.dashboardAccess === 'admin' || req.user.dashboardAccess === 'both';
  if (!hasAdminRole || !hasAdminDashboard) {
    return next(new AppError('Forbidden: Admin access required.', 403));
  }
  next();
};

export const getBranchScope = (
  user: AuthenticatedUser | undefined,
  requestedBranchId?: number | string | null
): { isSuperAdmin: boolean; branchId: number | null; adminUserId: number | null } => {
  if (!user) {
    throw new AppError('Authentication required.', 401);
  }
  if (user.role === ROLES.SUPER_ADMIN) {
    const parsed = requestedBranchId ? Number(requestedBranchId) : null;
    return {
      isSuperAdmin: true,
      branchId: parsed && !Number.isNaN(parsed) ? parsed : null,
      adminUserId: null,
    };
  }
  if (!user.branchId) {
    throw new AppError('No branch assigned to your account. Contact Super Admin.', 403);
  }
  if (
    requestedBranchId !== undefined &&
    requestedBranchId !== null &&
    String(requestedBranchId).trim() !== '' &&
    Number(requestedBranchId) !== Number(user.branchId)
  ) {
    throw new AppError('Forbidden: Admins cannot access data from another branch.', 403);
  }
  return {
    isSuperAdmin: false,
    branchId: Number(user.branchId),
    adminUserId: user.userId,
  };
};

export const requireEmployee = (req: Request, _res: Response, next: NextFunction): void => {
  if (!req.user) {
    return next(new AppError('Authentication required.', 401));
  }
  if (!req.user.employeeId) {
    return next(new AppError('No employee profile associated with this account.', 403));
  }
  const isBranchAdminWithEmployeeProfile =
    (req.user.role === 'Admin' || req.user.role === 'HR') && Boolean(req.user.employeeId);
  if (
    !isBranchAdminWithEmployeeProfile &&
    req.user.dashboardAccess !== 'employee' &&
    req.user.dashboardAccess !== 'both'
  ) {
    return next(new AppError('Forbidden: Employee dashboard access is not enabled.', 403));
  }
  next();
};

export const requirePermission = (permission: string) => {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }
    if (ADMIN_ROLES.includes(req.user.role) || req.user.permissions.includes(permission)) {
      return next();
    }
    return next(new AppError(`Forbidden: missing permission '${permission}'.`, 403));
  };
};

export default {
  requireRole,
  requireSuperAdmin,
  requireAdmin,
  requireEmployee,
  requirePermission,
  getBranchScope,
};
