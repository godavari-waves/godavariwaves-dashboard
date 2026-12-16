import { AppError } from '../utils/appError.util';
import { toTime24HHMMSS } from '../utils/dateUtils.util';

export type CorrectionEvent = 'morningClockIn' | 'afternoonClockIn' | 'afternoonClockOut' | 'eveningClockOut';
export type CorrectionEventTimes = Record<CorrectionEvent, Date | null>;
export type CorrectionTimingWindows = Record<CorrectionEvent, { start: string; end: string }>;

export const getCorrectionTimingWindows = (timing: {
  morning_clock_in_start: string; morning_clock_in_end: string;
  morning_clock_out_start: string; morning_clock_out_end: string;
  afternoon_clock_in_start: string; afternoon_clock_in_end: string;
  afternoon_clock_out_start: string; afternoon_clock_out_end: string;
}): CorrectionTimingWindows => {
  // The database keeps the later effective punch windows under legacy column
  // names. Normalize them once here so the API/UI names never get swapped.
  const morningClockIn = {
    start: timing.morning_clock_in_start,
    end: timing.morning_clock_in_end,
  };
  const afternoonClockIn = {
    start: timing.morning_clock_out_start,
    end: timing.morning_clock_out_end,
  };
  const afternoonClockOut = {
    start: timing.afternoon_clock_in_start,
    end: timing.afternoon_clock_in_end,
  };
  const eveningClockOut = {
    start: timing.afternoon_clock_out_start,
    end: timing.afternoon_clock_out_end,
  };
  return { morningClockIn, afternoonClockIn, afternoonClockOut, eveningClockOut };
};

const minutes = (value: string): number => {
  const parsed = toTime24HHMMSS(value);
  if (!parsed) return -1;
  const [hour, minute] = parsed.split(':').map(Number);
  return hour * 60 + minute;
};

export const validateCorrectionTimes = (
  times: CorrectionEventTimes,
  windows: CorrectionTimingWindows,
  allowAfternoonFirst = false
): void => {
  (Object.keys(times) as CorrectionEvent[]).forEach((event) => {
    const value = times[event];
    if (!value) return;
    const actual = (value.getUTCHours() * 60 + value.getUTCMinutes() + 330) % 1440;
    const start = minutes(windows[event].start);
    const end = minutes(windows[event].end);
    if (actual < 0 || start < 0 || end < 0 || actual < start || actual > end) {
      throw new AppError(`${event} must be within the configured branch timing window.`, 422);
    }
  });
  const order: CorrectionEvent[] = ['morningClockIn', 'afternoonClockIn', 'afternoonClockOut', 'eveningClockOut'];
  for (let index = 1; index < order.length; index += 1) {
    const previous = times[order[index - 1]];
    const current = times[order[index]];
    if (!current) continue;
    if (!previous && !(allowAfternoonFirst && order[index] === 'afternoonClockIn')) {
      throw new AppError(`${order[index]} requires the previous attendance event.`, 422);
    }
    if (previous && current <= previous) throw new AppError('Attendance correction events must follow chronological order.', 422);
  }
};
