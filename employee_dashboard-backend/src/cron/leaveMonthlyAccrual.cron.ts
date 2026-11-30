import cron from 'node-cron';
import { Op } from 'sequelize';
import { LeaveBalance, LeaveType } from '../models';
import { logger } from '../utils/logger.util';
import { OFFICE_TIMEZONE } from '../utils/dateUtils.util';

/**
 * Automatically resets monthly leave balances on the 1st of every month:
 * - Casual Leave (CL): 1 leave per month
 * - Sick Leave (SL): 2 leaves per month
 * - Emergency Leave (EL): Unlimited (tracked via history)
 */
export const resetMonthlyLeaveBalances = async (): Promise<number> => {
  try {
    const now = new Date();
    const year = now.getFullYear();
    const leaveTypes = await LeaveType.findAll({ where: { is_active: true } });
    let updatedCount = 0;

    for (const lt of leaveTypes) {
      const code = (lt.code || '').toUpperCase();
      const name = (lt.name || '').toLowerCase();
      let monthlyAllocation = 0;
      if (code === 'CL' || name.includes('casual')) {
        monthlyAllocation = 1;
      } else if (code === 'SL' || name.includes('sick')) {
        monthlyAllocation = 2;
      } else if (code === 'EL' || name.includes('emergency')) {
        monthlyAllocation = 0;
      } else {
        monthlyAllocation = Number(lt.default_days_per_year || 0);
      }

      const [affected] = await LeaveBalance.update(
        {
          allocated_days: monthlyAllocation,
          used_days: 0,
          pending_days: 0,
          remaining_days: monthlyAllocation,
        },
        {
          where: {
            leave_type_id: lt.id,
            year,
            [Op.or]: [{ used_days: { [Op.ne]: 0 } }, { pending_days: { [Op.ne]: 0 } }],
          },
        }
      );
      updatedCount += affected;
    }

    if (updatedCount > 0) {
      logger.info(`Monthly leave balances reset for ${updatedCount} records.`);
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
