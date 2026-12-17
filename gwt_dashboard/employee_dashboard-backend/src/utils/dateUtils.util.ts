export const OFFICE_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

export interface OfficeDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string;
  minutesOfDay: number;
}

export const getOfficeDateParts = (
  date: Date = new Date(),
  timeZone: string = OFFICE_TIMEZONE
): OfficeDateParts => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const pick = (type: string): number => {
    const val = parts.find((p) => p.type === type)?.value || '0';
    return parseInt(val, 10);
  };

  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const hour = pick('hour') % 24;
  const minute = pick('minute');
  const second = pick('second');
  const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    minutesOfDay: hour * 60 + minute,
  };
};

export const getTodayDateString = (date: Date = new Date()): string => {
  return getOfficeDateParts(date).dateStr;
};

export const parseTimeToMinutes = (timeStr: string): number => {
  const [h, m] = timeStr.split(':').map((v) => parseInt(v, 10));
  return (h || 0) * 60 + (m || 0);
};

export const getDateRange = (startDateStr: string, endDateStr: string): string[] => {
  const dates: string[] = [];
  const start = new Date(`${startDateStr}T00:00:00`);
  const end = new Date(`${endDateStr}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
    return dates;
  }
  const current = new Date(start);
  while (current <= end) {
    dates.push(getTodayDateString(current));
    current.setDate(current.getDate() + 1);
  }
  return dates;
};

export const isWeekend = (dateStr: string, weekendDays: number[] = [0, 6]): boolean => {
  const d = new Date(`${dateStr}T00:00:00`);
  return weekendDays.includes(d.getDay());
};

export const formatTimeHHMM = (date: Date | string | null | undefined): string | null => {
  if (!date) return null;
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return null;
  const parts = getOfficeDateParts(d);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
};

export const formatTime12Hour = (value: Date | string | null | undefined): string => {
  if (!value) return '-';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
    if (ampmMatch) {
      const h = String(parseInt(ampmMatch[1], 10)).padStart(2, '0');
      const m = ampmMatch[2];
      return `${h}:${m} ${ampmMatch[3].toUpperCase()}`;
    }
    const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (hhmmMatch) {
      const h24 = parseInt(hhmmMatch[1], 10);
      const mins = hhmmMatch[2];
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${String(h12).padStart(2, '0')}:${mins} ${period}`;
    }
  }
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: OFFICE_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
};

export const formatDateDisplay = (dateStr: string | Date | null | undefined): string => {
  if (!dateStr) return '-';
  if (typeof dateStr === 'string') {
    const clean = dateStr.trim().slice(0, 10);
    const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      const parsed = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12, 0, 0);
      if (!isNaN(parsed.getTime())) {
        return new Intl.DateTimeFormat('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(parsed);
      }
    }
  }
  const d = typeof dateStr === 'string' ? new Date(dateStr) : dateStr;
  if (isNaN(d.getTime())) return String(dateStr);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
};

export const formatDateDDMMMYYYY = (dateStr: string | Date | null | undefined): string => {
  const display = formatDateDisplay(dateStr);
  if (!display || display === '-') return '-';
  // Convert "03 Dec 2026" -> "03-Dec-2026"
  return display.includes('-') ? display : display.replace(/\s+/g, '-');
};

export const formatGeneratedDateTime = (date: Date = new Date()): string => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: OFFICE_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${pick('day')}-${pick('month')}-${pick('year')}, ${pick('hour')}:${pick('minute')} ${pick('dayPeriod')}`;
};

export const formatDurationClock = (seconds: number): string =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');

export const formatWorkingDurationText = (
  workingMinutes?: number | null,
  workingHours?: number | null
): string => {
  const mins =
    workingMinutes !== undefined && workingMinutes !== null && Number(workingMinutes) > 0
      ? Math.round(Number(workingMinutes))
      : workingHours !== undefined && workingHours !== null && Number(workingHours) > 0
      ? Math.round(Number(workingHours) * 60)
      : 0;
  if (mins <= 0) return '-';
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs === 0) {
    return `${rem} ${rem === 1 ? 'Minute' : 'Minutes'}`;
  }
  const hrLabel = `${hrs} ${hrs === 1 ? 'Hour' : 'Hours'}`;
  const minStr = String(rem).padStart(2, '0');
  const minLabel = `${minStr} ${rem === 1 ? 'Minute' : 'Minutes'}`;
  return `${hrLabel} ${minLabel}`;
};

export const toTime24HHMMSS = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  const ampm = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (ampm) {
    let h = parseInt(ampm[1], 10);
    const m = ampm[2];
    const s = ampm[3] || '00';
    const period = ampm[4].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}:${s}`;
  }
  const hhmm = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hhmm) {
    const h = parseInt(hhmm[1], 10);
    if (h >= 0 && h <= 23) {
      return `${String(h).padStart(2, '0')}:${hhmm[2]}:${hhmm[3] || '00'}`;
    }
  }
  return null;
};

export const formatDateTime12Hour = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const d = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: OFFICE_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
};

export default {
  OFFICE_TIMEZONE,
  getOfficeDateParts,
  getTodayDateString,
  parseTimeToMinutes,
  getDateRange,
  isWeekend,
  formatTimeHHMM,
  formatTime12Hour,
  formatDateTime12Hour,
  toTime24HHMMSS,
  formatDateDisplay,
  formatDateDDMMMYYYY,
  formatGeneratedDateTime,
  formatWorkingDurationText,
};
