import React, { useEffect, useMemo, useState } from 'react';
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
  detectShiftFromCheckInOut,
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
  const [todayIso, setTodayIso] = useState(() => getIstTodayIso());
  useEffect(() => {
    const t = window.setInterval(() => setTodayIso(getIstTodayIso()), 30000);
    return () => window.clearInterval(t);
  }, []);
  const yearMonth = todayIso.slice(0, 7);

  const [search, setSearch] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'PresentToday' | 'AbsentOrLeave'>('All');
  const [kpiModal, setKpiModal] = useState<'present' | 'absent' | null>(null);
  const [absentModalTab, setAbsentModalTab] = useState<'absentOrLeave' | 'notMarked'>('absentOrLeave');
  const [modalSearch, setModalSearch] = useState('');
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

  const presentRows = useMemo(
    () =>
      rows.filter(
        (r) => r.todayEntry?.status === 'Present' || r.todayEntry?.status === 'Half Day'
      ),
    [rows]
  );

  const absentRows = useMemo(
    () =>
      rows.filter(
        (r) => r.todayEntry?.status === 'Absent' || r.todayEntry?.status === 'Leave'
      ),
    [rows]
  );

  const notMarkedRows = useMemo(
    () => rows.filter((r) => !r.todayEntry),
    [rows]
  );

  const stats = useMemo(() => {
    const total = employees.length;
    const present = presentRows.length;
    const absentOrLeave = absentRows.length;
    const totalMonthOt = Math.round(rows.reduce((s, r) => s + r.monthOt, 0) * 100) / 100;
    return { total, present, absentOrLeave, totalMonthOt };
  }, [absentRows.length, employees.length, presentRows.length, rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(({ emp, todayEntry }) => {
      const effectiveRowShift = todayEntry?.shift ?? emp.shift;
      if (shiftFilter !== 'All' && effectiveRowShift !== shiftFilter) return false;
      if (
        statusFilter === 'PresentToday' &&
        todayEntry?.status !== 'Present' &&
        todayEntry?.status !== 'Half Day'
      ) {
        return false;
      }
      if (
        statusFilter === 'AbsentOrLeave' &&
        todayEntry?.status !== 'Absent' &&
        todayEntry?.status !== 'Leave'
      ) {
        return false;
      }
      if (q) {
        return (
          emp.name.toLowerCase().includes(q) ||
          emp.empCode.toLowerCase().includes(q) ||
          emp.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [rows, search, shiftFilter, statusFilter]);

  const modalRows = useMemo(() => {
    const base =
      kpiModal === 'present'
        ? presentRows
        : kpiModal === 'absent'
        ? absentModalTab === 'absentOrLeave'
          ? absentRows
          : notMarkedRows
        : [];
    const q = modalSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      ({ emp }) =>
        emp.name.toLowerCase().includes(q) ||
        emp.empCode.toLowerCase().includes(q) ||
        emp.department.toLowerCase().includes(q) ||
        emp.designation.toLowerCase().includes(q)
    );
  }, [absentModalTab, absentRows, kpiModal, modalSearch, notMarkedRows, presentRows]);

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

  const quickEditDetectedShift = useMemo(
    () =>
      editingEmp
        ? detectShiftFromCheckInOut(checkIn, checkOut, editingEmp)
        : null,
    [checkIn, checkOut, editingEmp]
  );

  const handleQuickSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp) return;
    const includeTimes =
      dayStatus === 'Present' ||
      dayStatus === 'Half Day' ||
      (dayStatus === 'Absent' && workedHours > 0);
    const detected = includeTimes
      ? detectShiftFromCheckInOut(checkIn, checkOut, editingEmp)
      : null;
    updateAttendanceDay(editingEmp.empCode, todayIso, {
      status: dayStatus,
      shift: detected?.shift,
      targetHours: detected?.targetHours,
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
        <button
          type="button"
          onClick={() => {
            setStatusFilter('All');
            setKpiModal(null);
          }}
          className={`bg-white border rounded-xl p-4 text-left transition-colors ${
            statusFilter === 'All'
              ? 'border-slate-300 ring-1 ring-slate-200'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-xs text-slate-500">Total Employees</div>
          <div className="text-3xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {stats.total}
          </div>
          <div className="text-xs text-slate-500 mt-1">Across all IST shifts</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter('PresentToday');
            setModalSearch('');
            setKpiModal('present');
          }}
          className={`bg-white border rounded-xl p-4 text-left transition-colors group ${
            statusFilter === 'PresentToday'
              ? 'border-emerald-500 ring-1 ring-emerald-500 bg-emerald-50/20'
              : 'border-slate-200 hover:border-emerald-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">Present Today</span>
            <span className="material-symbols-outlined text-base text-emerald-600 opacity-75 group-hover:opacity-100">
              open_in_full
            </span>
          </div>
          <div className="text-3xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {stats.present}
          </div>
          <div className="text-xs text-emerald-700 font-medium mt-1">
            Click to view present list &amp; details
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter('AbsentOrLeave');
            setAbsentModalTab('absentOrLeave');
            setModalSearch('');
            setKpiModal('absent');
          }}
          className={`bg-white border rounded-xl p-4 text-left transition-colors group ${
            statusFilter === 'AbsentOrLeave'
              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/20'
              : 'border-slate-200 hover:border-rose-400'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">Absent / On Leave</span>
            <span className="material-symbols-outlined text-base text-rose-600 opacity-75 group-hover:opacity-100">
              open_in_full
            </span>
          </div>
          <div className="text-3xl font-display font-bold text-rose-700 font-mono tabular-nums mt-1">
            {stats.absentOrLeave}
          </div>
          <div className="text-xs text-rose-700 font-medium mt-1">
            Click to view absent &amp; leave list
          </div>
        </button>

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
              {(
                [
                  { id: 'All', label: `All (${stats.total})` },
                  { id: 'PresentToday', label: `Present (${stats.present})` },
                  { id: 'AbsentOrLeave', label: `Absent / Leave (${stats.absentOrLeave})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                    statusFilter === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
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
                      {(() => {
                        const rowShiftMeta = todayEntry?.checkIn
                          ? detectShiftFromCheckInOut(todayEntry.checkIn, todayEntry.checkOut, emp)
                          : null;
                        const shownShift = todayEntry?.shift ?? emp.shift;
                        const shownStart = rowShiftMeta?.shiftStart ?? emp.shiftStart;
                        const shownEnd = rowShiftMeta?.shiftEnd ?? emp.shiftEnd;
                        return (
                          <>
                            <div className="text-xs font-semibold text-slate-900">{shownShift}</div>
                            <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                              {formatTime12Ist(shownStart)} – {formatTime12Ist(shownEnd)}
                            </div>
                          </>
                        );
                      })()}
                      {emp.nextShiftOverride && (
                        <div className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-800">
                          Next ({formatShortDate(emp.nextShiftOverride.effectiveDate)}): {emp.nextShiftOverride.shift}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      {formatHoursLabel(todayEntry?.targetHours ?? emp.customWorkHours)}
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
                        ? `${formatTime12Ist(todayEntry.checkIn)} – ${
                            todayEntry.checkOut ? formatTime12Ist(todayEntry.checkOut) : 'Working'
                          }`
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

      {/* Present Today / Absent & On Leave Details Modal */}
      {kpiModal && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-4xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden my-6 flex flex-col max-h-[88vh]">
            <div
              className={`px-5 py-4 text-white flex items-center justify-between gap-3 ${
                kpiModal === 'present' ? 'bg-emerald-700' : 'bg-rose-700'
              }`}
            >
              <div>
                <h3 className="font-display font-bold text-base">
                  {kpiModal === 'present'
                    ? `Present Employees Today (${presentRows.length})`
                    : `Absent & On Leave Employees Today (${absentRows.length})`}
                </h3>
                <p className="text-xs text-white/85 mt-0.5">
                  Date: {formatShortDate(todayIso)} (IST) · Full attendance details for your team
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKpiModal(null)}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
                aria-label="Close list"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              {kpiModal === 'absent' ? (
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                  <button
                    type="button"
                    onClick={() => setAbsentModalTab('absentOrLeave')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                      absentModalTab === 'absentOrLeave'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Absent / On Leave ({absentRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAbsentModalTab('notMarked')}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                      absentModalTab === 'notMarked'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Not Marked Yet ({notMarkedRows.length})
                  </button>
                </div>
              ) : (
                <span className="text-xs font-semibold text-emerald-800">
                  Showing employees marked Present or Half Day today
                </span>
              )}

              <div className="relative">
                <span className="material-symbols-outlined text-slate-400 text-base absolute left-2.5 top-2">
                  search
                </span>
                <input
                  type="text"
                  value={modalSearch}
                  onChange={(e) => setModalSearch(e.target.value)}
                  placeholder="Filter by name, ID, dept..."
                  className="h-8 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                />
              </div>
            </div>

            <div className="overflow-y-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500 sticky top-0">
                    <th className="py-3 px-4">Employee &amp; Role</th>
                    <th className="py-3 px-4">Shift &amp; Location</th>
                    <th className="py-3 px-4">Today Status</th>
                    <th className="py-3 px-4">In / Out (IST)</th>
                    <th className="py-3 px-4">Worked / OT</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {modalRows.map(({ emp, todayEntry }) => {
                    const st = todayEntry?.status ?? 'Not Marked';
                    const badgeClass =
                      st === 'Present'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : st === 'Half Day'
                        ? 'text-amber-700 bg-amber-50 border-amber-200'
                        : st === 'Absent'
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : st === 'Leave'
                        ? 'text-blue-700 bg-blue-50 border-blue-200'
                        : 'text-slate-600 bg-slate-100 border-slate-200';
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <Avatar
                              src={emp.avatarUrl}
                              name={emp.name}
                              initials={emp.initials}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 text-sm truncate">
                                {emp.name}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {emp.empCode} · {emp.department}
                              </div>
                              <div className="text-[11px] text-slate-500">{emp.designation}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {(() => {
                            const modalShiftMeta = todayEntry?.checkIn
                              ? detectShiftFromCheckInOut(todayEntry.checkIn, todayEntry.checkOut, emp)
                              : null;
                            return (
                              <>
                                <div className="font-semibold text-slate-800">
                                  {todayEntry?.shift ?? emp.shift}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500">
                                  {formatTime12Ist(modalShiftMeta?.shiftStart ?? emp.shiftStart)} –{' '}
                                  {formatTime12Ist(modalShiftMeta?.shiftEnd ?? emp.shiftEnd)}
                                </div>
                              </>
                            );
                          })()}
                          <div className="text-[11px] text-slate-500 mt-0.5">{emp.location}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${badgeClass}`}
                          >
                            {st}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 tabular-nums">
                          {todayEntry?.checkIn ? (
                            <div>
                              <div>In: {formatTime12Ist(todayEntry.checkIn)}</div>
                              <div>
                                Out:{' '}
                                {todayEntry.checkOut
                                  ? formatTime12Ist(todayEntry.checkOut)
                                  : 'Working'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums">
                          {todayEntry && todayEntry.workedHours > 0 ? (
                            <div>
                              <div className="font-semibold text-slate-900">
                                {formatHoursLabel(todayEntry.workedHours)}
                              </div>
                              {todayEntry.otHours > 0 && (
                                <div className="text-amber-700 font-semibold">
                                  +{formatHoursLabel(todayEntry.otHours)} OT
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">0h 00m</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-[180px]">
                          <span className="line-clamp-2">{todayEntry?.note || '—'}</span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setKpiModal(null);
                                openQuickEdit(emp);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-medium text-slate-700"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setKpiModal(null);
                                if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(emp.empCode);
                                else navigate('admin-calendar');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-medium"
                            >
                              Calendar
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {modalRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                        {kpiModal === 'present'
                          ? 'No employees are marked Present or Half Day today.'
                          : absentModalTab === 'absentOrLeave'
                          ? 'No employees are marked Absent or On Leave today.'
                          : 'All employees already have an attendance record for today.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Showing {modalRows.length} {modalRows.length === 1 ? 'employee' : 'employees'}
              </span>
              <button
                type="button"
                onClick={() => setKpiModal(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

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
                  {editingEmp.empCode} · {quickEditDetectedShift?.shift ?? editingEmp.shift} (Target{' '}
                  {formatHoursLabel(quickEditDetectedShift?.targetHours ?? editingEmp.customWorkHours)})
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
                          const detected = detectShiftFromCheckInOut(v, checkOut, editingEmp);
                          const classified = classifyAttendanceFromHours(w, detected.targetHours);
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
                          const detected = detectShiftFromCheckInOut(checkIn, v, editingEmp);
                          const classified = classifyAttendanceFromHours(w, detected.targetHours);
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
                          const targetHrs = quickEditDetectedShift?.targetHours ?? editingEmp.customWorkHours;
                          const classified = classifyAttendanceFromHours(w, targetHrs);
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
                        max="24"
                        value={otHours}
                        onChange={(e) =>
                          setOtHours(Math.max(0, Math.min(24, Number(e.target.value) || 0)))
                        }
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
                  maxLength={300}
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
