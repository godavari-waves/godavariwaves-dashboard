import { BranchTimingInfo } from '../types/user.types';

export type AttendanceTimingWindows = {
  morningClockIn: { start: string; end: string };
  afternoonClockIn: { start: string; end: string };
  afternoonClockOut: { start: string; end: string };
  eveningClockOut: { start: string; end: string };
};

/** Normalize legacy BranchTiming columns into the four attendance events. */
export const getAttendanceTimingWindows = (timing?: BranchTimingInfo | null): AttendanceTimingWindows | null => {
  if (!timing) return null;
  return {
    morningClockIn: { start: timing.morning_clock_in_start, end: timing.morning_clock_in_end },
    afternoonClockIn: { start: timing.morning_clock_out_start, end: timing.morning_clock_out_end },
    afternoonClockOut: { start: timing.afternoon_clock_in_start, end: timing.afternoon_clock_in_end },
    eveningClockOut: { start: timing.afternoon_clock_out_start, end: timing.afternoon_clock_out_end },
  };
};

export const getMorningClockInDeadline = (timing?: BranchTimingInfo | null): string | null => {
  if (!timing?.office_start_time) return null;
  const [hours, minutes] = timing.office_start_time.split(':').map(Number);
  const grace = Math.max(0, Number(timing.grace_period_minutes || 0));
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(grace)) return null;
  const totalMinutes = (hours * 60 + minutes + grace) % (24 * 60);
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`;
};

export const formatAttendanceTiming = (window?: { start: string; end: string } | null): string =>
  window ? `${window.start}–${window.end}` : 'Timing unavailable';
