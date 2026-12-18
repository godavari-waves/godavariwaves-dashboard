import { Op, UniqueConstraintError } from 'sequelize';
import ExcelJS from 'exceljs';
import {
  Attendance,
  AttendanceCorrection,
  AttendanceLog,
  Branch,
  BranchTiming,
  Department,
  Designation,
  Employee,
  EmployeeHistory,
  Holiday,
  LeaveRequest,
  LeaveType,
  Setting,
  User,
  WorkUpdate,
} from '../models';
import { AppError } from '../utils/appError.util';
import {
  formatDateDDMMMYYYY,
  formatDateDisplay,
  formatDateTime12Hour,
  formatDurationClock,
  formatGeneratedDateTime,
  formatTime12Hour,
  formatWorkingDurationText,
  getDateRange,
  getOfficeDateParts,
  getTodayDateString,
  isWeekend,
  parseTimeToMinutes,
  toTime24HHMMSS,
} from '../utils/dateUtils.util';
import {
  generateAttendancePdfBuffer,
  AttendancePdfRow,
  generateSuperAdminMonthlyAttendancePdfBuffer,
  SuperAdminMonthlyAttendancePdfRow,
} from '../utils/attendancePdf.util';
import {
  calculateLateMinutes,
  calculateSessionSeconds,
  calculateWorkingDuration,
  determineAttendanceStatus,
  determineClockInStatus,
  formatLateDuration,
} from '../helpers/attendanceCalculator.helper';
import { OFFICE_POLICY } from '../constants/officePolicy.constants';
import auditLogService from './auditLog.service';
import notificationService from './notification.service';
import emitHrmsSync from '../utils/syncEmitter.util';
import leaveService from './leave.service';
import { CorrectionEventTimes, getCorrectionTimingWindows, validateCorrectionTimes } from '../helpers/attendanceCorrection.helper';

export class AttendanceService {
  public async punch(employeeId: number, userId: number, event: unknown, ipAddress?: string, date?: unknown, notes?: string) {
    const now = new Date();
    const { dateStr, minutesOfDay } = getOfficeDateParts(now);
    const [employee, user] = await Promise.all([
      Employee.findByPk(employeeId, { attributes: ['id', 'branch_id'] }),
      User.findByPk(userId, { attributes: ['id', 'branch_id'] }),
    ]);
    const resolvedBranchId = employee?.branch_id ?? user?.branch_id ?? null;
    const branchTiming = resolvedBranchId
      ? await BranchTiming.findOne({ where: { branch_id: resolvedBranchId } })
      : null;
    if (!branchTiming) {
      throw new AppError('Branch office timing is not configured for this employee.', 422);
    }
    const officeStartMinutes = parseTimeToMinutes(branchTiming.office_start_time);
    const gracePeriodMinutes = Math.max(0, Number(branchTiming.grace_period_minutes || 0));
    const morningClockInDeadlineMinutes = officeStartMinutes + gracePeriodMinutes;
    const formatMinutes = (value: number): string => {
      const normalized = ((value % 1440) + 1440) % 1440;
      return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
    };
    const morningClockInDeadline = formatMinutes(morningClockInDeadlineMinutes);
    const schedule = {
      'morning-in': { opens: branchTiming.office_start_time, closes: morningClockInDeadline },
      'afternoon-in': { opens: branchTiming.morning_clock_out_start, closes: branchTiming.morning_clock_out_end },
      'afternoon-out': { opens: branchTiming.afternoon_clock_in_start, closes: branchTiming.afternoon_clock_in_end },
      'evening-out': { opens: branchTiming.afternoon_clock_out_start, closes: branchTiming.afternoon_clock_out_end },
    };
    if (typeof event !== 'string' || !Object.prototype.hasOwnProperty.call(schedule, event)) {
      throw new AppError('Select a valid attendance punch.', 400);
    }
    if (date !== undefined && date !== dateStr) {
      throw new AppError('You can only submit punches for today’s office date.', 400);
    }
    const [record, approvedLeave] = await Promise.all([
      Attendance.findOne({ where: { employee_id: employeeId, date: dateStr } }),
      LeaveRequest.findOne({
        where: {
          employee_id: employeeId,
          status: 'Approved',
          start_date: { [Op.lte]: dateStr },
          end_date: { [Op.gte]: dateStr },
        },
        include: [{ model: LeaveType, as: 'leaveType', attributes: ['name', 'code'] }],
      }),
    ]);
    const leaveType = approvedLeave?.get('leaveType') as { name?: string; code?: string } | undefined;
    const leaveDescription = `${leaveType?.name || ''} ${leaveType?.code || ''} ${approvedLeave?.reason || ''}`.toLowerCase();
    const isApprovedPartialMorningLeave = Boolean(
      approvedLeave &&
      Number(approvedLeave.total_days) > 0 &&
      Number(approvedLeave.total_days) < 1 &&
      !/(afternoon|second[ -]?half|\bpm\b)/i.test(leaveDescription)
    );
    const labels = {
      'morning-in': ['clock_in', 'Morning Clock-In'],
      'afternoon-in': ['afternoon_clock_in', 'Afternoon Clock-In'],
      'afternoon-out': ['afternoon_clock_out', 'Afternoon Clock-Out'],
      'evening-out': ['clock_out', 'Evening Clock-Out'],
    } as const;
    const [recordField, label] = labels[event as keyof typeof labels];
    const duplicate = () => new AppError(`You have already completed ${label}.`, 409);
    if (record?.[recordField]) throw duplicate();
    const { opens, closes } = schedule[event as keyof typeof schedule];
    if (minutesOfDay < parseTimeToMinutes(opens)) {
      throw new AppError(`This punch opens at ${opens} office time.`, 422);
    }
    if (closes && minutesOfDay > parseTimeToMinutes(closes)) {
      throw new AppError(`${label} closed at ${formatTime12Hour(closes)} office time.`, 422);
    }

    if (event === 'morning-in') {
      try {
        return await this.clockIn(employeeId, userId, ipAddress, notes, now);
      } catch (error) {
        if (error instanceof UniqueConstraintError) {
          throw duplicate();
        }
        throw error;
      }
    }
    if (event === 'evening-out') {
      return this.clockOut(employeeId, userId, ipAddress, notes, now);
    }

    if (event === 'afternoon-in' && !record?.clock_in) {
      if (approvedLeave && !isApprovedPartialMorningLeave) {
        throw new AppError('Afternoon Clock-In is not available during a full-day or afternoon leave.', 409);
      }
      if (record?.clock_out || record?.is_approved || record?.afternoon_clock_in) {
        throw new AppError('Attendance is closed for today.', 409);
      }
      const [updated] = record
        ? await Attendance.update({
            afternoon_clock_in: now,
            shift_type: 'Afternoon',
            status: 'Present (Afternoon Shift)',
            late_minutes: 0,
            late_duration: '0 Minutes',
            notes: notes || (isApprovedPartialMorningLeave
              ? 'Approved morning partial leave; afternoon attendance started.'
              : 'Morning Clock-In missed; afternoon shift started and flagged for review.'),
          }, { where: { id: record.id, clock_in: null, afternoon_clock_in: null, clock_out: null, is_approved: false } })
        : [0];
      const attendance = record
        ? updated
          ? await Attendance.findByPk(record.id)
          : null
        : await Attendance.create({
            employee_id: employeeId,
            date: dateStr,
            afternoon_clock_in: now,
            shift_type: 'Afternoon',
            four_punch_day: false,
            late_minutes: 0,
            late_duration: '0 Minutes',
            working_minutes: 0,
            working_hours: 0,
            status: 'Present (Afternoon Shift)',
            notes: notes || (isApprovedPartialMorningLeave
              ? 'Approved morning partial leave; afternoon attendance started.'
              : 'Morning Clock-In missed; afternoon shift started and flagged for review.'),
            is_corrected: false,
            is_approved: false,
          });
      if (!attendance) throw new AppError('Attendance has changed. Check your latest punches before trying again.', 409);
      emitHrmsSync('attendance', event, { employeeId, branchId: resolvedBranchId, date: dateStr, shiftType: 'Afternoon' });
      return this.getTodayAttendance(employeeId, now);
    }

    const field = event === 'afternoon-in' ? 'afternoon_clock_in' : 'afternoon_clock_out';
    const prerequisite = event === 'afternoon-in' ? 'clock_in' : 'afternoon_clock_in';
    const previous = event === 'afternoon-in' ? 'Morning Clock-In' : 'Afternoon Clock-In';
    if (record?.clock_out || record?.is_approved) throw new AppError('Attendance is closed for today.', 409);
    const sessionStart = record?.[prerequisite];
    if (!sessionStart || sessionStart > now || (event === 'afternoon-in' && !record?.clock_in)) {
      throw new AppError(`Complete ${previous} before ${label}.`, 409);
    }
    const [updated] = await Attendance.update({
      [field]: now, four_punch_day: true,
    }, {
      where: {
        employee_id: employeeId,
        date: dateStr,
        clock_out: null,
        is_approved: false,
        ...(record.clock_in ? { clock_in: record.clock_in } : { clock_in: null }),
        [prerequisite]: sessionStart,
        [field]: null,
      },
    });
    if (!updated) {
      const latest = await Attendance.findOne({ where: { employee_id: employeeId, date: dateStr } });
      if (latest?.[field]) throw duplicate();
      if (latest?.clock_out || latest?.is_approved) throw new AppError('Attendance is closed for today.', 409);
      throw new AppError('Attendance has changed. Check your latest punches before trying again.', 409);
    }
    emitHrmsSync('attendance', event, { employeeId, branchId: resolvedBranchId, date: dateStr });
    return this.getTodayAttendance(employeeId, now);
  }

