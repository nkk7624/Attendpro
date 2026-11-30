import type { DayAttendanceStatus, ShiftCode, ShiftDefinition } from '../types/attendpro';

export const SHIFT_DEFINITIONS: Record<ShiftCode, ShiftDefinition> = {
  'Shift A': {
    code: 'Shift A',
    name: 'Shift A (Morning)',
    timeLabelIst: '06:00 AM – 02:30 PM IST',
    startTime: '06:00',
    endTime: '14:30',
    defaultHours: 8.5,
    overnight: false,
  },
  'Shift B': {
    code: 'Shift B',
    name: 'Shift B (Afternoon)',
    timeLabelIst: '02:30 PM – 11:00 PM IST',
    startTime: '14:30',
    endTime: '23:00',
    defaultHours: 8.5,
    overnight: false,
  },
  'Shift C': {
    code: 'Shift C',
    name: 'Shift C (Night)',
    timeLabelIst: '11:00 PM – 06:00 AM IST',
    startTime: '23:00',
    endTime: '06:00',
    defaultHours: 7.0,
    overnight: true,
  },
  Custom: {
    code: 'Custom',
    name: 'Custom Shift',
    timeLabelIst: 'Custom IST Hours',
    startTime: '09:00',
    endTime: '17:30',
    defaultHours: 8.5,
    overnight: false,
  },
};

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatHoursLabel(hours: number): string {
  const safe = Math.max(0, Number.isFinite(hours) ? hours : 0);
  const totalMins = Math.round(safe * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatTime12Ist(hhmm?: string): string {
  if (!hhmm || !hhmm.includes(':')) return '—';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function calculateWorkedFromTimes(checkIn?: string, checkOut?: string): number {
  if (!checkIn || !checkOut || !checkIn.includes(':') || !checkOut.includes(':')) return 0;
  const [inH, inM] = checkIn.split(':').map(Number);
  const [outH, outM] = checkOut.split(':').map(Number);
  if ([inH, inM, outH, outM].some((n) => Number.isNaN(n))) return 0;
  const startMins = inH * 60 + inM;
  let endMins = outH * 60 + outM;
  if (endMins <= startMins) {
    endMins += 24 * 60; // overnight shift (e.g. Shift C 23:00 -> 06:00)
  }
  const diffMins = endMins - startMins;
  return Math.round((diffMins / 60) * 100) / 100;
}

export function calculateOtHours(workedHours: number, targetHours: number, isWeekOff = false): number {
  const safeWorked = Math.max(0, Number.isFinite(workedHours) ? workedHours : 0);
  const safeTarget = Math.max(0, Number.isFinite(targetHours) ? targetHours : 0);
  if (isWeekOff) {
    return Math.round(safeWorked * 100) / 100;
  }
  if (safeWorked < safeTarget) return 0;
  const extra = safeWorked - safeTarget;
  return extra > 0 ? Math.round(extra * 100) / 100 : 0;
}

/**
 * Classifies tracked attendance from worked hours vs shift-wise target hours:
 * - worked < 4h             => Absent (0h OT)
 * - 4h <= worked < target   => Half Day (0h OT)
 * - worked >= target        => Present (extra hours above target = OT)
 */
export function classifyAttendanceFromHours(
  workedHours: number,
  targetHours: number
): { status: DayAttendanceStatus; otHours: number } {
  const safeWorked = Math.max(0, Number.isFinite(workedHours) ? workedHours : 0);
  const safeTarget = Math.max(0.5, Number.isFinite(targetHours) ? targetHours : 8.5);
  if (safeWorked < 4) {
    return { status: 'Absent', otHours: 0 };
  }
  if (safeWorked < safeTarget) {
    return { status: 'Half Day', otHours: 0 };
  }
  const extra = Math.round((safeWorked - safeTarget) * 100) / 100;
  return { status: 'Present', otHours: extra > 0 ? extra : 0 };
}

export function getIstNowString(): string {
  return new Date().toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }) + ' IST';
}

export function getIstTime24(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = parts.find((p) => p.type === 'hour')?.value || '09';
  const m = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export function getIstTodayIso(): string {
  // Formats current date in Asia/Kolkata as YYYY-MM-DD
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '11';
  const d = parts.find((p) => p.type === 'day')?.value || '30';
  return `${y}-${m}-${d}`;
}

export function getMonthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, 1);
  return dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function addMinutesToTime(hhmm: string, deltaMins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const total = (((h * 60 + m + deltaMins) % 1440) + 1440) % 1440;
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}
