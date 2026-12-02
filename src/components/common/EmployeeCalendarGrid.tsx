import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { DailyAttendanceEntry, DayAttendanceStatus, EmployeeProfile } from '../../types/attendpro';
import {
  calculateWorkedFromTimes,
  classifyAttendanceFromHours,
  detectShiftFromCheckInOut,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIsoWeekday,
  getMonthLabel,
  shiftYearMonth,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

interface EmployeeCalendarGridProps {
  employee: EmployeeProfile;
  yearMonth: string;
  onChangeMonth: (nextYm: string) => void;
  editable: boolean;
  onlyTracked?: boolean;
}

type StatusFilter = 'All' | DayAttendanceStatus | 'With OT';

const STATUS_STYLE: Record<DayAttendanceStatus, { badge: string; cell: string; icon: string }> = {
  Present: {
    badge: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    cell: 'bg-white border-emerald-200/80 hover:border-emerald-400',
    icon: 'check_circle',
  },
  'Half Day': {
    badge: 'text-amber-700 bg-amber-50 border-amber-200',
    cell: 'bg-amber-50/40 border-amber-200 hover:border-amber-300',
    icon: 'contrast',
  },
  Absent: {
    badge: 'text-rose-700 bg-rose-50 border-rose-200',
    cell: 'bg-rose-50/40 border-rose-200 hover:border-rose-300',
    icon: 'cancel',
  },
  'Week Off': {
    badge: 'text-slate-600 bg-slate-100 border-slate-200',
    cell: 'bg-slate-50/80 border-slate-200 hover:border-slate-300',
    icon: 'weekend',
  },
  Leave: {
    badge: 'text-blue-700 bg-blue-50 border-blue-200',
    cell: 'bg-blue-50/40 border-blue-200 hover:border-blue-300',
    icon: 'event_busy',
  },
};

function hasWorkedData(entry: DailyAttendanceEntry): boolean {
  return (
    entry.status === 'Present' ||
    entry.status === 'Half Day' ||
    (entry.status === 'Absent' && (Boolean(entry.checkIn) || entry.workedHours > 0))
  );
}

export const EmployeeCalendarGrid: React.FC<EmployeeCalendarGridProps> = ({
  employee,
  yearMonth,
  onChangeMonth,
  editable,
  onlyTracked = false,
}) => {
  const { getMonthEntriesForEmployee, getTrackedEntriesForEmployee, updateAttendanceDay } = useApp();
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [filter, setFilter] = useState<StatusFilter>('All');
  const [selectedDate, setSelectedDate] = useState<string>(() => `${yearMonth}-01`);

  const trackedEntries = useMemo(
    () =>
      onlyTracked
        ? getTrackedEntriesForEmployee(employee.empCode, yearMonth)
        : getMonthEntriesForEmployee(employee.empCode, yearMonth),
    [employee.empCode, getMonthEntriesForEmployee, getTrackedEntriesForEmployee, onlyTracked, yearMonth]
  );

  const entryByDate = useMemo(() => {
    const map = new Map<string, DailyAttendanceEntry>();
    for (const item of trackedEntries) {
      map.set(item.date, item);
    }
    return map;
  }, [trackedEntries]);

  // All calendar dates in the selected month
  const monthDates = useMemo(() => {
    const [yStr, mStr] = yearMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const daysInMonth = new Date(year, month, 0).getDate();
    const dates: string[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      dates.push(`${yearMonth}-${String(day).padStart(2, '0')}`);
    }
    return dates;
  }, [yearMonth]);

  // Keep selectedDate pointing to a relevant tracked date (or next scheduled shift date) when month changes
  useEffect(() => {
    const isNextShiftSelected =
      onlyTracked &&
      employee.nextShiftOverride?.effectiveDate === selectedDate &&
      selectedDate.startsWith(yearMonth);
    if (onlyTracked) {
      if (!selectedDate.startsWith(yearMonth) || (!entryByDate.has(selectedDate) && !isNextShiftSelected)) {
        const lastTracked = trackedEntries[trackedEntries.length - 1];
        setSelectedDate(lastTracked ? lastTracked.date : `${yearMonth}-01`);
      }
    } else if (!selectedDate.startsWith(yearMonth)) {
      const lastTracked = trackedEntries[trackedEntries.length - 1];
      setSelectedDate(lastTracked ? lastTracked.date : `${yearMonth}-01`);
    }
  }, [employee.nextShiftOverride?.effectiveDate, entryByDate, onlyTracked, selectedDate, trackedEntries, yearMonth]);

  const selectedSavedEntry = entryByDate.get(selectedDate);

  // In editable (Admin) mode, allow selecting unmarked days too; in onlyTracked mode, allow previewing nextShiftOverride day
  const selectedEntry: DailyAttendanceEntry | undefined = useMemo(() => {
    if (selectedSavedEntry) return selectedSavedEntry;
    if (onlyTracked) {
      if (employee.nextShiftOverride && employee.nextShiftOverride.effectiveDate === selectedDate) {
        return {
          id: `${employee.ownerAdminId}__${employee.empCode}-${selectedDate}`,
          ownerAdminId: employee.ownerAdminId,
          ownerEmpKey: employee.ownerEmpKey,
          empCode: employee.empCode,
          date: selectedDate,
          status: 'Week Off',
          shift: employee.nextShiftOverride.shift,
          targetHours: employee.nextShiftOverride.customWorkHours,
          workedHours: 0,
          otHours: 0,
          note: employee.nextShiftOverride.note || 'Upcoming shift scheduled by Admin',
        };
      }
      return trackedEntries[trackedEntries.length - 1];
    }
    const weekday = getIsoWeekday(selectedDate);
    const isWeekOff = employee.weekOffDays.includes(weekday);
    return {
      id: `${employee.ownerAdminId}__${employee.empCode}-${selectedDate}`,
      ownerAdminId: employee.ownerAdminId,
      ownerEmpKey: employee.ownerEmpKey,
      empCode: employee.empCode,
      date: selectedDate,
      status: isWeekOff ? 'Week Off' : 'Absent',
      shift: employee.shift,
      targetHours: employee.customWorkHours,
      workedHours: 0,
      otHours: 0,
      note: isWeekOff ? 'Weekly off (not yet saved)' : 'Not marked yet',
    };
  }, [employee, onlyTracked, selectedDate, selectedSavedEntry, trackedEntries]);

  // Editor form state (used when editable === true)
  const [editStatus, setEditStatus] = useState<DayAttendanceStatus>('Present');
  const [editCheckIn, setEditCheckIn] = useState('06:00');
  const [editCheckOut, setEditCheckOut] = useState('14:30');
  const [editWorkedHours, setEditWorkedHours] = useState(8.5);
  const [editOtHours, setEditOtHours] = useState(0);
  const [manualOt, setManualOt] = useState(false);
  const [editNote, setEditNote] = useState('');

  useEffect(() => {
    if (!selectedEntry) return;
    setEditStatus(selectedEntry.status);
    setEditCheckIn(selectedEntry.checkIn || employee.shiftStart);
    setEditCheckOut(selectedEntry.checkOut || employee.shiftEnd);
    setEditWorkedHours(selectedEntry.workedHours);
    setEditOtHours(selectedEntry.otHours);
    setManualOt(Boolean(selectedEntry.otManualOverride));
    setEditNote(selectedSavedEntry ? selectedEntry.note || '' : '');
  }, [selectedEntry, selectedSavedEntry, employee.shiftStart, employee.shiftEnd]);

  const stats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    let weekOff = 0;
    let leave = 0;
    let totalWorked = 0;
    let totalOt = 0;

    for (const e of trackedEntries) {
      if (e.status === 'Present') present++;
      if (e.status === 'Half Day') halfDay++;
      if (e.status === 'Absent') absent++;
      if (e.status === 'Week Off') weekOff++;
      if (e.status === 'Leave') leave++;
      totalWorked += e.workedHours;
      totalOt += e.otHours;
    }
    return {
      trackedCount: trackedEntries.length,
      present,
      halfDay,
      absent,
      weekOff,
      leave,
      totalWorked: Math.round(totalWorked * 100) / 100,
      totalOt: Math.round(totalOt * 100) / 100,
    };
  }, [trackedEntries]);

  const filteredEntries = useMemo(() => {
    if (filter === 'All') return trackedEntries;
    if (filter === 'With OT') return trackedEntries.filter((e) => e.otHours > 0);
    return trackedEntries.filter((e) => e.status === filter);
  }, [trackedEntries, filter]);

  // Leading empty cells for calendar alignment (Sunday = 0)
  const leadingEmptyDays = useMemo(() => {
    const [y, m] = yearMonth.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1).getDay();
  }, [yearMonth]);

  const liveDetectedShift = useMemo(
    () => detectShiftFromCheckInOut(editCheckIn, editCheckOut, employee),
    [editCheckIn, editCheckOut, employee]
  );

  const selectedDayShift = useMemo(
    () =>
      detectShiftFromCheckInOut(
        selectedEntry?.checkIn,
        selectedEntry?.checkOut,
        employee
      ),
    [employee, selectedEntry?.checkIn, selectedEntry?.checkOut]
  );

  const applyHourClassification = (worked: number, targetHours: number) => {
    const classified = classifyAttendanceFromHours(worked, targetHours);
    setEditStatus(classified.status);
    if (!manualOt) {
      setEditOtHours(classified.otHours);
    }
  };

  const handleTimeChange = (nextIn: string, nextOut: string) => {
    setEditCheckIn(nextIn);
    setEditCheckOut(nextOut);
    const worked = calculateWorkedFromTimes(nextIn, nextOut);
    setEditWorkedHours(worked);
    const detected = detectShiftFromCheckInOut(nextIn, nextOut, employee);
    applyHourClassification(worked, detected.targetHours);
  };

  const handleWorkedChange = (val: number) => {
    const safe = Math.max(0, Number.isFinite(val) ? val : 0);
    setEditWorkedHours(safe);
    applyHourClassification(safe, liveDetectedShift.targetHours);
  };

  const handleStatusButtonClick = (st: DayAttendanceStatus) => {
    setEditStatus(st);
    if (st === 'Week Off' || st === 'Leave') {
      setEditWorkedHours(0);
      setEditOtHours(0);
      setManualOt(false);
    } else if (st === 'Present' && editWorkedHours === 0) {
      const nextIn = editCheckIn || employee.shiftStart;
      const nextOut = editCheckOut || employee.shiftEnd;
      setEditCheckIn(nextIn);
      setEditCheckOut(nextOut);
      const w = calculateWorkedFromTimes(nextIn, nextOut);
      const detected = detectShiftFromCheckInOut(nextIn, nextOut, employee);
      setEditWorkedHours(w);
      setEditOtHours(classifyAttendanceFromHours(w, detected.targetHours).otHours);
    } else if (st === 'Half Day' && (editWorkedHours < 4 || editWorkedHours >= liveDetectedShift.targetHours)) {
      const halfHours = Math.max(4, Math.round((liveDetectedShift.targetHours / 2) * 100) / 100);
      setEditWorkedHours(halfHours);
      setEditOtHours(0);
      setManualOt(false);
    } else if (st === 'Absent') {
      setEditOtHours(0);
      setManualOt(false);
      if (editWorkedHours >= 4) {
        setEditWorkedHours(0);
      }
    }
  };

  const handleSaveDay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const includeTimes =
      editStatus === 'Present' ||
      editStatus === 'Half Day' ||
      (editStatus === 'Absent' && editWorkedHours > 0);
    const detected = includeTimes
      ? detectShiftFromCheckInOut(editCheckIn, editCheckOut, employee)
      : null;

    updateAttendanceDay(employee.empCode, selectedEntry.date, {
      status: editStatus,
      shift: detected?.shift,
      targetHours: detected?.targetHours,
      checkIn: includeTimes ? editCheckIn : undefined,
      checkOut: includeTimes ? editCheckOut : undefined,
      workedHours: includeTimes ? editWorkedHours : 0,
      otHours: editStatus === 'Present' ? editOtHours : 0,
      otManualOverride: manualOt,
      note: editNote.trim() || undefined,
    });
  };

  const filterOptions: StatusFilter[] = onlyTracked
    ? ['All', 'Present', 'Half Day', 'Absent', 'With OT']
    : ['All', 'Present', 'Half Day', 'Absent', 'Week Off', 'Leave', 'With OT'];

  const showTimedInputs =
    editStatus === 'Present' ||
    editStatus === 'Half Day' ||
    (editStatus === 'Absent' && editWorkedHours > 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Monthly Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Present Days</div>
          <div className="text-2xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {stats.present}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Half Days (4h+)</div>
          <div className="text-2xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {stats.halfDay}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">{onlyTracked ? 'Absent (<4h)' : 'Absent Days'}</div>
          <div className="text-2xl font-display font-bold text-rose-700 font-mono tabular-nums mt-1">
            {stats.absent}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">{onlyTracked ? 'Tracked Days' : 'Week Off / Leave'}</div>
          <div className="text-2xl font-display font-bold text-slate-700 font-mono tabular-nums mt-1">
            {onlyTracked ? stats.trackedCount : `${stats.weekOff} / ${stats.leave}`}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Total Work Hours</div>
          <div className="text-2xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatHoursLabel(stats.totalWorked)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Total OT Time</div>
          <div className="text-2xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {formatHoursLabel(stats.totalOt)}
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeMonth(shiftYearMonth(yearMonth, -1))}
            className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700"
            aria-label="Previous month"
          >
            <span className="material-symbols-outlined text-lg">chevron_left</span>
          </button>
          <span className="text-sm font-display font-bold text-slate-900 min-w-[140px] text-center">
            {getMonthLabel(yearMonth)}
          </span>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftYearMonth(yearMonth, 1))}
            className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700"
            aria-label="Next month"
          >
            <span className="material-symbols-outlined text-lg">chevron_right</span>
          </button>
        </div>

        {/* Filter Buttons */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {filterOptions.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                filter === item ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        {/* View Toggle */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
              viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <span className="material-symbols-outlined text-sm">calendar_month</span>
            <span>Calendar</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
              viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <span className="material-symbols-outlined text-sm">table_rows</span>
            <span>Hours &amp; OT List</span>
          </button>
        </div>
      </div>

      {onlyTracked && (
        <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl px-4 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <span>
            Showing <strong>only tracked days</strong> recorded by this app via QR scan or Admin entry.
          </span>
          <span className="font-mono text-[11px] text-slate-600">
            Rules ({selectedDayShift.shift}): &lt;4h = Absent · 4h–{formatHoursLabel(selectedDayShift.targetHours)} = Half Day · &ge;
            {formatHoursLabel(selectedDayShift.targetHours)} = Present + OT
          </span>
        </div>
      )}

      {/* Main Split: Calendar/List + Day Inspector/Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-4">
          {viewMode === 'calendar' ? (
            <>
              <div className="grid grid-cols-7 gap-2 pb-2 mb-2 border-b border-slate-100">
                {WEEKDAY_NAMES.map((day) => (
                  <div key={day} className="text-center text-xs font-semibold text-slate-500 py-1">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: leadingEmptyDays }).map((_, i) => (
                  <div key={`empty-${i}`} className="min-h-[84px] rounded-lg bg-slate-50/40" />
                ))}
                {monthDates.map((iso) => {
                  const dayNum = Number(iso.split('-')[2]);
                  const entry = entryByDate.get(iso);
                  const isSelected = selectedDate === iso;

                  const isNextShiftDate = employee.nextShiftOverride?.effectiveDate === iso;

                  // In Employee View (onlyTracked), untracked days are rendered neutrally without synthetic status
                  if (!entry && onlyTracked) {
                    if (isNextShiftDate && employee.nextShiftOverride) {
                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => setSelectedDate(iso)}
                          className={`min-h-[88px] p-2 rounded-lg border text-left flex flex-col justify-between transition-all bg-indigo-50/70 border-indigo-300 hover:border-indigo-400 ${
                            isSelected ? 'ring-2 ring-indigo-600' : ''
                          }`}
                        >
                          <span className="text-xs font-mono font-bold text-indigo-900 tabular-nums">{dayNum}</span>
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 border border-indigo-200 text-[10px] font-semibold text-indigo-800 w-fit">
                            Next: {employee.nextShiftOverride.shift}
                          </span>
                        </button>
                      );
                    }
                    return (
                      <div
                        key={iso}
                        className="min-h-[88px] p-2 rounded-lg border border-slate-100 bg-slate-50/50 flex flex-col justify-between text-slate-400"
                      >
                        <span className="text-xs font-mono font-medium tabular-nums">{dayNum}</span>
                        <span className="text-[10px] text-slate-300">—</span>
                      </div>
                    );
                  }

                  if (!entry) {
                    const weekday = getIsoWeekday(iso);
                    const isWo = employee.weekOffDays.includes(weekday);
                    return (
                      <button
                        key={iso}
                        type="button"
                        onClick={() => setSelectedDate(iso)}
                        className={`min-h-[88px] p-2 rounded-lg border text-left flex flex-col justify-between transition-all ${
                          isNextShiftDate
                            ? 'bg-indigo-50/70 border-indigo-300 hover:border-indigo-400'
                            : isWo
                            ? 'bg-slate-50/90 border-slate-200 hover:border-slate-300'
                            : 'bg-white border-dashed border-slate-200 hover:border-secondary/60'
                        } ${isSelected ? 'ring-2 ring-secondary border-secondary' : ''} ${
                          filter !== 'All' ? 'opacity-30' : 'opacity-100'
                        }`}
                      >
                        <span className="text-xs font-mono font-bold text-slate-700 tabular-nums">{dayNum}</span>
                        {isNextShiftDate && employee.nextShiftOverride ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 border border-indigo-200 text-[10px] font-semibold text-indigo-800 w-fit">
                            Next: {employee.nextShiftOverride.shift}
                          </span>
                        ) : (
                          <span className="text-[10px] font-medium text-slate-400">
                            {isWo ? 'Week Off' : 'Not Marked'}
                          </span>
                        )}
                      </button>
                    );
                  }

                  const style = STATUS_STYLE[entry.status];
                  const dimmed =
                    filter !== 'All' &&
                    ((filter === 'With OT' && entry.otHours <= 0) ||
                      (filter !== 'With OT' && entry.status !== filter));

                  return (
                    <button
                      key={entry.date}
                      type="button"
                      onClick={() => setSelectedDate(entry.date)}
                      className={`min-h-[88px] p-2 rounded-lg border text-left flex flex-col justify-between transition-all ${
                        style.cell
                      } ${isSelected ? 'ring-2 ring-secondary border-secondary' : ''} ${
                        dimmed ? 'opacity-30' : 'opacity-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 w-full">
                        <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">{dayNum}</span>
                        {entry.otHours > 0 && (
                          <span className="text-[10px] font-mono font-semibold text-amber-700 tabular-nums">
                            +{entry.otHours}h OT
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-0.5 mt-1">
                        {isNextShiftDate && employee.nextShiftOverride && (
                          <span className="inline-flex items-center px-1 py-0.5 rounded bg-indigo-100 text-[9px] font-semibold text-indigo-800 w-fit">
                            Next: {employee.nextShiftOverride.shift}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold w-fit ${style.badge}`}
                        >
                          {entry.status}
                        </span>
                        {hasWorkedData(entry) && (
                          <span className="text-[11px] font-mono text-slate-600 tabular-nums truncate">
                            {entry.checkIn && !entry.checkOut
                              ? `In ${formatTime12Ist(entry.checkIn)}`
                              : formatHoursLabel(entry.workedHours)}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Shift</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Check In (IST)</th>
                    <th className="py-2.5 px-3">Check Out (IST)</th>
                    <th className="py-2.5 px-3 text-right">Target</th>
                    <th className="py-2.5 px-3 text-right">Worked</th>
                    <th className="py-2.5 px-3 text-right">OT Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredEntries.map((entry) => {
                    const style = STATUS_STYLE[entry.status];
                    const isSelected = selectedEntry?.date === entry.date;
                    const showTimes = hasWorkedData(entry);
                    return (
                      <tr
                        key={entry.date}
                        onClick={() => setSelectedDate(entry.date)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {formatShortDate(entry.date)}
                        </td>
                        <td className="py-2.5 px-3 text-xs font-semibold text-indigo-800 whitespace-nowrap">
                          {entry.shift}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-semibold ${style.badge}`}
                          >
                            {entry.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700 tabular-nums">
                          {showTimes ? formatTime12Ist(entry.checkIn) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700 tabular-nums">
                          {showTimes ? formatTime12Ist(entry.checkOut) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 text-right tabular-nums">
                          {formatHoursLabel(entry.targetHours)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                          {showTimes ? formatHoursLabel(entry.workedHours) : '0h 00m'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-right tabular-nums">
                          {entry.otHours > 0 ? (
                            <span className="text-amber-700">+{formatHoursLabel(entry.otHours)}</span>
                          ) : (
                            <span className="text-slate-400">0h 00m</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredEntries.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-sm text-slate-500">
                        {onlyTracked
                          ? 'No tracked activity recorded yet for this month. Scan an Admin QR code to clock in.'
                          : 'No tracked days match this filter.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side Panel: Day Details / Admin Editor */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
          {selectedEntry ? (
            <>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500">Selected Date</div>
                  <h3 className="text-lg font-display font-bold text-slate-900">
                    {formatShortDate(selectedEntry.date)}
                  </h3>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {(editable && showTimedInputs ? liveDetectedShift : selectedDayShift).shift} ·{' '}
                    {(editable && showTimedInputs ? liveDetectedShift : selectedDayShift).timeLabelIst}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-semibold ${
                    STATUS_STYLE[selectedEntry.status].badge
                  }`}
                >
                  {selectedEntry.status}
                </span>
              </div>

              {employee.nextShiftOverride &&
                selectedDate === employee.nextShiftOverride.effectiveDate && (
                  <div className="rounded-lg bg-indigo-50 border border-indigo-200 p-3 text-xs text-indigo-900 flex flex-col gap-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-base">event_upcoming</span>
                      <span>Scheduled Next-Day Shift: {employee.nextShiftOverride.shift}</span>
                    </div>
                    <div className="font-mono text-[11px] text-indigo-700">
                      {formatTime12Ist(employee.nextShiftOverride.shiftStart)} –{' '}
                      {formatTime12Ist(employee.nextShiftOverride.shiftEnd)} IST · Target{' '}
                      {formatHoursLabel(employee.nextShiftOverride.customWorkHours)}
                    </div>
                    {employee.nextShiftOverride.note && (
                      <div className="text-[11px] text-indigo-800">{employee.nextShiftOverride.note}</div>
                    )}
                  </div>
                )}

              {editable ? (
                <form onSubmit={handleSaveDay} className="flex flex-col gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Attendance Status
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(['Present', 'Half Day', 'Absent', 'Week Off', 'Leave'] as DayAttendanceStatus[]).map(
                        (st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleStatusButtonClick(st)}
                            className={`py-2 px-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                              editStatus === st
                                ? 'bg-primary text-white border-primary'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {st}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {showTimedInputs && (
                    <>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Check In (IST)
                          </label>
                          <input
                            type="time"
                            value={editCheckIn}
                            onChange={(e) => handleTimeChange(e.target.value, editCheckOut)}
                            className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Check Out (IST)
                          </label>
                          <input
                            type="time"
                            value={editCheckOut}
                            onChange={(e) => handleTimeChange(editCheckIn, e.target.value)}
                            className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Worked Hours
                          </label>
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            max="24"
                            value={editWorkedHours}
                            onChange={(e) => handleWorkedChange(Number(e.target.value))}
                            className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                          <span className="text-[11px] text-slate-500 mt-0.5 block">
                            {liveDetectedShift.shift} target: {formatHoursLabel(liveDetectedShift.targetHours)}
                          </span>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-700">OT Hours</label>
                            <button
                              type="button"
                              onClick={() => {
                                setManualOt(false);
                                setEditOtHours(
                                  classifyAttendanceFromHours(editWorkedHours, liveDetectedShift.targetHours).otHours
                                );
                              }}
                              className="text-[11px] font-semibold text-secondary hover:underline"
                            >
                              Auto
                            </button>
                          </div>
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            max="24"
                            value={editOtHours}
                            onChange={(e) => {
                              setManualOt(true);
                              setEditOtHours(Math.max(0, Math.min(24, Number(e.target.value) || 0)));
                            }}
                            className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-amber-700 font-semibold focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                          <span className="text-[11px] text-slate-500 mt-0.5 block">
                            {manualOt ? 'Manual override' : 'Auto: Worked - Target'}
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Note</label>
                    <input
                      type="text"
                      maxLength={300}
                      value={editNote}
                      onChange={(e) => setEditNote(e.target.value)}
                      placeholder="Optional note for this day..."
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                    />
                  </div>

                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-lg bg-secondary hover:bg-secondary-container text-white text-sm font-semibold transition-colors"
                  >
                    Save Day Attendance &amp; OT
                  </button>
                </form>
              ) : (
                <div className="flex flex-col gap-3 text-sm">
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Day Shift (Auto from Punch)</span>
                    <span className="font-semibold text-slate-900">{selectedEntry.shift}</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Check In (IST)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {hasWorkedData(selectedEntry) ? formatTime12Ist(selectedEntry.checkIn) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Check Out (IST)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {hasWorkedData(selectedEntry) ? formatTime12Ist(selectedEntry.checkOut) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Daily Target Hours</span>
                    <span className="font-mono text-slate-700 tabular-nums">
                      {formatHoursLabel(selectedEntry.targetHours)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Worked Hours</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {hasWorkedData(selectedEntry)
                        ? formatHoursLabel(selectedEntry.workedHours)
                        : '0h 00m'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Overtime (OT)</span>
                    <span className="font-mono font-bold text-amber-700 tabular-nums">
                      {formatHoursLabel(selectedEntry.otHours)}
                    </span>
                  </div>
                  {selectedEntry.note && (
                    <div className="pt-1">
                      <div className="text-xs text-slate-500 mb-1">Tracked Activity Note</div>
                      <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                        {selectedEntry.note}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-slate-500 py-8 text-center">
              {onlyTracked
                ? 'No tracked activity recorded for this month yet. Scan an Admin QR code to record In/Out time.'
                : 'Select a date on the calendar.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
