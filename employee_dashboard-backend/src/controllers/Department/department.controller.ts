import { Request, Response, NextFunction } from 'express';
import departmentService from '../../services/department.service';
import { sendSuccess } from '../../utils/apiResponse.util';
import { AppError } from '../../utils/appError.util';
import { getBranchScope } from '../../middlewares/role.middleware';

export class DepartmentController {
  public async listDepartments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await departmentService.listDepartments(scope.branchId);
      sendSuccess(res, data, 'Departments retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await departmentService.getDepartmentById(Number(req.params.id), scope.branchId);
      sendSuccess(res, data, 'Department details retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async createDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.body?.branch_id);
      const data = await departmentService.createDepartment(req.user!.userId, req.body, scope.branchId);
      sendSuccess(res, data, 'Department created', 201);
    } catch (error) {
      next(error);
    }
  }

  public async updateDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await departmentService.updateDepartment(
        Number(req.params.id),
        req.user!.userId,
        req.body,
        scope.branchId
      );
      sendSuccess(res, data, 'Department updated');
    } catch (error) {
      next(error);
    }
  }

  public async deleteDepartment(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await departmentService.deleteDepartment(
        Number(req.params.id),
        req.user!.userId,
        scope.branchId
      );
      sendSuccess(res, data, 'Department permanently deleted');
    } catch (error) {
      next(error);
    }
  }

  public async assignTeamLead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const employeeId = Number(req.body.employee_id || req.body.employeeId);
      if (!employeeId) throw new AppError('employee_id is required.', 400);
      const scope = getBranchScope(req.user);
      const data = await departmentService.assignTeamLead(
        Number(req.params.id),
        employeeId,
        req.user!.userId,
        scope.branchId
      );
      sendSuccess(res, data, 'Team Lead assigned to department', 201);
    } catch (error) {
      next(error);
    }
  }

  public async removeTeamLead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await departmentService.removeTeamLead(
        Number(req.params.id),
        Number(req.params.employeeId),
        req.user!.userId,
        scope.branchId
      );
      sendSuccess(res, data, 'Team Lead removed from department');
    } catch (error) {
      next(error);
    }
  }

  public async getActivities(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 25;
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await departmentService.getDepartmentActivities(limit, scope.branchId);
      sendSuccess(res, data, 'Department activities retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async listDesignations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawDepartmentId = req.query.departmentId;
      const deptId = typeof rawDepartmentId === 'string' ? Number(rawDepartmentId) : undefined;
      if (rawDepartmentId !== undefined && (!deptId || !Number.isSafeInteger(deptId) || deptId < 1)) {
        throw new AppError('A valid department ID is required.', 400);
      }
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await departmentService.listDesignations(deptId, scope.branchId);
      sendSuccess(res, data, 'Designations retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async createDesignation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.body?.branch_id);
      const data = await departmentService.createDesignation(req.user!.userId, req.body, scope.branchId);
      sendSuccess(res, data, 'Designation created', 201);
    } catch (error) {
      next(error);
    }
  }

  public async updateDesignation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await departmentService.updateDesignation(
        Number(req.params.id),
        req.user!.userId,
        req.body,
        scope.branchId
      );
      sendSuccess(res, data, 'Designation updated');
    } catch (error) {
      next(error);
    }
  }

  public async deleteDesignation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawReassign = req.body?.reassign_to_id ?? req.query?.reassignToId;
      const reassignToId = rawReassign ? Number(rawReassign) : undefined;
      const scope = getBranchScope(req.user);
      const data = await departmentService.deleteDesignation(
        Number(req.params.id),
        req.user!.userId,
        reassignToId,
        scope.branchId
      );
      sendSuccess(res, data, 'Designation permanently deleted');
    } catch (error) {
      next(error);
    }
  }
}

export default new DepartmentController();
