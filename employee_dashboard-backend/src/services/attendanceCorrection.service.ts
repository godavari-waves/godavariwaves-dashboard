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
  BranchTiming,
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
import { CorrectionEventTimes, getCorrectionTimingWindows, validateCorrectionTimes } from '../helpers/attendanceCorrection.helper';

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
      existing_morning_clock_in: normalize(plain.existing_morning_clock_in),
      requested_morning_clock_in: plain.requested_morning_clock_in ? formatTime12Hour(plain.requested_morning_clock_in) : '-',
      existing_afternoon_clock_in: normalize(plain.existing_afternoon_clock_in),
      requested_afternoon_clock_in: plain.requested_afternoon_clock_in ? formatTime12Hour(plain.requested_afternoon_clock_in) : '-',
      existing_afternoon_clock_out: normalize(plain.existing_afternoon_clock_out),
      requested_afternoon_clock_out: plain.requested_afternoon_clock_out ? formatTime12Hour(plain.requested_afternoon_clock_out) : '-',
      existing_evening_clock_out: normalize(plain.existing_evening_clock_out),
      requested_evening_clock_out: plain.requested_evening_clock_out ? formatTime12Hour(plain.requested_evening_clock_out) : '-',
      reviewed_at_formatted: formatDateTime12Hour(plain.reviewed_at),
    };
  }

  private parseEventDate(date: string, value?: string | null): Date | null {
    if (!value) return null;
    const parsed = toTime24HHMMSS(value);
    if (!parsed) throw new AppError('Invalid attendance event time format.', 422);
    return new Date(`${date}T${parsed}+05:30`);
  }

  private eventTimes(date: string, attendance: Attendance | null): CorrectionEventTimes {
    return {
      morningClockIn: attendance?.clock_in || null,
      afternoonClockIn: attendance?.afternoon_clock_in || null,
      afternoonClockOut: attendance?.afternoon_clock_out || null,
      eveningClockOut: attendance?.clock_out || null,
    };
  }

  public async submitCorrection(
    employeeId: number,
    userId: number,
    dto: {
      attendance_date: string;
      requested_login_time?: string;
      requested_logout_time?: string;
      requested_morning_clock_in?: string;
      requested_afternoon_clock_in?: string;
      requested_afternoon_clock_out?: string;
      requested_evening_clock_out?: string;
      reason: string;
    }
  ) {
    if (!dto.attendance_date || !dto.reason?.trim()) {
      throw new AppError('Attendance date, at least one corrected event, and reason are required.', 400);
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

    const employee = await Employee.findByPk(employeeId, { attributes: ['id', 'branch_id'] });
    const branchTiming = employee?.branch_id
      ? await BranchTiming.findOne({ where: { branch_id: employee.branch_id } })
      : null;
    if (!branchTiming) throw new AppError('Branch office timing is not configured for this employee.', 422);
    const requestedTimes: CorrectionEventTimes = {
      morningClockIn: this.parseEventDate(dto.attendance_date, dto.requested_morning_clock_in || dto.requested_login_time),
      afternoonClockIn: this.parseEventDate(dto.attendance_date, dto.requested_afternoon_clock_in),
      afternoonClockOut: this.parseEventDate(dto.attendance_date, dto.requested_afternoon_clock_out),
      eveningClockOut: this.parseEventDate(dto.attendance_date, dto.requested_evening_clock_out || dto.requested_logout_time),
    };
    if (!Object.values(requestedTimes).some(Boolean)) throw new AppError('At least one corrected event is required.', 400);
    validateCorrectionTimes(requestedTimes, getCorrectionTimingWindows(branchTiming), attendance?.shift_type === 'Afternoon');

    const requestedLogin12 = requestedTimes.morningClockIn ? formatTime12Hour(requestedTimes.morningClockIn) : null;
    const requestedLogout12 = requestedTimes.eveningClockOut ? formatTime12Hour(requestedTimes.eveningClockOut) : null;
    const existingTimes = this.eventTimes(dto.attendance_date, attendance);

    const correction = await AttendanceCorrection.create({
      employee_id: employeeId,
      attendance_id: attendance?.id || null,
      attendance_date: dto.attendance_date,
      existing_login_time: attendance?.clock_in ? formatTime12Hour(attendance.clock_in) : 'Not Recorded',
      requested_login_time: requestedLogin12,
      existing_logout_time: attendance?.clock_out ? formatTime12Hour(attendance.clock_out) : 'Not Recorded',
      requested_logout_time: requestedLogout12,
      existing_morning_clock_in: existingTimes.morningClockIn ? formatTime12Hour(existingTimes.morningClockIn) : 'Not Recorded',
      requested_morning_clock_in: requestedLogin12,
      existing_afternoon_clock_in: existingTimes.afternoonClockIn ? formatTime12Hour(existingTimes.afternoonClockIn) : 'Not Recorded',
      requested_afternoon_clock_in: requestedTimes.afternoonClockIn ? formatTime12Hour(requestedTimes.afternoonClockIn) : null,
      existing_afternoon_clock_out: existingTimes.afternoonClockOut ? formatTime12Hour(existingTimes.afternoonClockOut) : 'Not Recorded',
      requested_afternoon_clock_out: requestedTimes.afternoonClockOut ? formatTime12Hour(requestedTimes.afternoonClockOut) : null,
      existing_evening_clock_out: existingTimes.eveningClockOut ? formatTime12Hour(existingTimes.eveningClockOut) : 'Not Recorded',
      requested_evening_clock_out: requestedLogout12,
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
    const branchTiming = targetEmp?.branch_id
      ? await BranchTiming.findOne({ where: { branch_id: targetEmp.branch_id } })
      : null;
    if (!branchTiming) throw new AppError('Branch office timing is not configured for this employee.', 422);
    let approvalMeta: Record<string, unknown> = {};

    await sequelize.transaction(async (t) => {
      const reviewedAt = new Date();
      correction.status = action;
      correction.reviewed_by = adminUserId;
      correction.reviewed_at = reviewedAt;
      correction.rejection_reason = action === 'Rejected' ? rejectionReason!.trim() : null;

      if (action === 'Approved') {
        const existingRows = await Attendance.findAll({
          where: { employee_id: correction.employee_id, date: correction.attendance_date },
          order: [['id', 'ASC']],
          transaction: t,
        });
        const attendanceBefore = existingRows[0] || null;
        const correctedTimes: CorrectionEventTimes = {
          morningClockIn: this.parseEventDate(correction.attendance_date, correction.requested_morning_clock_in || correction.requested_login_time) || attendanceBefore?.clock_in || null,
          afternoonClockIn: this.parseEventDate(correction.attendance_date, correction.requested_afternoon_clock_in) || attendanceBefore?.afternoon_clock_in || null,
          afternoonClockOut: this.parseEventDate(correction.attendance_date, correction.requested_afternoon_clock_out) || attendanceBefore?.afternoon_clock_out || null,
          eveningClockOut: this.parseEventDate(correction.attendance_date, correction.requested_evening_clock_out || correction.requested_logout_time) || attendanceBefore?.clock_out || null,
        };
        validateCorrectionTimes(correctedTimes, getCorrectionTimingWindows(branchTiming), attendanceBefore?.shift_type === 'Afternoon');
        const startTime = correctedTimes.morningClockIn || correctedTimes.afternoonClockIn;
        const endTime = correctedTimes.eveningClockOut;
        if (!startTime || !endTime || endTime <= startTime) throw new AppError('Attendance correction must have a valid start and evening end time.', 422);
        const lateMinutes = correctedTimes.morningClockIn ? calculateLateMinutes(correctedTimes.morningClockIn, policy.startTime) : 0;
        const lateDuration = formatLateDuration(lateMinutes);
        const { workingMinutes, workingHours } = calculateWorkingDuration(startTime, endTime);
        const calculatedStatus = determineAttendanceStatus(
          lateMinutes,
          workingHours,
          policy.halfDayHours,
          policy.gracePeriodMinutes,
          policy.fullDayHours,
          workingMinutes
        );
        const shiftType = correctedTimes.morningClockIn ? 'Morning' : 'Afternoon';
        const status = correctedTimes.morningClockIn ? calculatedStatus : 'Present (Afternoon Shift)';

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
        const correctedClockIn12 = correctedTimes.morningClockIn ? formatTime12Hour(correctedTimes.morningClockIn) : 'Not Recorded';
        const correctedClockOut12 = correctedTimes.eveningClockOut ? formatTime12Hour(correctedTimes.eveningClockOut) : 'Not Recorded';
        const approvedAt12 = formatDateTime12Hour(reviewedAt);

        if (attendance) {
          attendance.clock_in = correctedTimes.morningClockIn;
          attendance.afternoon_clock_in = correctedTimes.afternoonClockIn;
          attendance.afternoon_clock_out = correctedTimes.afternoonClockOut;
          attendance.clock_out = correctedTimes.eveningClockOut;
          attendance.four_punch_day = Boolean(correctedTimes.morningClockIn && correctedTimes.afternoonClockIn && correctedTimes.afternoonClockOut && correctedTimes.eveningClockOut);
          attendance.shift_type = shiftType;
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
              clock_in: correctedTimes.morningClockIn,
              afternoon_clock_in: correctedTimes.afternoonClockIn,
              afternoon_clock_out: correctedTimes.afternoonClockOut,
              clock_out: correctedTimes.eveningClockOut,
              four_punch_day: Boolean(correctedTimes.morningClockIn && correctedTimes.afternoonClockIn && correctedTimes.afternoonClockOut && correctedTimes.eveningClockOut),
              shift_type: shiftType,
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
        correction.requested_morning_clock_in = correctedClockIn12;
        correction.requested_afternoon_clock_in = correctedTimes.afternoonClockIn ? formatTime12Hour(correctedTimes.afternoonClockIn) : null;
        correction.requested_afternoon_clock_out = correctedTimes.afternoonClockOut ? formatTime12Hour(correctedTimes.afternoonClockOut) : null;
        correction.requested_evening_clock_out = correctedClockOut12;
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
