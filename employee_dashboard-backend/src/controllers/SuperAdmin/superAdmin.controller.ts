import { Request, Response, NextFunction } from 'express';
import superAdminService from '../../services/superAdmin.service';
import attendanceService from '../../services/attendance.service';
import auditLogService from '../../services/auditLog.service';
import leaveService from '../../services/leave.service';
import settingsService from '../../services/settings.service';
import calendarService from '../../services/calendar.service';
import { sendSuccess } from '../../utils/apiResponse.util';
import { AppError } from '../../utils/appError.util';

export class SuperAdminController {
  public async getDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : undefined;
      const data = await superAdminService.getDashboardOverview(branchId);
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Super Admin dashboard loaded');
    } catch (error) {
      next(error);
    }
  }

  public async listBranches(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.listBranches();
      sendSuccess(res, data, 'Branches retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async createBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.createBranch(req.body || {}, req.user!.userId);
      sendSuccess(res, data, 'Branch created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  public async updateBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.updateBranch(
        Number(req.params.id),
        req.body || {},
        req.user!.userId
      );
      sendSuccess(res, data, 'Branch updated successfully');
    } catch (error) {
      next(error);
    }
  }

  public async deleteBranch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.deleteBranch(Number(req.params.id), req.user!.userId);
      sendSuccess(res, data, 'Branch deleted permanently');
    } catch (error) {
      next(error);
    }
  }

  public async updateBranchTimings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.updateBranchTimings(
        Number(req.params.id),
        req.body || {},
        req.user!.userId
      );
      sendSuccess(res, data, 'Branch office timings updated and applied to branch workforce');
    } catch (error) {
      next(error);
    }
  }

  public async listAdmins(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const branchId = req.query.branchId ? Number(req.query.branchId) : undefined;
      const data = await superAdminService.listAdmins(branchId);
      sendSuccess(res, data, 'Admins retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async createAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.createAdmin(req.body || {}, req.user!.userId, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      sendSuccess(res, data, 'Admin and branch assignment created successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  public async updateAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.updateAdmin(
        Number(req.params.id),
        req.body || {},
        req.user!.userId,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin updated successfully');
    } catch (error) {
      next(error);
    }
  }

  public async activateAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.setAdminStatus(
        Number(req.params.id),
        true,
        req.user!.userId,
        undefined,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin activated');
    } catch (error) {
      next(error);
    }
  }

  public async deactivateAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.setAdminStatus(
        Number(req.params.id),
        false,
        req.user!.userId,
        req.body?.reason,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin deactivated');
    } catch (error) {
      next(error);
    }
  }

  public async lockAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.setAdminLock(
        Number(req.params.id),
        true,
        req.user!.userId,
        req.body?.reason,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin account locked');
    } catch (error) {
      next(error);
    }
  }

  public async unlockAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.setAdminLock(
        Number(req.params.id),
        false,
        req.user!.userId,
        req.body?.reason,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin account unlocked');
    } catch (error) {
      next(error);
    }
  }

  public async resetAdminPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const newPassword = req.body?.password || req.body?.newPassword;
      const data = await superAdminService.resetAdminPassword(
        Number(req.params.id),
        newPassword ? String(newPassword) : undefined,
        req.user!.userId,
        { ipAddress: req.ip, userAgent: req.headers['user-agent'] }
      );
      sendSuccess(res, data, 'Admin password reset successfully');
    } catch (error) {
      next(error);
    }
  }

  public async deleteAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.deleteAdmin(Number(req.params.id), req.user!.userId, {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      });
      sendSuccess(res, data, 'Admin deleted permanently');
    } catch (error) {
      next(error);
    }
  }

  public async listEmployees(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.listAllEmployees({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        adminId: req.query.adminId ? Number(req.query.adminId) : undefined,
        status: req.query.status as string | undefined,
        search: req.query.search as string | undefined,
      });
      sendSuccess(res, data, 'Organization employees retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async transferEmployee(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.transferEmployee(
        Number(req.params.id),
        {
          toBranchId: Number(req.body?.toBranchId || req.body?.to_branch_id),
          toAdminUserId: Number(req.body?.toAdminUserId || req.body?.to_admin_user_id),
          toDepartmentId: req.body?.toDepartmentId ? Number(req.body.toDepartmentId) : null,
          effectiveDate: req.body?.effectiveDate || req.body?.effective_date,
          reason: req.body?.reason,
        },
        req.user!.userId
      );
      sendSuccess(res, data, 'Employee transferred successfully');
    } catch (error) {
      next(error);
    }
  }

  public async getTransferHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const employeeId = req.query.employeeId ? Number(req.query.employeeId) : undefined;
      const data = await superAdminService.getTransferHistory(employeeId);
      sendSuccess(res, data, 'Transfer history retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await attendanceService.buildAdminAttendanceReport({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        date: req.query.date as string | undefined,
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        dateRangeLabel: req.query.dateRangeLabel as string | undefined,
        department: req.query.department as string | undefined,
        status: req.query.status as string | undefined,
        search: req.query.search as string | undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Organization attendance report loaded');
    } catch (error) {
      next(error);
    }
  }

  public async exportAttendancePdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const month = Number(req.query.month);
      const year = Number(req.query.year);
      const branchId = req.query.branchId ? Number(req.query.branchId) : null;
      const { buffer, filename } = await attendanceService.exportSuperAdminMonthlyAttendancePdf(
        { branchId, month, year },
        req.user?.userId
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  public async listLeaves(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await superAdminService.listOrgLeaves({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        status: req.query.status as string | undefined,
        onlyAdminLeaves: req.query.onlyAdminLeaves === 'true' || req.query.onlyAdminLeaves === '1',
      });
      sendSuccess(res, data, 'Leave requests retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getLeaveManagement(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await leaveService.getSuperAdminLeaveManagement({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        search: req.query.search as string | undefined,
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        status: req.query.status as string | undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Leave management report loaded');
    } catch (error) {
      next(error);
    }
  }

  public async getEmployeeLeaveSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await leaveService.getEmployeeLeaveSummary(Number(req.params.employeeId));
      sendSuccess(res, data, 'Employee leave history loaded');
    } catch (error) {
      next(error);
    }
  }

  public async getCurrentlyOnLeave(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await leaveService.getCurrentlyOnLeave({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        search: req.query.search as string | undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Currently on leave report loaded');
    } catch (error) {
      next(error);
    }
  }

  public async reviewLeave(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const action = req.body?.action;
      if (action !== 'Approved' && action !== 'Rejected') {
        throw new AppError('Action must be Approved or Rejected.', 400);
      }
      const data = await leaveService.reviewLeaveRequest(
        Number(req.params.id),
        req.user!.userId,
        action,
        req.body?.rejection_reason || req.body?.reason
      );
      sendSuccess(res, data, `Leave request ${action.toLowerCase()}`);
    } catch (error) {
      next(error);
    }
  }

  public async listAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await auditLogService.listLogs({
        branchId: req.query.branchId ? Number(req.query.branchId) : undefined,
        adminId: req.query.adminId ? Number(req.query.adminId) : undefined,
        module: req.query.module as string | undefined,
        action: req.query.action as string | undefined,
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        search: req.query.search as string | undefined,
        limit: req.query.limit ? Number(req.query.limit) : 150,
      });
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Audit logs retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async exportAuditLogsPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const src = req.body || req.query || {};
      const { buffer, filename } = await superAdminService.exportAuditLogsPdf(
        {
          branchId: src.branchId ? Number(src.branchId) : undefined,
          adminId: src.adminId ? Number(src.adminId) : undefined,
          module: src.module as string | undefined,
          action: src.action as string | undefined,
          startDate: src.startDate as string | undefined,
          endDate: src.endDate as string | undefined,
          search: src.search as string | undefined,
        },
        req.user!.userId
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  public async getSettings(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const [settings, holidays] = await Promise.all([
        settingsService.getAllSettings(),
        calendarService.listHolidays(),
      ]);
      sendSuccess(res, { settings, holidays }, 'Company settings retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async updateSettings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const data = await settingsService.updateSettings(items, req.user!.userId, true);
      sendSuccess(res, data, 'Company settings updated');
    } catch (error) {
      next(error);
    }
  }
}

export default new SuperAdminController();
