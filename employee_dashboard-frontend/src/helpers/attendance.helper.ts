/**
 * Format late minutes as human-readable Late Duration.
 * Examples:
 * - 0 -> "0 Hours 0 Minutes"
 * - 5 -> "5 Minutes"
 * - 60 -> "1 Hour 0 Minutes"
 * - 172 -> "2 Hours 52 Minutes"
 */
export const formatLateDuration = (lateMinutes: number): string => {
  const mins = Math.max(0, Math.round(Number(lateMinutes) || 0));
  if (mins === 0) return '0 Hours 0 Minutes';
  const hours = Math.floor(mins / 60);
  const remMinutes = mins % 60;
  if (hours === 0) {
    return `${remMinutes} ${remMinutes === 1 ? 'Minute' : 'Minutes'}`;
  }
  const hrLabel = `${hours} ${hours === 1 ? 'Hour' : 'Hours'}`;
  const minLabel = `${remMinutes} ${remMinutes === 1 ? 'Minute' : 'Minutes'}`;
  return `${hrLabel} ${minLabel}`;
};

/**
 * Format ISO timestamp or HH:mm / hh:mm AM|PM string strictly in 12-hour format (e.g. "09:35 AM").
 */
export const formatTime12Hour = (value?: string | null, fallback = '--:--'): string => {
  if (!value) return fallback;
  const trimmed = String(value).trim();
  if (!trimmed) return fallback;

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

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
};

/**
 * Convert a 12-hour ("02:30 PM"), 24-hour ("14:30"), or ISO time value into "HH:mm" for <input type="time">.
 */
export const toTimeInputHHMM = (value?: string | null): string => {
  if (!value) return '';
  const trimmed = String(value).trim();
  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = parseInt(ampmMatch[1], 10);
    const m = ampmMatch[2];
    const period = ampmMatch[3].toUpperCase();
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const hhmmMatch = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hhmmMatch) {
    return `${String(parseInt(hhmmMatch[1], 10)).padStart(2, '0')}:${hhmmMatch[2]}`;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}`;
};

/**
 * Format YYYY-MM-DD cleanly for Excel/CSV & UI ("30 Nov 2026") so Excel never truncates dates to ####.
 */
export const formatDateDisplay = (dateStr?: string | null): string => {
  if (!dateStr) return '—';
  const clean = String(dateStr).trim().slice(0, 10);
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const parsed = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]), 12, 0, 0);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(parsed);
    }
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return String(dateStr);
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
};

/**
 * Format working duration consistently as "Xh YYm".
 */
export const formatWorkingDuration = (
  workingMinutes?: number | null,
  workingHours?: number | null,
  fallback = '—'
): string => {
  const mins =
    workingMinutes !== undefined && workingMinutes !== null && Number(workingMinutes) > 0
      ? Math.round(Number(workingMinutes))
      : workingHours !== undefined && workingHours !== null && Number(workingHours) > 0
      ? Math.round(Number(workingHours) * 60)
      : 0;
  if (mins <= 0) return fallback;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return `${hrs}h ${String(rem).padStart(2, '0')}m`;
};

/**
 * Compute live working timer string (HH:MM:SS) from clock-in ISO timestamp.
 */
export const formatWorkingTimer = (clockInIso?: string | null, nowMs: number = Date.now()): string => {
  if (!clockInIso) return '00:00:00';
  const startMs = new Date(clockInIso).getTime();
  if (Number.isNaN(startMs)) return '00:00:00';
  const totalSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};
