import { initAutoAbsentCron, runAutoAbsentCheck } from './attendanceAutoAbsent.cron';
import { initLeaveMonthlyResetCron, resetMonthlyLeaveBalances } from './leaveMonthlyAccrual.cron';

export const initAllCronJobs = () => {
  initAutoAbsentCron();
  initLeaveMonthlyResetCron();
};

export {
  runAutoAbsentCheck,
  initAutoAbsentCron,
  resetMonthlyLeaveBalances,
  initLeaveMonthlyResetCron,
};
export default initAllCronJobs;
