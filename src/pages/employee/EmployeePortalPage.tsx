import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { BrandLogo } from '../../components/common/BrandLogo';
import { EmployeeCalendarGrid } from '../../components/common/EmployeeCalendarGrid';
import { QrScannerModal } from '../../components/common/QrScannerModal';
import { useApp } from '../../context/AppContext';
import type { LeaveRequestItem } from '../../types/attendpro';
import {
  buildEmployeeMonthlySummaryRow,
  exportEmployeePayslipExcel,
  exportEmployeePayslipPdf,
  formatInr,
} from '../../utils/reportExport';
import {
  detectShiftFromCheckInOut,
  findActiveShiftEntry,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getEffectiveShiftForDate,
  getIstNowString,
  getIstTime24,
  getIstTodayIso,
  getMonthLabel,
  SHIFT_DEFINITIONS,
  shiftIsoDate,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

export const EmployeePortalPage: React.FC = () => {
  const {
    employees,
    dbReady,
    viewedEmployeeId,
    viewedEmployeeCode,
    employeeSession,
    rememberedEmployeeIds,
    signInWithEmployeeCredentials,
    createEmployeeAccount,
    signOutEmployee,
    getTrackedEntriesForEmployee,
    getMonthEntriesForEmployee,
    orgSettings,
    leaveRequests,
    liveScans,
    adminSession,
    applyEmployeeLeave,
    cancelEmployeeLeave,
    addToast,
    navigate,
  } = useApp();

  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [idInput, setIdInput] = useState(viewedEmployeeCode || rememberedEmployeeIds[0] || '');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPwInput, setConfirmPwInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [employerInput, setEmployerInput] = useState('');
  const [showEmployerInput, setShowEmployerInput] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [needsSignupBtn, setNeedsSignupBtn] = useState(false);
  const [activeTab, setActiveTab] = useState<'attendance' | 'leave' | 'payroll'>('attendance');
  const [yearMonth, setYearMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [selectedPayMonth, setSelectedPayMonth] = useState<string>(() => getIstTodayIso().slice(0, 7));
  const [istClock, setIstClock] = useState(() => getIstNowString());
  const [todayIso, setTodayIso] = useState(() => getIstTodayIso());
  const [now24, setNow24] = useState(() => getIstTime24());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [highlightTodayTimes, setHighlightTodayTimes] = useState(false);
  const [leaveTypeInput, setLeaveTypeInput] = useState<LeaveRequestItem['leaveType']>('Paid Leave');
  const [leaveStartDate, setLeaveStartDate] = useState(() => getIstTodayIso());
  const [leaveEndDate, setLeaveEndDate] = useState(() => getIstTodayIso());
  const [leaveReasonInput, setLeaveReasonInput] = useState('');
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveFormError, setLeaveFormError] = useState('');
  const todayTimesRef = useRef<HTMLDivElement | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleRedirectToTodayTimes = useCallback(() => {
    setActiveTab('attendance');
    setHighlightTodayTimes(true);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    window.setTimeout(() => {
      todayTimesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightTodayTimes(false);
    }, 3500);
  }, []);

  useEffect(() => {
    if (viewedEmployeeCode) {
      setIdInput(viewedEmployeeCode);
    }
  }, [viewedEmployeeCode]);

  useEffect(() => {
    const t = window.setInterval(() => {
      setIstClock(getIstNowString());
      setTodayIso(getIstTodayIso());
      setNow24(getIstTime24());
    }, 15000);
    return () => window.clearInterval(t);
  }, []);

  const yesterdayIso = useMemo(() => shiftIsoDate(todayIso, -1), [todayIso]);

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

  const activeShift = useMemo(() => {
    if (!employee) {
      return {
        entry: undefined,
        targetDate: todayIso,
        isOvernightCarryover: false,
        recentlyCompletedOvernight: false,
      };
    }
    const thisMonthEntries = getTrackedEntriesForEmployee(employee.empCode, todayIso.slice(0, 7));
    const prevMonthYm = yesterdayIso.slice(0, 7);
    const combined =
      prevMonthYm !== todayIso.slice(0, 7)
        ? [...getTrackedEntriesForEmployee(employee.empCode, prevMonthYm), ...thisMonthEntries]
        : thisMonthEntries;
    return findActiveShiftEntry(combined, todayIso, now24);
  }, [employee, getTrackedEntriesForEmployee, now24, todayIso, yesterdayIso]);

  const todayEntry = activeShift.entry;
  const activeTargetDate = activeShift.targetDate;

  const todayShift = useMemo(
    () => (employee ? getEffectiveShiftForDate(employee, todayIso) : null),
    [employee, todayIso]
  );

  const activeDayShiftMeta = useMemo(() => {
    if (!employee) return null;
    if (todayEntry?.checkIn) {
      return detectShiftFromCheckInOut(todayEntry.checkIn, todayEntry.checkOut, employee);
    }
    return null;
  }, [employee, todayEntry?.checkIn, todayEntry?.checkOut]);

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

  const myPendingLeavesCount = useMemo(
    () => myLeaves.filter((l) => l.status === 'Pending').length,
    [myLeaves]
  );

  const requestedLeaveDays = useMemo(() => {
    if (!leaveStartDate || !leaveEndDate || leaveEndDate < leaveStartDate) return 0;
    const [sy, sm, sd] = leaveStartDate.split('-').map(Number);
    const [ey, em, ed] = leaveEndDate.split('-').map(Number);
    if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
    return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1;
  }, [leaveEndDate, leaveStartDate]);

  const selectedLeaveBalance = useMemo(() => {
    if (!employee) return 0;
    if (leaveTypeInput === 'Paid Leave') return employee.leaveBalances.paid;
    if (leaveTypeInput === 'Sick Leave') return employee.leaveBalances.sick;
    return employee.leaveBalances.casual;
  }, [employee, leaveTypeInput]);

  const handleApplyLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLeaveFormError('');
    setLeaveSubmitting(true);
    const res = await applyEmployeeLeave({
      leaveType: leaveTypeInput,
      startDate: leaveStartDate,
      endDate: leaveEndDate < leaveStartDate ? leaveStartDate : leaveEndDate,
      reason: leaveReasonInput,
    });
    setLeaveSubmitting(false);
    if (!res.ok) {
      setLeaveFormError(res.message);
      return;
    }
    setLeaveReasonInput('');
    setLeaveStartDate(todayIso);
    setLeaveEndDate(todayIso);
  };

  const suggestedAction: 'Clock In' | 'Clock Out' =
    todayEntry?.checkIn && !todayEntry.checkOut
      ? 'Clock Out'
      : 'Clock In';

  const bothPunchesDone = Boolean(todayEntry?.checkIn && todayEntry?.checkOut);

  const handleEmployeeAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setNeedsSignupBtn(false);

    if (authMode === 'signup') {
      if (passwordInput !== confirmPwInput) {
        setAuthError('Passwords do not match. Please enter the same password twice.');
        return;
      }
      setAuthSubmitting(true);
      const res = await createEmployeeAccount({
        empId: idInput,
        password: passwordInput,
        name: nameInput,
        employerAdminId: showEmployerInput ? employerInput : undefined,
        autoSignIn: true,
      });
      setAuthSubmitting(false);
      if (!res.ok) {
        if (res.ambiguous) setShowEmployerInput(true);
        setAuthError(res.message);
      }
      return;
    }

    setAuthSubmitting(true);
    const res = await signInWithEmployeeCredentials(idInput, passwordInput);
    setAuthSubmitting(false);
    if (!res.ok) {
      if (res.needsSignup) setNeedsSignupBtn(true);
      setAuthError(res.message);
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
          {employeeSession && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
              <span className="material-symbols-outlined text-xs">verified_user</span>
              <span>Saved in Browser ({employeeSession.empCode})</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => navigate('landing')}
            className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
          >
            Home
          </button>
          {employeeSession && (
            <button
              type="button"
              onClick={signOutEmployee}
              className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 whitespace-nowrap"
            >
              Sign Out
            </button>
          )}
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
        {!employeeSession && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4 max-w-2xl mx-auto w-full">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="font-display font-bold text-lg text-slate-900">
                  Employee Login &amp; Sign Up
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sign in with your unique Employee ID and Password, or sign up once. Your session stays saved in this browser.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthError('');
                    setNeedsSignupBtn(false);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setAuthError('');
                    setNeedsSignupBtn(false);
                  }}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                    authMode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            </div>

            <form onSubmit={handleEmployeeAuth} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unique Employee ID *
                  </label>
                  <input
                    type="text"
                    required
                    value={idInput}
                    onChange={(e) => setIdInput(e.target.value)}
                    placeholder="e.g. EMP-101"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                  />
                </div>
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Required if Employee ID is new"
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unique Password *
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={authMode === 'signup' ? 6 : 1}
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      placeholder={authMode === 'signup' ? 'Minimum 6 unique characters' : 'Enter your password'}
                      className="w-full h-10 pl-3 pr-14 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      className="absolute right-2 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1"
                    >
                      {showPw ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Confirm Password *
                    </label>
                    <input
                      type={showPw ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPwInput}
                      onChange={(e) => setConfirmPwInput(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                    />
                  </div>
                )}
              </div>

              {authMode === 'signup' && showEmployerInput && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Employer Admin ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={employerInput}
                    onChange={(e) => setEmployerInput(e.target.value)}
                    placeholder="Enter Admin ID (e.g. admin-01)"
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                  />
                </div>
              )}

              {authMode === 'signup' && (
                <button
                  type="button"
                  onClick={() => setShowEmployerInput((v) => !v)}
                  className="text-[11px] text-secondary hover:underline font-medium w-fit"
                >
                  {showEmployerInput ? 'Hide Employer Admin ID' : 'Optional: Specify Employer Admin ID'}
                </button>
              )}

              {authError && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg flex flex-col gap-2">
                  <span>{authError}</span>
                  {needsSignupBtn && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('signup');
                        setAuthError('');
                        setNeedsSignupBtn(false);
                      }}
                      className="w-fit px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                    >
                      Sign Up {idInput.trim().toUpperCase()} Now
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={authSubmitting}
                className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold w-full sm:w-fit"
              >
                {authSubmitting
                  ? 'Please wait...'
                  : authMode === 'signup'
                  ? 'Save Credentials & Open Dashboard'
                  : 'Sign In & Remember Browser'}
              </button>
            </form>
          </div>
        )}

        {employeeSession && employee ? (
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
                  <div className="text-slate-500">
                    {activeDayShiftMeta
                      ? "Today's Punch Shift (IST)"
                      : todayShift?.isNextDayOverride
                      ? "Today's Scheduled Shift"
                      : 'Default Shift (IST)'}
                  </div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {activeDayShiftMeta?.shift ?? todayShift?.shift ?? employee.shift}
                  </div>
                  <div className="font-mono text-slate-600 tabular-nums">
                    {formatTime12Ist(activeDayShiftMeta?.shiftStart ?? todayShift?.shiftStart ?? employee.shiftStart)} –{' '}
                    {formatTime12Ist(activeDayShiftMeta?.shiftEnd ?? todayShift?.shiftEnd ?? employee.shiftEnd)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Daily Work Hours</div>
                  <div className="font-mono font-bold text-secondary mt-0.5 tabular-nums">
                    {formatHoursLabel(activeDayShiftMeta?.targetHours ?? todayShift?.customWorkHours ?? employee.customWorkHours)} / day
                  </div>
                  <div className="text-slate-500">
                    {SHIFT_DEFINITIONS[activeDayShiftMeta?.shift ?? todayShift?.shift ?? employee.shift].name}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Week Off &amp; QR Mode</div>
                  <div className="font-semibold text-slate-900 mt-0.5">
                    {employee.weekOffDays.map((d) => WEEKDAY_NAMES[d]).join(', ')}
                  </div>
                  <div className={employee.autoShiftOnQr !== false ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                    {employee.autoShiftOnQr !== false ? 'Auto-fetch shift on QR scan' : 'Fixed shift on QR scan'}
                  </div>
                </div>
              </div>
            </div>

            {/* Upcoming / Next-Day Shift Scheduled by Admin */}
            {employee.nextShiftOverride && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-lg">event_upcoming</span>
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                        {todayIso >= employee.nextShiftOverride.effectiveDate
                          ? 'Active Shift Change'
                          : 'Next-Day Shift Scheduled by Admin'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 text-[11px] font-mono font-semibold text-indigo-900">
                        Effective {formatShortDate(employee.nextShiftOverride.effectiveDate)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-1">
                      {employee.nextShiftOverride.shift} ·{' '}
                      <span className="font-mono">
                        {formatTime12Ist(employee.nextShiftOverride.shiftStart)} –{' '}
                        {formatTime12Ist(employee.nextShiftOverride.shiftEnd)} IST
                      </span>{' '}
                      · Target{' '}
                      <span className="font-mono text-indigo-800">
                        {formatHoursLabel(employee.nextShiftOverride.customWorkHours)}
                      </span>
                    </div>
                    {employee.nextShiftOverride.note && (
                      <p className="text-xs text-indigo-800 mt-0.5">
                        Note: {employee.nextShiftOverride.note}
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-xs text-indigo-700 font-medium shrink-0">
                  Will auto-apply when you clock in
                </div>
              </div>
            )}

            {/* Today's QR Clock In / Clock Out Card */}
            <div
              ref={todayTimesRef}
              className={`bg-white border rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5 transition-all duration-300 ${
                highlightTodayTimes
                  ? 'border-emerald-500 ring-2 ring-emerald-500/40 bg-emerald-50/30 shadow-md'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex flex-col gap-3">
                {highlightTodayTimes && (
                  <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
                    <span className="material-symbols-outlined text-base text-emerald-700">
                      event_available
                    </span>
                    <span>
                      Your recorded In Time and Out Time for {formatShortDate(activeTargetDate)} are displayed below. No duplicate scan was saved.
                    </span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-base text-slate-900">
                    {activeShift.isOvernightCarryover
                      ? `Overnight Shift (${formatShortDate(activeTargetDate)})`
                      : `Today's QR Check-In (${formatShortDate(todayIso)})`}
                  </span>
                  {activeShift.isOvernightCarryover && (
                    <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-800">
                      Saves to Check-In Date ({formatShortDate(activeTargetDate)})
                    </span>
                  )}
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
                  {(() => {
                    const ruleTarget =
                      todayEntry?.targetHours ??
                      activeDayShiftMeta?.targetHours ??
                      todayShift?.customWorkHours ??
                      employee.customWorkHours;
                    return (
                      <span className="text-[11px] text-slate-500">
                        (&lt;4h: Absent · 4h–{formatHoursLabel(ruleTarget)}: Half Day · &ge;
                        {formatHoursLabel(ruleTarget)}: Present + OT)
                      </span>
                    );
                  })()}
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
                    <div className="text-slate-500">Worked Hours</div>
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
                    bothPunchesDone
                      ? 'bg-slate-700 hover:bg-slate-800'
                      : suggestedAction === 'Clock In'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-primary hover:bg-primary-container'
                  }`}
                >
                  <span className="material-symbols-outlined text-xl">
                    {bothPunchesDone ? 'event_available' : 'qr_code_scanner'}
                  </span>
                  <span>
                    {bothPunchesDone
                      ? activeShift.isOvernightCarryover
                        ? 'Overnight In & Out Recorded'
                        : "Today's In & Out Recorded"
                      : suggestedAction === 'Clock In'
                      ? 'Scan QR to Clock In'
                      : 'Scan QR to Clock Out'}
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
                className={`px-4 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  activeTab === 'leave' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <span>Leave Apply &amp; Status ({myLeaves.length})</span>
                {myPendingLeavesCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                    {myPendingLeavesCount} Pending
                  </span>
                )}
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

                {/* Apply for Leave Form */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="font-display font-bold text-base text-slate-900">Apply for Leave</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Submit a leave request directly to your Admin for Approve or Reject review.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-semibold text-secondary bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg w-fit tabular-nums">
                      {leaveTypeInput} Balance: {selectedLeaveBalance}d
                    </span>
                  </div>

                  <form onSubmit={handleApplyLeaveSubmit} className="p-5 flex flex-col gap-4">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Leave Type *
                        </label>
                        <select
                          value={leaveTypeInput}
                          onChange={(e) =>
                            setLeaveTypeInput(e.target.value as LeaveRequestItem['leaveType'])
                          }
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900"
                        >
                          <option value="Paid Leave">Paid Leave ({employee.leaveBalances.paid}d left)</option>
                          <option value="Sick Leave">Sick Leave ({employee.leaveBalances.sick}d left)</option>
                          <option value="Casual Leave">Casual Leave ({employee.leaveBalances.casual}d left)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Start Date *
                        </label>
                        <input
                          type="date"
                          required
                          value={leaveStartDate}
                          onChange={(e) => {
                            const nextStart = e.target.value;
                            setLeaveStartDate(nextStart);
                            if (leaveEndDate < nextStart) {
                              setLeaveEndDate(nextStart);
                            }
                          }}
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          End Date *
                        </label>
                        <input
                          type="date"
                          required
                          min={leaveStartDate}
                          value={leaveEndDate}
                          onChange={(e) => setLeaveEndDate(e.target.value)}
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900"
                        />
                      </div>

                      <div className="flex flex-col justify-end">
                        <div className="h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
                          <span className="text-slate-500 font-medium">Duration</span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {requestedLeaveDays} {requestedLeaveDays === 1 ? 'day' : 'days'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {requestedLeaveDays > selectedLeaveBalance && (
                      <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg flex items-center gap-2">
                        <span className="material-symbols-outlined text-base text-amber-700">info</span>
                        <span>
                          Requested {requestedLeaveDays} days exceeds your remaining {leaveTypeInput} balance ({selectedLeaveBalance} days). Admin can still review and approve or reject.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                      <div className="flex-1">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Reason for Leave *
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={300}
                          value={leaveReasonInput}
                          onChange={(e) => setLeaveReasonInput(e.target.value)}
                          placeholder="e.g. Family function, Medical checkup, Personal work..."
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={leaveSubmitting}
                        className="h-10 px-5 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-base">send</span>
                        <span>{leaveSubmitting ? 'Submitting...' : 'Submit Leave Request'}</span>
                      </button>
                    </div>

                    {leaveFormError && (
                      <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                        {leaveFormError}
                      </div>
                    )}
                  </form>
                </div>

                {/* Leave History Table */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="font-display font-bold text-base text-slate-900">My Leave History</h3>
                    <span className="text-xs text-slate-500">
                      Status updates live when Admin approves or rejects your request
                    </span>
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
                          <th className="py-3 px-4 text-right">Action</th>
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
                          const statusLabel =
                            lv.status === 'Declined'
                              ? 'Rejected'
                              : lv.status === 'Pending'
                              ? 'Pending Approval'
                              : 'Approved';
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
                                  {statusLabel}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                {lv.status === 'Pending' ? (
                                  <button
                                    type="button"
                                    onClick={() => cancelEmployeeLeave(lv.id)}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-rose-50 text-xs font-semibold text-rose-700"
                                  >
                                    Cancel
                                  </button>
                                ) : (
                                  <span className="text-xs text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {myLeaves.length === 0 && (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-sm text-slate-500">
                              No leave records found for {employee.empCode}. Apply above anytime.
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
        ) : employeeSession && dbReady ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center flex flex-col items-center gap-3 max-w-lg mx-auto w-full">
            <div className="w-11 h-11 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
              <span className="material-symbols-outlined text-2xl">person_off</span>
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Employee Profile Not Found ({employeeSession.empCode})
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                This employee profile may have been deleted or reassigned by your Employer Admin. Sign out to switch ID or contact your Admin.
              </p>
            </div>
            <button
              type="button"
              onClick={signOutEmployee}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              Sign Out &amp; Switch ID
            </button>
          </div>
        ) : employeeSession ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading your Employee Dashboard ({employeeSession.empCode})...
          </div>
        ) : null}
      </main>

      {employee && (
        <QrScannerModal
          open={scannerOpen}
          empCode={employee.empCode}
          empName={employee.name}
          suggestedAction={suggestedAction}
          todayEntry={todayEntry}
          onRedirectToTodayTimes={handleRedirectToTodayTimes}
          onClose={() => setScannerOpen(false)}
        />
      )}
    </div>
  );
};
