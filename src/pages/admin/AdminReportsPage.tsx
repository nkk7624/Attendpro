import React, { useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { useApp } from '../../context/AppContext';
import type { ShiftCode } from '../../types/attendpro';
import {
  buildAllEmployeesMonthlySummary,
  computeSummaryTotals,
  exportAllEmployeesExcel,
  exportAllEmployeesPdf,
} from '../../utils/reportExport';
import {
  formatHoursLabel,
  formatTime12Ist,
  getIstTodayIso,
  getMonthLabel,
  shiftYearMonth,
} from '../../utils/shiftEngine';

export const AdminReportsPage: React.FC<{
  onOpenEmployeeCalendar?: (empCode: string) => void;
}> = ({ onOpenEmployeeCalendar }) => {
  const { employees, getMonthEntriesForEmployee, orgSettings, addToast, navigate } = useApp();
  const [yearMonth, setYearMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [search, setSearch] = useState('');
  const [includeDailyPdf, setIncludeDailyPdf] = useState(false);

  const allRows = useMemo(
    () => buildAllEmployeesMonthlySummary(employees, yearMonth, getMonthEntriesForEmployee),
    [employees, getMonthEntriesForEmployee, yearMonth]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter(({ emp }) => {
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
  }, [allRows, search, shiftFilter]);

  const totals = useMemo(() => computeSummaryTotals(filteredRows), [filteredRows]);

  const handleExportPdf = () => {
    if (filteredRows.length === 0) {
      addToast({ title: 'No Data to Export', description: 'Adjust your filter to include employees.', tone: 'warning' });
      return;
    }
    exportAllEmployeesPdf(filteredRows, yearMonth, orgSettings, includeDailyPdf);
    addToast({
      title: 'PDF Report Downloaded',
      description: `Exported ${filteredRows.length} employees for ${getMonthLabel(yearMonth)}.`,
      tone: 'success',
    });
  };

  const handleExportExcel = () => {
    if (filteredRows.length === 0) {
      addToast({ title: 'No Data to Export', description: 'Adjust your filter to include employees.', tone: 'warning' });
      return;
    }
    exportAllEmployeesExcel(filteredRows, yearMonth, orgSettings);
    addToast({
      title: 'Excel Report Downloaded',
      description: `Exported Summary & Daily Breakdown for ${getMonthLabel(yearMonth)}.`,
      tone: 'success',
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header + Export Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">
            Attendance Reports &amp; Export
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live calculation of all employees&apos; days, regular hours, worked hours, and overtime (OT). Export directly to PDF or Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-4 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">table_view</span>
            <span>Export Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="px-4 py-2.5 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">picture_as_pdf</span>
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Month Switcher */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setYearMonth(shiftYearMonth(yearMonth, -1))}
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
              onClick={() => setYearMonth(shiftYearMonth(yearMonth, 1))}
              className="w-9 h-9 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-slate-700"
              aria-label="Next month"
            >
              <span className="material-symbols-outlined text-lg">chevron_right</span>
            </button>
          </div>

          <div className="relative">
            <span className="material-symbols-outlined text-slate-400 text-lg absolute left-2.5 top-2">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ID, name, dept..."
              className="h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['All', 'Shift A', 'Shift B', 'Shift C', 'Custom'] as const).map((s) => (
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

          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeDailyPdf}
              onChange={(e) => setIncludeDailyPdf(e.target.checked)}
              className="w-4 h-4 accent-secondary rounded"
            />
            <span>Include daily pages in PDF</span>
          </label>
        </div>
      </div>

      {/* Live Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Employees</div>
          <div className="text-2xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {filteredRows.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Present Days</div>
          <div className="text-2xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {totals.presentDays}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Half Days / Absent</div>
          <div className="text-2xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {totals.halfDays} <span className="text-sm text-rose-700">/ {totals.absentDays}</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Regular Hours</div>
          <div className="text-2xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatHoursLabel(totals.regularHours)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Total Worked</div>
          <div className="text-2xl font-display font-bold text-secondary font-mono tabular-nums mt-1">
            {formatHoursLabel(totals.totalWorkedHours)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Total OT Hours</div>
          <div className="text-2xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {formatHoursLabel(totals.otHours)}
          </div>
        </div>
      </div>

      {/* Report Preview Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-display font-bold text-slate-900">
            Live Calculation Preview · {getMonthLabel(yearMonth)}
          </span>
          <span className="text-xs text-slate-500">
            Excel includes both Monthly Summary &amp; Daily Breakdown sheets
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Shift (IST)</th>
                <th className="py-3 px-4 text-right">Target/Day</th>
                <th className="py-3 px-4 text-right">Present</th>
                <th className="py-3 px-4 text-right">Half Day</th>
                <th className="py-3 px-4 text-right">Absent</th>
                <th className="py-3 px-4 text-right">Week Off</th>
                <th className="py-3 px-4 text-right">Leave</th>
                <th className="py-3 px-4 text-right">Regular Hrs</th>
                <th className="py-3 px-4 text-right">Worked Hrs</th>
                <th className="py-3 px-4 text-right">OT Hours</th>
                <th className="py-3 px-4 text-right">Calendar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.map((r) => (
                <tr key={r.emp.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <Avatar src={r.emp.avatarUrl} name={r.emp.name} initials={r.emp.initials} size="sm" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{r.emp.name}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {r.emp.empCode} · {r.emp.department}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="text-xs font-semibold text-slate-900">{r.emp.shift}</div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatTime12Ist(r.emp.shiftStart)}–{formatTime12Ist(r.emp.shiftEnd)}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 text-right tabular-nums">
                    {formatHoursLabel(r.dailyTargetHours)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-emerald-700 text-right tabular-nums">
                    {r.presentDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-amber-700 text-right tabular-nums">
                    {r.halfDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-rose-700 text-right tabular-nums">
                    {r.absentDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 text-right tabular-nums">
                    {r.weekOffDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-blue-700 text-right tabular-nums">
                    {r.leaveDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-700 text-right tabular-nums">
                    {formatHoursLabel(r.regularHours)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-slate-900 text-right tabular-nums">
                    {formatHoursLabel(r.totalWorkedHours)}
                    <span className="block text-[11px] font-normal text-slate-500">
                      {r.totalWorkedHours.toFixed(2)}h
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-right tabular-nums">
                    {r.otHours > 0 ? (
                      <span className="text-amber-700">
                        +{formatHoursLabel(r.otHours)}
                        <span className="block text-[11px] font-normal text-amber-600">
                          {r.otHours.toFixed(2)}h
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-400">0h 00m</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(r.emp.empCode);
                        else navigate('admin-calendar');
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
              {filteredRows.length > 0 && (
                <tr className="bg-slate-50 font-semibold border-t-2 border-slate-200">
                  <td className="py-3 px-4 text-xs font-bold text-slate-900" colSpan={3}>
                    TOTAL ({filteredRows.length} Employees)
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-emerald-700 text-right tabular-nums">
                    {totals.presentDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-amber-700 text-right tabular-nums">
                    {totals.halfDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-rose-700 text-right tabular-nums">
                    {totals.absentDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-slate-700 text-right tabular-nums">
                    {totals.weekOffDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-blue-700 text-right tabular-nums">
                    {totals.leaveDays}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-slate-900 text-right tabular-nums">
                    {formatHoursLabel(totals.regularHours)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-secondary text-right tabular-nums">
                    {formatHoursLabel(totals.totalWorkedHours)}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs font-bold text-amber-700 text-right tabular-nums">
                    +{formatHoursLabel(totals.otHours)}
                  </td>
                  <td className="py-3 px-4" />
                </tr>
              )}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={12} className="py-10 text-center text-sm text-slate-500">
                    No employees match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
