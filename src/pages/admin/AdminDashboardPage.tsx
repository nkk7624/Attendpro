import React, { useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { EmployeeFormModal } from '../../components/common/EmployeeFormModal';
import { useApp } from '../../context/AppContext';
import type { DayAttendanceStatus, EmployeeProfile, ShiftCode } from '../../types/attendpro';
import {
  buildAllEmployeesMonthlySummary,
  exportAllEmployeesExcel,
  exportAllEmployeesPdf,
} from '../../utils/reportExport';
import {
  calculateWorkedFromTimes,
  classifyAttendanceFromHours,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIstTodayIso,
  getMonthLabel,
  SHIFT_DEFINITIONS,
} from '../../utils/shiftEngine';

export const AdminDashboardPage: React.FC<{
  onOpenEmployeeCalendar?: (empCode: string) => void;
}> = ({ onOpenEmployeeCalendar }) => {
  const {
    employees,
    getMonthEntriesForEmployee,
    updateAttendanceDay,
    navigate,
    orgSettings,
    addToast,
    liveScans,
  } = useApp();
  const todayIso = useMemo(() => {
    const ist = getIstTodayIso();
    // Default to 2026-11-30 if current clock is Nov 2026, otherwise use actual IST date
    return ist;
  }, []);
  const yearMonth = todayIso.slice(0, 7);

  const [search, setSearch] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [addOpen, setAddOpen] = useState(false);

  // Quick Edit Today modal state
  const [editingEmp, setEditingEmp] = useState<EmployeeProfile | null>(null);
  const [dayStatus, setDayStatus] = useState<DayAttendanceStatus>('Present');
  const [checkIn, setCheckIn] = useState('06:00');
  const [checkOut, setCheckOut] = useState('14:30');
  const [workedHours, setWorkedHours] = useState(8.5);
  const [otHours, setOtHours] = useState(0);
  const [note, setNote] = useState('');

  const rows = useMemo(() => {
    return employees.map((emp) => {
      const monthEntries = getMonthEntriesForEmployee(emp.empCode, yearMonth);
      const todayEntry = monthEntries.find((e) => e.date === todayIso);
      const monthWorked = monthEntries.reduce((sum, e) => sum + e.workedHours, 0);
      const monthOt = monthEntries.reduce((sum, e) => sum + e.otHours, 0);
      return { emp, todayEntry, monthWorked, monthOt };
    });
  }, [employees, getMonthEntriesForEmployee, todayIso, yearMonth]);

  const stats = useMemo(() => {
    const total = employees.length;
    const present = rows.filter(
      (r) => r.todayEntry?.status === 'Present' || r.todayEntry?.status === 'Half Day'
    ).length;
    const absentOrLeave = rows.filter(
      (r) => r.todayEntry?.status === 'Absent' || r.todayEntry?.status === 'Leave'
    ).length;
    const totalMonthOt = Math.round(rows.reduce((s, r) => s + r.monthOt, 0) * 100) / 100;
    return { total, present, absentOrLeave, totalMonthOt };
  }, [employees.length, rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ emp }) => {
      if (shiftFilter !== 'All' && emp.shift !== shiftFilter) return false;
      if (q) {
        return (
          emp.name.toLowerCase().includes(q) ||
          emp.empCode.toLowerCase().includes(q) ||
          emp.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, search, shiftFilter]);

  const openQuickEdit = (emp: EmployeeProfile) => {
    const monthEntries = getMonthEntriesForEmployee(emp.empCode, yearMonth);
    const todayEntry = monthEntries.find((e) => e.date === todayIso);
    setEditingEmp(emp);
    setDayStatus(todayEntry?.status ?? 'Present');
    setCheckIn(todayEntry?.checkIn || emp.shiftStart);
    setCheckOut(todayEntry?.checkOut || emp.shiftEnd);
    setWorkedHours(todayEntry?.workedHours ?? emp.customWorkHours);
    setOtHours(todayEntry?.otHours ?? 0);
    setNote(todayEntry?.note || '');
  };

  const handleQuickSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    const includeTimes =
      dayStatus === 'Present' ||
      dayStatus === 'Half Day' ||
      (dayStatus === 'Absent' && workedHours > 0);
    updateAttendanceDay(editingEmp.empCode, todayIso, {
      status: dayStatus,
      checkIn: includeTimes ? checkIn : undefined,
      checkOut: includeTimes ? checkOut : undefined,
      workedHours: includeTimes ? workedHours : 0,
      otHours: dayStatus === 'Present' ? otHours : 0,
      note: note.trim() || undefined,
    });
    setEditingEmp(null);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">Team Attendance Overview</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            All shifts and check-ins follow Indian Standard Time (IST). Select any employee to view or edit their calendar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const summary = buildAllEmployeesMonthlySummary(employees, yearMonth, getMonthEntriesForEmployee);
              exportAllEmployeesExcel(summary, yearMonth, orgSettings);
              addToast({
                title: 'Excel Report Downloaded',
                description: `Exported all employees for ${getMonthLabel(yearMonth)}.`,
                tone: 'success',
              });
            }}
            className="px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">table_view</span>
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const summary = buildAllEmployeesMonthlySummary(employees, yearMonth, getMonthEntriesForEmployee);
              exportAllEmployeesPdf(summary, yearMonth, orgSettings, false);
              addToast({
                title: 'PDF Report Downloaded',
                description: `Exported all employees for ${getMonthLabel(yearMonth)}.`,
                tone: 'success',
              });
            }}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base text-rose-600">picture_as_pdf</span>
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('admin-qr')}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base text-secondary">qr_code_2</span>
            <span>Print QR Code</span>
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">person_add</span>
            <span>Add Employee</span>
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Employees</div>
          <div className="text-3xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {stats.total}
          </div>
          <div className="text-xs text-slate-500 mt-1">Across all IST shifts</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Present Today</div>
          <div className="text-3xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {stats.present}
          </div>
          <div className="text-xs text-slate-500 mt-1">Marked working today</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Absent / On Leave</div>
          <div className="text-3xl font-display font-bold text-rose-700 font-mono tabular-nums mt-1">
            {stats.absentOrLeave}
          </div>
          <div className="text-xs text-slate-500 mt-1">Not scheduled or absent</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Monthly OT Hours</div>
          <div className="text-3xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {formatHoursLabel(stats.totalMonthOt)}
          </div>
          <div className="text-xs text-slate-500 mt-1">Auto-calculated above shift hours</div>
        </div>
      </div>

      {/* IST Shift Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['Shift A', 'Shift B', 'Shift C'] as ShiftCode[]).map((code) => {
          const def = SHIFT_DEFINITIONS[code];
          const count = employees.filter((e) => e.shift === code).length;
          return (
            <button
              key={code}
              type="button"
              onClick={() => setShiftFilter(shiftFilter === code ? 'All' : code)}
              className={`bg-white border rounded-xl p-4 text-left transition-colors ${
                shiftFilter === code
                  ? 'border-secondary ring-1 ring-secondary bg-blue-50/30'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-sm text-slate-900">{def.name}</span>
                <span className="text-xs font-mono font-semibold text-secondary tabular-nums">
                  {formatHoursLabel(def.defaultHours)}
                </span>
              </div>
              <div className="text-xs text-slate-600 mt-1">{def.timeLabelIst}</div>
              <div className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
                {count} {count === 1 ? 'employee' : 'employees'} assigned
              </div>
            </button>
          );
        })}
      </div>

      {/* Real-Time QR Scan Activity */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm text-slate-900">Real-Time QR Check-Ins &amp; Check-Outs</h3>
            <p className="text-xs text-slate-500">
              Live employee scanner punches sync automatically across tabs with IST time, worked hours, and OT.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('admin-qr')}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 whitespace-nowrap w-fit"
          >
            Open QR Poster &amp; Full Feed
          </button>
        </div>

        {liveScans.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {liveScans.slice(0, 3).map((ev) => (
              <div
                key={ev.id}
                className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2 bg-slate-50/50"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {ev.empName} <span className="font-mono font-normal text-slate-500">({ev.empCode})</span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {ev.shift} · {ev.stationLabel} · {formatShortDate(ev.date)}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                      ev.action === 'Clock In'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : ev.statusResult === 'Half Day'
                        ? 'text-amber-700 bg-amber-50 border-amber-200'
                        : ev.statusResult === 'Absent'
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : 'text-slate-800 bg-white border-slate-200'
                    }`}
                  >
                    {ev.action} · {formatTime12Ist(ev.time24Ist)}
                    {ev.statusResult && ev.action === 'Clock Out' ? ` (${ev.statusResult})` : ''}
                  </span>
                  {ev.workedHours !== undefined && (
                    <div className="text-[11px] font-mono text-slate-600 mt-1 tabular-nums">
                      {formatHoursLabel(ev.workedHours)}
                      {ev.otHours && ev.otHours > 0 ? ` · +${formatHoursLabel(ev.otHours)} OT` : ''}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-slate-500 bg-slate-50 border border-dashed border-slate-200 rounded-lg py-4 px-4 text-center">
            No QR scans recorded for your employees yet. Print your QR poster and have employees scan in from their Employee ID dashboard.
          </div>
        )}
      </div>

      {/* Today's Attendance & Work Hours Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              Today&apos;s Attendance &amp; Month Summary
            </h3>
            <p className="text-xs text-slate-500">Date: {todayIso} (IST)</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <span className="material-symbols-outlined text-slate-400 text-lg absolute left-2.5 top-2">
                search
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID or name..."
                className="h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['All', 'Shift A', 'Shift B', 'Shift C'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setShiftFilter(s)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                    shiftFilter === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Shift (IST)</th>
                <th className="py-3 px-4">Daily Target</th>
                <th className="py-3 px-4">Today Status</th>
                <th className="py-3 px-4">Today In / Out</th>
                <th className="py-3 px-4 text-right">Month Worked</th>
                <th className="py-3 px-4 text-right">Month OT</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.map(({ emp, todayEntry, monthWorked, monthOt }) => {
                const status = todayEntry?.status;
                const statusLabel = status ?? 'Not Marked';
                const statusClass =
                  status === 'Present'
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : status === 'Half Day'
                    ? 'text-amber-700 bg-amber-50 border-amber-200'
                    : status === 'Absent'
                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                    : status === 'Leave'
                    ? 'text-blue-700 bg-blue-50 border-blue-200'
                    : 'text-slate-600 bg-slate-100 border-slate-200';
                const hasPunchTimes =
                  Boolean(todayEntry?.checkIn) &&
                  (status === 'Present' || status === 'Half Day' || status === 'Absent');

                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar src={emp.avatarUrl} name={emp.name} initials={emp.initials} size="sm" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{emp.name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {emp.empCode} · {emp.department}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-semibold text-slate-900">{emp.shift}</div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {formatTime12Ist(emp.shiftStart)} – {formatTime12Ist(emp.shiftEnd)}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      {formatHoursLabel(emp.customWorkHours)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${statusClass}`}
                      >
                        {statusLabel}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      {hasPunchTimes && todayEntry
                        ? `${formatTime12Ist(todayEntry.checkIn)} – ${formatTime12Ist(todayEntry.checkOut)}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums">
                      {formatHoursLabel(monthWorked)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-right tabular-nums">
                      {monthOt > 0 ? (
                        <span className="text-amber-700">+{formatHoursLabel(monthOt)}</span>
                      ) : (
                        <span className="text-slate-400">0h 00m</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openQuickEdit(emp)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap"
                        >
                          Edit Today
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(emp.empCode);
                            else navigate('admin-calendar');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap"
                        >
                          Calendar
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    {employees.length === 0
                      ? 'No employees added to your Admin panel yet. Click "Add Employee" above to get started.'
                      : 'No matching employees found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Employee Modal */}
      <EmployeeFormModal open={addOpen} onClose={() => setAddOpen(false)} />

      {/* Quick Edit Today Modal */}
      {editingEmp && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base">
                  Edit Today · {editingEmp.name}
                </h3>
                <p className="text-xs text-slate-300">
                  {editingEmp.empCode} · {editingEmp.shift} (Target {formatHoursLabel(editingEmp.customWorkHours)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmp(null)}
                className="text-slate-300 hover:text-white p-1"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <form onSubmit={handleQuickSave} className="p-5 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(['Present', 'Half Day', 'Absent', 'Week Off', 'Leave'] as DayAttendanceStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setDayStatus(st);
                        if (st === 'Week Off' || st === 'Leave') {
                          setWorkedHours(0);
                          setOtHours(0);
                        } else if (st === 'Absent' && workedHours >= 4) {
                          setWorkedHours(0);
                          setOtHours(0);
                        }
                      }}
                      className={`py-2 rounded-lg border text-xs font-semibold ${
                        dayStatus === st
                          ? 'bg-primary text-white border-primary'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {(dayStatus === 'Present' ||
                dayStatus === 'Half Day' ||
                (dayStatus === 'Absent' && workedHours > 0)) && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Check In (IST)</label>
                      <input
                        type="time"
                        value={checkIn}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCheckIn(v);
                          const w = calculateWorkedFromTimes(v, checkOut);
                          setWorkedHours(w);
                          const classified = classifyAttendanceFromHours(w, editingEmp.customWorkHours);
                          setDayStatus(classified.status);
                          setOtHours(classified.otHours);
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Check Out (IST)</label>
                      <input
                        type="time"
                        value={checkOut}
                        onChange={(e) => {
                          const v = e.target.value;
                          setCheckOut(v);
                          const w = calculateWorkedFromTimes(checkIn, v);
                          setWorkedHours(w);
                          const classified = classifyAttendanceFromHours(w, editingEmp.customWorkHours);
                          setDayStatus(classified.status);
                          setOtHours(classified.otHours);
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Worked Hours</label>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        max="24"
                        value={workedHours}
                        onChange={(e) => {
                          const w = Math.max(0, Number(e.target.value) || 0);
                          setWorkedHours(w);
                          const classified = classifyAttendanceFromHours(w, editingEmp.customWorkHours);
                          setDayStatus(classified.status);
                          setOtHours(classified.otHours);
                        }}
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">OT Hours</label>
                      <input
                        type="number"
                        step="0.25"
                        min="0"
                        max="16"
                        value={otHours}
                        onChange={(e) => setOtHours(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono font-bold text-amber-700"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Note</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Optional note..."
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEmp(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
