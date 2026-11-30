import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AVATARS,
  generateMonthEntriesForEmployee,
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_LIVE_SCANS,
  INITIAL_ORG_SETTINGS,
  INITIAL_QR_STATIONS,
} from '../data/initialData';
import type {
  AppRoute,
  DailyAttendanceEntry,
  DayAttendanceStatus,
  EmployeeProfile,
  LeaveRequestItem,
  LiveScanEvent,
  OrganizationSettings,
  QrStation,
  ShiftCode,
  UserRole,
} from '../types/attendpro';
import {
  calculateOtHours,
  calculateWorkedFromTimes,
  formatHoursLabel,
  formatTime12Ist,
  getIstTime24,
  getIstTodayIso,
  SHIFT_DEFINITIONS,
} from '../utils/shiftEngine';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface PersistedState {
  route: AppRoute;
  userRole: UserRole;
  viewedEmployeeCode: string;
  orgSettings: OrganizationSettings;
  employees: EmployeeProfile[];
  attendance: DailyAttendanceEntry[];
  leaveRequests: LeaveRequestItem[];
  qrStations: QrStation[];
  liveScans: LiveScanEvent[];
}

const STORAGE_KEY = 'attendpro_ist_v3';
const BROADCAST_NAME = 'attendpro_realtime_sync';

function getInitialPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('attendpro_ist_v2');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed && Array.isArray(parsed.employees) && Array.isArray(parsed.attendance)) {
        return {
          route: parsed.route ?? 'admin-dashboard',
          userRole: parsed.userRole ?? 'admin',
          viewedEmployeeCode: parsed.viewedEmployeeCode ?? 'EMP-101',
          orgSettings: parsed.orgSettings ?? INITIAL_ORG_SETTINGS,
          employees: parsed.employees,
          attendance: parsed.attendance,
          leaveRequests: parsed.leaveRequests ?? INITIAL_LEAVE_REQUESTS,
          qrStations: parsed.qrStations ?? INITIAL_QR_STATIONS,
          liveScans: parsed.liveScans ?? INITIAL_LIVE_SCANS,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    route: 'admin-dashboard',
    userRole: 'admin',
    viewedEmployeeCode: 'EMP-101',
    orgSettings: INITIAL_ORG_SETTINGS,
    employees: INITIAL_EMPLOYEES,
    attendance: INITIAL_ATTENDANCE,
    leaveRequests: INITIAL_LEAVE_REQUESTS,
    qrStations: INITIAL_QR_STATIONS,
    liveScans: INITIAL_LIVE_SCANS,
  };
}

