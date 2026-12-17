import { Request, Response, NextFunction } from 'express';
import attendanceService from '../../services/attendance.service';
import { sendSuccess } from '../../utils/apiResponse.util';
import { getBranchScope } from '../../middlewares/role.middleware';
import { AppError } from '../../utils/appError.util';
import { ROLES } from '../../constants/roles.constants';

const isSelfServicePortalUser = (req: Request): boolean => Boolean(
  req.user?.employeeId &&
    (req.user.role === ROLES.EMPLOYEE || req.user.role === ROLES.ADMIN || req.user.role === ROLES.HR)
);

export class AttendanceController {
  public async punch(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = req.user!;
      if (!isSelfServicePortalUser(req)) {
        throw new AppError('Only users with an employee profile can record their own punches.', 403);
      }
      const record = await attendanceService.punch(user.employeeId!, user.userId, req.body?.event, req.ip, req.body?.date);
      const message = {
        'morning-in': 'Morning Clock-In completed successfully.',
        'afternoon-in': 'Afternoon Clock-In completed successfully.',
        'afternoon-out': 'Afternoon Clock-Out completed successfully.',
        'evening-out': 'Attendance completed successfully.',
      }[req.body.event as string];
      sendSuccess(res, record, message);
    } catch (error) {
      next(error);
    }
  }

  public async clockIn(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (isSelfServicePortalUser(req)) {
        const record = await attendanceService.punch(req.user!.employeeId!, req.user!.userId, 'morning-in', req.ip, req.body?.date, req.body?.notes);
        sendSuccess(res, record, 'Morning Clock-In completed successfully.', 201);
        return;
      }
      const record = await attendanceService.clockIn(
        req.user!.employeeId!,
        req.user!.userId,
        req.ip,
        req.body?.notes
      );
      sendSuccess(res, record, 'Clocked in successfully', 201);
    } catch (error) {
      next(error);
    }
  }

  public async clockOut(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (isSelfServicePortalUser(req)) {
        const record = await attendanceService.punch(req.user!.employeeId!, req.user!.userId, 'evening-out', req.ip, req.body?.date, req.body?.notes);
        sendSuccess(res, record, 'Attendance completed successfully.');
        return;
      }
      const record = await attendanceService.clockOut(
        req.user!.employeeId!,
        req.user!.userId,
        req.ip,
        req.body?.notes
      );
      sendSuccess(res, record, 'Clocked out successfully');
    } catch (error) {
      next(error);
    }
  }

  public async getToday(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      const record = await attendanceService.getTodayAttendance(req.user!.employeeId!);
      sendSuccess(res, record, "Today's attendance retrieved");
    } catch (error) {
      next(error);
    }
  }

  public async getHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      const data = await attendanceService.getHistory(req.user!.employeeId!, {
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        status: req.query.status as string | undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 20,
      });
      sendSuccess(res, data, 'Attendance history retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getMonthly(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.set('Pragma', 'no-cache');
      const now = new Date();
      const year = req.query.year ? Number(req.query.year) : now.getFullYear();
      const month = req.query.month ? Number(req.query.month) : now.getMonth() + 1;
      const data = await attendanceService.getMonthlyAttendance(req.user!.employeeId!, year, month);
      sendSuccess(res, data, 'Monthly attendance retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async getSummary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await attendanceService.getSummary(req.user!.employeeId!);
      sendSuccess(res, data, 'Attendance summary retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async exportMyAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const buffer = await attendanceService.exportAttendanceExcel(
        req.user!.employeeId!,
        req.query.startDate as string | undefined,
        req.query.endDate as string | undefined
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="attendance_history.xlsx"');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  public async exportAdminAttendance(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
      const buffer = await attendanceService.exportAdminAttendanceExcel(rows);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="attendance_report.xlsx"');
      res.send(buffer);
    } catch (error) {
      next(error);
    }
  }

  public async exportAdminAttendancePdf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const source = req.method === 'GET' ? req.query : req.body || {};
      const scope = getBranchScope(req.user, source.branchId as string | undefined);
      const { buffer, filename } = await attendanceService.exportAdminAttendancePdf(
        {
          branchId: scope.branchId,
          date: source.date as string | undefined,
          startDate: source.startDate as string | undefined,
          endDate: source.endDate as string | undefined,
          dateRangeLabel: source.dateRangeLabel as string | undefined,
          department: source.department as string | undefined,
          designation: source.designation as string | undefined,
          status: source.status as string | undefined,
          search: source.search as string | undefined,
          reportType: source.reportType as string | undefined,
          activeSummary: source.activeSummary as string | undefined,
        },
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

  public async adminReport(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await attendanceService.buildAdminAttendanceReport({
        branchId: scope.branchId,
        date: req.query.date as string | undefined,
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        dateRangeLabel: req.query.dateRangeLabel as string | undefined,
        department: req.query.department as string | undefined,
        designation: req.query.designation as string | undefined,
        status: req.query.status as string | undefined,
        search: req.query.search as string | undefined,
        reportType: req.query.reportType as string | undefined,
        activeSummary: req.query.activeSummary as string | undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Admin attendance report retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async adminList(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user, req.query.branchId as string | undefined);
      const data = await attendanceService.adminListAttendance({
        branchId: scope.branchId,
        date: req.query.date as string | undefined,
        startDate: req.query.startDate as string | undefined,
        endDate: req.query.endDate as string | undefined,
        departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
        status: req.query.status as string | undefined,
        employeeId: req.query.employeeId ? Number(req.query.employeeId) : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 30,
      });
      sendSuccess(res, data, 'Admin attendance records retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async adminCorrectionTiming(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const data = await attendanceService.getCorrectionTiming(Number(req.params.employeeId), scope.branchId);
      res.setHeader('Cache-Control', 'no-store');
      sendSuccess(res, data, 'Branch attendance timing retrieved');
    } catch (error) {
      next(error);
    }
  }

  public async adminDirectCorrect(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const scope = getBranchScope(req.user);
      const record = await attendanceService.adminDirectCorrect(
        req.user!.userId,
        {
          employeeId: Number(req.body.employee_id || req.body.employeeId),
          date: req.body.date,
          loginTime: req.body.login_time || req.body.loginTime,
          logoutTime: req.body.logout_time || req.body.logoutTime,
          morningClockIn: req.body.morning_clock_in || req.body.morningClockIn,
          afternoonClockIn: req.body.afternoon_clock_in || req.body.afternoonClockIn,
          afternoonClockOut: req.body.afternoon_clock_out || req.body.afternoonClockOut,
          eveningClockOut: req.body.evening_clock_out || req.body.eveningClockOut,
          reason: req.body.reason || 'Admin direct correction',
        },
        scope.branchId
      );
      sendSuccess(res, record, 'Attendance corrected successfully in database');
    } catch (error) {
      next(error);
    }
  }
}

export default new AttendanceController();