  public async getOfficePolicySettings(branchId?: number | null) {
    if (branchId) {
      const bt = await BranchTiming.findOne({ where: { branch_id: branchId } });
      if (bt) {
        let weekendDays = OFFICE_POLICY.WEEKEND_DAYS;
        try {
          const parsed = JSON.parse(bt.weekend_days);
          if (Array.isArray(parsed)) weekendDays = parsed;
        } catch {
          // keep default
        }
        return {
          startTime: bt.office_start_time || OFFICE_POLICY.START_TIME,
          endTime: bt.office_end_time || OFFICE_POLICY.END_TIME,
          gracePeriodMinutes: Number(bt.grace_period_minutes ?? OFFICE_POLICY.GRACE_PERIOD_MINUTES),
          lateMarkTime: bt.late_mark_time || OFFICE_POLICY.LATE_THRESHOLD_TIME,
          halfDayHours: Number(bt.half_day_hours ?? OFFICE_POLICY.HALF_DAY_HOURS),
          fullDayHours: Number(bt.full_day_hours ?? OFFICE_POLICY.FULL_DAY_HOURS),
          absentTime: bt.absent_time || OFFICE_POLICY.AUTO_ABSENT_TIME,
          weekendDays,
        };
      }
    }

    const rows = await Setting.findAll({ where: { group: 'office_policy' } });
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const parsedHalf = parseFloat(map.get('half_day_hours') || String(OFFICE_POLICY.HALF_DAY_HOURS));
    const parsedFull = parseFloat(map.get('full_day_hours') || String(OFFICE_POLICY.FULL_DAY_HOURS));
    return {
      startTime: map.get('office_start_time') || OFFICE_POLICY.START_TIME,
      endTime: map.get('office_end_time') || OFFICE_POLICY.END_TIME,
      gracePeriodMinutes: parseInt(map.get('grace_period_minutes') || String(OFFICE_POLICY.GRACE_PERIOD_MINUTES), 10),
      lateMarkTime: map.get('late_threshold_time') || OFFICE_POLICY.LATE_THRESHOLD_TIME,
      halfDayHours: !Number.isNaN(parsedHalf) && parsedHalf !== 4 ? parsedHalf : OFFICE_POLICY.HALF_DAY_HOURS,
      fullDayHours: !Number.isNaN(parsedFull) && parsedFull !== 8 ? parsedFull : OFFICE_POLICY.FULL_DAY_HOURS,
      absentTime: map.get('auto_absent_time') || OFFICE_POLICY.AUTO_ABSENT_TIME,
      weekendDays: OFFICE_POLICY.WEEKEND_DAYS,
    };
  }

  /**
   * Ensure every serialized Attendance record always carries non-null late_minutes
   * and non-empty formatted late_duration (recomputed in office timezone if stale).
   */
  public serializeAttendanceRecord(
    record: Attendance | null,
    policy?: { startTime: string; gracePeriodMinutes: number; halfDayHours: number; fullDayHours?: number },
    liveNow?: Date
  ): Record<string, unknown> | null {
    if (!record) return null;
    const raw = record.toJSON() as unknown as Record<string, unknown>;
    const startTime = policy?.startTime || OFFICE_POLICY.START_TIME;
    const gracePeriod = policy?.gracePeriodMinutes ?? OFFICE_POLICY.GRACE_PERIOD_MINUTES;
    const halfDayHours = policy?.halfDayHours ?? OFFICE_POLICY.HALF_DAY_HOURS;
    const fullDayHours = policy?.fullDayHours ?? OFFICE_POLICY.FULL_DAY_HOURS;

    let lateMinutes = Math.max(0, Number(raw.late_minutes || 0));
    let workingMinutes = Math.max(0, Number(raw.working_minutes || 0));
    let workingHours = Number(raw.working_hours || 0);
    let status = String(raw.status || 'Not Checked In');

    const workingStart = record.clock_in || record.afternoon_clock_in || null;
    if (workingStart) {
      const workingStartDate = new Date(String(workingStart));
      if (!isNaN(workingStartDate.getTime())) {
        if (record.clock_in) {
          const computedLate = calculateLateMinutes(workingStartDate, startTime);
          if (!raw.is_corrected && (lateMinutes === 0 || computedLate !== lateMinutes)) {
            lateMinutes = computedLate;
          }
        }
        if (raw.clock_out) {
          const clockOutDate = new Date(String(raw.clock_out));
          if (!raw.is_corrected && !isNaN(clockOutDate.getTime())) {
            const dur = calculateWorkingDuration(workingStartDate, clockOutDate);
            workingMinutes = dur.workingMinutes;
            workingHours = dur.workingHours;
          }
          if (!raw.is_corrected && record.clock_in) {
            status = determineAttendanceStatus(
              lateMinutes,
              workingHours,
              halfDayHours,
              gracePeriod,
              fullDayHours,
              workingMinutes
            );
          }
        } else if (!raw.is_corrected && record.clock_in) {
          status = determineClockInStatus(lateMinutes, gracePeriod);
        }
      }
    }

    const lateDuration = formatLateDuration(lateMinutes);
    const morningSeconds = record.morning_session_seconds ?? null;
    const afternoonSeconds = record.afternoon_session_seconds ?? null;
    const workingSeconds = !record.is_corrected && workingStart && record.clock_out
      ? calculateSessionSeconds(workingStart, record.clock_out)
      : !record.clock_out && !record.is_corrected && workingStart && liveNow
      ? calculateSessionSeconds(workingStart, liveNow)
      : workingMinutes * 60;
    if (!record.clock_out && !record.is_corrected && liveNow) {
      workingMinutes = Math.floor(workingSeconds / 60);
      workingHours = Number((workingMinutes / 60).toFixed(2));
    }
    const workingDuration = formatWorkingDurationText(workingMinutes, workingHours);
    return {
      ...raw,
      clock_in_formatted: raw.clock_in ? formatTime12Hour(raw.clock_in as Date | string) : '-',
      clock_out_formatted: raw.clock_out ? formatTime12Hour(raw.clock_out as Date | string) : '-',
      late_minutes: lateMinutes,
      late_duration: lateDuration,
      working_minutes: workingMinutes,
      working_hours: workingHours,
      working_duration: workingDuration,
      morning_session_minutes: morningSeconds == null ? null : Math.floor(morningSeconds / 60),
      afternoon_session_minutes: afternoonSeconds == null ? null : Math.floor(afternoonSeconds / 60),
      working_seconds: workingSeconds,
      status,
    };
  }

