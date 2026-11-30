import cron from 'node-cron';
import { Op } from 'sequelize';
import { LeaveBalance, LeaveType } from '../models';
import { logger } from '../utils/logger.util';
import { getOfficeDateParts, OFFICE_TIMEZONE } from '../utils/dateUtils.util';
import emitHrmsSync from '../utils/syncEmitter.util';

/**
 * Automatically resets monthly leave balances on the 1st of every month:
 * - Casual Leave (CL): 1 leave per month (0 / 1)
 * - Sick Leave (SL): 2 leaves per month (0 / 2)
 * - Emergency Leave (EL): Unlimited (history & count preserved for reporting)
 */
export const resetMonthlyLeaveBalances = async (targetDate: Date = new Date()): Promise<number> => {
  try {
    const { year, month } = getOfficeDateParts(targetDate);
    const leaveTypes = await LeaveType.findAll({ where: { is_active: true } });
    let updatedCount = 0;

    for (const lt of leaveTypes) {
      const code = (lt.code || '').toUpperCase();
      const name = (lt.name || '').toLowerCase();
      const isEmergency = code === 'EL' || name.includes('emergency');

      let monthlyAllocation = 0;
      if (code === 'CL' || name.includes('casual')) {
        monthlyAllocation = 1;
      } else if (code === 'SL' || name.includes('sick')) {
        monthlyAllocation = 2;
      } else if (isEmergency) {
        monthlyAllocation = 0;
      } else {
        monthlyAllocation = Number(lt.default_days_per_year || 0);
      }

      const updatePayload: Record<string, unknown> = isEmergency
        ? {
            month,
            pending_days: 0,
            monthly_casual_used: 0,
            monthly_sick_used: 0,
            total_leave_balance: 3,
          }
        : {
            month,
            allocated_days: monthlyAllocation,
            used_days: 0,
            pending_days: 0,
            remaining_days: monthlyAllocation,
            monthly_casual_used: 0,
            monthly_sick_used: 0,
            total_leave_balance: 3,
          };

      const [affected] = await LeaveBalance.update(updatePayload, {
        where: {
          leave_type_id: lt.id,
          year,
          [Op.or]: [
            { month: { [Op.ne]: month } },
            { monthly_casual_used: { [Op.ne]: 0 } },
            { monthly_sick_used: { [Op.ne]: 0 } },
            { pending_days: { [Op.ne]: 0 } },
            ...(isEmergency ? [] : [{ used_days: { [Op.ne]: 0 } }]),
          ],
        },
      });
      updatedCount += affected;
    }

    if (updatedCount > 0) {
      logger.info(`Monthly leave balances reset for ${updatedCount} records (${year}-${String(month).padStart(2, '0')}).`);
      emitHrmsSync('leave', 'MONTHLY_RESET', { year, month });
    }
    return updatedCount;
  } catch (error) {
    logger.error('Error resetting monthly leave balances:', error);
    return 0;
  }
};

export const initLeaveMonthlyResetCron = () => {
  // Run at 00:00 on day 1 of every month
  cron.schedule(
    '0 0 1 * *',
    async () => {
      await resetMonthlyLeaveBalances();
    },
    { timezone: OFFICE_TIMEZONE }
  );
  logger.info(`Monthly leave balance reset cron job scheduled (1st of every month at 00:00 ${OFFICE_TIMEZONE}).`);
};

export default { resetMonthlyLeaveBalances, initLeaveMonthlyResetCron };
