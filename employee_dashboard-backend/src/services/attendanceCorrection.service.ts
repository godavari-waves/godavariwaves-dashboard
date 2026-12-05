import { Op } from 'sequelize';
import sequelize from '../config/db.config';
import {
  Attendance,
  AttendanceCorrection,
  AttendanceLog,
  Employee,
  EmployeeHistory,
  Department,
  User,
} from '../models';
import { AppError } from '../utils/appError.util';
import {
  formatDateTime12Hour,
  formatTime12Hour,
  formatWorkingDurationText,
  toTime24HHMMSS,
} from '../utils/dateUtils.util';
import {
  calculateLateMinutes,
  calculateWorkingDuration,
  determineAttendanceStatus,
  formatLateDuration,
} from '../helpers/attendanceCalculator.helper';
import notificationService from './notification.service';
import auditLogService from './auditLog.service';
import attendanceService from './attendance.service';
import { OFFICE_POLICY } from '../constants/officePolicy.constants';
import emitHrmsSync from '../utils/syncEmitter.util';

export class AttendanceCorrectionService {
  private async resolveAdminName(adminUserId: number): Promise<string> {
    const [adminEmp, adminUser] = await Promise.all([
      Employee.findOne({ where: { user_id: adminUserId }, attributes: ['full_name'] }),
      User.findByPk(adminUserId, { attributes: ['email'] }),
    ]);
    return adminEmp?.full_name || adminUser?.email || 'Admin';
  }

  private serializeCorrectionRecord(correction: AttendanceCorrection) {
    const plain = typeof correction.toJSON === 'function' ? correction.toJSON() : (correction as any);
    const normalize = (val?: string | null) =>
      val && val !== 'Not Recorded' ? formatTime12Hour(val) : 'Not Recorded';

    return {
      ...plain,
      existing_login_time: normalize(plain.existing_login_time),
      requested_login_time: plain.requested_login_time ? formatTime12Hour(plain.requested_login_time) : '-',
      existing_logout_time: normalize(plain.existing_logout_time),
      requested_logout_time: plain.requested_logout_time ? formatTime12Hour(plain.requested_logout_time) : '-',
      reviewed_at_formatted: formatDateTime12Hour(plain.reviewed_at),
    };
  }

  public async submitCorrection(
    employeeId: number,
    userId: number,
    dto: {
      attendance_date: string;
      requested_login_time: string;
      requested_logout_time: string;
      reason: string;
    }
  ) {
    if (!dto.attendance_date || !dto.requested_login_time || !dto.requested_logout_time || !dto.reason?.trim()) {
      throw new AppError('Attendance date, requested login/logout times, and reason are required.', 400);
    }

    const reqLogin24 = toTime24HHMMSS(dto.requested_login_time);
    const reqLogout24 = toTime24HHMMSS(dto.requested_logout_time);
    if (!reqLogin24 || !reqLogout24) {
      throw new AppError('Invalid requested login or logout time format.', 400);
    }

    const loginDt = new Date(`${dto.attendance_date}T${reqLogin24}+05:30`);
    const logoutDt = new Date(`${dto.attendance_date}T${reqLogout24}+05:30`);
    if (isNaN(loginDt.getTime()) || isNaN(logoutDt.getTime()) || logoutDt <= loginDt) {
      throw new AppError('Requested logout time must be after requested login time.', 400);
    }

    const existingPending = await AttendanceCorrection.findOne({
      where: { employee_id: employeeId, attendance_date: dto.attendance_date, status: 'Pending' },
    });
    if (existingPending) {
      throw new AppError('You already have a pending correction request for this date.', 409);
    }

    const attendance = await Attendance.findOne({
      where: { employee_id: employeeId, date: dto.attendance_date },
    });

    const requestedLogin12 = formatTime12Hour(reqLogin24);
    const requestedLogout12 = formatTime12Hour(reqLogout24);

    const correction = await AttendanceCorrection.create({
      employee_id: employeeId,
      attendance_id: attendance?.id || null,
      attendance_date: dto.attendance_date,
      existing_login_time: attendance?.clock_in ? formatTime12Hour(attendance.clock_in) : 'Not Recorded',
      requested_login_time: requestedLogin12,
      existing_logout_time: attendance?.clock_out ? formatTime12Hour(attendance.clock_out) : 'Not Recorded',
      requested_logout_time: requestedLogout12,
      reason: dto.reason.trim(),
      status: 'Pending',
    });

    const emp = await Employee.findByPk(employeeId);
    await notificationService.notifyAdmins(
      'AttendanceCorrection',
      'New Attendance Correction Request',
      `${emp?.full_name || 'An employee'} requested an attendance correction for ${dto.attendance_date}.`,
      '/admin/attendance-corrections',
      emp?.branch_id ?? null
    );

    await auditLogService.log({
      userId,
      action: 'SUBMIT_ATTENDANCE_CORRECTION',
      entityType: 'AttendanceCorrection',
      entityId: correction.id,
      module: 'Attendance Correction',
      affectedRecord: `${emp?.full_name || 'Employee'} (${dto.attendance_date})`,
      branchId: emp?.branch_id ?? null,
      newValues: {
        ...dto,
        requested_login_time: requestedLogin12,
        requested_logout_time: requestedLogout12,
      },
    });

    emitHrmsSync('attendance', 'CORRECTION_SUBMITTED', {
      employeeId,
      branchId: emp?.branch_id ?? null,
      date: dto.attendance_date,
    });
    return this.serializeCorrectionRecord(correction);
  }