  public async clockIn(employeeId: number, userId: number, ipAddress?: string, notes?: string, punchTime?: Date) {
    const today = getTodayDateString(punchTime);
    const existing = await Attendance.findOne({ where: { employee_id: employeeId, date: today } });
    if (existing && existing.clock_in) {
      throw new AppError(punchTime
        ? 'You have already completed Morning Clock-In.'
        : 'You have already clocked in today. Duplicate clock-in is not allowed.', 409);
    }

    const emp = await Employee.findByPk(employeeId);
    const now = punchTime ?? new Date();
    const policy = await this.getOfficePolicySettings(emp?.branch_id ?? null);
    const branchTiming = emp?.branch_id
      ? await BranchTiming.findOne({ where: { branch_id: emp.branch_id } })
      : null;
    if (!branchTiming) {
      throw new AppError('Branch office timing is not configured for this employee.', 422);
    }
    const officeStartMinutes = parseTimeToMinutes(branchTiming.office_start_time);
    const gracePeriodMinutes = Math.max(0, Number(branchTiming.grace_period_minutes || 0));
    const clockInDeadlineMinutes = officeStartMinutes + gracePeriodMinutes;
    const currentMinutes = getOfficeDateParts(now).minutesOfDay;
    const formatMinutes = (value: number): string => {
      const normalized = ((value % 1440) + 1440) % 1440;
      return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
    };
    if (currentMinutes < officeStartMinutes) {
      throw new AppError(`Morning Clock-In opens at ${formatTime12Hour(branchTiming.office_start_time)} office time.`, 422);
    }
    if (currentMinutes > clockInDeadlineMinutes) {
      throw new AppError(`Morning Clock-In closed at ${formatTime12Hour(formatMinutes(clockInDeadlineMinutes))} office time.`, 422);
    }
    const lateMinutes = calculateLateMinutes(now, policy.startTime);
    const lateDuration = formatLateDuration(lateMinutes);
    const status = determineClockInStatus(lateMinutes, policy.gracePeriodMinutes);

    let attendance: Attendance;
    if (existing) {
      const [updated] = await Attendance.update({
        clock_in: now,
        late_minutes: lateMinutes,
        late_duration: lateDuration,
        status,
        ...(notes ? { notes } : {}),
        ...(punchTime ? { four_punch_day: true } : {}),
      }, {
        where: {
          id: existing.id,
          clock_in: null,
          ...(punchTime ? { clock_out: null, is_approved: false } : {}),
        },
      });
      if (!updated) throw new AppError('Attendance is already recorded or closed.', 409);
      await existing.reload();
      attendance = existing;
    } else {
      attendance = await Attendance.create({
        employee_id: employeeId,
        date: today,
        clock_in: now,
        four_punch_day: Boolean(punchTime),
        late_minutes: lateMinutes,
        late_duration: lateDuration,
        working_minutes: 0,
        working_hours: 0,
        status,
        notes: notes || null,
        is_corrected: false,
        is_approved: false,
      });
    }

    await AttendanceLog.create({
      attendance_id: attendance.id,
      employee_id: employeeId,
      action: 'CLOCK_IN',
      timestamp: now,
      ip_address: ipAddress || null,
      metadata: JSON.stringify({ lateMinutes, status }),
    });

    await auditLogService.log({
      userId,
      action: 'CLOCK_IN',
      entityType: 'Attendance',
      entityId: attendance.id,
      module: 'Attendance',
      affectedRecord: `${emp?.full_name || 'Employee'} (${today})`,
      branchId: emp?.branch_id ?? null,
      newValues: { date: today, clock_in: now.toISOString(), status, lateMinutes },
      ipAddress,
    });

    const timeStr = formatTime12Hour(now);

    await EmployeeHistory.create({
      employee_id: employeeId,
      event_type: 'ClockIn',
      title: status === 'Late' ? 'Clock In (Late Arrival)' : 'Clock In (Present)',
      description:
        lateMinutes > 0
          ? `Clocked in at ${timeStr} (${lateDuration} late, Status: ${status})`
          : `Clocked in on time at ${timeStr}`,
      new_value: status,
      performed_by: userId,
    });

    await notificationService.notifyEmployee(
      employeeId,
      'Attendance',
      'Clock In Recorded',
      status === 'Late'
        ? `You clocked in at ${timeStr}. Status: Late (${lateDuration}).`
        : lateMinutes > 0
        ? `You clocked in at ${timeStr}. Status: Present (${lateDuration} late within grace period).`
        : `You clocked in at ${timeStr}. Status: Present.`,
      '/employee/attendance'
    );

    if (status === 'Late') {
      await notificationService.notifyAdmins(
        'Attendance',
        'Late Arrival Alert',
        `${emp?.full_name || 'An employee'} clocked in late at ${timeStr} (Late Duration: ${lateDuration}).`,
        '/attendance',
        emp?.branch_id ?? null
      );
    } else {
      await notificationService.notifyAdmins(
        'Attendance',
        'Employee Clock In',
        `${emp?.full_name || 'An employee'} clocked in at ${timeStr}${lateMinutes > 0 ? ` (${lateDuration} late, within grace period)` : ''}.`,
        '/attendance',
        emp?.branch_id ?? null
      );
    }

    emitHrmsSync('attendance', 'CLOCK_IN', {
      employeeId,
      branchId: emp?.branch_id ?? null,
      date: today,
      status,
      lateMinutes,
      lateDuration,
    });
    return this.serializeAttendanceRecord(attendance, policy, now);
  }

  public async clockOut(employeeId: number, userId: number, ipAddress?: string, notes?: string, punchTime?: Date) {
    const today = getTodayDateString(punchTime);
    const attendance = await Attendance.findOne({ where: { employee_id: employeeId, date: today } });
    const workingStart = attendance?.clock_in || attendance?.afternoon_clock_in || null;
    if (!attendance || !workingStart) {
      throw new AppError('Cannot clock out without clocking in first.', 400);
    }
    if (attendance.clock_out) {
      throw new AppError('You have already clocked out for today.', 409);
    }
    if (attendance.is_approved) {
      throw new AppError('Approved attendance records cannot be modified directly.', 403);
    }
    if (attendance.four_punch_day && !punchTime) {
      throw new AppError('Complete the remaining punches from Today’s Attendance on your dashboard.', 409);
    }
    if (punchTime && (!attendance.afternoon_clock_in || !attendance.afternoon_clock_out || attendance.afternoon_clock_out > punchTime)) {
      throw new AppError('Record Afternoon Clock-Out before Evening Clock-Out.', 409);
    }

    // Rule 1: Mandatory Daily Work Update check before clocking out
    const workUpdate = await WorkUpdate.findOne({
      where: {
        employee_id: employeeId,
        work_date: today,
      },
    });
    if (
      !workUpdate ||
      !workUpdate.work_description?.trim() ||
      workUpdate.progress === null ||
      workUpdate.progress === undefined ||
      Number.isNaN(Number(workUpdate.progress))
    ) {
      throw new AppError(
        'Mandatory Logout Policy: You must submit your Daily Work Update (Work Completed Today and Progress Percentage) before clocking out.',
        422
      );
    }

    const emp = await Employee.findByPk(employeeId);
    const now = punchTime ?? new Date();
    const policy = await this.getOfficePolicySettings(emp?.branch_id ?? null);
    const workingMinutes = calculateWorkingDuration(workingStart, now).workingMinutes;
    const workingHours = Number((workingMinutes / 60).toFixed(2));
    const status = attendance.shift_type === 'Afternoon'
      ? 'Present (Afternoon Shift)'
      : determineAttendanceStatus(
          attendance.late_minutes,
          workingHours,
          policy.halfDayHours,
          policy.gracePeriodMinutes,
          policy.fullDayHours,
          workingMinutes
        );
    const workingDurationText = formatWorkingDurationText(workingMinutes, workingHours);

    const [updated] = await Attendance.update({
      clock_out: now,
      working_minutes: workingMinutes,
      working_hours: workingHours,
      status,
      ...(notes ? { notes } : {}),
    }, {
      where: {
        id: attendance.id, clock_in: attendance.clock_in, clock_out: null, is_approved: false,
        ...(punchTime
          ? { afternoon_clock_in: attendance.afternoon_clock_in, afternoon_clock_out: attendance.afternoon_clock_out }
          : { four_punch_day: false }),
      },
    });
    if (!updated) throw new AppError('Attendance has changed. Check your latest punches before trying again.', 409);
    await attendance.reload();

    await AttendanceLog.create({
      attendance_id: attendance.id,
      employee_id: employeeId,
      action: 'CLOCK_OUT',
      timestamp: now,
      ip_address: ipAddress || null,
      metadata: JSON.stringify({ workingMinutes, workingHours, status }),
    });

    await auditLogService.log({
      userId,
      action: 'CLOCK_OUT',
      entityType: 'Attendance',
      entityId: attendance.id,
      module: 'Attendance',
      affectedRecord: `${emp?.full_name || 'Employee'} (${today})`,
      branchId: emp?.branch_id ?? null,
      newValues: { date: today, clock_out: now.toISOString(), workingHours, status },
      ipAddress,
    });

    const outTimeStr = formatTime12Hour(now);

    await EmployeeHistory.create({
      employee_id: employeeId,
      event_type: 'ClockOut',
      title: 'Clock Out Recorded',
      description: `Clocked out at ${outTimeStr} (${workingDurationText} worked, Status: ${status})`,
      new_value: `${workingDurationText} (${status})`,
      performed_by: userId,
    });

    await Promise.all([
      notificationService.notifyEmployee(
        employeeId,
        'Attendance',
        'Clock Out Recorded',
        `You clocked out at ${outTimeStr}. Working Hours: ${workingDurationText}. Status: ${status}.`,
        '/employee/attendance'
      ),
      notificationService.notifyAdmins(
        'Attendance',
        'Employee Clock Out',
        `${emp?.full_name || 'An employee'} clocked out at ${outTimeStr} (${workingDurationText} worked, Status: ${status}).`,
        '/attendance',
        emp?.branch_id ?? null
      ),
    ]);

    emitHrmsSync('attendance', 'CLOCK_OUT', {
      employeeId,
      branchId: emp?.branch_id ?? null,
      date: today,
      status,
      workingHours,
      workingMinutes,
    });
    return this.serializeAttendanceRecord(attendance, policy);
  }

