import { getOfficeDateParts, parseTimeToMinutes } from '../utils/dateUtils.util';

export interface AttendanceCalculation {
  workingMinutes: number;
  workingHours: number;
  lateMinutes: number;
  lateDuration: string;
  status: 'Present' | 'Late' | 'Half Day' | 'Absent';
}

/**
 * Office Start Time: 09:30 AM (in office timezone), Grace Time: 15 Minutes (09:31 AM - 09:45 AM = Present within grace).
 * Late Duration is ALWAYS calculated from the 09:30 AM official reporting time:
 * - 09:30 AM -> 0 minutes ("0 Minutes"), Present
 * - 09:31 AM -> 1 minute ("1 Minute"), Present (within grace period)
 * - 09:45 AM -> 15 minutes ("15 Minutes"), Present (within grace period)
 * - 09:46 AM -> 16 minutes ("16 Minutes"), Late
 * - 10:30 AM -> 60 minutes ("1 Hour 0 Minutes"), Late
 * - 12:22 PM -> 172 minutes ("2 Hours 52 Minutes"), Late
 */
export const calculateLateMinutes = (
  clockIn: Date,
  officeStartTime = '09:30',
  _gracePeriodMinutes = 15
): number => {
  const clockInMinutes = getOfficeDateParts(clockIn).minutesOfDay;
  const startMinutes = parseTimeToMinutes(officeStartTime);
  if (clockInMinutes > startMinutes) {
    return clockInMinutes - startMinutes;
  }
  return 0;
};

export const formatLateDuration = (lateMinutes: number): string => {
  const mins = Math.max(0, Math.round(Number(lateMinutes) || 0));
  if (mins === 0) return '0 Minutes';
  const hours = Math.floor(mins / 60);
  const remMinutes = mins % 60;
  if (hours === 0) {
    return `${remMinutes} ${remMinutes === 1 ? 'Minute' : 'Minutes'}`;
  }
  const hrLabel = `${hours} ${hours === 1 ? 'Hour' : 'Hours'}`;
  const minLabel = `${remMinutes} ${remMinutes === 1 ? 'Minute' : 'Minutes'}`;
  return `${hrLabel} ${minLabel}`;
};

export const determineClockInStatus = (
  lateMinutes: number,
  gracePeriodMinutes = 15
): 'Present' | 'Late' => {
  return lateMinutes > gracePeriodMinutes ? 'Late' : 'Present';
};

export const calculateWorkingDuration = (
  clockIn: Date,
  clockOut: Date
): { workingMinutes: number; workingHours: number } => {
  const diffMs = Math.max(0, clockOut.getTime() - clockIn.getTime());
  const workingMinutes = Math.floor(diffMs / 60000);
  const workingHours = Number((workingMinutes / 60).toFixed(2));
  return { workingMinutes, workingHours };
};

export const calculateSessionSeconds = (start: Date, end: Date): number =>
  Math.max(0, Math.floor((end.getTime() - start.getTime()) / 1000));

export const determineAttendanceStatus = (
  lateMinutes: number,
  workingHours: number | null,
  halfDayThresholdHours = 4.5,
  gracePeriodMinutes = 15,
  fullDayThresholdHours = 9,
  workingMinutesOverride?: number
): 'Present' | 'Late' | 'Half Day' | 'Absent' => {
  if (workingMinutesOverride !== undefined || workingHours !== null) {
    const mins =
      workingMinutesOverride !== undefined
        ? Math.max(0, Math.round(workingMinutesOverride))
        : Math.max(0, Math.round((workingHours || 0) * 60));
    const fullDayMins = Math.round(fullDayThresholdHours * 60);
    const halfDayMins = Math.round(halfDayThresholdHours * 60);

    if (mins >= fullDayMins) {
      return 'Present';
    }
    if (mins >= halfDayMins) {
      return 'Half Day';
    }
    return 'Absent';
  }
  return determineClockInStatus(lateMinutes, gracePeriodMinutes);
};

export default {
  calculateLateMinutes,
  formatLateDuration,
  determineClockInStatus,
  calculateWorkingDuration,
  determineAttendanceStatus,
};
