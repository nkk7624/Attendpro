import React, { useEffect, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { EmployeeCalendarGrid } from '../../components/common/EmployeeCalendarGrid';
import { EmployeeFormModal } from '../../components/common/EmployeeFormModal';
import { useApp } from '../../context/AppContext';
import {
  buildAllEmployeesMonthlySummary,
  exportSingleEmployeeExcel,
  exportSingleEmployeePdf,
} from '../../utils/reportExport';
import {
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIstTodayIso,
  getMonthLabel,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

export const AdminCalendarPage: React.FC<{
  initialEmpCode?: string;
}> = ({ initialEmpCode }) => {
  const { employees, getMonthEntriesForEmployee, orgSettings, addToast, adminSession } = useApp();
  const [selectedCode, setSelectedCode] = useState<string>(
    initialEmpCode || employees[0]?.empCode || ''
  );
  const [yearMonth, setYearMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [editProfileOpen, setEditProfileOpen] = useState(false);

  useEffect(() => {
    if (initialEmpCode) {
      setSelectedCode(initialEmpCode);
    } else if (employees.length > 0 && !employees.some((e) => e.empCode === selectedCode)) {
      setSelectedCode(employees[0].empCode);
    }
  }, [employees, initialEmpCode, selectedCode]);

  if (!adminSession) return null;

  const selectedEmployee =
    employees.find((e) => e.empCode === selectedCode) ?? employees[0];

  if (!selectedEmployee) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        No employees found. Add an employee first to view their calendar.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header + Employee Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <Avatar
            src={selectedEmployee.avatarUrl}
            name={selectedEmployee.name}
            initials={selectedEmployee.initials}
            size="lg"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-bold text-xl text-slate-900 truncate">
                {selectedEmployee.name}
              </h2>
              <span className="text-xs font-mono font-semibold text-secondary">
                {selectedEmployee.empCode}
              </span>
              {selectedEmployee.autoShiftOnQr !== false && (
                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                  Auto-QR Shift On
                </span>
              )}
            </div>
            <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{selectedEmployee.designation}</span>
              <span aria-hidden="true">·</span>
              <span>{selectedEmployee.shift}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatTime12Ist(selectedEmployee.shiftStart)} – {formatTime12Ist(selectedEmployee.shiftEnd)} IST
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-slate-800">
                Daily Target: {formatHoursLabel(selectedEmployee.customWorkHours)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Week Off: {selectedEmployee.weekOffDays.map((d) => WEEKDAY_NAMES[d]).join(', ')}
              </span>
            </div>
            {selectedEmployee.nextShiftOverride && (
              <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-xs text-indigo-800">
                <span className="material-symbols-outlined text-sm">event_upcoming</span>
                <span>
                  Scheduled Next-Day Shift ({formatShortDate(selectedEmployee.nextShiftOverride.effectiveDate)}):{' '}
                  <strong>{selectedEmployee.nextShiftOverride.shift}</strong> (
                  {formatTime12Ist(selectedEmployee.nextShiftOverride.shiftStart)} –{' '}
                  {formatTime12Ist(selectedEmployee.nextShiftOverride.shiftEnd)})
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div>
            <label htmlFor="employee-calendar-picker" className="sr-only">
              Select Employee
            </label>
            <select
              id="employee-calendar-picker"
              value={selectedEmployee.empCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
            >
              {employees.map((e) => (
                <option key={e.id} value={e.empCode}>
                  {e.empCode} — {e.name} ({e.shift})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              const [row] = buildAllEmployeesMonthlySummary([selectedEmployee], yearMonth, getMonthEntriesForEmployee);
              if (!row) return;
              exportSingleEmployeeExcel(row, yearMonth, orgSettings);
              addToast({
                title: 'Excel Exported',
                description: `${selectedEmployee.name} (${getMonthLabel(yearMonth)}) downloaded.`,
                tone: 'success',
              });
            }}
            className="h-10 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 flex items-center gap-1 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">table_view</span>
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const [row] = buildAllEmployeesMonthlySummary([selectedEmployee], yearMonth, getMonthEntriesForEmployee);
              if (!row) return;
              exportSingleEmployeePdf(row, yearMonth, orgSettings);
              addToast({
                title: 'PDF Exported',
                description: `${selectedEmployee.name} (${getMonthLabel(yearMonth)}) downloaded.`,
                tone: 'success',
              });
            }}
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base text-rose-600">picture_as_pdf</span>
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={() => setEditProfileOpen(true)}
            className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap"
          >
            Edit Shift &amp; Work Hours
          </button>
        </div>
      </div>

      {/* Editable Single-Employee Calendar */}
      <EmployeeCalendarGrid
        employee={selectedEmployee}
        yearMonth={yearMonth}
        onChangeMonth={setYearMonth}
        editable={true}
      />

      <EmployeeFormModal
        open={editProfileOpen}
        employee={selectedEmployee}
        onClose={() => setEditProfileOpen(false)}
      />
    </div>
  );
};