  public async getTodayAttendance(employeeId: number, now?: Date) {
    const today = getTodayDateString(now);
    const liveNow = now ?? new Date();
    const emp = await Employee.findByPk(employeeId, { attributes: ['branch_id'] });
    const [record, policy] = await Promise.all([
      Attendance.findOne({ where: { employee_id: employeeId, date: today } }),
      this.getOfficePolicySettings(emp?.branch_id ?? null),
    ]);
    return this.serializeAttendanceRecord(record, policy, liveNow);
  }

  public async getHistory(
    employeeId: number,
    filters: { startDate?: string; endDate?: string; status?: string; page?: number; limit?: number }
  ) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const where: Record<string, unknown> = { employee_id: employeeId };

    if (filters.status && filters.status !== 'All') where.status = filters.status;
    if (filters.startDate || filters.endDate) {
      const dateFilter: Record<symbol, string> = {};
      if (filters.startDate) dateFilter[Op.gte] = filters.startDate;
      if (filters.endDate) dateFilter[Op.lte] = filters.endDate;
      where.date = dateFilter;
    }

    const [{ rows, count }, policy] = await Promise.all([
      Attendance.findAndCountAll({
        where,
        order: [['date', 'DESC']],
        offset: (page - 1) * limit,
        limit,
      }),
      this.getOfficePolicySettings(),
    ]);

