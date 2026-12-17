import { Request, Response, NextFunction } from 'express';
import employeeService from '../../services/employee.service';
import { sendSuccess } from '../../utils/apiResponse.util';
import { AppError } from '../../utils/appError.util';
import { getBranchScope } from '../../middlewares/role.middleware';

export class EmployeeController {
  public async getMetadata(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await employeeService.getMetadata(scope.branchId);
      sendSuccess(res, data, 'Organization metadata retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getEmployeeDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!req.user?.employeeId) {
        throw new AppError('No employee profile found for current user.', 403);
      }
      // Attendance corrections are applied to the canonical Attendance row.
      // Prevent intermediary/browser caches from returning the pre-correction
      // dashboard snapshot after an Admin approves a correction.
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      const data = await employeeService.getEmployeeDashboardOverview(
        req.user.employeeId,
        req.user.userId
      );
      sendSuccess(res, data, 'Employee dashboard loaded');
    } catch (error) {
      next(error);
    }
  }

  public async getAdminDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await employeeService.getAdminDashboardOverview(scope.branchId);
      sendSuccess(res, data, 'Admin dashboard loaded');
    } catch (error) {
      next(error);
    }
  }

  public async listEmployees(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const result = await employeeService.listEmployees({
        search: req.query.search as string | undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        branchId: scope.branchId,
        status: req.query.status as string | undefined,
        includeDeleted: req.query.includeDeleted === 'true' || req.query.includeDeleted === '1',
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      sendSuccess(res, result, 'Employees fetched');
    } catch (error) {
      next(error);
    }
  }

  public async getEmployeeById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      const scope = getBranchScope(req.user);
      const emp = await employeeService.getEmployeeById(id, false, scope.branchId);
      sendSuccess(res, emp, 'Employee details fetched');
    } catch (error) {
      next(error);
    }
  }

  public async createEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { first_name, last_name, company_email } = req.body;
      if (!first_name || !last_name || !company_email) {
        throw new AppError('First name, last name, and company email are required.', 400);
      }
      const result = await employeeService.createEmployee(req.body, req.user!.userId);
      sendSuccess(res, result, 'Employee created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  public async updateEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Number(req.params.id);
      const scope = getBranchScope(req.user);
      const result = await employeeService.updateEmployee(id, req.body, req.user!.userId, scope.branchId);
      sendSuccess(res, result, 'Employee updated successfully');
    } catch (error) {
      next(error);
    }
  }

  public async activateEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const result = await employeeService.activateEmployee(Number(req.params.id), req.user!.userId, scope.branchId);
      sendSuccess(res, result, 'Employee activated successfully');
    } catch (error) {
      next(error);
    }
  }

  public async deactivateEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const result = await employeeService.deactivateEmployee(
        Number(req.params.id),
        req.body?.reason || req.body?.inactivity_reason || 'Deactivated',
        req.user!.userId,
        scope.branchId
      );
      sendSuccess(res, result, 'Employee deactivated successfully');
    } catch (error) {
      next(error);
    }
  }

  public async toggleDashboardAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (typeof req.body?.enabled !== 'boolean') {
        throw new AppError('Boolean "enabled" field is required.', 400);
      }
      const scope = getBranchScope(req.user);
      const result = await employeeService.toggleDashboardAccess(
        Number(req.params.id),
        req.body.enabled,
        req.user!.userId,
        scope.branchId
      );
      sendSuccess(res, result, 'Employee dashboard access updated');
    } catch (error) {
      next(error);
    }
  }

  public async resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const result = await employeeService.resetEmployeePassword(
        Number(req.params.id),
        req.body?.newPassword ?? req.body?.password,
        req.user!.userId,
        req.body?.confirmPassword ?? req.body?.confirm_password,
        scope.branchId
      );
      sendSuccess(res, result, 'Employee password reset successfully');
    } catch (error) {
      next(error);
    }
  }

  public async softDeleteEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const result = await employeeService.softDeleteEmployee(Number(req.params.id), req.user!.userId, scope.branchId);
      sendSuccess(res, result, 'Employee deleted permanently');
    } catch (error) {
      next(error);
    }
  }

  public async restoreEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const result = await employeeService.restoreEmployee(Number(req.params.id), req.user!.userId, scope.branchId);
      sendSuccess(res, result, 'Employee restored successfully');
    } catch (error) {
      next(error);
    }
  }

  public async bulkAction(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { ids, action, reason } = req.body;
      if (!Array.isArray(ids) || !action) {
        throw new AppError('Employee "ids" array and "action" are required.', 400);
      }
      const scope = getBranchScope(req.user);
      const result = await employeeService.bulkAction(
        ids.map(Number),
        action,
        req.user!.userId,
        reason,
        scope.branchId
      );
      sendSuccess(res, result, 'Bulk action completed');
    } catch (error) {
      next(error);
    }
  }
}

export default new EmployeeController();