interface AppContextValue extends PersistedState {
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  navigate: (route: AppRoute) => void;
  signInAsAdmin: () => void;
  lookupEmployeeById: (empCode: string) => boolean;
  signOut: () => void;
  updateOrgSettings: (partial: Partial<OrganizationSettings>) => void;
  addEmployee: (payload: Omit<EmployeeProfile, 'id' | 'initials'>) => boolean;
  updateEmployee: (
    empId: string,
    updates: Partial<EmployeeProfile>,
    recalculateOt?: boolean
  ) => void;
  deleteEmployee: (empId: string) => void;
  getMonthEntriesForEmployee: (empCode: string, yearMonth: string) => DailyAttendanceEntry[];
  updateAttendanceDay: (
    empCode: string,
    date: string,
    patch: {
      status: DayAttendanceStatus;
      checkIn?: string;
      checkOut?: string;
      workedHours: number;
      otHours: number;
      otManualOverride?: boolean;
      note?: string;
    }
  ) => void;
  decideLeaveRequest: (leaveId: string, decision: 'Approved' | 'Declined') => void;
  addAdminLeave: (payload: {
    empCode: string;
    leaveType: LeaveRequestItem['leaveType'];
    startDate: string;
    endDate: string;
    reason: string;
    status: 'Approved' | 'Pending';
  }) => void;
  recordQrScan: (
    empCode: string,
    qrPayload: string,
    actionOverride?: 'Clock In' | 'Clock Out'
  ) => { ok: boolean; action?: 'Clock In' | 'Clock Out'; timeIst?: string; message: string };
  addQrStation: (label: string, location: string) => void;
  deleteQrStation: (id: string) => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function expandDates(startIso: string, endIso: string): string[] {
  const result: string[] = [];
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return [startIso];
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 31) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
    guard++;
  }
  return result;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedState>(() => getInitialPersistedState());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const skipBroadcastRef = useRef(false);

  // Set up cross-tab real-time sync (BroadcastChannel + localStorage event)
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(BROADCAST_NAME);
      channelRef.current = channel;
      channel.onmessage = (event) => {
        const incoming = event.data as Partial<PersistedState> | undefined;
        if (!incoming || !incoming.employees || !incoming.attendance) return;
        skipBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          orgSettings: incoming.orgSettings ?? prev.orgSettings,
          employees: incoming.employees ?? prev.employees,
          attendance: incoming.attendance ?? prev.attendance,
          leaveRequests: incoming.leaveRequests ?? prev.leaveRequests,
          qrStations: incoming.qrStations ?? prev.qrStations,
          liveScans: incoming.liveScans ?? prev.liveScans,
        }));
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const parsed = JSON.parse(e.newValue) as Partial<PersistedState>;
        if (!parsed.employees || !parsed.attendance) return;
        skipBroadcastRef.current = true;
        setState((prev) => ({
          ...prev,
          orgSettings: parsed.orgSettings ?? prev.orgSettings,
          employees: parsed.employees ?? prev.employees,
          attendance: parsed.attendance ?? prev.attendance,
          leaveRequests: parsed.leaveRequests ?? prev.leaveRequests,
          qrStations: parsed.qrStations ?? prev.qrStations,
          liveScans: parsed.liveScans ?? prev.liveScans,
        }));
      } catch {
        // ignore parse errors
      }
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) channel.close();
      channelRef.current = null;
    };
  }, []);

  // Persist to localStorage & broadcast shared data to other tabs
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
    if (skipBroadcastRef.current) {
      skipBroadcastRef.current = false;
      return;
    }
    if (channelRef.current) {
      channelRef.current.postMessage({
        orgSettings: state.orgSettings,
        employees: state.employees,
        attendance: state.attendance,
        leaveRequests: state.leaveRequests,
        qrStations: state.qrStations,
        liveScans: state.liveScans,
      });
    }
  }, [state]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const navigate = useCallback((route: AppRoute) => {
    setState((prev) => ({
      ...prev,
      route,
      userRole: route === 'employee-portal' ? 'employee' : route.startsWith('admin-') ? 'admin' : prev.userRole,
    }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const signInAsAdmin = useCallback(() => {
    setState((prev) => ({
      ...prev,
      userRole: 'admin',
      route: 'admin-dashboard',
    }));
    addToast({
      title: 'Admin Signed In',
      description: 'You now have full access to manage employees, QR codes, and calendars.',
      tone: 'success',
    });
  }, [addToast]);

  const lookupEmployeeById = useCallback(
    (empCodeInput: string): boolean => {
      const normalized = empCodeInput.trim().toUpperCase();
      const found = state.employees.find((e) => e.empCode.toUpperCase() === normalized);
      if (!found) {
        addToast({
          title: 'Employee ID Not Found',
          description: `No employee found with ID "${empCodeInput.trim()}".`,
          tone: 'error',
        });
        return false;
      }
      setState((prev) => ({
        ...prev,
        userRole: 'employee',
        viewedEmployeeCode: found.empCode,
        route: 'employee-portal',
      }));
      addToast({
        title: `Signed In as ${found.name}`,
        description: `Loaded attendance, QR scanner, and leave for ${found.empCode}.`,
        tone: 'success',
      });
      return true;
    },
    [addToast, state.employees]
  );

  const signOut = useCallback(() => {
    setState((prev) => ({ ...prev, route: 'signin' }));
  }, []);

  const updateOrgSettings = useCallback(
    (partial: Partial<OrganizationSettings>) => {
      setState((prev) => ({
        ...prev,
        orgSettings: { ...prev.orgSettings, ...partial },
      }));
      addToast({
        title: 'Settings Saved',
        description: 'Company and shift defaults updated.',
        tone: 'success',
      });
    },
    [addToast]
  );

  const addEmployee = useCallback(
    (payload: Omit<EmployeeProfile, 'id' | 'initials'>): boolean => {
      const normalizedCode = payload.empCode.trim().toUpperCase();
      if (!normalizedCode || !payload.name.trim()) {
        addToast({ title: 'Missing Details', description: 'Employee ID and Name are required.', tone: 'error' });
        return false;
      }
      if (state.employees.some((e) => e.empCode.toUpperCase() === normalizedCode)) {
        addToast({
          title: 'Duplicate Employee ID',
          description: `${normalizedCode} is already assigned to another employee.`,
          tone: 'error',
        });
        return false;
      }
      const initials =
        payload.name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() || '')
          .join('') || 'EM';

      const newEmp: EmployeeProfile = {
        ...payload,
        id: `emp-${Date.now()}`,
        empCode: normalizedCode,
        initials,
        avatarUrl: payload.avatarUrl || AVATARS.sarah,
      };

      const generatedNov = generateMonthEntriesForEmployee(newEmp, '2026-11');
      const generatedOct = generateMonthEntriesForEmployee(newEmp, '2026-10');

      setState((prev) => ({
        ...prev,
        employees: [newEmp, ...prev.employees],
        attendance: [...generatedNov, ...generatedOct, ...prev.attendance],
      }));
      addToast({
        title: 'Employee Added',
        description: `${newEmp.name} (${newEmp.empCode}) added to ${newEmp.shift}.`,
        tone: 'success',
      });
      return true;
    },
    [addToast, state.employees]
  );

  const updateEmployee = useCallback(
    (empId: string, updates: Partial<EmployeeProfile>, recalculateOt = true) => {
      setState((prev) => {
        const existing = prev.employees.find((e) => e.id === empId);
        if (!existing) return prev;
        const oldCode = existing.empCode;
        const nextEmp: EmployeeProfile = {
          ...existing,
          ...updates,
          empCode: (updates.empCode ?? existing.empCode).trim().toUpperCase(),
          initials: updates.name
            ? updates.name
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() || '')
                .join('') || existing.initials
            : existing.initials,
        };

        const nextAttendance = prev.attendance.map((entry) => {
          if (entry.empCode !== oldCode) return entry;
          const updatedCode = nextEmp.empCode;
          const weekday = new Date(`${entry.date}T00:00:00`).getDay();
          const isWeekOff = nextEmp.weekOffDays.includes(weekday);

          if (!recalculateOt) {
            return {
              ...entry,
              empCode: updatedCode,
              shift: nextEmp.shift,
              targetHours: nextEmp.customWorkHours,
            };
          }

          if (entry.status === 'Present') {
            const nextOt = entry.otManualOverride
              ? entry.otHours
              : calculateOtHours(entry.workedHours, nextEmp.customWorkHours, isWeekOff);
            return {
              ...entry,
              empCode: updatedCode,
              shift: nextEmp.shift,
              targetHours: nextEmp.customWorkHours,
              otHours: nextOt,
            };
          }
          return {
            ...entry,
            empCode: updatedCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
          };
        });

        const nextLeaves = prev.leaveRequests.map((lv) =>
          lv.empCode === oldCode
            ? { ...lv, empCode: nextEmp.empCode, empName: nextEmp.name, department: nextEmp.department }
            : lv
        );

        return {
          ...prev,
          employees: prev.employees.map((e) => (e.id === empId ? nextEmp : e)),
          attendance: nextAttendance,
          leaveRequests: nextLeaves,
          viewedEmployeeCode: prev.viewedEmployeeCode === oldCode ? nextEmp.empCode : prev.viewedEmployeeCode,
        };
      });
      addToast({
        title: 'Employee Updated',
        description: 'Employee profile, work hours, and OT rules saved.',
        tone: 'success',
      });
    },
    [addToast]
  );

  const deleteEmployee = useCallback(
    (empId: string) => {
      setState((prev) => {
        const target = prev.employees.find((e) => e.id === empId);
        if (!target) return prev;
        const remaining = prev.employees.filter((e) => e.id !== empId);
        return {
          ...prev,
          employees: remaining,
          attendance: prev.attendance.filter((a) => a.empCode !== target.empCode),
          leaveRequests: prev.leaveRequests.filter((l) => l.empCode !== target.empCode),
          viewedEmployeeCode:
            prev.viewedEmployeeCode === target.empCode
              ? remaining[0]?.empCode || ''
              : prev.viewedEmployeeCode,
        };
      });
      addToast({
        title: 'Employee Removed',
        description: 'The employee and their attendance records were removed.',
        tone: 'info',
      });
    },
    [addToast]
  );

  const getMonthEntriesForEmployee = useCallback(
    (empCode: string, yearMonth: string): DailyAttendanceEntry[] => {
      const emp = state.employees.find((e) => e.empCode === empCode);
      if (!emp) return [];
      const existingMap = new Map<string, DailyAttendanceEntry>();
      for (const item of state.attendance) {
        if (item.empCode === empCode && item.date.startsWith(yearMonth)) {
          existingMap.set(item.date, item);
        }
      }
      const [yStr, mStr] = yearMonth.split('-');
      const daysInMonth = new Date(Number(yStr), Number(mStr), 0).getDate();
      if (existingMap.size === daysInMonth) {
        return Array.from(existingMap.values()).sort((a, b) => a.date.localeCompare(b.date));
      }
      const defaults = generateMonthEntriesForEmployee(emp, yearMonth);
      return defaults.map((d) => existingMap.get(d.date) ?? d);
    },
    [state.attendance, state.employees]
  );

  const updateAttendanceDay = useCallback(
    (
      empCode: string,
      date: string,
      patch: {
        status: DayAttendanceStatus;
        checkIn?: string;
        checkOut?: string;
        workedHours: number;
        otHours: number;
        otManualOverride?: boolean;
        note?: string;
      }
    ) => {
      setState((prev) => {
        const emp = prev.employees.find((e) => e.empCode === empCode);
        const shift: ShiftCode = emp?.shift ?? 'Shift A';
        const targetHours = emp?.customWorkHours ?? SHIFT_DEFINITIONS[shift].defaultHours;

        const idx = prev.attendance.findIndex((a) => a.empCode === empCode && a.date === date);
        const updatedRecord: DailyAttendanceEntry = {
          id: idx >= 0 ? prev.attendance[idx].id : `${empCode}-${date}`,
          empCode,
          date,
          status: patch.status,
          shift,
          targetHours,
          checkIn: patch.status === 'Present' ? patch.checkIn : undefined,
          checkOut: patch.status === 'Present' ? patch.checkOut : undefined,
          workedHours: patch.status === 'Present' ? patch.workedHours : 0,
          otHours: patch.status === 'Present' ? patch.otHours : 0,
          otManualOverride: patch.otManualOverride,
          note: patch.note,
        };

        const nextAttendance =
          idx >= 0
            ? prev.attendance.map((item, i) => (i === idx ? updatedRecord : item))
            : [updatedRecord, ...prev.attendance];

        return { ...prev, attendance: nextAttendance };
      });
      addToast({
        title: 'Attendance Saved',
        description: `Updated ${date} work hours and OT.`,
        tone: 'success',
      });
    },
    [addToast]
  );

  const decideLeaveRequest = useCallback(
    (leaveId: string, decision: 'Approved' | 'Declined') => {
      setState((prev) => {
        const req = prev.leaveRequests.find((l) => l.id === leaveId);
        if (!req) return prev;
        const emp = prev.employees.find((e) => e.empCode === req.empCode);
        const nextAttendance = [...prev.attendance];
        let nextEmployees = prev.employees;

        if (decision === 'Approved' && req.status !== 'Approved') {
          const dates = expandDates(req.startDate, req.endDate);
          for (const date of dates) {
            const idx = nextAttendance.findIndex((a) => a.empCode === req.empCode && a.date === date);
            const leaveEntry: DailyAttendanceEntry = {
              id: idx >= 0 ? nextAttendance[idx].id : `${req.empCode}-${date}`,
              empCode: req.empCode,
              date,
              status: 'Leave',
              shift: emp?.shift ?? 'Shift A',
              targetHours: emp?.customWorkHours ?? 8.5,
              workedHours: 0,
              otHours: 0,
              note: `${req.leaveType}: ${req.reason}`,
            };
            if (idx >= 0) nextAttendance[idx] = leaveEntry;
            else nextAttendance.push(leaveEntry);
          }
          nextEmployees = prev.employees.map((e) => {
            if (e.empCode !== req.empCode) return e;
            const bal = { ...e.leaveBalances };
            if (req.leaveType === 'Paid Leave') bal.paid = Math.max(0, bal.paid - req.days);
            if (req.leaveType === 'Sick Leave') bal.sick = Math.max(0, bal.sick - req.days);
            if (req.leaveType === 'Casual Leave') bal.casual = Math.max(0, bal.casual - req.days);
            return { ...e, leaveBalances: bal };
          });
        }

        return {
          ...prev,
          employees: nextEmployees,
          attendance: nextAttendance,
          leaveRequests: prev.leaveRequests.map((l) => (l.id === leaveId ? { ...l, status: decision } : l)),
        };
      });
      addToast({
        title: `Leave ${decision}`,
        description: decision === 'Approved' ? 'Calendar days updated to Leave.' : 'Leave request marked declined.',
        tone: decision === 'Approved' ? 'success' : 'warning',
      });
    },
    [addToast]
  );

  const addAdminLeave = useCallback(
    (payload: {
      empCode: string;
      leaveType: LeaveRequestItem['leaveType'];
      startDate: string;
      endDate: string;
      reason: string;
      status: 'Approved' | 'Pending';
    }) => {
      const emp = state.employees.find((e) => e.empCode === payload.empCode);
      if (!emp) return;
      const dates = expandDates(payload.startDate, payload.endDate);
      const newReq: LeaveRequestItem = {
        id: `lv-${Date.now()}`,
        empCode: emp.empCode,
        empName: emp.name,
        department: emp.department,
        leaveType: payload.leaveType,
        startDate: payload.startDate,
        endDate: payload.endDate,
        days: dates.length,
        reason: payload.reason.trim() || 'Leave entry added by admin',
        status: payload.status,
        appliedOn: getIstTodayIso(),
      };

      setState((prev) => {
        const nextAttendance = [...prev.attendance];
        let nextEmployees = prev.employees;
        if (payload.status === 'Approved') {
          for (const date of dates) {
            const idx = nextAttendance.findIndex((a) => a.empCode === emp.empCode && a.date === date);
            const leaveEntry: DailyAttendanceEntry = {
              id: idx >= 0 ? nextAttendance[idx].id : `${emp.empCode}-${date}`,
              empCode: emp.empCode,
              date,
              status: 'Leave',
              shift: emp.shift,
              targetHours: emp.customWorkHours,
              workedHours: 0,
              otHours: 0,
              note: `${payload.leaveType}: ${newReq.reason}`,
            };
            if (idx >= 0) nextAttendance[idx] = leaveEntry;
            else nextAttendance.push(leaveEntry);
          }
          nextEmployees = prev.employees.map((e) => {
            if (e.empCode !== emp.empCode) return e;
            const bal = { ...e.leaveBalances };
            if (payload.leaveType === 'Paid Leave') bal.paid = Math.max(0, bal.paid - dates.length);
            if (payload.leaveType === 'Sick Leave') bal.sick = Math.max(0, bal.sick - dates.length);
            if (payload.leaveType === 'Casual Leave') bal.casual = Math.max(0, bal.casual - dates.length);
            return { ...e, leaveBalances: bal };
          });
        }
        return {
          ...prev,
          employees: nextEmployees,
          attendance: nextAttendance,
          leaveRequests: [newReq, ...prev.leaveRequests],
        };
      });

      addToast({
        title: 'Leave Added',
        description: `${payload.leaveType} recorded for ${emp.name}.`,
        tone: 'success',
      });
    },
    [addToast, state.employees]
  );

  const recordQrScan = useCallback(
    (
      empCode: string,
      qrPayload: string,
      actionOverride?: 'Clock In' | 'Clock Out'
    ): { ok: boolean; action?: 'Clock In' | 'Clock Out'; timeIst?: string; message: string } => {
      const cleanedPayload = qrPayload.trim().toUpperCase();
      const matchedStation = state.qrStations.find(
        (s) => s.code.toUpperCase() === cleanedPayload || s.id.toUpperCase() === cleanedPayload
      );
      const isValidFormat = Boolean(matchedStation) || cleanedPayload.startsWith('ATTENDPRO:');
      if (!isValidFormat) {
        const msg = 'Invalid QR code. Please scan an official AttendPro QR poster from your Admin.';
        addToast({ title: 'Invalid QR Code', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const emp = state.employees.find((e) => e.empCode.toUpperCase() === empCode.toUpperCase());
      if (!emp) {
        const msg = 'Employee profile not found.';
        addToast({ title: 'Scan Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const todayIso = getIstTodayIso();
      const now24 = getIstTime24();
      const time12Ist = `${formatTime12Ist(now24)} IST`;
      const stationLabel = matchedStation?.label || 'Office QR Station';

      const existingToday = state.attendance.find(
        (a) => a.empCode === emp.empCode && a.date === todayIso
      );

      // Determine whether this scan is Clock In or Clock Out
      const action: 'Clock In' | 'Clock Out' =
        actionOverride ??
        (existingToday?.status === 'Present' && existingToday.checkIn && !existingToday.checkOut
          ? 'Clock Out'
          : existingToday?.status === 'Present' && existingToday.checkIn && existingToday.checkOut
          ? 'Clock Out'
          : 'Clock In');

      let finalWorked = 0;
      let finalOt = 0;

      setState((prev) => {
        const idx = prev.attendance.findIndex((a) => a.empCode === emp.empCode && a.date === todayIso);
        const current = idx >= 0 ? prev.attendance[idx] : undefined;
        const weekday = new Date(`${todayIso}T00:00:00`).getDay();
        const isWo = emp.weekOffDays.includes(weekday);

        let updatedEntry: DailyAttendanceEntry;
        if (action === 'Clock In') {
          updatedEntry = {
            id: current?.id || `${emp.empCode}-${todayIso}`,
            empCode: emp.empCode,
            date: todayIso,
            status: 'Present',
            shift: emp.shift,
            targetHours: emp.customWorkHours,
            checkIn: now24,
            checkOut: undefined,
            workedHours: 0,
            otHours: 0,
            otManualOverride: false,
            note: `QR Clock In (${stationLabel})`,
          };
        } else {
          const checkInTime = current?.checkIn || emp.shiftStart;
          finalWorked = calculateWorkedFromTimes(checkInTime, now24);
          finalOt = calculateOtHours(finalWorked, emp.customWorkHours, isWo);
          updatedEntry = {
            id: current?.id || `${emp.empCode}-${todayIso}`,
            empCode: emp.empCode,
            date: todayIso,
            status: 'Present',
            shift: emp.shift,
            targetHours: emp.customWorkHours,
            checkIn: checkInTime,
            checkOut: now24,
            workedHours: finalWorked,
            otHours: finalOt,
            otManualOverride: false,
            note: `QR Clock Out (${stationLabel})`,
          };
        }

        const nextAttendance =
          idx >= 0
            ? prev.attendance.map((item, i) => (i === idx ? updatedEntry : item))
            : [updatedEntry, ...prev.attendance];

        const scanEvent: LiveScanEvent = {
          id: `scan-${Date.now()}`,
          empCode: emp.empCode,
          empName: emp.name,
          department: emp.department,
          shift: emp.shift,
          action,
          time24Ist: now24,
          date: todayIso,
          stationLabel,
          workedHours: action === 'Clock Out' ? finalWorked : undefined,
          otHours: action === 'Clock Out' ? finalOt : undefined,
        };

        return {
          ...prev,
          attendance: nextAttendance,
          liveScans: [scanEvent, ...prev.liveScans].slice(0, 40),
        };
      });

      const successMsg =
        action === 'Clock In'
          ? `${emp.name} clocked in at ${time12Ist} (${stationLabel}).`
          : `${emp.name} clocked out at ${time12Ist}. Worked ${formatHoursLabel(finalWorked)}${
              finalOt > 0 ? ` · OT ${formatHoursLabel(finalOt)}` : ''
            }.`;

      addToast({
        title: action === 'Clock In' ? 'Clocked In (QR Verified)' : 'Clocked Out (QR Verified)',
        description: successMsg,
        tone: 'success',
      });

      return { ok: true, action, timeIst: time12Ist, message: successMsg };
    },
    [addToast, state.attendance, state.employees, state.qrStations]
  );

  const addQrStation = useCallback(
    (label: string, location: string) => {
      const slug = label
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `GATE-${Date.now().toString().slice(-4)}`;
      const station: QrStation = {
        id: `qr-${Date.now()}`,
        code: `ATTENDPRO:STATION:${slug}`,
        label: label.trim() || 'Office Entrance',
        location: location.trim() || 'Main Building',
        createdAt: getIstTodayIso(),
      };
      setState((prev) => ({
        ...prev,
        qrStations: [station, ...prev.qrStations],
      }));
      addToast({
        title: 'QR Station Created',
        description: `${station.label} QR code is ready to print.`,
        tone: 'success',
      });
    },
    [addToast]
  );

  const deleteQrStation = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        qrStations: prev.qrStations.filter((s) => s.id !== id),
      }));
      addToast({ title: 'QR Station Removed', tone: 'info' });
    },
    [addToast]
  );

  const resetDemoData = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('attendpro_ist_v2');
    setState({
      route: state.route,
      userRole: state.userRole,
      viewedEmployeeCode: 'EMP-101',
      orgSettings: INITIAL_ORG_SETTINGS,
      employees: INITIAL_EMPLOYEES,
      attendance: INITIAL_ATTENDANCE,
      leaveRequests: INITIAL_LEAVE_REQUESTS,
      qrStations: INITIAL_QR_STATIONS,
      liveScans: INITIAL_LIVE_SCANS,
    });
    addToast({
      title: 'Sample Data Reset',
      description: 'Restored default IST shifts, QR stations, and employee records.',
      tone: 'info',
    });
  }, [addToast, state.route, state.userRole]);

  const value = useMemo<AppContextValue>(
    () => ({
      ...state,
      toasts,
      addToast,
      dismissToast,
      navigate,
      signInAsAdmin,
      lookupEmployeeById,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      deleteEmployee,
      getMonthEntriesForEmployee,
      updateAttendanceDay,
      decideLeaveRequest,
      addAdminLeave,
      recordQrScan,
      addQrStation,
      deleteQrStation,
      resetDemoData,
    }),
    [
      state,
      toasts,
      addToast,
      dismissToast,
      navigate,
      signInAsAdmin,
      lookupEmployeeById,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      deleteEmployee,
      getMonthEntriesForEmployee,
      updateAttendanceDay,
      decideLeaveRequest,
      addAdminLeave,
      recordQrScan,
      addQrStation,
      deleteQrStation,
      resetDemoData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export { calculateOtHours, calculateWorkedFromTimes };
