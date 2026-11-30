import cron from 'node-cron';
import { Op } from 'sequelize';
import { Attendance, Employee, EmployeeHistory, LeaveRequest, Holiday, Setting } from '../models';
import { OFFICE_TIMEZONE, getTodayDateString, isWeekend } from '../utils/dateUtils.util';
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
 * Marks active employees as Absent if they have not clocked in by 11:00 AM on a working day,
 * unless they have an approved leave, company holiday, weekend, or admin-approved correction.
 */
export const runAutoAbsentCheck = async (): Promise<number> => {
  try {
    const today = getTodayDateString();
    const weekendDays = await getWeekendDays();

    if (isWeekend(today, weekendDays)) {
      return 0;
    }

    const holiday = await Holiday.findOne({ where: { date: today } });
    if (holiday) {
      return 0;
    }

    const activeEmployees = await Employee.findAll({
      where: {
        employment_status: 'Active',
        is_deleted: false,
      },
    });

    let markedCount = 0;

    for (const emp of activeEmployees) {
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
          existing.notes = 'Auto-marked Absent (Not clocked in by 11:00 AM)';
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
          notes: 'Auto-marked Absent (Not clocked in by 11:00 AM)',
        });
        newlyMarkedAbsent = true;
      }

      if (newlyMarkedAbsent) {
        markedCount++;
        await EmployeeHistory.create({
          employee_id: emp.id,
          event_type: 'AutoAbsent',
          title: 'Auto Absent Marked',
          description: `Automatically marked Absent on ${today} (no Clock In before 11:00 AM).`,
          new_value: 'Absent',
        });

        await Promise.all([
          notificationService.notifyEmployee(
            emp.id,
            'Attendance',
            'Auto Absent Marked',
            `You were marked Absent for ${today} because no Clock In was recorded before 11:00 AM.`,
            '/employee/attendance'
          ),
          notificationService.notifyAdmins(
            'Attendance',
            'Auto Absent Alert',
            `${emp.full_name} was automatically marked Absent on ${today} (no Clock In before 11:00 AM).`,
            '/attendance'
          ),
          auditLogService.log({
            userId: null,
            action: 'AUTO_ABSENT_MARKED',
            entityType: 'Attendance',
            entityId: emp.id,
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
    '*/15 11-18 * * 1-6',
    async () => {
      await runAutoAbsentCheck();
    },
    { timezone: OFFICE_TIMEZONE }
  );
  logger.info(`Auto-absent cron job scheduled (11:00 AM - 6:30 PM ${OFFICE_TIMEZONE}).`);
};

export default { runAutoAbsentCheck, initAutoAbsentCron };
