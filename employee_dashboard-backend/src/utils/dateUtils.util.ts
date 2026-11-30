export const getTodayDateString = (date: Date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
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
  return `${hrs}h ${String(rem).padStart(2, '0')}m`;
};

export default {
  getTodayDateString,
  parseTimeToMinutes,
  getDateRange,
  isWeekend,
  formatTimeHHMM,
  formatTime12Hour,
  formatDateDisplay,
  formatWorkingDurationText,
};
