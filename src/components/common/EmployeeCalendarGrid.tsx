import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { DailyAttendanceEntry, DayAttendanceStatus, EmployeeProfile } from '../../types/attendpro';
import {
  calculateOtHours,
  calculateWorkedFromTimes,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getMonthLabel,
  SHIFT_DEFINITIONS,
  shiftYearMonth,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

interface EmployeeCalendarGridProps {
  employee: EmployeeProfile;
  yearMonth: string;
  onChangeMonth: (nextYm: string) => void;
  editable: boolean;
}

type StatusFilter = 'All' | DayAttendanceStatus | 'With OT';

const STATUS_STYLE: Record<DayAttendanceStatus, { badge: string; cell: string; icon: string }> = {
  Present: {
    badge: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    cell: 'bg-white border-slate-200 hover:border-emerald-300',
    icon: 'check_circle',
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

export const EmployeeCalendarGrid: React.FC<EmployeeCalendarGridProps> = ({
  employee,
  yearMonth,
  onChangeMonth,
  editable,
}) => {
  const { getMonthEntriesForEmployee, updateAttendanceDay } = useApp();
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [filter, setFilter] = useState<StatusFilter>('All');
  const [selectedDate, setSelectedDate] = useState<string>(() => `${yearMonth}-01`);

  const entries = useMemo(
    () => getMonthEntriesForEmployee(employee.empCode, yearMonth),
    [employee.empCode, getMonthEntriesForEmployee, yearMonth]
  );

  // Keep selectedDate synced inside current yearMonth
  useEffect(() => {
    if (!selectedDate.startsWith(yearMonth) && entries.length > 0) {
      setSelectedDate(entries[0].date);
    }
  }, [entries, selectedDate, yearMonth]);

  const selectedEntry: DailyAttendanceEntry | undefined =
    entries.find((e) => e.date === selectedDate) ?? entries[0];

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
    setEditNote(selectedEntry.note || '');
  }, [selectedEntry, employee.shiftStart, employee.shiftEnd]);

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let weekOff = 0;
    let leave = 0;
    let totalWorked = 0;
    let totalOt = 0;

    for (const e of entries) {
      if (e.status === 'Present') present++;
      if (e.status === 'Absent') absent++;
      if (e.status === 'Week Off') weekOff++;
      if (e.status === 'Leave') leave++;
      totalWorked += e.workedHours;
      totalOt += e.otHours;
    }
    return {
      present,
      absent,
      weekOff,
      leave,
      totalWorked: Math.round(totalWorked * 100) / 100,
      totalOt: Math.round(totalOt * 100) / 100,
    };
  }, [entries]);

  const filteredEntries = useMemo(() => {
    if (filter === 'All') return entries;
    if (filter === 'With OT') return entries.filter((e) => e.otHours > 0);
    return entries.filter((e) => e.status === filter);
  }, [entries, filter]);

  // Leading empty cells for calendar alignment (Sunday = 0)
  const leadingEmptyDays = useMemo(() => {
    const [y, m] = yearMonth.split('-').map(Number);
    return new Date(y, (m || 1) - 1, 1).getDay();
  }, [yearMonth]);

  const handleTimeChange = (nextIn: string, nextOut: string) => {
    setEditCheckIn(nextIn);
    setEditCheckOut(nextOut);
    const worked = calculateWorkedFromTimes(nextIn, nextOut);
    setEditWorkedHours(worked);
    if (!manualOt && selectedEntry) {
      const weekday = new Date(`${selectedEntry.date}T00:00:00`).getDay();
      const isWo = employee.weekOffDays.includes(weekday);
      setEditOtHours(calculateOtHours(worked, employee.customWorkHours, isWo));
    }
  };

  const handleWorkedChange = (val: number) => {
    const safe = Math.max(0, Number.isFinite(val) ? val : 0);
    setEditWorkedHours(safe);
    if (!manualOt && selectedEntry) {
      const weekday = new Date(`${selectedEntry.date}T00:00:00`).getDay();
      const isWo = employee.weekOffDays.includes(weekday);
      setEditOtHours(calculateOtHours(safe, employee.customWorkHours, isWo));
    }
  };

  const handleSaveDay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    updateAttendanceDay(employee.empCode, selectedEntry.date, {
      status: editStatus,
      checkIn: editStatus === 'Present' ? editCheckIn : undefined,
      checkOut: editStatus === 'Present' ? editCheckOut : undefined,
      workedHours: editStatus === 'Present' ? editWorkedHours : 0,
      otHours: editStatus === 'Present' ? editOtHours : 0,
      otManualOverride: manualOt,
      note: editNote.trim() || undefined,
    });
  };

  const shiftMeta = SHIFT_DEFINITIONS[employee.shift];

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
          <div className="text-xs text-slate-500">Absent Days</div>
          <div className="text-2xl font-display font-bold text-rose-700 font-mono tabular-nums mt-1">
            {stats.absent}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Week Offs</div>
          <div className="text-2xl font-display font-bold text-slate-700 font-mono tabular-nums mt-1">
            {stats.weekOff}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Leave Days</div>
          <div className="text-2xl font-display font-bold text-blue-700 font-mono tabular-nums mt-1">
            {stats.leave}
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
          {(['All', 'Present', 'Absent', 'Week Off', 'Leave', 'With OT'] as StatusFilter[]).map((item) => (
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
                {entries.map((entry) => {
                  const dayNum = Number(entry.date.split('-')[2]);
                  const style = STATUS_STYLE[entry.status];
                  const isSelected = selectedEntry?.date === entry.date;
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
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-semibold w-fit ${style.badge}`}
                        >
                          {entry.status}
                        </span>
                        {entry.status === 'Present' && (
                          <span className="text-[11px] font-mono text-slate-600 tabular-nums truncate">
                            {formatHoursLabel(entry.workedHours)}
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
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-xs font-semibold ${style.badge}`}
                          >
                            {entry.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700 tabular-nums">
                          {entry.status === 'Present' ? formatTime12Ist(entry.checkIn) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-700 tabular-nums">
                          {entry.status === 'Present' ? formatTime12Ist(entry.checkOut) : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-slate-500 text-right tabular-nums">
                          {formatHoursLabel(entry.targetHours)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                          {entry.status === 'Present' ? formatHoursLabel(entry.workedHours) : '0h 00m'}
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
                      <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                        No days match this filter.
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
                    {employee.shift} · {shiftMeta.timeLabelIst}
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

              {editable ? (
                <form onSubmit={handleSaveDay} className="flex flex-col gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Attendance Status
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['Present', 'Absent', 'Week Off', 'Leave'] as DayAttendanceStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setEditStatus(st)}
                          className={`py-2 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                            editStatus === st
                              ? 'bg-primary text-white border-primary'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {editStatus === 'Present' && (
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
                            Daily target: {formatHoursLabel(employee.customWorkHours)}
                          </span>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-700">OT Hours</label>
                            <button
                              type="button"
                              onClick={() => {
                                setManualOt(false);
                                const weekday = new Date(`${selectedEntry.date}T00:00:00`).getDay();
                                const isWo = employee.weekOffDays.includes(weekday);
                                setEditOtHours(
                                  calculateOtHours(editWorkedHours, employee.customWorkHours, isWo)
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
                            max="16"
                            value={editOtHours}
                            onChange={(e) => {
                              setManualOt(true);
                              setEditOtHours(Math.max(0, Number(e.target.value) || 0));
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
                    <span className="text-slate-500">Assigned Shift</span>
                    <span className="font-semibold text-slate-900">{selectedEntry.shift}</span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Check In (IST)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {selectedEntry.status === 'Present' ? formatTime12Ist(selectedEntry.checkIn) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2 border-b border-slate-100">
                    <span className="text-slate-500">Check Out (IST)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {selectedEntry.status === 'Present' ? formatTime12Ist(selectedEntry.checkOut) : '—'}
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
                      {selectedEntry.status === 'Present'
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
                      <div className="text-xs text-slate-500 mb-1">Note</div>
                      <p className="text-xs text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                        {selectedEntry.note}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-slate-500 py-8 text-center">Select a date on the calendar.</div>
          )}
        </div>
      </div>
    </div>
  );
};
