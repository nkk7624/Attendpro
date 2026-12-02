import type {
  DailyAttendanceEntry,
  DayAttendanceStatus,
  EmployeeProfile,
  ShiftCode,
  ShiftDefinition,
} from '../types/attendpro';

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
  if (endMins === startMins) return 0;
  if (endMins < startMins) {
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

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getIstTomorrowIso(): string {
  return shiftIsoDate(getIstTodayIso(), 1);
}

export function getIsoWeekday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function toMinutes24(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return ((h * 60 + m) % 1440 + 1440) % 1440;
}

function circularMinuteDistance(aMins: number, bMins: number): number {
  const diff = Math.abs(aMins - bMins);
  return Math.min(diff, 1440 - diff);
}

/**
 * Automatically maps any IST clock-in time to the matching Shift A / B / C schedule:
 * - 04:30 to 12:59 IST -> Shift A (06:00 AM - 02:30 PM, 8.5h)
 * - 13:00 to 21:29 IST -> Shift B (02:30 PM - 11:00 PM, 8.5h)
 * - 21:30 to 04:29 IST -> Shift C (11:00 PM - 06:00 AM, 7.0h)
 */
export function detectShiftFromIstTime(time24Ist: string): 'Shift A' | 'Shift B' | 'Shift C' {
  const mins = toMinutes24(time24Ist);
  if (mins >= 4 * 60 + 30 && mins < 13 * 60) {
    return 'Shift A';
  }
  if (mins >= 13 * 60 && mins < 21 * 60 + 30) {
    return 'Shift B';
  }
  return 'Shift C';
}

export interface ResolvedEmployeeShift {
  shift: ShiftCode;
  shiftStart: string;
  shiftEnd: string;
  customWorkHours: number;
  isNextDayOverride: boolean;
  effectiveDate?: string;
}

/**
 * Resolves what shift applies to an employee on a specific YYYY-MM-DD date.
 * If Admin scheduled a Next-Day Shift (`nextShiftOverride`) whose effectiveDate <= dateIso,
 * that scheduled shift becomes active on that date.
 */
export function getEffectiveShiftForDate(
  emp: EmployeeProfile,
  dateIso: string
): ResolvedEmployeeShift {
  const ov = emp.nextShiftOverride;
  if (ov && dateIso >= ov.effectiveDate) {
    return {
      shift: ov.shift,
      shiftStart: ov.shiftStart,
      shiftEnd: ov.shiftEnd,
      customWorkHours: ov.customWorkHours,
      isNextDayOverride: true,
      effectiveDate: ov.effectiveDate,
    };
  }
  return {
    shift: emp.shift,
    shiftStart: emp.shiftStart,
    shiftEnd: emp.shiftEnd,
    customWorkHours: emp.customWorkHours,
    isNextDayOverride: false,
  };
}

export interface QrResolvedShift extends ResolvedEmployeeShift {
  autoFetchedByTime: boolean;
  sourceLabel: string;
}

/**
 * Automatically determines the active shift when an employee scans QR at `scanTime24Ist` on `todayIso`:
 * 1. If a scheduled next-day shift (`nextShiftOverride`) applies for todayIso (or earlier), activate it.
 * 2. When `autoShiftOnQr !== false`, match the scan time against IST shift schedules (Shift A/B/C)
 *    unless the employee has a Custom shift and scanned within ±2h of its start time.
 */
export function resolveShiftForQrClockIn(
  emp: EmployeeProfile,
  todayIso: string,
  scanTime24Ist: string
): QrResolvedShift {
  const scheduled = getEffectiveShiftForDate(emp, todayIso);
  const autoEnabled = emp.autoShiftOnQr !== false;

  if (!autoEnabled) {
    return {
      ...scheduled,
      autoFetchedByTime: false,
      sourceLabel: scheduled.isNextDayOverride
        ? `Scheduled shift (${formatShortDate(scheduled.effectiveDate || todayIso)})`
        : `Assigned ${scheduled.shift}`,
    };
  }

  // Respect Custom shift when punching in near its scheduled window (±120 mins)
  if (scheduled.shift === 'Custom') {
    const scanMins = toMinutes24(scanTime24Ist);
    const startMins = toMinutes24(scheduled.shiftStart);
    if (circularMinuteDistance(scanMins, startMins) <= 120) {
      return {
        ...scheduled,
        autoFetchedByTime: false,
        sourceLabel: scheduled.isNextDayOverride
          ? `Scheduled Custom Shift`
          : `Custom Shift`,
      };
    }
  }

  const detectedCode = detectShiftFromIstTime(scanTime24Ist);
  const def = SHIFT_DEFINITIONS[detectedCode];
  const changedFromAssigned =
    detectedCode !== emp.shift || scheduled.isNextDayOverride;

  // If the employee's scheduled shift for today is the same code and has custom target hours, preserve those hours
  const targetHours =
    scheduled.shift === detectedCode ? scheduled.customWorkHours : def.defaultHours;
  const shiftStart =
    scheduled.shift === detectedCode ? scheduled.shiftStart : def.startTime;
  const shiftEnd =
    scheduled.shift === detectedCode ? scheduled.shiftEnd : def.endTime;

  return {
    shift: detectedCode,
    shiftStart,
    shiftEnd,
    customWorkHours: targetHours,
    isNextDayOverride: scheduled.isNextDayOverride,
    effectiveDate: scheduled.effectiveDate,
    autoFetchedByTime: changedFromAssigned,
    sourceLabel: `Auto-fetched ${detectedCode} (${formatTime12Ist(shiftStart)}–${formatTime12Ist(shiftEnd)} IST)`,
  };
}

function padHHMM(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Math.max(0, Math.min(23, Number(hStr) || 0));
  const m = Math.max(0, Math.min(59, Number(mStr) || 0));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Calculates exact elapsed hours between (checkInDateIso, checkInHHMM) and (checkOutDateIso, checkOutHHMM)
 * in Asia/Kolkata (+05:30), accurately handling overnight shifts and month-end crossings.
 */
export function calculateActualElapsedHours(
  checkInDateIso: string,
  checkInHHMM?: string,
  checkOutDateIso?: string,
  checkOutHHMM?: string
): number {
  if (!checkInDateIso || !checkInHHMM || !checkOutHHMM) return 0;
  if (!checkInHHMM.includes(':') || !checkOutHHMM.includes(':')) return 0;

  const outDate = checkOutDateIso || checkInDateIso;
  const inMs = Date.parse(`${checkInDateIso}T${padHHMM(checkInHHMM)}:00+05:30`);
  const outMs = Date.parse(`${outDate}T${padHHMM(checkOutHHMM)}:00+05:30`);
  if (Number.isNaN(inMs) || Number.isNaN(outMs) || outMs <= inMs) {
    return 0;
  }
  const hours = Math.round(((outMs - inMs) / 3600000) * 100) / 100;
  return Math.max(0, Math.min(24, hours));
}

export interface DetectedDayShift {
  shift: ShiftCode;
  shiftStart: string;
  shiftEnd: string;
  targetHours: number;
  timeLabelIst: string;
}

/**
 * Always determines a day's shift & target hours dynamically from actual Check-In and Check-Out inputs,
 * never forcing a stale default profile shift when timed punches are provided.
 */
export function detectShiftFromCheckInOut(
  checkIn?: string,
  checkOut?: string,
  employee?: EmployeeProfile
): DetectedDayShift {
  if (!checkIn || !checkIn.includes(':')) {
    const fallbackCode: ShiftCode = employee?.shift ?? 'Shift A';
    const def = SHIFT_DEFINITIONS[fallbackCode];
    const start = employee?.shiftStart ?? def.startTime;
    const end = employee?.shiftEnd ?? def.endTime;
    return {
      shift: fallbackCode,
      shiftStart: start,
      shiftEnd: end,
      targetHours: employee?.customWorkHours ?? def.defaultHours,
      timeLabelIst:
        fallbackCode === 'Custom'
          ? `${formatTime12Ist(start)} – ${formatTime12Ist(end)} IST`
          : def.timeLabelIst,
    };
  }

  const inMins = toMinutes24(checkIn);
  const hasOut = Boolean(checkOut && checkOut.includes(':'));
  const outMins = hasOut ? toMinutes24(checkOut!) : null;
  const isOvernight = outMins !== null && outMins < inMins;

  if (employee?.shift === 'Custom') {
    const customStartMins = toMinutes24(employee.shiftStart);
    const customEndMins = toMinutes24(employee.shiftEnd);
    const startNear = circularMinuteDistance(inMins, customStartMins) <= 90;
    const endNear = outMins === null || circularMinuteDistance(outMins, customEndMins) <= 120;
    if (startNear && endNear) {
      return {
        shift: 'Custom',
        shiftStart: employee.shiftStart,
        shiftEnd: employee.shiftEnd,
        targetHours: employee.customWorkHours,
        timeLabelIst: `${formatTime12Ist(employee.shiftStart)} – ${formatTime12Ist(employee.shiftEnd)} IST`,
      };
    }
  }

  let detectedCode: 'Shift A' | 'Shift B' | 'Shift C';
  if (isOvernight) {
    if (inMins >= 20 * 60 + 30 || inMins < 4 * 60 + 30) {
      detectedCode = 'Shift C';
    } else if (inMins >= 13 * 60) {
      detectedCode = 'Shift B';
    } else {
      detectedCode = 'Shift A';
    }
  } else {
    if (inMins >= 21 * 60 + 30 || inMins < 4 * 60 + 30) {
      detectedCode = 'Shift C';
    } else if (inMins >= 13 * 60) {
      detectedCode = 'Shift B';
    } else {
      detectedCode = 'Shift A';
    }
  }

  const def = SHIFT_DEFINITIONS[detectedCode];
  return {
    shift: detectedCode,
    shiftStart: def.startTime,
    shiftEnd: def.endTime,
    targetHours: def.defaultHours,
    timeLabelIst: def.timeLabelIst,
  };
}

export interface ActiveShiftResolution {
  entry?: DailyAttendanceEntry;
  targetDate: string;
  isOvernightCarryover: boolean;
  recentlyCompletedOvernight: boolean;
}

/**
 * Resolves the active shift record for an employee at (todayIso, now24Ist):
 * - Checks todayIso first if punches exist today.
 * - Otherwise checks yesterdayIso for an open overnight check-in (elapsed <= 18h),
 *   or an overnight shift clocked out within the last 2 hours (to prevent duplicate scans).
 */
export function findActiveShiftEntry(
  entriesForEmp: DailyAttendanceEntry[],
  todayIso: string,
  now24Ist: string
): ActiveShiftResolution {
  const todayEntry = entriesForEmp.find((a) => a.date === todayIso);
  if (todayEntry?.checkIn) {
    return {
      entry: todayEntry,
      targetDate: todayIso,
      isOvernightCarryover: false,
      recentlyCompletedOvernight: false,
    };
  }

  const yesterdayIso = shiftIsoDate(todayIso, -1);
  const yesterdayEntry = entriesForEmp.find((a) => a.date === yesterdayIso);

  if (yesterdayEntry?.checkIn && !yesterdayEntry.checkOut) {
    const elapsed = calculateActualElapsedHours(
      yesterdayIso,
      yesterdayEntry.checkIn,
      todayIso,
      now24Ist
    );
    if (elapsed >= 0 && elapsed <= 18) {
      return {
        entry: yesterdayEntry,
        targetDate: yesterdayIso,
        isOvernightCarryover: true,
        recentlyCompletedOvernight: false,
      };
    }
  }

  if (yesterdayEntry?.checkIn && yesterdayEntry.checkOut) {
    const inMins = toMinutes24(yesterdayEntry.checkIn);
    const outMins = toMinutes24(yesterdayEntry.checkOut);
    const nowMins = toMinutes24(now24Ist);
    if (outMins <= inMins) {
      const minsSinceOut = nowMins - outMins;
      if (minsSinceOut >= 0 && minsSinceOut <= 120) {
        return {
          entry: yesterdayEntry,
          targetDate: yesterdayIso,
          isOvernightCarryover: true,
          recentlyCompletedOvernight: true,
        };
      }
    }
  }

  return {
    entry: todayEntry,
    targetDate: todayIso,
    isOvernightCarryover: false,
    recentlyCompletedOvernight: false,
  };
}

