import React, { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { useApp } from '../../context/AppContext';
import type { ShiftCode } from '../../types/attendpro';
import {
  buildAllEmployeesMonthlySummary,
  buildPayslipShareText,
  computeSummaryTotals,
  exportAllEmployeesExcel,
  exportAllEmployeesPdf,
  exportEmployeePayslipExcel,
  exportEmployeePayslipPdf,
  exportPayrollExcel,
  exportPayrollPdf,
  formatInr,
  getTopOvertimeEmployees,
  type EmployeeMonthlySummaryRow,
} from '../../utils/reportExport';
import {
  formatHoursLabel,
  formatTime12Ist,
  getIstTodayIso,
  getMonthLabel,
  shiftYearMonth,
} from '../../utils/shiftEngine';

interface RateDraft {
  dailyRate: string;
  otHourlyRate: string;
}

export const AdminReportsPage: React.FC<{
  onOpenEmployeeCalendar?: (empCode: string) => void;
}> = ({ onOpenEmployeeCalendar }) => {
  const {
    employees,
    getMonthEntriesForEmployee,
    orgSettings,
    addToast,
    navigate,
    updateEmployeePayroll,
    bulkUpdatePayrollRates,
    sharePayrollWithEmployee,
    shareAllPayrollsForMonth,
  } = useApp();

  const currentMonthIso = useMemo(() => getIstTodayIso().slice(0, 7), []);
  const [yearMonth, setYearMonth] = useState<string>(currentMonthIso);
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [search, setSearch] = useState('');
  const [includeDailyPdf, setIncludeDailyPdf] = useState(false);

  const [showBulkRates, setShowBulkRates] = useState(false);
  const [bulkDailyRate, setBulkDailyRate] = useState('1000');
  const [bulkOtRate, setBulkOtRate] = useState('180');

  const [rateDrafts, setRateDrafts] = useState<Record<string, RateDraft>>({});
  const [payslipRowCode, setPayslipRowCode] = useState<string | null>(null);

  useEffect(() => {
    setRateDrafts((prev) => {
      const next: Record<string, RateDraft> = {};
      for (const emp of employees) {
        next[emp.id] = prev[emp.id] ?? {
          dailyRate: String(emp.dailyRate ?? 0),
          otHourlyRate: String(emp.otHourlyRate ?? 0),
        };
      }
      return next;
    });
  }, [employees]);

  // Keep drafts synced when employee saved values change externally (e.g. bulk update or modal edit)
  useEffect(() => {
    setRateDrafts(() => {
      const next: Record<string, RateDraft> = {};
      for (const emp of employees) {
        next[emp.id] = {
          dailyRate: String(emp.dailyRate ?? 0),
          otHourlyRate: String(emp.otHourlyRate ?? 0),
        };
      }
      return next;
    });
  }, [employees]);

  const allRows = useMemo(
    () => buildAllEmployeesMonthlySummary(employees, yearMonth, getMonthEntriesForEmployee),
    [employees, getMonthEntriesForEmployee, yearMonth]
  );

  // Live preview rows reflecting unsaved draft rate edits immediately for instant feedback
  const liveRows = useMemo(() => {
    return allRows.map((row) => {
      const draft = rateDrafts[row.emp.id];
      if (!draft) return row;
      const dRate = Math.max(0, Number(draft.dailyRate) || 0);
      const oRate = Math.max(0, Number(draft.otHourlyRate) || 0);
      if (dRate === row.dailyRate && oRate === row.otHourlyRate) return row;
      const basePay = Math.round(row.payableDays * dRate * 100) / 100;
      const otPay = Math.round(row.otHours * oRate * 100) / 100;
      const totalEarning = Math.round((basePay + otPay) * 100) / 100;
      return {
        ...row,
        dailyRate: dRate,
        otHourlyRate: oRate,
        basePay,
        otPay,
        totalEarning,
      };
    });
  }, [allRows, rateDrafts]);

  const allTotals = useMemo(() => computeSummaryTotals(liveRows), [liveRows]);
  const topOtEmployees = useMemo(() => getTopOvertimeEmployees(liveRows, 3), [liveRows]);
  const otContributorsCount = useMemo(
    () => liveRows.filter((r) => r.otHours > 0).length,
    [liveRows]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return liveRows.filter(({ emp }) => {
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
  }, [liveRows, search, shiftFilter]);

  const totals = useMemo(() => computeSummaryTotals(filteredRows), [filteredRows]);

  const selectedPayslipRow = useMemo(
    () => (payslipRowCode ? liveRows.find((r) => r.emp.empCode === payslipRowCode) ?? null : null),
    [liveRows, payslipRowCode]
  );

  const handleRateChange = (empId: string, field: keyof RateDraft, value: string) => {
    setRateDrafts((prev) => ({
      ...prev,
      [empId]: {
        dailyRate: field === 'dailyRate' ? value : prev[empId]?.dailyRate ?? '0',
        otHourlyRate: field === 'otHourlyRate' ? value : prev[empId]?.otHourlyRate ?? '0',
      },
    }));
  };

  const commitEmployeeRates = (empId: string, savedDaily: number, savedOt: number) => {
    const draft = rateDrafts[empId];
    if (!draft) return;
    const nextDaily = Math.max(0, Number(draft.dailyRate) || 0);
    const nextOt = Math.max(0, Number(draft.otHourlyRate) || 0);
    if (nextDaily !== savedDaily || nextOt !== savedOt) {
      updateEmployeePayroll(empId, nextDaily, nextOt);
    }
  };

  const handleShareRow = async (row: EmployeeMonthlySummaryRow) => {
    // First ensure any pending rate draft for this row is saved
    commitEmployeeRates(row.emp.id, row.emp.dailyRate ?? 0, row.emp.otHourlyRate ?? 0);
    sharePayrollWithEmployee(row.emp.id, yearMonth);

    const shareText = buildPayslipShareText(row, yearMonth, orgSettings);
    let sharedViaSystem = false;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${row.emp.name} Payslip — ${getMonthLabel(yearMonth)}`,
          text: shareText,
        });
        sharedViaSystem = true;
      } catch {
        // User cancelled native share or blocked by iframe; fall back to clipboard copy
      }
    }

    if (!sharedViaSystem && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareText);
        addToast({
          title: `Payslip Shared with ${row.emp.name}`,
          description: `Published to ${row.emp.empCode}'s Employee Dashboard and copied summary text to clipboard.`,
          tone: 'success',
        });
        return;
      } catch {
        // Clipboard unavailable; Firestore share still succeeded
      }
    }

    addToast({
      title: `Payslip Shared with ${row.emp.name}`,
      description: `${getMonthLabel(yearMonth)} payslip is now visible in ${row.emp.empCode}'s Employee Dashboard.`,
      tone: 'success',
    });
  };

  const handleExportPdf = () => {
    if (filteredRows.length === 0) {
      addToast({ title: 'No Data to Export', description: 'Adjust your filter to include employees.', tone: 'warning' });
      return;
    }
    exportAllEmployeesPdf(filteredRows, yearMonth, orgSettings, includeDailyPdf);
    addToast({
      title: 'Attendance & Payroll PDF Downloaded',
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
      title: 'Excel Workbook Downloaded',
      description: `Exported Monthly Summary, Payroll & Daily Breakdown for ${getMonthLabel(yearMonth)}.`,
      tone: 'success',
    });
  };

  const handleExportPayrollPdf = () => {
    if (filteredRows.length === 0) {
      addToast({ title: 'No Payroll Data', description: 'Adjust your filter to include employees.', tone: 'warning' });
      return;
    }
    exportPayrollPdf(filteredRows, yearMonth, orgSettings);
    addToast({
      title: 'Payroll PDF Downloaded',
      description: `Exported monthly salary & OT statement for ${getMonthLabel(yearMonth)}.`,
      tone: 'success',
    });
  };

  const handleExportPayrollExcel = () => {
    if (filteredRows.length === 0) {
      addToast({ title: 'No Payroll Data', description: 'Adjust your filter to include employees.', tone: 'warning' });
      return;
    }
    exportPayrollExcel(filteredRows, yearMonth, orgSettings);
    addToast({
      title: 'Payroll Excel Downloaded',
      description: `Exported monthly payroll spreadsheet for ${getMonthLabel(yearMonth)}.`,
      tone: 'success',
    });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Monthly Summary Card: Total Hours, Total OT & Top 3 OT Leaderboard */}
      <section className="bg-primary text-white rounded-2xl border border-slate-800 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-blue-300">
                Monthly Overtime &amp; Workforce Summary
              </span>
              {yearMonth === currentMonthIso && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-semibold text-emerald-200">
                  Current Month
                </span>
              )}
            </div>
            <h2 className="font-display font-bold text-xl sm:text-2xl text-white mt-1">
              {getMonthLabel(yearMonth)} · All Employees Overview
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {yearMonth !== currentMonthIso && (
              <button
                type="button"
                onClick={() => setYearMonth(currentMonthIso)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-colors"
              >
                Jump to Current Month
              </button>
            )}
            <span className="text-xs font-mono text-slate-300 bg-white/5 border border-white/10 px-3 py-1.5 rounded-lg">
              {allRows.length} Active Staff
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pt-5">
          {/* Left: Monthly Aggregate Hours & Payroll */}
          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-2 gap-3.5">
            <div className="rounded-xl bg-white/5 border border-white/10 p-4">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Total Worked Hours</span>
                <span className="material-symbols-outlined text-base text-blue-300">schedule</span>
              </div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-white font-mono tabular-nums mt-1.5">
                {formatHoursLabel(allTotals.totalWorkedHours)}
              </div>
              <div className="text-xs text-slate-400 font-mono mt-1">
                {allTotals.totalWorkedHours.toFixed(2)} hrs across {allRows.length} employees
              </div>
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-4">
              <div className="flex items-center justify-between text-xs text-amber-200">
                <span>Total Monthly OT Hours</span>
                <span className="material-symbols-outlined text-base text-amber-300">more_time</span>
              </div>
              <div className="font-display font-bold text-2xl sm:text-3xl text-amber-300 font-mono tabular-nums mt-1.5">
                +{formatHoursLabel(allTotals.otHours)}
              </div>
              <div className="text-xs text-amber-200/80 font-mono mt-1">
                {allTotals.otHours.toFixed(2)} OT hrs · {otContributorsCount} employee
                {otContributorsCount === 1 ? '' : 's'} with OT
              </div>
            </div>

            <div className="sm:col-span-3 lg:col-span-1 xl:col-span-2 rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs text-emerald-200 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-base text-emerald-300">payments</span>
                  <span>Estimated Monthly Payroll ({getMonthLabel(yearMonth)})</span>
                </div>
                <div className="font-display font-bold text-2xl text-emerald-300 font-mono tabular-nums mt-1">
                  {formatInr(allTotals.totalEarning)}
                </div>
              </div>
              <div className="text-xs font-mono text-emerald-100/85 flex flex-col sm:text-right gap-0.5">
                <span>Base Pay: {formatInr(allTotals.basePay)}</span>
                <span>OT Pay: {formatInr(allTotals.otPay)}</span>
              </div>
            </div>
          </div>

          {/* Right: Top 3 Employees with Most Overtime */}
          <div className="lg:col-span-7 rounded-xl bg-white/5 border border-white/10 p-4 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-lg text-amber-300">workspace_premium</span>
                <h3 className="font-display font-bold text-sm sm:text-base text-white">
                  Top 3 Overtime Employees ({getMonthLabel(yearMonth)})
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">Ranked by monthly OT hours</span>
            </div>

            {topOtEmployees.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {topOtEmployees.map((item, idx) => {
                  const rankStyles =
                    idx === 0
                      ? 'bg-amber-400/20 text-amber-200 border-amber-400/40'
                      : idx === 1
                      ? 'bg-slate-300/20 text-slate-200 border-slate-300/35'
                      : 'bg-orange-400/15 text-orange-200 border-orange-400/30';
                  return (
                    <button
                      key={item.emp.id}
                      type="button"
                      onClick={() => {
                        if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(item.emp.empCode);
                        else navigate('admin-calendar');
                      }}
                      className="text-left rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 p-3.5 transition-colors flex flex-col gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-bold font-mono ${rankStyles}`}>
                          #{idx + 1} OT
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">{item.emp.empCode}</span>
                      </div>

                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={item.emp.avatarUrl}
                          name={item.emp.name}
                          initials={item.emp.initials}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{item.emp.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {item.emp.department} · {item.emp.shift}
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-white/10 flex items-baseline justify-between gap-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-slate-400">OT Hours</div>
                          <div className="text-base font-mono font-bold text-amber-300 tabular-nums">
                            +{formatHoursLabel(item.otHours)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] uppercase tracking-wide text-slate-400">
                            {item.otHourlyRate > 0 ? 'OT Pay' : 'Worked'}
                          </div>
                          <div className="text-xs font-mono font-semibold text-emerald-300 tabular-nums">
                            {item.otHourlyRate > 0
                              ? formatInr(item.otPay)
                              : `${item.totalWorkedHours.toFixed(1)}h`}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-slate-400">
                <span className="material-symbols-outlined text-2xl text-slate-500 mb-1">hourglass_empty</span>
                <span>No overtime hours logged yet for {getMonthLabel(yearMonth)}.</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Header + Export & Share Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">
            Attendance, Payroll &amp; Exports
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Set per-day and OT rates to calculate monthly earnings for each employee, export Excel/PDF, or share payslips directly to employee dashboards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => shareAllPayrollsForMonth(yearMonth)}
            className="px-3.5 py-2.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 text-secondary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">send</span>
            <span>Share All Payslips</span>
          </button>
          <button
            type="button"
            onClick={handleExportPayrollExcel}
            className="px-3.5 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">payments</span>
            <span>Payroll Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportPayrollPdf}
            className="px-3.5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">receipt_long</span>
            <span>Payroll PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">table_view</span>
            <span>Full Report Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="px-3.5 py-2.5 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <span className="material-symbols-outlined text-base">picture_as_pdf</span>
            <span>Full Report PDF</span>
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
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

            <button
              type="button"
              onClick={() => setShowBulkRates((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm">tune</span>
              <span>Bulk Set Payroll Rates</span>
            </button>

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

        {/* Collapsible Bulk Rate Setter */}
        {showBulkRates && (
          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-end gap-3 bg-slate-50/70 -mx-4 -mb-4 p-4 rounded-b-xl">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Default Per-Day Rate (₹)
              </label>
              <input
                type="number"
                min="0"
                max="1000000"
                value={bulkDailyRate}
                onChange={(e) => setBulkDailyRate(e.target.value)}
                className="h-9 w-36 px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Default OT Rate / Hr (₹)
              </label>
              <input
                type="number"
                min="0"
                max="100000"
                value={bulkOtRate}
                onChange={(e) => setBulkOtRate(e.target.value)}
                className="h-9 w-36 px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                bulkUpdatePayrollRates(Number(bulkDailyRate) || 0, Number(bulkOtRate) || 0, true);
              }}
              className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
            >
              Apply to Unset Only
            </button>
            <button
              type="button"
              onClick={() => {
                bulkUpdatePayrollRates(Number(bulkDailyRate) || 0, Number(bulkOtRate) || 0, false);
              }}
              className="h-9 px-3.5 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold"
            >
              Apply to All Employees
            </button>
          </div>
        )}
      </div>

      {/* Filtered Totals Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Employees Shown</div>
          <div className="text-2xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
            {filteredRows.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Payable Days</div>
          <div className="text-2xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {totals.payableDays}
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
            +{formatHoursLabel(totals.otHours)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5">
          <div className="text-xs text-slate-500">Base + OT Pay</div>
          <div className="text-sm font-mono font-semibold text-slate-800 tabular-nums mt-1.5">
            {formatInr(totals.basePay)}
            <span className="block text-xs text-amber-700">+ {formatInr(totals.otPay)} OT</span>
          </div>
        </div>
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5">
          <div className="text-xs font-semibold text-emerald-800">Total Monthly Payroll</div>
          <div className="text-xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {formatInr(totals.totalEarning)}
          </div>
        </div>
      </div>

      {/* Attendance & Payroll Preview Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-sm font-display font-bold text-slate-900">
            Monthly Attendance &amp; Payroll Sheet · {getMonthLabel(yearMonth)}
          </span>
          <span className="text-xs text-slate-500">
            Edit Per-Day (₹) &amp; OT/Hr (₹) rates inline — saves automatically to calculate monthly earnings
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-3">Shift (IST)</th>
                <th className="py-3 px-3 text-right">Present / Half</th>
                <th className="py-3 px-3 text-right">Payable Days</th>
                <th className="py-3 px-3 text-right">Worked</th>
                <th className="py-3 px-3 text-right">OT Hours</th>
                <th className="py-3 px-3 text-right">Per-Day (₹)</th>
                <th className="py-3 px-3 text-right">OT/Hr (₹)</th>
                <th className="py-3 px-3 text-right">Base Pay</th>
                <th className="py-3 px-3 text-right">OT Pay</th>
                <th className="py-3 px-3 text-right">Total Earning</th>
                <th className="py-3 px-4 text-right">Actions &amp; Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredRows.map((r) => {
                const draft = rateDrafts[r.emp.id] ?? {
                  dailyRate: String(r.emp.dailyRate ?? 0),
                  otHourlyRate: String(r.emp.otHourlyRate ?? 0),
                };
                const savedDaily = r.emp.dailyRate ?? 0;
                const savedOt = r.emp.otHourlyRate ?? 0;
                const isDirty =
                  (Number(draft.dailyRate) || 0) !== savedDaily ||
                  (Number(draft.otHourlyRate) || 0) !== savedOt;
                const isShared = Boolean(r.emp.payrollSharedMonths?.includes(yearMonth));

                return (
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
                    <td className="py-3 px-3">
                      <div className="text-xs font-semibold text-slate-900">{r.emp.shift}</div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatTime12Ist(r.emp.shiftStart)}–{formatTime12Ist(r.emp.shiftEnd)}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-right tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-emerald-700">{r.presentDays}P</span>
                      <span className="text-slate-400 mx-1">/</span>
                      <span className="font-semibold text-amber-700">{r.halfDays}H</span>
                      {r.absentDays > 0 && (
                        <span className="block text-[10px] text-rose-600">{r.absentDays}A</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs font-bold text-slate-900 text-right tabular-nums">
                      {r.payableDays}d
                    </td>
                    <td className="py-3 px-3 font-mono text-xs font-bold text-slate-900 text-right tabular-nums whitespace-nowrap">
                      {formatHoursLabel(r.totalWorkedHours)}
                      <span className="block text-[11px] font-normal text-slate-500">
                        {r.totalWorkedHours.toFixed(2)}h
                      </span>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs font-bold text-right tabular-nums whitespace-nowrap">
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
                    <td className="py-3 px-3 text-right">
                      <input
                        type="number"
                        min="0"
                        max="1000000"
                        step="10"
                        value={draft.dailyRate}
                        onChange={(e) => handleRateChange(r.emp.id, 'dailyRate', e.target.value)}
                        onBlur={() => commitEmployeeRates(r.emp.id, savedDaily, savedOt)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                          }
                        }}
                        aria-label={`Per-day rate for ${r.emp.name}`}
                        className="w-20 h-8 px-2 text-right rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                      />
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min="0"
                          max="100000"
                          step="5"
                          value={draft.otHourlyRate}
                          onChange={(e) => handleRateChange(r.emp.id, 'otHourlyRate', e.target.value)}
                          onBlur={() => commitEmployeeRates(r.emp.id, savedDaily, savedOt)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          aria-label={`OT hourly rate for ${r.emp.name}`}
                          className="w-18 h-8 px-2 text-right rounded-md border border-slate-200 bg-slate-50 focus:bg-white text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                        {isDirty && (
                          <button
                            type="button"
                            onClick={() => commitEmployeeRates(r.emp.id, savedDaily, savedOt)}
                            className="p-1 rounded bg-secondary text-white hover:bg-secondary-container"
                            title="Save rate"
                          >
                            <span className="material-symbols-outlined text-sm">check</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {formatInr(r.basePay)}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-amber-700 text-right tabular-nums whitespace-nowrap">
                      {formatInr(r.otPay)}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs font-bold text-emerald-700 text-right tabular-nums whitespace-nowrap">
                      {formatInr(r.totalEarning)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPayslipRowCode(r.emp.empCode)}
                          className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
                          title="View & export employee payslip"
                        >
                          Payslip
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShareRow(r)}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1 whitespace-nowrap transition-colors ${
                            isShared
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-blue-200 bg-blue-50 text-secondary hover:bg-blue-100'
                          }`}
                          title="Share payslip to Employee Dashboard & copy summary"
                        >
                          <span className="material-symbols-outlined text-sm">
                            {isShared ? 'check_circle' : 'share'}
                          </span>
                          <span>{isShared ? 'Shared' : 'Share'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(r.emp.empCode);
                            else navigate('admin-calendar');
                          }}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                          title="Open Calendar"
                        >
                          <span className="material-symbols-outlined text-sm">calendar_month</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredRows.length > 0 && (
                <tr className="bg-slate-50 font-semibold border-t-2 border-slate-200">
                  <td className="py-3 px-4 text-xs font-bold text-slate-900" colSpan={2}>
                    TOTAL ({filteredRows.length} Employees)
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-slate-700 text-right tabular-nums">
                    {totals.presentDays}P / {totals.halfDays}H
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-slate-900 text-right tabular-nums">
                    {totals.payableDays}d
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-secondary text-right tabular-nums">
                    {formatHoursLabel(totals.totalWorkedHours)}
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-amber-700 text-right tabular-nums">
                    +{formatHoursLabel(totals.otHours)}
                  </td>
                  <td className="py-3 px-3" colSpan={2} />
                  <td className="py-3 px-3 font-mono text-xs font-bold text-slate-900 text-right tabular-nums whitespace-nowrap">
                    {formatInr(totals.basePay)}
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-amber-700 text-right tabular-nums whitespace-nowrap">
                    {formatInr(totals.otPay)}
                  </td>
                  <td className="py-3 px-3 font-mono text-xs font-bold text-emerald-700 text-right tabular-nums whitespace-nowrap">
                    {formatInr(totals.totalEarning)}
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

      {/* Individual Employee Payslip Preview & Export Modal */}
      {selectedPayslipRow && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden my-6">
            <div className="px-6 py-4 bg-primary text-white flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-lg">
                  Payslip · {selectedPayslipRow.emp.name}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {selectedPayslipRow.emp.empCode} · {getMonthLabel(yearMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayslipRowCode(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
                aria-label="Close"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <div className="p-6 flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <div>
                  <span className="text-slate-500 block">Attendance Summary</span>
                  <span className="font-semibold text-slate-900 font-mono">
                    {selectedPayslipRow.presentDays}P · {selectedPayslipRow.halfDays}H · {selectedPayslipRow.absentDays}A
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Worked &amp; OT Hours</span>
                  <span className="font-semibold text-slate-900 font-mono">
                    {formatHoursLabel(selectedPayslipRow.totalWorkedHours)} (+{formatHoursLabel(selectedPayslipRow.otHours)} OT)
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
                <div className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">Base Pay</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {selectedPayslipRow.payableDays} payable days &times; {formatInr(selectedPayslipRow.dailyRate)}/day
                    </div>
                  </div>
                  <div className="font-mono font-bold text-slate-900">
                    {formatInr(selectedPayslipRow.basePay)}
                  </div>
                </div>

                <div className="px-4 py-3 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">Overtime (OT) Pay</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {selectedPayslipRow.otHours.toFixed(2)} OT hrs &times; {formatInr(selectedPayslipRow.otHourlyRate)}/hr
                    </div>
                  </div>
                  <div className="font-mono font-bold text-amber-700">
                    {formatInr(selectedPayslipRow.otPay)}
                  </div>
                </div>

                <div className="px-4 py-3.5 bg-emerald-50/70 flex items-center justify-between">
                  <div className="font-display font-bold text-emerald-900">
                    Total Monthly Earning
                  </div>
                  <div className="font-display font-bold text-xl font-mono text-emerald-700">
                    {formatInr(selectedPayslipRow.totalEarning)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => exportEmployeePayslipExcel(selectedPayslipRow, yearMonth, orgSettings)}
                  className="px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-base">table_view</span>
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportEmployeePayslipPdf(selectedPayslipRow, yearMonth, orgSettings)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-base">picture_as_pdf</span>
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareRow(selectedPayslipRow)}
                  className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-base">share</span>
                  <span>Share with Employee</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
