import cron from 'node-cron';
import { Op } from 'sequelize';
import { Attendance, BranchTiming, Employee, EmployeeHistory, LeaveRequest, Holiday, Setting } from '../models';
import { formatTime12Hour, OFFICE_TIMEZONE, getOfficeDateParts, getTodayDateString, isWeekend, parseTimeToMinutes } from '../utils/dateUtils.util';
import { logger } from '../utils/logger.util';
import notificationService from '../services/notification.service';
import auditLogService from '../services/auditLog.service';
import emitHrmsSync from '../utils/syncEmitter.util';

const getWeekendDays = async (): Promise<number[]> => {
  try {
    const setting = await Setting.findOne({ where: { key: 'weekend_days' } });
    if (setting?.value) {
      const parsed = JSON.parse(setting.value);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback to Sat/Sun
  }
  return [0, 6];
};

/**
 * Marks active employees as Absent after their configured branch cutoff on a working day,
 * unless they have an approved leave, company holiday, weekend, or admin-approved correction.
 */
export const runAutoAbsentCheck = async (): Promise<number> => {
  try {
    const today = getTodayDateString();
    const defaultWeekendDays = await getWeekendDays();
    const nowMinutes = getOfficeDateParts(new Date()).minutesOfDay;

    const [holidays, branchTimings, activeEmployees] = await Promise.all([
      Holiday.findAll({ where: { date: today, is_optional: false } }),
      BranchTiming.findAll(),
      Employee.findAll({
        where: {
          employment_status: 'Active',
          is_deleted: false,
        },
      }),
    ]);

    const timingByBranch = new Map(branchTimings.map((bt) => [Number(bt.branch_id), bt]));
    const globalHoliday = holidays.find((h) => h.branch_id === null);
    if (globalHoliday) {
      return 0;
    }

    let markedCount = 0;

    for (const emp of activeEmployees) {
      const bt = emp.branch_id ? timingByBranch.get(Number(emp.branch_id)) : undefined;
      if (!bt) continue;
      let empWeekends = defaultWeekendDays;
      if (bt?.weekend_days) {
        try {
          const parsed = JSON.parse(bt.weekend_days);
          if (Array.isArray(parsed)) empWeekends = parsed;
        } catch {
          // keep default
        }
      }
      if (isWeekend(today, empWeekends)) {
        continue;
      }
      const empHoliday = emp.branch_id
        ? holidays.find((h) => Number(h.branch_id) === Number(emp.branch_id))
        : undefined;
      if (empHoliday) {
        continue;
      }

      const absentCutoffStr = bt.absent_time;
      const absentCutoffDisplay = formatTime12Hour(absentCutoffStr);
      const absentCutoffMinutes = Math.max(
        parseTimeToMinutes(absentCutoffStr),
        parseTimeToMinutes(bt.morning_clock_out_end)
      );
      if (nowMinutes < absentCutoffMinutes) {
        continue;
      }

      const existing = await Attendance.findOne({
        where: { employee_id: emp.id, date: today },
      });

      if (existing && (existing.clock_in || existing.is_corrected || existing.is_approved)) {
        continue;
      }

      const approvedLeave = await LeaveRequest.findOne({
        where: {
          employee_id: emp.id,
          status: 'Approved',
          start_date: { [Op.lte]: today },
          end_date: { [Op.gte]: today },
        },
      });

      if (approvedLeave) {
        if (!existing) {
          await Attendance.create({
            employee_id: emp.id,
            date: today,
            status: 'On Leave',
            clock_in: null,
            clock_out: null,
            working_hours: 0,
            working_minutes: 0,
            late_minutes: 0,
            notes: 'Approved Leave',
          });
        }
        continue;
      }

      let newlyMarkedAbsent = false;
      if (existing) {
        if (!existing.clock_in && existing.status !== 'Absent') {
          existing.status = 'Absent';
          existing.notes = `Auto-marked Absent (Not clocked in by ${absentCutoffDisplay})`;
          await existing.save();
          newlyMarkedAbsent = true;
        }
      } else {
        await Attendance.create({
          employee_id: emp.id,
          date: today,
          status: 'Absent',
          clock_in: null,
          clock_out: null,
          working_hours: 0,
          working_minutes: 0,
          late_minutes: 0,
          notes: `Auto-marked Absent (Not clocked in by ${absentCutoffDisplay})`,
        });
        newlyMarkedAbsent = true;
      }

      if (newlyMarkedAbsent) {
        markedCount++;
        await EmployeeHistory.create({
          employee_id: emp.id,
          event_type: 'AutoAbsent',
          title: 'Auto Absent Marked',
          description: `Automatically marked Absent on ${today} (no Clock In before ${absentCutoffDisplay}).`,
          new_value: 'Absent',
        });

        await Promise.all([
          notificationService.notifyEmployee(
            emp.id,
            'Attendance',
            'Auto Absent Marked',
            `You were marked Absent for ${today} because no Clock In was recorded before ${absentCutoffDisplay}.`,
            '/employee/attendance'
          ),
          notificationService.notifyAdmins(
            'Attendance',
            'Auto Absent Alert',
            `${emp.full_name} was automatically marked Absent on ${today} (no Clock In before ${absentCutoffStr}).`,
            '/attendance',
            emp.branch_id ?? null
          ),
          auditLogService.log({
            userId: null,
            action: 'AUTO_ABSENT_MARKED',
            entityType: 'Attendance',
            entityId: emp.id,
            module: 'Attendance',
            affectedRecord: `${emp.full_name} (${today})`,
            branchId: emp.branch_id ?? null,
            newValues: { employeeId: emp.id, date: today, status: 'Absent' },
          }),
        ]);
      }
    }

    if (markedCount > 0) {
      emitHrmsSync('attendance', 'AUTO_ABSENT', { date: today, markedCount });
      logger.info(`Auto-absent check completed: marked ${markedCount} employees as Absent for ${today}`);
    }
    return markedCount;
  } catch (error) {
    logger.error('Error running auto-absent check:', error);
    return 0;
  }
};

export const initAutoAbsentCron = () => {
  cron.schedule(
    '*/15 * * * *',
    async () => {
      await runAutoAbsentCheck();
    },
    { timezone: OFFICE_TIMEZONE }
  );
  logger.info(`Auto-absent cron job scheduled every 15 minutes using branch cutoffs (${OFFICE_TIMEZONE}).`);
};

export default { runAutoAbsentCheck, initAutoAbsentCron };
