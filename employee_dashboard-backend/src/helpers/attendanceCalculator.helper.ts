import { parseTimeToMinutes } from '../utils/dateUtils.util';

export interface AttendanceCalculation {
  workingMinutes: number;
  workingHours: number;
  lateMinutes: number;
  status: 'Present' | 'Late' | 'Half Day' | 'Absent';
}

/**
 * Office Start Time: 09:30 AM, Grace Time: 15 Minutes (Late starts after 09:45 AM).
 * Late minutes are counted after the 09:45 AM threshold:
 * - 09:30 AM - 09:45 AM -> 0 late minutes (Present)
 * - 10:12 AM -> 27 minutes late
 * - 11:20 AM -> 95 minutes (1 Hour 35 Minutes) late
 */
export const calculateLateMinutes = (
  clockIn: Date,
  officeStartTime = '09:30',
  gracePeriodMinutes = 15
): number => {
  const clockInMinutes = clockIn.getHours() * 60 + clockIn.getMinutes();
  const startMinutes = parseTimeToMinutes(officeStartTime);
  const threshold = startMinutes + gracePeriodMinutes;
  if (clockInMinutes > threshold) {
    return clockInMinutes - threshold;
  }
  return 0;
};

export const formatLateDuration = (lateMinutes: number): string => {
  const mins = Math.max(0, Math.round(Number(lateMinutes) || 0));
  if (mins === 0) return '0 Minutes';
  const hours = Math.floor(mins / 60);
  const remMinutes = mins % 60;
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? 'Hour' : 'Hours'}`);
  }
  if (remMinutes > 0) {
    parts.push(`${remMinutes} ${remMinutes === 1 ? 'Minute' : 'Minutes'}`);
  }
  return parts.join(' ');
};

export const calculateWorkingDuration = (
  clockIn: Date,
  clockOut: Date
): { workingMinutes: number; workingHours: number } => {
  const diffMs = Math.max(0, clockOut.getTime() - clockIn.getTime());
  const workingMinutes = Math.round(diffMs / 60000);
  const workingHours = Number((workingMinutes / 60).toFixed(2));
  return { workingMinutes, workingHours };
};

export const determineAttendanceStatus = (
  lateMinutes: number,
  workingHours: number | null,
  halfDayThresholdHours = 4
): 'Present' | 'Late' | 'Half Day' => {
  if (workingHours !== null && workingHours > 0 && workingHours < halfDayThresholdHours) {
    return 'Half Day';
  }
  if (lateMinutes > 0) {
    return 'Late';
  }
  return 'Present';
};

export default {
  calculateLateMinutes,
  formatLateDuration,
  calculateWorkingDuration,
  determineAttendanceStatus,
};