    return {
      records: rows.map((r) => this.serializeAttendanceRecord(r, policy)),
      pagination: { total: count, page, limit, totalPages: Math.ceil(count / limit) },
    };
  }

  public async getMonthlyAttendance(employeeId: number, year: number, month: number) {
    const m = String(month).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    const startDate = `${year}-${m}-01`;
    const endDate = `${year}-${m}-${String(lastDay).padStart(2, '0')}`;

    const [rawRecords, policy] = await Promise.all([
      Attendance.findAll({
        where: {
          employee_id: employeeId,
          date: { [Op.between]: [startDate, endDate] },
        },
        order: [['date', 'ASC']],
      }),
      this.getOfficePolicySettings(),
    ]);
    const records = rawRecords
      .map((r) => this.serializeAttendanceRecord(r, policy))
      .filter((r): r is Record<string, unknown> => Boolean(r));

    const summary = {
      present: records.filter((r) => r.status === 'Present').length,
      late: records.filter((r) => r.status === 'Late').length,
      halfDay: records.filter((r) => r.status === 'Half Day').length,
      absent: records.filter((r) => r.status === 'Absent').length,
      onLeave: records.filter((r) => r.status === 'On Leave').length,
      totalWorkingHours: Number(
        records.reduce((acc, r) => acc + Number(r.working_hours || 0), 0).toFixed(2)
      ),
      totalLateMinutes: records.reduce((acc, r) => acc + Number(r.late_minutes || 0), 0),
    };

    return { year, month, startDate, endDate, records, summary };
  }

  public async getSummary(employeeId: number) {
    const now = new Date();
    const monthly = await this.getMonthlyAttendance(employeeId, now.getFullYear(), now.getMonth() + 1);
    const today = await this.getTodayAttendance(employeeId);
    return { today, monthlySummary: monthly.summary };
  }

  public async exportAttendanceExcel(employeeId: number, startDate?: string, endDate?: string): Promise<Buffer> {
    const where: Record<string, unknown> = { employee_id: employeeId };
    if (startDate && endDate) {
      where.date = { [Op.between]: [startDate, endDate] };
    }
    const [employee, records] = await Promise.all([
      Employee.findByPk(employeeId),
      Attendance.findAll({ where, order: [['date', 'DESC']] }),
    ]);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Attendance History');

    sheet.columns = [
      { header: 'Employee ID', key: 'code', width: 16 },
      { header: 'Employee Name', key: 'name', width: 24 },
      { header: 'Date', key: 'date', width: 18 },
      { header: 'Clock In', key: 'clockIn', width: 16 },
      { header: 'Clock Out', key: 'clockOut', width: 16 },
      { header: 'Working Hours', key: 'hours', width: 18 },
      { header: 'Late Duration', key: 'late', width: 22 },
      { header: 'Status', key: 'status', width: 16 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

    for (const r of records) {
      const computedMinutes =
        r.four_punch_day || Number(r.working_minutes || 0) > 0
          ? Number(r.working_minutes)
          : r.clock_in && r.clock_out
          ? Math.max(0, Math.round((new Date(r.clock_out).getTime() - new Date(r.clock_in).getTime()) / 60000))
          : Math.round(Number(r.working_hours || 0) * 60);

      const workingDisplay =
        r.clock_in && !r.clock_out
          ? 'In Progress'
          : formatWorkingDurationText(computedMinutes, Number(r.working_hours || 0));

      const row = sheet.addRow({
        code: employee?.employee_code || '',
        name: employee?.full_name || '',
        date: formatDateDisplay(r.date),
        clockIn: formatTime12Hour(r.clock_in),
        clockOut: formatTime12Hour(r.clock_out),
        hours: workingDisplay,
        late: formatLateDuration(Number(r.late_minutes || 0)),
        status: r.status,
      });
      row.getCell('date').numFmt = '@';
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  public async exportAdminAttendanceExcel(rows: Array<{
    date: string;
    employeeId: string;
    employeeName: string;
    department: string;
    designation: string;
    loginTime?: string | null;
    logoutTime?: string | null;
    workingMinutes?: number;
    lateMinutes?: number;
    status: string;
  }>): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Attendance Report');

    sheet.columns = [
      { header: 'Date', key: 'date', width: 18 },
      { header: 'Employee ID', key: 'employeeId', width: 16 },
      { header: 'Employee Name', key: 'employeeName', width: 24 },
      { header: 'Department', key: 'department', width: 22 },
      { header: 'Designation', key: 'designation', width: 22 },
      { header: 'Clock In', key: 'loginTime', width: 16 },
      { header: 'Clock Out', key: 'logoutTime', width: 16 },
      { header: 'Working Hours', key: 'workingHours', width: 18 },
      { header: 'Late Duration', key: 'lateDuration', width: 22 },
      { header: 'Status', key: 'status', width: 16 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };

    for (const r of rows) {
      const workingDisplay =
        r.loginTime && !r.logoutTime && r.status !== 'Absent'
          ? 'In Progress'
          : formatWorkingDurationText(Number(r.workingMinutes || 0), 0);

      const added = sheet.addRow({
        date: formatDateDisplay(r.date),
        employeeId: r.employeeId || '-',
        employeeName: r.employeeName || '-',
        department: r.department || '-',
        designation: r.designation || '-',
        loginTime: formatTime12Hour(r.loginTime),
        logoutTime: formatTime12Hour(r.logoutTime),
        workingHours: workingDisplay,
        lateDuration: formatLateDuration(Number(r.lateMinutes || 0)),
        status: r.status || '-',
      });
      added.getCell('date').numFmt = '@';
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }

  public async adminListAttendance(filters: {
    date?: string;
    startDate?: string;
    endDate?: string;
    departmentId?: number;
    branchId?: number | null;
    status?: string;
    employeeId?: number;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(filters.limit) || 100));
    const where: Record<string, unknown> = {};

    if (filters.date) where.date = filters.date;
    else if (filters.startDate && filters.endDate) {
      where.date = { [Op.between]: [filters.startDate, filters.endDate] };
    }
    if (filters.status && filters.status !== 'All') where.status = filters.status;
    if (filters.employeeId) where.employee_id = filters.employeeId;

    const empWhere: Record<string, unknown> = { is_deleted: false };
    if (filters.departmentId) empWhere.department_id = filters.departmentId;
    if (filters.branchId) empWhere.branch_id = filters.branchId;

    const [{ rows, count }, policy] = await Promise.all([
      Attendance.findAndCountAll({
        where,
        include: [
          {
            model: Employee,
            as: 'employee',
            where: empWhere,
            attributes: ['id', 'employee_code', 'full_name', 'department_id', 'branch_id', 'profile_picture'],
            include: [{ model: Department, as: 'department', attributes: ['id', 'name'] }],
          },
        ],
        order: [['date', 'DESC'], ['createdAt', 'DESC']],
        offset: (page - 1) * limit,
        limit,
      }),
      this.getOfficePolicySettings(filters.branchId ?? null),
    ]);

    return {
      records: rows.map((r) => this.serializeAttendanceRecord(r, policy)),
      pagination: { total: count, page, limit, totalPages: Math.ceil(count / limit) },
    };
  }

  public async getCorrectionTiming(employeeId: number, branchIdScope?: number | null) {
    const employee = await Employee.findByPk(employeeId, { attributes: ['id', 'branch_id'] });
    if (!employee) throw new AppError('Employee not found.', 404);
    if (branchIdScope && Number(employee.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot view timing for an employee from another branch.', 403);
    }
    if (!employee.branch_id) {
      throw new AppError('Branch office timing is not configured for this employee.', 422);
    }
    const branchTiming = await BranchTiming.findOne({ where: { branch_id: employee.branch_id } });
    if (!branchTiming) throw new AppError('Branch office timing is not configured for this employee.', 422);
    return getCorrectionTimingWindows(branchTiming);
  }

  public async adminDirectCorrect(
    adminUserId: number,
    data: {
      employeeId: number;
      date: string;
      loginTime?: string | null;
      logoutTime?: string | null;
      morningClockIn?: string | null;
      afternoonClockIn?: string | null;
      afternoonClockOut?: string | null;
      eveningClockOut?: string | null;
      reason: string;
    },
    branchIdScope?: number | null
  ) {
    const { employeeId, date, loginTime, logoutTime, morningClockIn, afternoonClockIn, afternoonClockOut, eveningClockOut, reason } = data;
    if (!employeeId || !date) {
      throw new AppError('Employee ID and date are required.', 400);
    }

    const employee = await Employee.findByPk(employeeId);
    if (!employee) throw new AppError('Employee not found.', 404);
    if (branchIdScope && Number(employee.branch_id) !== Number(branchIdScope)) {
      throw new AppError('Forbidden: Cannot modify attendance for an employee from another branch.', 403);
    }

    const parseTime = (value?: string | null): Date | null => {
      if (!value) return null;
      const cleanTime = toTime24HHMMSS(value);
      if (!cleanTime) throw new AppError('Invalid attendance event time format.', 400);
      const parsed = new Date(`${date}T${cleanTime}+05:30`);
      if (isNaN(parsed.getTime())) throw new AppError('Invalid attendance event time format.', 400);
      return parsed;
    };

    const policy = await this.getOfficePolicySettings(employee.branch_id ?? null);
    const branchTiming = employee.branch_id ? await BranchTiming.findOne({ where: { branch_id: employee.branch_id } }) : null;
    if (!branchTiming) throw new AppError('Branch office timing is not configured for this employee.', 422);
    const existingRows = await Attendance.findAll({ where: { employee_id: employeeId, date }, order: [['id', 'ASC']] });
    const existing = existingRows[0] || null;
    const times: CorrectionEventTimes = {
      morningClockIn: parseTime(morningClockIn || loginTime) || existing?.clock_in || null,
      afternoonClockIn: parseTime(afternoonClockIn) || existing?.afternoon_clock_in || null,
      afternoonClockOut: parseTime(afternoonClockOut) || existing?.afternoon_clock_out || null,
      eveningClockOut: parseTime(eveningClockOut || logoutTime) || existing?.clock_out || null,
    };
    validateCorrectionTimes(times, getCorrectionTimingWindows(branchTiming), existing?.shift_type === 'Afternoon');
    const clockIn = times.morningClockIn || times.afternoonClockIn;
    const clockOut = times.eveningClockOut;
    let lateMinutes = 0;
    let workingMinutes = 0;
    let workingHours = 0;
    let status: 'Present' | 'Present (Afternoon Shift)' | 'Late' | 'Half Day' | 'Absent' = 'Absent';

    if (clockIn) {
      lateMinutes = calculateLateMinutes(clockIn, policy.startTime);
      if (clockOut) {
        const duration = calculateWorkingDuration(clockIn, clockOut);
        workingMinutes = duration.workingMinutes;
        workingHours = duration.workingHours;
        status = determineAttendanceStatus(
          lateMinutes,
          workingHours,
          policy.halfDayHours,
          policy.gracePeriodMinutes,
          policy.fullDayHours,
          workingMinutes
        );
      } else {
        status = determineClockInStatus(lateMinutes, policy.gracePeriodMinutes);
      }
    }

    const lateDuration = formatLateDuration(lateMinutes);
    let record = existingRows[0] || null;
    const oldState = record ? record.toJSON() : null;

    if (record) {
      record.clock_in = clockIn;
      record.afternoon_clock_in = times.afternoonClockIn;
      record.afternoon_clock_out = times.afternoonClockOut;
      record.clock_out = clockOut;
      record.shift_type = times.morningClockIn ? 'Morning' : 'Afternoon';
      if (!times.morningClockIn) status = 'Present (Afternoon Shift)';
      record.late_minutes = lateMinutes;
      record.late_duration = lateDuration;
      record.working_minutes = workingMinutes;
      record.working_hours = workingHours;
      record.status = status;
      record.is_corrected = true;
      record.is_approved = true;
      record.notes = reason ? `Admin correction: ${reason}` : record.notes;
      await record.save();
    } else {
      record = await Attendance.create({
        employee_id: employeeId,
        date,
        clock_in: clockIn,
        afternoon_clock_in: times.afternoonClockIn,
        afternoon_clock_out: times.afternoonClockOut,
        clock_out: clockOut,
        shift_type: times.morningClockIn ? 'Morning' : 'Afternoon',
        late_minutes: lateMinutes,
        late_duration: lateDuration,
        working_minutes: workingMinutes,
        working_hours: workingHours,
        status,
        is_corrected: true,
        is_approved: true,
        notes: reason ? `Admin correction: ${reason}` : null,
      });
    }

    if (existingRows.length > 1) {
      await Attendance.destroy({
        where: { employee_id: employeeId, date, id: { [Op.ne]: record.id } },
      });
    }

    const [adminEmp, adminUser] = await Promise.all([
      Employee.findOne({ where: { user_id: adminUserId }, attributes: ['full_name'] }),
      User.findByPk(adminUserId, { attributes: ['email'] }),
    ]);
    const adminName = adminEmp?.full_name || adminUser?.email || 'Admin';
    const approvedAt = new Date();
    const approvedAt12 = formatDateTime12Hour(approvedAt);
    const originalClockIn12 = oldState?.clock_in ? formatTime12Hour(oldState.clock_in) : 'Not Recorded';
    const originalClockOut12 = oldState?.clock_out ? formatTime12Hour(oldState.clock_out) : 'Not Recorded';
    const correctedClockIn12 = clockIn ? formatTime12Hour(clockIn) : 'Not Recorded';
    const correctedClockOut12 = clockOut ? formatTime12Hour(clockOut) : 'Not Recorded';
    const workingDurationText = formatWorkingDurationText(workingMinutes, workingHours);

    await AttendanceLog.create({
      attendance_id: record.id,
      employee_id: employeeId,
      action: 'CORRECTION_APPLIED',
      timestamp: approvedAt,
      metadata: JSON.stringify({
        adminUserId,
        adminName,
        approvedAt: approvedAt12,
        reason,
        originalClockIn: originalClockIn12,
        originalClockOut: originalClockOut12,
        correctedClockIn: correctedClockIn12,
        correctedClockOut: correctedClockOut12,
        workingHours: workingDurationText,
        lateDuration,
        status,
        oldState,
      }),
    });

    await EmployeeHistory.create({
      employee_id: employeeId,
      event_type: 'AttendanceCorrection',
      title: `Attendance Corrected (${date})`,
      description: `Updated by ${adminName} at ${approvedAt12}. Reason: ${reason || 'Admin correction'}`,
      old_value: `${originalClockIn12} - ${originalClockOut12}`,
      new_value: `${correctedClockIn12} - ${correctedClockOut12} (${status}, Working: ${workingDurationText}, Late: ${lateDuration})`,
      performed_by: adminUserId,
    });

    await notificationService.notifyEmployee(
      employeeId,
      'AttendanceCorrection',
      'Attendance Correction Approved',
      'Your attendance correction has been approved and your attendance record has been updated successfully.',
      '/employee/attendance-correction'
    );

    await notificationService.notifyAdmins(
      'Attendance',
      'Attendance Corrected',
      `${employee.full_name}'s attendance for ${date} was updated by ${adminName} (${correctedClockIn12} - ${correctedClockOut12}).`,
      '/attendance',
      employee.branch_id ?? null
    );

    await auditLogService.log({
      userId: adminUserId,
      action: 'ADMIN_ATTENDANCE_CORRECTION',
      entityType: 'Attendance',
      entityId: record.id,
      module: 'Attendance',
      affectedRecord: `${employee.full_name} (${date})`,
      branchId: employee.branch_id ?? null,
      newValues: {
        date,
        originalClockIn: originalClockIn12,
        originalClockOut: originalClockOut12,
        correctedClockIn: correctedClockIn12,
        correctedClockOut: correctedClockOut12,
        status,
        lateDuration,
        workingHours: workingDurationText,
        reason,
        adminName,
        approvedAt: approvedAt12,
      },
    });

    emitHrmsSync('attendance', 'CORRECTED', {
      employeeId,
      branchId: employee.branch_id ?? null,
      date,
      status,
      lateMinutes,
      lateDuration,
    });
    return this.serializeAttendanceRecord(record, policy);
  }

  public async buildAdminAttendanceReport(filters: {
    branchId?: number | null;
    date?: string;
    startDate?: string;
    endDate?: string;
    dateRangeLabel?: string;
    department?: string;
    designation?: string;
    status?: string;
    search?: string;
    reportType?: string;
    activeSummary?: string;
  }) {
    const today = getTodayDateString();
    let startDate = (filters.startDate || filters.date || today).trim().slice(0, 10);
    let endDate = (filters.endDate || filters.date || startDate).trim().slice(0, 10);
    if (startDate > endDate) {
      [startDate, endDate] = [endDate, startDate];
    }

    const dates = getDateRange(startDate, endDate).reverse();
    const empWhere: Record<string, unknown> = { is_deleted: false };
    if (filters.branchId) empWhere.branch_id = filters.branchId;

    const [settingsRows, policy, branchTimings, employees, attendanceRows, approvedLeaves, holidays, pendingCorrections] =
      await Promise.all([
        Setting.findAll({ where: { group: { [Op.in]: ['general', 'company', 'office_policy'] } } }),
        this.getOfficePolicySettings(filters.branchId ?? null),
        BranchTiming.findAll(),
        Employee.findAll({
          where: empWhere,
          include: [
            { model: Branch, as: 'branch', attributes: ['id', 'name', 'branch_code'] },
            { model: Department, as: 'department', attributes: ['id', 'name'] },
            { model: Designation, as: 'designation', attributes: ['id', 'title'] },
          ],
          order: [['employee_code', 'ASC']],
        }),
        Attendance.findAll({
          where: { date: { [Op.between]: [startDate, endDate] } },
          order: [['date', 'DESC']],
        }),
        LeaveRequest.findAll({
          where: {
            status: 'Approved',
            start_date: { [Op.lte]: endDate },
            end_date: { [Op.gte]: startDate },
          },
        }),
        Holiday.findAll({
          where: {
            date: { [Op.between]: [startDate, endDate] },
            is_optional: false,
          },
        }),
        AttendanceCorrection.findAll({
          where: {
            status: 'Pending',
            attendance_date: { [Op.between]: [startDate, endDate] },
          },
        }),
      ]);

    const branchTimingMap = new Map(branchTimings.map((bt) => [Number(bt.branch_id), bt]));
    const settingMap = new Map(settingsRows.map((s) => [s.key, s.value]));
    const companyName =
      settingMap.get('company_name') || 'Godavari Wave Technologies Pvt. Ltd.';
    const defaultAutoAbsentTime = policy.absentTime || settingMap.get('auto_absent_time') || OFFICE_POLICY.AUTO_ABSENT_TIME;
    const reportNow = new Date();
    const nowMinutes = getOfficeDateParts(reportNow).minutesOfDay;

    const attendanceMap = new Map<string, Attendance>();
    for (const rec of attendanceRows) {
      attendanceMap.set(`${rec.employee_id}:${rec.date}`, rec);
    }

    const leaveMap = new Map<number, Array<{ start: string; end: string }>>();
    for (const lv of approvedLeaves) {
      const arr = leaveMap.get(lv.employee_id) || [];
      arr.push({ start: lv.start_date, end: lv.end_date });
      leaveMap.set(lv.employee_id, arr);
    }

    const holidayMap = new Map<string, string>();
    for (const h of holidays) {
      holidayMap.set(h.date, h.name);
    }

    const pendingCorrectionKeys = new Set<string>();
    for (const c of pendingCorrections) {
      pendingCorrectionKeys.add(`${c.employee_id}:${c.attendance_date}`);
    }

    const allRangeRows: Array<{
      employee: {
        id: string;
        employeeId: string;
        firstName: string;
        lastName: string;
        fullName: string;
        companyEmail: string;
        department: string;
        designation: string;
        branchName?: string;
        photoUrl?: string | null;
        joiningDate: string;
        status: string;
      };
      date: string;
      dateFormatted: string;
      loginTime: string | null;
      logoutTime: string | null;
      afternoonClockIn: string | null;
      afternoonClockOut: string | null;
      shiftType?: 'Morning' | 'Afternoon';
      correctionTiming?: {
        morningClockIn: { start: string; end: string };
        afternoonClockIn: { start: string; end: string };
        afternoonClockOut: { start: string; end: string };
        eveningClockOut: { start: string; end: string };
      } | null;
      workingMinutes: number;
      workingHoursText: string;
      workingTimerStartedAt: string | null;
      lateMinutes: number;
      lateDuration: string;
      status: string;
      remarks: string;
      isCorrected: boolean;
      isOnline: boolean;
      hasPendingCorrection: boolean;
    }> = [];

    for (const dateStr of dates) {
      const weekend = isWeekend(dateStr, OFFICE_POLICY.WEEKEND_DAYS);
      const holidayName = holidayMap.get(dateStr);
      const isFutureInCurrentPeriod = startDate <= today && dateStr > today;

      for (const emp of employees) {
        if (emp.joining_date && emp.joining_date > dateStr) continue;
        if (dateStr >= today && emp.employment_status !== 'Active') continue;

        const empJson = emp.toJSON() as unknown as Record<string, any>;
        const deptName = empJson.department?.name || 'General';
        const desigName = empJson.designation?.title || 'Employee';
        const firstName = emp.first_name || emp.full_name.split(' ')[0] || '';
        const lastName = emp.last_name || emp.full_name.split(' ').slice(1).join(' ') || '';
        const rec = attendanceMap.get(`${emp.id}:${dateStr}`) || null;
        const empLeaves = leaveMap.get(emp.id) || [];
        const onLeave = empLeaves.some((l) => l.start <= dateStr && dateStr <= l.end);
        const empBt = emp.branch_id ? branchTimingMap.get(Number(emp.branch_id)) : undefined;
        const empPolicy = empBt
          ? {
              startTime: empBt.office_start_time || policy.startTime,
              gracePeriodMinutes: Number(empBt.grace_period_minutes ?? policy.gracePeriodMinutes),
              halfDayHours: Number(empBt.half_day_hours ?? policy.halfDayHours),
              fullDayHours: Number(empBt.full_day_hours ?? policy.fullDayHours),
            }
          : policy;
        const empAbsentMins = parseTimeToMinutes(empBt?.absent_time || defaultAutoAbsentTime);
        const serialized = rec
          ? this.serializeAttendanceRecord(rec, empPolicy, dateStr === today ? reportNow : undefined)
          : null;

        // Avoid polluting This Week / This Month with synthetic future rows when no DB record/leave exists
        if (isFutureInCurrentPeriod && !rec && !onLeave) {
          continue;
        }

        let status: string;
        let remarks = '-';
        let loginTime: string | null = null;
        let logoutTime: string | null = null;
        let workingMinutes = 0;
        let workingHoursText = '-';
        let workingTimerStartedAt: string | null = null;
        let lateMinutes = 0;
        let lateDuration = '0 mins';
        let isCorrected = false;
        let isOnline = false;

        if (onLeave) {
          status = 'On Leave';
          remarks = 'Approved Leave';
        } else if (rec && (rec.clock_in || rec.is_corrected)) {
          const rawStatus = String(serialized?.status || rec.status);
          status = rawStatus === 'Half-Day' ? 'Half Day' : rawStatus;
          loginTime = rec.clock_in ? formatTime12Hour(rec.clock_in) : null;
          if (loginTime === '-') loginTime = null;
          logoutTime = rec.clock_out ? formatTime12Hour(rec.clock_out) : null;
          if (logoutTime === '-') logoutTime = null;
          workingMinutes = Number(serialized?.working_minutes || 0);
          lateMinutes = Math.max(0, Number(serialized?.late_minutes || 0));
          lateDuration = String(serialized?.late_duration || formatLateDuration(lateMinutes));
          isCorrected = Boolean(rec.is_corrected);
          isOnline = Boolean(rec.clock_in && !rec.clock_out && dateStr === today);
          if (rec.clock_in && !rec.clock_out && dateStr === today && status !== 'Absent') {
            workingTimerStartedAt = rec.clock_in.toISOString();
            workingHoursText = formatDurationClock(calculateSessionSeconds(rec.clock_in, reportNow));
          } else if (rec.clock_in && rec.clock_out) {
            workingHoursText = formatDurationClock(Number(serialized?.working_seconds ?? workingMinutes * 60));
          }
          remarks =
            (rec.notes && rec.notes.trim()) ||
            (isCorrected
              ? 'Corrected by Admin'
              : status === 'Late' && lateMinutes > 0
              ? `Late by ${lateDuration}`
              : '-');
        } else if (holidayName) {
          status = 'Holiday';
          remarks = holidayName;
        } else if (weekend) {
          status = 'Weekend';
          remarks = 'Weekend';
        } else if (rec) {
          const rawStatus = String(serialized?.status || rec.status);
          status = rawStatus === 'Half-Day' ? 'Half Day' : rawStatus;
          remarks = (rec.notes && rec.notes.trim()) || (status === 'Absent' ? 'No clock-in recorded' : '-');
        } else if (dateStr > today || (dateStr === today && nowMinutes < empAbsentMins)) {
          status = 'Not Logged In';
          remarks = 'Yet to clock in';
        } else {
          status = 'Absent';
          remarks = 'No clock-in recorded';
        }

        allRangeRows.push({
          employee: {
            id: String(emp.id),
            employeeId: emp.employee_code,
            firstName,
            lastName,
            fullName: emp.full_name,
            companyEmail: emp.company_email,
            department: deptName,
            designation: desigName,
            branchName: empJson.branch?.name || undefined,
            photoUrl: emp.profile_picture,
            joiningDate: emp.joining_date,
            status: emp.employment_status,
          },
          date: dateStr,
          dateFormatted: formatDateDDMMMYYYY(dateStr),
          loginTime,
          logoutTime,
          afternoonClockIn: rec?.afternoon_clock_in ? formatTime12Hour(rec.afternoon_clock_in) : null,
          afternoonClockOut: rec?.afternoon_clock_out ? formatTime12Hour(rec.afternoon_clock_out) : null,
          shiftType: rec?.shift_type || (rec?.clock_in ? 'Morning' : rec?.afternoon_clock_in ? 'Afternoon' : undefined),
          correctionTiming: empBt ? getCorrectionTimingWindows(empBt) : null,
          workingMinutes,
          workingHoursText,
          workingTimerStartedAt,
          lateMinutes,
          lateDuration,
          status,
          remarks,
          isCorrected,
          isOnline,
          hasPendingCorrection: pendingCorrectionKeys.has(`${emp.id}:${dateStr}`),
        });
      }
    }

    // Step 1 filter: search, department, designation (keeps summary card breakdown intact across statuses)
    const searchLower = (filters.search || '').trim().toLowerCase();
    const deptFilter = (filters.department || '').trim();
    const desigFilter = (filters.designation || '').trim();

    const scopedRows = allRangeRows.filter((row) => {
      const emp = row.employee;
      const matchesSearch =
        !searchLower ||
        emp.fullName.toLowerCase().includes(searchLower) ||
        emp.employeeId.toLowerCase().includes(searchLower) ||
        emp.companyEmail.toLowerCase().includes(searchLower) ||
        emp.department.toLowerCase().includes(searchLower) ||
        emp.designation.toLowerCase().includes(searchLower);
      return (
        matchesSearch &&
        (!deptFilter || emp.department === deptFilter) &&
        (!desigFilter || emp.designation === desigFilter)
      );
    });

    // Step 2 filter: status / activeSummary / reportType
    const summaryStatusMap: Record<string, string | null> = {
      all: null,
      present: 'Present',
      late: 'Late',
      absent: 'Absent',
      leave: 'On Leave',
      'half-day': 'Half Day',
      'not-logged-in': 'Not Logged In',
      corrections: null,
    };
    const activeSummary = (filters.activeSummary || 'all').trim();
    const summaryTargetStatus = summaryStatusMap[activeSummary] || null;
    const statusFilter = (filters.status || '').trim();
    const reportType = (filters.reportType || 'all').trim();

    let finalRows = scopedRows.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (summaryTargetStatus && row.status !== summaryTargetStatus) return false;
      if (activeSummary === 'corrections' && !row.hasPendingCorrection) return false;
      if (reportType === 'late' && row.status !== 'Late') return false;
      if (reportType === 'absent' && row.status !== 'Absent') return false;
      return true;
    });

    if (reportType === 'hours') {
      finalRows = [...finalRows].sort((a, b) => b.workingMinutes - a.workingMinutes);
    }

    const computeSummary = (targetRows: typeof allRangeRows) => {
      const uniqueEmployees = new Set(targetRows.map((r) => r.employee.id)).size;
      const countStatus = (s: string) => targetRows.filter((r) => r.status === s).length;
      return {
        totalEmployees: uniqueEmployees,
        totalRecords: targetRows.length,
        present: countStatus('Present'),
        absent: countStatus('Absent'),
        late: countStatus('Late'),
        halfDay: countStatus('Half Day'),
        leave: countStatus('On Leave'),
        notLoggedIn: countStatus('Not Logged In'),
        pendingCorrections: targetRows.filter((r) => r.hasPendingCorrection).length,
        totalWorkingMinutes: targetRows.reduce((sum, r) => sum + r.workingMinutes, 0),
      };
    };

    const startFmt = formatDateDDMMMYYYY(startDate);
    const endFmt = formatDateDDMMMYYYY(endDate);
    const formattedSpan = startDate === endDate ? startFmt : `${startFmt} to ${endFmt}`;
    const presetLabel = (filters.dateRangeLabel || '').trim();
    const dateRangeText = presetLabel ? `${presetLabel} (${formattedSpan})` : formattedSpan;

    const departmentNames = Array.from(
      new Set(allRangeRows.map((r) => r.employee.department))
    ).sort();
    const departmentBreakdown = departmentNames.map((dept) => {
      const deptRows = allRangeRows.filter((r) => r.employee.department === dept);
      return {
        department: dept,
        total: deptRows.length,
        present: deptRows.filter((r) => r.status === 'Present').length,
        late: deptRows.filter((r) => r.status === 'Late').length,
        absent: deptRows.filter((r) => r.status === 'Absent').length,
        leave: deptRows.filter((r) => r.status === 'On Leave').length,
        halfDay: deptRows.filter((r) => r.status === 'Half Day').length,
      };
    });
    const designations = Array.from(
      new Set(allRangeRows.map((r) => r.employee.designation))
    ).sort();

    return {
      companyName,
      dateRange: {
        startDate,
        endDate,
        label: presetLabel || (startDate === endDate ? 'Selected Date' : 'Date Range'),
        formattedSpan,
        dateRangeText,
      },
      scopeSummary: computeSummary(scopedRows),
      filteredSummary: computeSummary(finalRows),
      departmentBreakdown,
      designations,
      rows: finalRows,
    };
  }

  public async exportSuperAdminMonthlyAttendancePdf(
    filters: { branchId?: number | null; month: number; year: number },
    generatedByUserId?: number
  ): Promise<{ buffer: Buffer; filename: string }> {
    const month = Number(filters.month);
    const year = Number(filters.year);
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > new Date().getFullYear() + 100) {
      throw new AppError('A valid month and year are required for the attendance PDF.', 400);
    }

    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(new Date(Date.UTC(year, month, 0)).getUTCDate()).padStart(2, '0')}`;
    const [settingsRows, employees, attendanceRows, approvedLeaves, holidays, branchTimings, selectedBranch] = await Promise.all([
      Setting.findAll({ where: { group: { [Op.in]: ['general', 'company'] } } }),
      Employee.findAll({
        where: { is_deleted: false, ...(filters.branchId ? { branch_id: filters.branchId } : {}) },
        include: [
          { model: Branch, as: 'branch', attributes: ['id', 'name', 'timezone'] },
          { model: Department, as: 'department', attributes: ['id', 'name'] },
        ],
        order: [['employee_code', 'ASC']],
      }),
      Attendance.findAll({ where: { date: { [Op.between]: [startDate, endDate] } } }),
      LeaveRequest.findAll({
        where: {
          status: 'Approved',
          start_date: { [Op.lte]: endDate },
          end_date: { [Op.gte]: startDate },
        },
        include: [{ model: LeaveType, as: 'leaveType', attributes: ['code', 'name'] }],
      }),
      Holiday.findAll({
        where: {
          date: { [Op.between]: [startDate, endDate] },
          is_optional: false,
          ...(filters.branchId ? { [Op.or]: [{ branch_id: null }, { branch_id: filters.branchId }] } : {}),
        },
      }),
      BranchTiming.findAll(),
      filters.branchId ? Branch.findByPk(filters.branchId, { attributes: ['name'] }) : Promise.resolve(null),
    ]);
    const leaveAllocations = await leaveService.getApprovedLeaveAllocations(employees.map((employee) => Number(employee.id)));
    const allocationByRequest = new Map(leaveAllocations.map((allocation) => [allocation.requestId, allocation]));

    const settingMap = new Map(settingsRows.map((row) => [row.key, row.value]));
    const companyName = settingMap.get('company_name') || 'Godavari Wave Technologies Pvt. Ltd.';
    const branchName = filters.branchId
      ? String(selectedBranch?.name || `Branch ${filters.branchId}`)
      : 'All Branches';
    const attendanceByEmployee = new Map<number, Attendance[]>();
    attendanceRows.forEach((row) => {
      const rows = attendanceByEmployee.get(row.employee_id) || [];
      rows.push(row);
      attendanceByEmployee.set(row.employee_id, rows);
    });
    const leaveByEmployee = new Map<number, Array<{ start: string; end: string; days: number; code: string; clDays: number; lopDays: number }>>();
    approvedLeaves.forEach((leave) => {
      const type = leave.get('leaveType') as { code?: string } | undefined;
      const rows = leaveByEmployee.get(leave.employee_id) || [];
      const allocation = allocationByRequest.get(Number(leave.id));
      rows.push({ start: leave.start_date, end: leave.end_date, days: Number(leave.total_days || 0), code: type?.code || '', clDays: Number(allocation?.clDays || 0), lopDays: Number(allocation?.lopDays || 0) });
      leaveByEmployee.set(leave.employee_id, rows);
    });
    const holidayDates = new Set(holidays.map((holiday) => holiday.date));
    const today = getTodayDateString();
    const dates = getDateRange(startDate, endDate).filter((date) => date <= today);
    const timeValues = (rows: Attendance[], key: 'clock_in' | 'afternoon_clock_in' | 'afternoon_clock_out' | 'clock_out') =>
      [...new Set(rows.map((row) => row[key] ? formatTime12Hour(row[key] as Date) : null).filter(Boolean) as string[])].join(', ') || '-';

    const rows: SuperAdminMonthlyAttendancePdfRow[] = employees.map((employee) => {
      const employeeJson = employee.toJSON() as Record<string, any>;
      const branchId = employee.branch_id ? Number(employee.branch_id) : null;
      const timing = branchId ? branchTimings.find((item) => Number(item.branch_id) === branchId) : null;
      let weekendDays = [0, 6];
      try {
        const parsed = timing?.weekend_days ? JSON.parse(timing.weekend_days) : null;
        if (Array.isArray(parsed)) weekendDays = parsed;
      } catch {
        // Keep the standard weekend when branch configuration is malformed.
      }
      const attendance = attendanceByEmployee.get(employee.id) || [];
      const leaves = leaveByEmployee.get(employee.id) || [];
      const workingDates = dates.filter((date) => {
        const day = new Date(`${date}T00:00:00Z`).getUTCDay();
        return !weekendDays.includes(day) && !holidayDates.has(date);
      });
      let presentDays = 0;
      let absentDays = 0;
      let leaveDays = 0;
      let totalWorkingMinutes = 0;
      let totalLateMinutes = 0;
      workingDates.forEach((date) => {
        const record = attendance.find((item) => item.date === date);
        const leave = leaves.find((item) => item.start <= date && item.end >= date);
        if (record && (record.clock_in || record.afternoon_clock_in || record.clock_out)) {
          presentDays += 1;
          totalWorkingMinutes += Number(record.working_minutes || Number(record.working_hours || 0) * 60 || 0);
          totalLateMinutes += Math.max(0, Number(record.late_minutes || 0));
        } else if (leave) {
          leaveDays += 1;
        } else {
          absentDays += 1;
        }
      });
      const leaveDaysInPeriod = leaves.reduce((sum, leave) => {
        const matchingDates = workingDates.filter((date) => leave.start <= date && date <= leave.end).length;
        const requestDates = getDateRange(leave.start, leave.end).filter((date) => {
          const day = new Date(`${date}T00:00:00Z`).getUTCDay();
          return !weekendDays.includes(day) && !holidayDates.has(date);
        }).length;
        const ratio = requestDates > 0 ? Math.min(1, matchingDates / requestDates) : 0;
        return { cl: sum.cl + leave.clDays * ratio, lop: sum.lop + leave.lopDays * ratio };
      }, { cl: 0, lop: 0 });
      const casualLeave = Number(leaveDaysInPeriod.cl.toFixed(1));
      const lop = Number(leaveDaysInPeriod.lop.toFixed(1));
      const status = presentDays > 0 && absentDays === 0 && leaveDays === 0
        ? (totalLateMinutes > 0 ? 'Late' : 'Present')
        : presentDays > 0 && leaveDays > 0 && absentDays === 0
          ? 'Partial Leave'
          : presentDays > 0 || leaveDays > 0
            ? 'Mixed'
            : 'Absent';
      return {
        employeeId: employee.employee_code,
        employeeName: employee.full_name,
        branch: employeeJson.branch?.name || 'Head Office',
        department: employeeJson.department?.name || 'General',
        morningIn: timeValues(attendance, 'clock_in'),
        afternoonIn: timeValues(attendance, 'afternoon_clock_in'),
        afternoonOut: timeValues(attendance, 'afternoon_clock_out'),
        eveningOut: timeValues(attendance, 'clock_out'),
        workingHours: `${Math.floor(totalWorkingMinutes / 60)}h ${totalWorkingMinutes % 60}m`,
        lateDuration: formatLateDuration(totalLateMinutes),
        presentDays,
        absentDays,
        casualLeave,
        lop,
        status,
      };
    });

    let generatedBy = 'Super Admin';
    if (generatedByUserId) {
      const user = await User.findByPk(generatedByUserId, { attributes: ['email'] });
      if (user?.email) generatedBy = user.email.split('@')[0];
    }
    const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(Date.UTC(year, month - 1, 1)));
    const buffer = await generateSuperAdminMonthlyAttendancePdfBuffer({
      companyName,
      branchName,
      monthLabel,
      year,
      generatedDateTime: formatGeneratedDateTime(new Date()),
      generatedBy,
      rows,
    });
    return { buffer, filename: `super-admin-attendance-${year}-${String(month).padStart(2, '0')}.pdf` };
  }

  public async exportAdminAttendancePdf(
    filters: {
      branchId?: number | null;
      date?: string;
      startDate?: string;
      endDate?: string;
      dateRangeLabel?: string;
      department?: string;
      designation?: string;
      status?: string;
      search?: string;
      reportType?: string;
      activeSummary?: string;
    },
    adminUserId?: number
  ): Promise<{ buffer: Buffer; filename: string }> {
    const report = await this.buildAdminAttendanceReport(filters);

    let generatedBy = 'Admin';
    if (adminUserId) {
      const adminUser = await User.findByPk(adminUserId, {
        include: [{ model: Employee, as: 'employee', attributes: ['full_name'] }],
      });
      if (adminUser) {
        const empRel = (adminUser.toJSON() as unknown as Record<string, any>).employee;
        if (empRel?.full_name) {
          generatedBy = String(empRel.full_name);
        } else if (adminUser.email) {
          const prefix = adminUser.email.split('@')[0] || 'Admin';
          generatedBy = prefix
            .split(/[._-]+/)
            .filter(Boolean)
            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
            .join(' ');
        }
      }
    }

    const activeFilterParts: string[] = [];
    if (filters.department) activeFilterParts.push(`Department: ${filters.department}`);
    if (filters.designation) activeFilterParts.push(`Designation: ${filters.designation}`);
    if (filters.status) activeFilterParts.push(`Status: ${filters.status}`);
    if (filters.search) activeFilterParts.push(`Search: "${filters.search}"`);
    if (
      filters.reportType &&
      !['all', 'daily', 'weekly', 'monthly'].includes(filters.reportType)
    ) {
      activeFilterParts.push(`View: ${filters.reportType}`);
    }

    const pdfRows: AttendancePdfRow[] = report.rows.map((r) => ({
      employeeCode: r.employee.employeeId,
      employeeName: r.employee.fullName,
      department: r.employee.department,
      designation: r.employee.designation,
      attendanceDate: r.dateFormatted,
      checkInTime: r.loginTime || '-',
      checkOutTime: r.logoutTime || '-',
      workingHours: r.workingHoursText || '-',
      status: r.status,
      lateMinutes: r.lateMinutes,
      remarks: r.remarks || '-',
    }));

    const buffer = await generateAttendancePdfBuffer({
      companyName: report.companyName,
      reportTitle: 'Attendance Report',
      dateRangeText: report.dateRange.dateRangeText,
      generatedDateTime: formatGeneratedDateTime(new Date()),
      generatedBy,
      activeFilterNote: activeFilterParts.length
        ? `Active Filters -> ${activeFilterParts.join('  |  ')}`
        : undefined,
      summary: {
        totalEmployees: report.filteredSummary.totalEmployees,
        present: report.filteredSummary.present,
        absent: report.filteredSummary.absent,
        late: report.filteredSummary.late,
        halfDay: report.filteredSummary.halfDay,
        leave: report.filteredSummary.leave,
      },
      rows: pdfRows,
    });

    const safeRange =
      report.dateRange.startDate === report.dateRange.endDate
        ? report.dateRange.startDate
        : `${report.dateRange.startDate}_to_${report.dateRange.endDate}`;

    return {
      buffer,
      filename: `attendance-report-${safeRange}.pdf`,
    };
  }
}

export default new AttendanceService();