  public async getMyCorrections(employeeId: number, status?: string) {
    const where: Record<string, unknown> = { employee_id: employeeId };
    if (status && status !== 'All') where.status = status;
    const rows = await AttendanceCorrection.findAll({
      where,
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.serializeCorrectionRecord(row));
  }

  public async adminListCorrections(status?: string, branchId?: number | null) {
    const where: Record<string, unknown> = {};
    if (status && status !== 'All') where.status = status;
    const rows = await AttendanceCorrection.findAll({
      where,
      include: [
        {
          model: Employee,
          as: 'employee',
          where: branchId ? { branch_id: branchId } : undefined,
          attributes: ['id', 'employee_code', 'full_name', 'department_id', 'branch_id'],
          include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
        },
      ],
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => this.serializeCorrectionRecord(row));
  }

  public async reviewCorrection(
    correctionId: number,
    adminUserId: number,
    action: 'Approved' | 'Rejected',
    rejectionReason?: string,
    branchIdScope?: number | null
  ) {
    const correction = await AttendanceCorrection.findByPk(correctionId);
    if (!correction) throw new AppError('Attendance correction request not found.', 404);
    const targetEmp = await Employee.findByPk(correction.employee_id, { attributes: ['id', 'full_name', 'branch_id'] });
    if (branchIdScope && targetEmp && Number(targetEmp.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot review attendance correction from another branch.', 403);
    }
    if (correction.status !== 'Pending') {
      throw new AppError(`This request has already been ${correction.status.toLowerCase()}.`, 400);
    }
    if (action === 'Rejected' && !rejectionReason?.trim()) {
      throw new AppError('Rejection reason is required when rejecting a correction request.', 400);
    }

    const adminName = await this.resolveAdminName(adminUserId);
    const policy = await attendanceService.getOfficePolicySettings(targetEmp?.branch_id ?? null);
    let approvalMeta: Record<string, unknown> = {};

    await sequelize.transaction(async (t) => {
      const reviewedAt = new Date();
      correction.status = action;
      correction.reviewed_by = adminUserId;
      correction.reviewed_at = reviewedAt;
      correction.rejection_reason = action === 'Rejected' ? rejectionReason!.trim() : null;

      if (action === 'Approved') {
        const loginTime24 = toTime24HHMMSS(correction.requested_login_time);
        const logoutTime24 = toTime24HHMMSS(correction.requested_logout_time);
        if (!loginTime24 || !logoutTime24) {
          throw new AppError('Invalid requested login or logout time format.', 400);
        }

        const loginDt = new Date(`${correction.attendance_date}T${loginTime24}+05:30`);
        const logoutDt = new Date(`${correction.attendance_date}T${logoutTime24}+05:30`);

        if (isNaN(loginDt.getTime()) || isNaN(logoutDt.getTime()) || logoutDt <= loginDt) {
          throw new AppError('Requested logout time must be after requested login time.', 400);
        }

        const lateMinutes = calculateLateMinutes(loginDt, policy.startTime);
        const lateDuration = formatLateDuration(lateMinutes);
        const { workingMinutes, workingHours } = calculateWorkingDuration(loginDt, logoutDt);
        const status = determineAttendanceStatus(
          lateMinutes,
          workingHours,
          policy.halfDayHours,
          policy.gracePeriodMinutes,
          policy.fullDayHours,
          workingMinutes
        );

        const existingRows = await Attendance.findAll({
          where: { employee_id: correction.employee_id, date: correction.attendance_date },
          order: [['id', 'ASC']],
          transaction: t,
        });

        let attendance = existingRows[0] || null;
        const oldState = attendance ? attendance.toJSON() : null;

        const originalClockIn12 = oldState?.clock_in
          ? formatTime12Hour(oldState.clock_in)
          : correction.existing_login_time && correction.existing_login_time !== 'Not Recorded'
          ? formatTime12Hour(correction.existing_login_time)
          : 'Not Recorded';
        const originalClockOut12 = oldState?.clock_out
          ? formatTime12Hour(oldState.clock_out)
          : correction.existing_logout_time && correction.existing_logout_time !== 'Not Recorded'
          ? formatTime12Hour(correction.existing_logout_time)
          : 'Not Recorded';
        const correctedClockIn12 = formatTime12Hour(loginDt);
        const correctedClockOut12 = formatTime12Hour(logoutDt);
        const approvedAt12 = formatDateTime12Hour(reviewedAt);

        if (attendance) {
          attendance.clock_in = loginDt;
          attendance.clock_out = logoutDt;
          attendance.working_minutes = workingMinutes;
          attendance.working_hours = workingHours;
          attendance.late_minutes = lateMinutes;
          attendance.late_duration = lateDuration;
          attendance.status = status;
          attendance.is_corrected = true;
          attendance.is_approved = true;
          await attendance.save({ transaction: t });
        } else {
          attendance = await Attendance.create(
            {
              employee_id: correction.employee_id,
              date: correction.attendance_date,
              clock_in: loginDt,
              clock_out: logoutDt,
              working_minutes: workingMinutes,
              working_hours: workingHours,
              late_minutes: lateMinutes,
              late_duration: lateDuration,
              status,
              is_corrected: true,
              is_approved: true,
            },
            { transaction: t }
          );
        }

        if (existingRows.length > 1) {
          await Attendance.destroy({
            where: {
              employee_id: correction.employee_id,
              date: correction.attendance_date,
              id: { [Op.ne]: attendance.id },
            },
            transaction: t,
          });
        }

        correction.attendance_id = attendance.id;
        correction.existing_login_time = originalClockIn12;
        correction.existing_logout_time = originalClockOut12;
        correction.requested_login_time = correctedClockIn12;
        correction.requested_logout_time = correctedClockOut12;
        await correction.save({ transaction: t });

        approvalMeta = {
          originalClockIn: originalClockIn12,
          originalClockOut: originalClockOut12,
          correctedClockIn: correctedClockIn12,
          correctedClockOut: correctedClockOut12,
          reason: correction.reason,
          adminName,
          approvedAt: approvedAt12,
          workingHours: formatWorkingDurationText(workingMinutes, workingHours),
          lateDuration,
          status,
        };

        await AttendanceLog.create(
          {
            attendance_id: attendance.id,
            employee_id: correction.employee_id,
            action: 'CORRECTION_APPLIED',
            timestamp: reviewedAt,
            metadata: JSON.stringify({ correctionId: correction.id, ...approvalMeta, oldState }),
          },
          { transaction: t }
        );

        await EmployeeHistory.create(
          {
            employee_id: correction.employee_id,
            event_type: 'AttendanceCorrection',
            title: `Attendance Corrected (${correction.attendance_date})`,
            description: `Approved by ${adminName} at ${approvedAt12}. Reason: ${correction.reason}`,
            old_value: `${originalClockIn12} - ${originalClockOut12}`,
            new_value: `${correctedClockIn12} - ${correctedClockOut12} (${status}, Working: ${formatWorkingDurationText(
              workingMinutes,
              workingHours
            )}, Late: ${lateDuration})`,
            performed_by: adminUserId,
          },
          { transaction: t }
        );
      } else {
        await correction.save({ transaction: t });
      }
    });

    await notificationService.notifyEmployee(
      correction.employee_id,
      'AttendanceCorrection',
      `Attendance Correction ${action}`,
      action === 'Approved'
        ? 'Your attendance correction has been approved and your attendance record has been updated successfully.'
        : `Your attendance correction for ${correction.attendance_date} was rejected. Reason: ${rejectionReason}`,
      '/employee/attendance-correction'
    );

    const empCorr = await Employee.findByPk(correction.employee_id, { attributes: ['full_name', 'branch_id'] });
    await notificationService.notifyAdmins(
      'AttendanceCorrection',
      action === 'Approved' ? 'Attendance Corrected' : 'Attendance Correction Rejected',
      `${empCorr?.full_name || 'Employee'}'s attendance correction for ${correction.attendance_date} was ${action.toLowerCase()} by ${adminName}.`,
      '/attendance',
      empCorr?.branch_id ?? null
    );

    await auditLogService.log({
      userId: adminUserId,
      action: `ATTENDANCE_CORRECTION_${action.toUpperCase()}`,
      entityType: 'AttendanceCorrection',
      entityId: correction.id,
      module: 'Attendance Correction',
      affectedRecord: `${empCorr?.full_name || 'Employee'} (${correction.attendance_date})`,
      branchId: empCorr?.branch_id ?? null,
      newValues: { status: action, rejectionReason, adminName, ...approvalMeta },
    });

    emitHrmsSync('attendance', `CORRECTION_${action.toUpperCase()}`, {
      employeeId: correction.employee_id,
      branchId: empCorr?.branch_id ?? null,
      date: correction.attendance_date,
    });
    return this.serializeCorrectionRecord(correction);
  }
}

export default new AttendanceCorrectionService();
