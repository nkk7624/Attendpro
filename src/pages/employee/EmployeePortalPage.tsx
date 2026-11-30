import React, { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { BrandLogo } from '../../components/common/BrandLogo';
import { EmployeeCalendarGrid } from '../../components/common/EmployeeCalendarGrid';
import { QrScannerModal } from '../../components/common/QrScannerModal';
import { useApp } from '../../context/AppContext';
import {
  buildEmployeeMonthlySummaryRow,
  exportEmployeePayslipExcel,
  exportEmployeePayslipPdf,
  formatInr,
} from '../../utils/reportExport';
import {
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIstNowString,
  getIstTodayIso,
  getMonthLabel,
  SHIFT_DEFINITIONS,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

export const EmployeePortalPage: React.FC = () => {
  const {
    employees,
    viewedEmployeeId,
    viewedEmployeeCode,
    lookupEmployeeById,
    getTrackedEntriesForEmployee,
    getMonthEntriesForEmployee,
    orgSettings,
    leaveRequests,
    liveScans,
    adminSession,
    addToast,
    navigate,
    signOut,
  } = useApp();

  const [idInput, setIdInput] = useState(viewedEmployeeCode || '');
  const [employerInput, setEmployerInput] = useState('');
  const [showEmployerInput, setShowEmployerInput] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [activeTab, setActiveTab] = useState<'attendance' | 'leave' | 'payroll'>('attendance');
  const [yearMonth, setYearMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [selectedPayMonth, setSelectedPayMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [istClock, setIstClock] = useState(() => getIstNowString());
  const [scannerOpen, setScannerOpen] = useState(false);

  const todayIso = useMemo(() => getIstTodayIso(), []);

  useEffect(() => {
    setIdInput(viewedEmployeeCode || '');
  }, [viewedEmployeeCode]);

  useEffect(() => {
    const t = window.setInterval(() => setIstClock(getIstNowString()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const employee = useMemo(() => {
    if (viewedEmployeeId) {
      const byId = employees.find((e) => e.id === viewedEmployeeId);
      if (byId) return byId;
    }
    if (viewedEmployeeCode) {
      return employees.find((e) => e.empCode.toUpperCase() === viewedEmployeeCode.toUpperCase());
    }
    return undefined;
  }, [employees, viewedEmployeeCode, viewedEmployeeId]);

  const todayEntry = useMemo(() => {
    if (!employee) return undefined;
    const entries = getTrackedEntriesForEmployee(employee.empCode, todayIso.slice(0, 7));
    return entries.find((e) => e.date === todayIso);
  }, [employee, getTrackedEntriesForEmployee, todayIso]);

  const myLeaves = useMemo(() => {
    if (!employee) return [];
    return leaveRequests.filter((l) => l.empCode === employee.empCode);
  }, [employee, leaveRequests]);

  const myScans = useMemo(() => {
    if (!employee) return [];
    return liveScans.filter((s) => s.empCode === employee.empCode).slice(0, 5);
  }, [employee, liveScans]);

  const sharedPayrollMonths = useMemo(() => {
    if (!employee || !Array.isArray(employee.payrollSharedMonths)) return [];
    return [...employee.payrollSharedMonths].sort((a, b) => b.localeCompare(a));
  }, [employee]);

  useEffect(() => {
    if (sharedPayrollMonths.length > 0 && !sharedPayrollMonths.includes(selectedPayMonth)) {
      setSelectedPayMonth(sharedPayrollMonths[0]);
    }
  }, [selectedPayMonth, sharedPayrollMonths]);

  const activePayslipRow = useMemo(() => {
    if (!employee || sharedPayrollMonths.length === 0) return null;
    const targetMonth = sharedPayrollMonths.includes(selectedPayMonth)
      ? selectedPayMonth
      : sharedPayrollMonths[0];
    const entries = getMonthEntriesForEmployee(employee.empCode, targetMonth);
    return {
      month: targetMonth,
      row: buildEmployeeMonthlySummaryRow(employee, entries),
    };
  }, [employee, getMonthEntriesForEmployee, selectedPayMonth, sharedPayrollMonths]);

  const suggestedAction: 'Clock In' | 'Clock Out' =
    todayEntry?.checkIn && !todayEntry.checkOut
      ? 'Clock Out'
      : 'Clock In';

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError('');
    setLookingUp(true);
    const res = await lookupEmployeeById(idInput, showEmployerInput ? employerInput : undefined);
    setLookingUp(false);
    if (!res.ok) {
      if (res.ambiguous) setShowEmployerInput(true);
      setLookupError(res.message);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <button type="button" onClick={() => navigate('landing')} className="text-left">
            <BrandLogo variant="light" />
          </button>
          <span className="hidden sm:inline text-xs text-slate-500">
            Employee Dashboard · QR Scan &amp; Calendar
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden md:flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-600 tabular-nums">
            <span className="material-symbols-outlined text-base text-secondary">schedule</span>
            <span>{istClock}</span>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
          >
            Home / Sign Out
          </button>
          <button
            type="button"
            onClick={() => navigate(adminSession ? 'admin-dashboard' : 'landing')}
            className="px-3.5 py-2 rounded-lg bg-primary hover:bg-primary-container text-white text-xs font-semibold whitespace-nowrap"
          >
            {adminSession ? 'Admin Workspace' : 'Admin Login'}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1320px] mx-auto p-4 lg:p-6 flex flex-col gap-5">
        {/* Employee ID Login / Switcher Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display font-bold text-lg text-slate-900">
              Employee ID Login &amp; Attendance Dashboard
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Sign in with your Employee ID to view your attendance calendar, shifts, work hours, OT, and scan Admin QR codes for In/Out time.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <form onSubmit={handleLookup} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                value={idInput}
                onChange={(e) => setIdInput(e.target.value)}
                placeholder="Enter Employee ID (e.g. EMP-101)"
                className="h-10 w-52 sm:w-60 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
              {showEmployerInput && (
                <input
                  type="text"
                  value={employerInput}
                  onChange={(e) => setEmployerInput(e.target.value)}
                  placeholder="Employer Admin ID"
                  className="h-10 w-44 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                />
              )}
              <button
                type="submit"
                disabled={lookingUp}
                className="h-10 px-4 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap"
              >
                {lookingUp ? 'Loading...' : 'Open Dashboard'}
              </button>
            </form>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Enter the Employee ID given by your Employer Admin.</span>
              <button
                type="button"
                onClick={() => setShowEmployerInput((v) => !v)}
                className="text-secondary hover:underline font-medium"
              >
                {showEmployerInput ? 'Hide Employer Admin ID' : 'Specify Employer Admin ID'}
              </button>
            </div>
            {lookupError && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                {lookupError}
              </div>
            )}
          </div>
        </div>

        {employee ? (
          <>
            {/* Employee Profile Summary */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Avatar src={employee.avatarUrl} name={employee.name} initials={employee.initials} size="lg" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display font-bold text-xl text-slate-900">{employee.name}</h2>
                    <span className="text-xs font-mono font-semibold text-secondary">{employee.empCode}</span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{employee.designation}</span>
                    <span aria-hidden="true">·</span>
                    <span>{employee.department}</span>
                    <span aria-hidden="true">·</span>
                    <span>{employee.location}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-500">Admin: {employee.ownerAdminId}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t md:border-t-0 md:border-l border-slate-100 pt-3 md:pt-0 md:pl-6 shrink-0 text-xs">
                <div>
                  <div className="text-slate-500">Assigned Shift (IST)</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{employee.shift}</div>
                  <div className="font-mono text-slate-600 tabular-nums">
                    {formatTime12Ist(employee.shiftStart)} – {formatTime12Ist(employee.shiftEnd)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Daily Work Hours</div>
                  <div className="font-mono font-bold text-secondary mt-0.5 tabular-nums">
                    {formatHoursLabel(employee.customWorkHours)} / day
                  </div>
                  <div className="text-slate-500">{SHIFT_DEFINITIONS[employee.shift].name}</div>
                </div>
                <div>
                  <div className="text-slate-500">Week Off</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {employee.weekOffDays.map((d) => WEEKDAY_NAMES[d]).join(', ')}
                  </div>
                  <div className="text-slate-500">QR check-in enabled</div>
                </div>
              </div>
            </div>

            {/* Today's QR Clock In / Clock Out Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-base text-slate-900">
                    Today&apos;s QR Check-In ({formatShortDate(todayIso)})
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border text-xs font-semibold ${
                      todayEntry?.status === 'Present'
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : todayEntry?.status === 'Half Day'
                        ? 'text-amber-700 bg-amber-50 border-amber-200'
                        : todayEntry?.status === 'Absent'
                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                        : todayEntry?.status === 'Leave'
                        ? 'text-blue-700 bg-blue-50 border-blue-200'
                        : 'text-slate-600 bg-slate-100 border-slate-200'
                    }`}
                  >
                    {todayEntry?.status ?? 'Not Scanned Today'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    (&lt;4h: Absent · 4h–{formatHoursLabel(employee.customWorkHours)}: Half Day · &ge;
                    {formatHoursLabel(employee.customWorkHours)}: Present + OT)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <div className="text-slate-500">In Time (IST)</div>
                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5 tabular-nums">
                      {todayEntry?.checkIn ? formatTime12Ist(todayEntry.checkIn) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Out Time (IST)</div>
                    <div className="font-mono font-bold text-slate-900 text-sm mt-0.5 tabular-nums">
                      {todayEntry?.checkOut ? formatTime12Ist(todayEntry.checkOut) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Worked Today</div>
                    <div className="font-mono font-bold text-secondary text-sm mt-0.5 tabular-nums">
                      {todayEntry?.workedHours ? formatHoursLabel(todayEntry.workedHours) : '0h 00m'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Overtime (OT)</div>
                    <div className="font-mono font-bold text-amber-700 text-sm mt-0.5 tabular-nums">
                      {todayEntry?.otHours && todayEntry.otHours > 0
                        ? `+${formatHoursLabel(todayEntry.otHours)}`
                        : '0h 00m'}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className={`px-5 py-3 rounded-xl text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                    suggestedAction === 'Clock In'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-primary hover:bg-primary-container'
                  }`}
                >
                  <span className="material-symbols-outlined text-xl">qr_code_scanner</span>
                  <span>
                    {suggestedAction === 'Clock In' ? 'Scan QR to Clock In' : 'Scan QR to Clock Out'}
                  </span>
                </button>
              </div>
            </div>

            {/* Recent QR Scans for This Employee */}
            {myScans.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-slate-700">Recent QR Scans:</span>
                <div className="flex flex-wrap items-center gap-3">
                  {myScans.slice(0, 3).map((scan) => (
                    <span
                      key={scan.id}
                      className="inline-flex items-center gap-1.5 font-mono text-slate-700 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg tabular-nums"
                    >
                      <span
                        className={`font-sans font-semibold ${
                          scan.action === 'Clock In' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {scan.action}
                      </span>
                      <span>· {formatTime12Ist(scan.time24Ist)}</span>
                      {scan.statusResult && scan.action === 'Clock Out' && (
                        <span
                          className={`font-sans font-semibold px-1.5 py-0.5 rounded text-[10px] ${
                            scan.statusResult === 'Present'
                              ? 'bg-emerald-100 text-emerald-800'
                              : scan.statusResult === 'Half Day'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {scan.statusResult}
                        </span>
                      )}
                      <span className="text-slate-400">({scan.stationLabel})</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className={`px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeTab === 'attendance' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Tracked Attendance &amp; Work Hours
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('leave')}
                className={`px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                  activeTab === 'leave' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Leave Balance &amp; Status ({myLeaves.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('payroll')}
                className={`px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  activeTab === 'payroll' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <span>Payroll &amp; Payslips</span>
                {sharedPayrollMonths.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                    {sharedPayrollMonths.length}
                  </span>
                )}
              </button>
            </div>

            {activeTab === 'attendance' ? (
              <EmployeeCalendarGrid
                employee={employee}
                yearMonth={yearMonth}
                onChangeMonth={setYearMonth}
                editable={false}
                onlyTracked={true}
              />
            ) : activeTab === 'payroll' ? (
              <div className="flex flex-col gap-5">
                {activePayslipRow ? (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900">
                          Shared Monthly Payslip · {getMonthLabel(activePayslipRow.month)}
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Published by your Employer Admin ({orgSettings.companyName})
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {sharedPayrollMonths.length > 1 && (
                          <select
                            value={activePayslipRow.month}
                            onChange={(e) => setSelectedPayMonth(e.target.value)}
                            className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
                          >
                            {sharedPayrollMonths.map((m) => (
                              <option key={m} value={m}>
                                {getMonthLabel(m)}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            exportEmployeePayslipExcel(
                              activePayslipRow.row,
                              activePayslipRow.month,
                              orgSettings
                            );
                            addToast({
                              title: 'Payslip Excel Downloaded',
                              description: `Saved payslip for ${getMonthLabel(activePayslipRow.month)}.`,
                              tone: 'success',
                            });
                          }}
                          className="px-3.5 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-base">table_view</span>
                          <span>Download Excel</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            exportEmployeePayslipPdf(
                              activePayslipRow.row,
                              activePayslipRow.month,
                              orgSettings
                            );
                            addToast({
                              title: 'Payslip PDF Downloaded',
                              description: `Saved payslip PDF for ${getMonthLabel(activePayslipRow.month)}.`,
                              tone: 'success',
                            });
                          }}
                          className="px-3.5 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <span className="material-symbols-outlined text-base">picture_as_pdf</span>
                          <span>Download PDF</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-5 flex flex-col gap-4">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                          <div className="text-xs text-slate-500">Payable Days</div>
                          <div className="text-xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
                            {activePayslipRow.row.payableDays}d
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {activePayslipRow.row.presentDays}P · {activePayslipRow.row.halfDays}H · {activePayslipRow.row.absentDays}A
                          </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                          <div className="text-xs text-slate-500">Worked &amp; OT Hours</div>
                          <div className="text-xl font-display font-bold text-secondary font-mono tabular-nums mt-1">
                            {formatHoursLabel(activePayslipRow.row.totalWorkedHours)}
                          </div>
                          <div className="text-[11px] text-amber-700 font-mono font-semibold mt-0.5">
                            OT: +{formatHoursLabel(activePayslipRow.row.otHours)}
                          </div>
                        </div>

                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                          <div className="text-xs text-slate-500">Base Pay + OT Pay</div>
                          <div className="text-sm font-mono font-bold text-slate-900 tabular-nums mt-1.5">
                            {formatInr(activePayslipRow.row.basePay)}
                          </div>
                          <div className="text-xs font-mono font-semibold text-amber-700 mt-0.5">
                            + {formatInr(activePayslipRow.row.otPay)} OT
                          </div>
                        </div>

                        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
                          <div className="text-xs font-semibold text-emerald-800">Total Earning</div>
                          <div className="text-2xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
                            {formatInr(activePayslipRow.row.totalEarning)}
                          </div>
                          <div className="text-[11px] text-emerald-700 mt-0.5">
                            Net Monthly Payout
                          </div>
                        </div>
                      </div>

                      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="font-semibold text-slate-900">Regular / Day Rate Pay</div>
                            <div className="text-xs text-slate-500 font-mono">
                              {activePayslipRow.row.payableDays} payable days &times;{' '}
                              {formatInr(activePayslipRow.row.dailyRate)} / day
                            </div>
                          </div>
                          <div className="font-mono font-bold text-slate-900">
                            {formatInr(activePayslipRow.row.basePay)}
                          </div>
                        </div>

                        <div className="px-4 py-3 flex items-center justify-between">
                          <div>
                            <div className="font-semibold text-slate-900">Overtime (OT) Earnings</div>
                            <div className="text-xs text-slate-500 font-mono">
                              {activePayslipRow.row.otHours.toFixed(2)} OT hrs &times;{' '}
                              {formatInr(activePayslipRow.row.otHourlyRate)} / hr
                            </div>
                          </div>
                          <div className="font-mono font-bold text-amber-700">
                            {formatInr(activePayslipRow.row.otPay)}
                          </div>
                        </div>

                        <div className="px-4 py-3.5 bg-emerald-50/60 flex items-center justify-between">
                          <div className="font-display font-bold text-emerald-900">
                            Total Monthly Earning
                          </div>
                          <div className="font-display font-bold text-lg font-mono text-emerald-700">
                            {formatInr(activePayslipRow.row.totalEarning)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-10 text-center flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-3xl text-slate-400">receipt_long</span>
                    <div className="text-sm font-semibold text-slate-900">
                      No Payslips Shared Yet
                    </div>
                    <p className="text-xs text-slate-500 max-w-md">
                      Once your Employer Admin calculates and shares a monthly payroll from Reports &amp; Payroll, your earnings breakdown and downloadable PDF/Excel payslip will appear here.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {/* Leave Balances */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Paid Leave Left</div>
                    <div className="text-3xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {employee.leaveBalances.paid} <span className="text-sm font-normal text-slate-500">days</span>
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Sick Leave Left</div>
                    <div className="text-3xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {employee.leaveBalances.sick} <span className="text-sm font-normal text-slate-500">days</span>
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <div className="text-xs text-slate-500">Casual Leave Left</div>
                    <div className="text-3xl font-display font-bold text-slate-900 font-mono tabular-nums mt-1">
                      {employee.leaveBalances.casual} <span className="text-sm font-normal text-slate-500">days</span>
                    </div>
                  </div>
                </div>

                {/* Read-Only Leave History Table */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="font-display font-bold text-base text-slate-900">My Leave History</h3>
                    <span className="text-xs text-slate-500">Contact admin to request or change leave</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                          <th className="py-3 px-4">Type</th>
                          <th className="py-3 px-4">Dates</th>
                          <th className="py-3 px-4">Days</th>
                          <th className="py-3 px-4">Reason</th>
                          <th className="py-3 px-4">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {myLeaves.map((lv) => {
                          const badgeClass =
                            lv.status === 'Approved'
                              ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                              : lv.status === 'Declined'
                              ? 'text-rose-700 bg-rose-50 border-rose-200'
                              : 'text-amber-700 bg-amber-50 border-amber-200';
                          return (
                            <tr key={lv.id}>
                              <td className="py-3 px-4 font-semibold text-slate-900 text-xs">{lv.leaveType}</td>
                              <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                                {formatShortDate(lv.startDate)}
                                {lv.endDate !== lv.startDate ? ` – ${formatShortDate(lv.endDate)}` : ''}
                              </td>
                              <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                                {lv.days}d
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-600">{lv.reason}</td>
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${badgeClass}`}
                                >
                                  {lv.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                        {myLeaves.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                              No leave records found for {employee.empCode}.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Enter a valid Employee ID above to view attendance, work hours, and leave details.
          </div>
        )}
      </main>

      {employee && (
        <QrScannerModal
          open={scannerOpen}
          empCode={employee.empCode}
          empName={employee.name}
          suggestedAction={suggestedAction}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
};
