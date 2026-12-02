import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AVATARS,
  buildDefaultOrgSettings,
  buildDefaultQrStation,
  DEMO_ADMIN_ID,
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_LIVE_SCANS,
  INITIAL_ORG_SETTINGS,
  INITIAL_QR_STATIONS,
  makeOwnerEmpKey,
} from '../data/initialData';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AdminAccount,
  AdminSession,
  AppRoute,
  DailyAttendanceEntry,
  DayAttendanceStatus,
  EmployeeAccount,
  EmployeeProfile,
  EmployeeSession,
  LeaveRequestItem,
  LiveScanEvent,
  NextShiftOverride,
  OrganizationSettings,
  QrStation,
  ShiftCode,
  UserRole,
} from '../types/attendpro';
import {
  generateSaltHex,
  hashAdminPassword,
  hashPasswordDigestHex,
  isValidAdminIdFormat,
  normalizeAdminId,
  verifyAdminPassword,
} from '../utils/adminAuthCrypto';
import {
  calculateActualElapsedHours,
  calculateOtHours,
  calculateWorkedFromTimes,
  classifyAttendanceFromHours,
  detectShiftFromCheckInOut,
  findActiveShiftEntry,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getEffectiveShiftForDate,
  getIstTime24,
  getIstTodayIso,
  getIsoWeekday,
  resolveShiftForQrClockIn,
  SHIFT_DEFINITIONS,
} from '../utils/shiftEngine';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}

export interface EmployeeLookupResult {
  ok: boolean;
  ambiguous?: boolean;
  message: string;
}

interface SessionState {
  route: AppRoute;
  userRole: UserRole;
  viewedEmployeeId: string | null;
  viewedEmployeeCode: string;
  viewedEmployerAdminId: string | null;
  adminSession: AdminSession | null;
  employeeSession: EmployeeSession | null;
  rememberedAdminIds: string[];
  rememberedEmployeeIds: string[];
}

const SESSION_STORAGE_KEY = 'attendpro_session_v5';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function sanitizeEmpCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

function truncateStr(val: string | undefined, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

async function commitChunkedWrites(
  ops: Array<
    | { type: 'set'; col: string; id: string; data: Record<string, unknown> }
    | { type: 'delete'; col: string; id: string }
  >
) {
  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + CHUNK_SIZE)) {
      if (op.type === 'set') {
        batch.set(doc(db, op.col, op.id), op.data);
      } else {
        batch.delete(doc(db, op.col, op.id));
      }
    }
    await batch.commit();
  }
}

function sanitizeNextShiftOverride(
  ov?: NextShiftOverride | null
): NextShiftOverride | undefined {
  if (!ov || !ov.effectiveDate || ov.effectiveDate.length !== 10) return undefined;
  const clean: NextShiftOverride = {
    effectiveDate: ov.effectiveDate,
    shift: ov.shift,
    shiftStart: (ov.shiftStart || '06:00').slice(0, 10),
    shiftEnd: (ov.shiftEnd || '14:30').slice(0, 10),
    customWorkHours: Math.max(0.5, Math.min(24, Number(ov.customWorkHours) || 8.5)),
    updatedAt: (ov.updatedAt || new Date().toISOString()).slice(0, 32),
  };
  const trimmedNote = ov.note?.trim();
  if (trimmedNote) {
    clean.note = trimmedNote.slice(0, 200);
  }
  return clean;
}

function getInitialSession(): SessionState {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const requestedView = params?.get('view');

  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionState>;
      const adminSession = parsed.adminSession ?? null;
      const employeeSession = parsed.employeeSession ?? null;

      if (requestedView === 'employee-login') {
        return {
          route: 'employee-portal',
          userRole: 'employee',
          viewedEmployeeId: employeeSession?.employeeDocId ?? null,
          viewedEmployeeCode: employeeSession?.empCode ?? '',
          viewedEmployerAdminId: employeeSession?.ownerAdminId ?? null,
          adminSession,
          employeeSession,
          rememberedAdminIds: Array.isArray(parsed.rememberedAdminIds) ? parsed.rememberedAdminIds : [],
          rememberedEmployeeIds: Array.isArray(parsed.rememberedEmployeeIds) ? parsed.rememberedEmployeeIds : [],
        };
      }

      let route: AppRoute = parsed.route ?? 'landing';
      if (route.startsWith('admin-') && !adminSession) {
        route = employeeSession ? 'employee-portal' : 'landing';
      }
      if (route === 'employee-portal' && (!parsed.viewedEmployeeCode || !parsed.viewedEmployerAdminId)) {
        if (employeeSession) {
          return {
            route: 'employee-portal',
            userRole: 'employee',
            viewedEmployeeId: employeeSession.employeeDocId,
            viewedEmployeeCode: employeeSession.empCode,
            viewedEmployerAdminId: employeeSession.ownerAdminId,
            adminSession: null,
            employeeSession,
            rememberedAdminIds: Array.isArray(parsed.rememberedAdminIds) ? parsed.rememberedAdminIds : [],
            rememberedEmployeeIds: Array.isArray(parsed.rememberedEmployeeIds) ? parsed.rememberedEmployeeIds : [],
          };
        }
        route = 'landing';
      }
      return {
        route,
        userRole: parsed.userRole ?? (adminSession ? 'admin' : 'employee'),
        viewedEmployeeId: parsed.viewedEmployeeId ?? employeeSession?.employeeDocId ?? null,
        viewedEmployeeCode: parsed.viewedEmployeeCode ?? employeeSession?.empCode ?? '',
        viewedEmployerAdminId: parsed.viewedEmployerAdminId ?? employeeSession?.ownerAdminId ?? null,
        adminSession,
        employeeSession,
        rememberedAdminIds: Array.isArray(parsed.rememberedAdminIds) ? parsed.rememberedAdminIds : [],
        rememberedEmployeeIds: Array.isArray(parsed.rememberedEmployeeIds) ? parsed.rememberedEmployeeIds : [],
      };
    }
  } catch {
    // ignore storage errors
  }

  return {
    route: requestedView === 'employee-login' ? 'employee-portal' : 'landing',
    userRole: 'employee',
    viewedEmployeeId: null,
    viewedEmployeeCode: '',
    viewedEmployerAdminId: null,
    adminSession: null,
    employeeSession: null,
    rememberedAdminIds: [],
    rememberedEmployeeIds: [],
  };
}

function expandDates(startIso: string, endIso: string): string[] {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return [startIso];
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return [startIso];
  const result: string[] = [];
  let curMs = startMs;
  let guard = 0;
  while (curMs <= endMs && guard < 60) {
    const cur = new Date(curMs);
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    result.push(`${y}-${m}-${d}`);
    curMs += 24 * 60 * 60 * 1000;
    guard++;
  }
  return result;
}

async function seedDemoAdminWorkspace() {
  const ops: Array<{ col: string; id: string; data: Record<string, unknown> }> = [
    { col: 'orgSettings', id: DEMO_ADMIN_ID, data: stripUndefined({ ...INITIAL_ORG_SETTINGS }) },
    ...INITIAL_EMPLOYEES.map((emp) => ({
      col: 'employees',
      id: emp.id,
      data: stripUndefined({ ...emp }),
    })),
    ...INITIAL_ATTENDANCE.map((entry) => ({
      col: 'attendance',
      id: entry.id,
      data: stripUndefined({ ...entry }),
    })),
    ...INITIAL_LEAVE_REQUESTS.map((lv) => ({
      col: 'leaveRequests',
      id: lv.id,
      data: stripUndefined({ ...lv }),
    })),
    ...INITIAL_QR_STATIONS.map((st) => ({
      col: 'qrStations',
      id: st.id,
      data: stripUndefined({ ...st }),
    })),
    ...INITIAL_LIVE_SCANS.map((sc) => ({
      col: 'liveScans',
      id: sc.id,
      data: stripUndefined({ ...sc }),
    })),
  ];

  const CHUNK_SIZE = 350;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const item of slice) {
      batch.set(doc(db, item.col, item.id), item.data);
    }
    await batch.commit();
  }
}

interface AppContextValue {
  route: AppRoute;
  userRole: UserRole;
  viewedEmployeeId: string | null;
  viewedEmployeeCode: string;
  viewedEmployerAdminId: string | null;
  adminSession: AdminSession | null;
  employeeSession: EmployeeSession | null;
  rememberedAdminIds: string[];
  rememberedEmployeeIds: string[];
  dbReady: boolean;
  orgSettings: OrganizationSettings;
  employees: EmployeeProfile[];
  attendance: DailyAttendanceEntry[];
  leaveRequests: LeaveRequestItem[];
  qrStations: QrStation[];
  liveScans: LiveScanEvent[];
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  navigate: (route: AppRoute) => void;
  createAdminAccount: (payload: {
    adminId: string;
    name: string;
    companyName: string;
    password: string;
  }) => Promise<{ ok: boolean; message: string }>;
  signInWithAdminCredentials: (
    adminId: string,
    password: string
  ) => Promise<{ ok: boolean; message: string }>;
  validateEmployeeCredentialAvailability: (
    empId: string,
    password: string
  ) => Promise<{ ok: boolean; message: string }>;
  createEmployeeAccount: (payload: {
    empId: string;
    password: string;
    name?: string;
    employerAdminId?: string;
    autoSignIn?: boolean;
    existingProfile?: { id: string; ownerAdminId: string; name: string };
  }) => Promise<{ ok: boolean; ambiguous?: boolean; message: string }>;
  signInWithEmployeeCredentials: (
    empId: string,
    password: string
  ) => Promise<{ ok: boolean; needsSignup?: boolean; message: string }>;
  lookupEmployeeById: (
    empCode: string,
    employerAdminId?: string
  ) => Promise<EmployeeLookupResult>;
  signOutEmployee: () => void;
  signOut: () => void;
  updateOrgSettings: (partial: Partial<OrganizationSettings>) => void;
  addEmployee: (
    payload: Omit<EmployeeProfile, 'id' | 'initials' | 'ownerAdminId' | 'ownerEmpKey'>
  ) => boolean;
  updateEmployee: (
    empId: string,
    updates: Partial<EmployeeProfile>,
    recalculateOt?: boolean
  ) => void;
  updateEmployeesBatch: (
    items: Array<{ empId: string; updates: Partial<EmployeeProfile>; recalculateOt?: boolean }>
  ) => number;
  updateEmployeePayroll: (empId: string, dailyRate: number, otHourlyRate: number) => void;
  bulkUpdatePayrollRates: (dailyRate: number, otHourlyRate: number, onlyUnset?: boolean) => void;
  sharePayrollWithEmployee: (empId: string, yearMonth: string) => void;
  shareAllPayrollsForMonth: (yearMonth: string) => void;
  setEmployeeNextDayShift: (empId: string, override: NextShiftOverride | null) => void;
  bulkUpdateEmployees: (
    empIds: string[],
    patch: {
      department?: string;
      status?: EmployeeProfile['status'];
      shift?: ShiftCode;
      shiftStart?: string;
      shiftEnd?: string;
      customWorkHours?: number;
      autoShiftOnQr?: boolean;
      nextShiftOverride?: NextShiftOverride | null;
    }
  ) => void;
  bulkDeleteEmployees: (empIds: string[]) => void;
  deleteEmployee: (empId: string) => void;
  getMonthEntriesForEmployee: (empCode: string, yearMonth: string) => DailyAttendanceEntry[];
  getTrackedEntriesForEmployee: (empCode: string, yearMonth: string) => DailyAttendanceEntry[];
  updateAttendanceDay: (
    empCode: string,
    date: string,
    patch: {
      status: DayAttendanceStatus;
      shift?: ShiftCode;
      targetHours?: number;
      checkIn?: string;
      checkOut?: string;
      workedHours: number;
      otHours: number;
      otManualOverride?: boolean;
      note?: string;
    }
  ) => void;
  decideLeaveRequest: (leaveId: string, decision: 'Approved' | 'Declined') => void;
  applyEmployeeLeave: (payload: {
    leaveType: LeaveRequestItem['leaveType'];
    startDate: string;
    endDate: string;
    reason: string;
  }) => Promise<{ ok: boolean; message: string }>;
  cancelEmployeeLeave: (leaveId: string) => void;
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
  ) => {
    ok: boolean;
    alreadyRecorded?: 'Clock In' | 'Clock Out' | 'Both';
    action?: 'Clock In' | 'Clock Out';
    statusResult?: DayAttendanceStatus;
    timeIst?: string;
    message: string;
  };
  addQrStation: (label: string, location: string) => void;
  deleteQrStation: (id: string) => void;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<SessionState>(() => getInitialSession());
  const [dbReady, setDbReady] = useState(false);

  const [orgSettings, setOrgSettings] = useState<OrganizationSettings>(() =>
    buildDefaultOrgSettings(DEMO_ADMIN_ID, 'Admin', 'AttendPro India')
  );
  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [attendance, setAttendance] = useState<DailyAttendanceEntry[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestItem[]>([]);
  const [qrStations, setQrStations] = useState<QrStation[]>([]);
  const [liveScans, setLiveScans] = useState<LiveScanEvent[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const ensuringQrRef = useRef<string | null>(null);
  const latestEmployeesRef = useRef<EmployeeProfile[]>([]);
  const lastQrScanRef = useRef<
    Record<string, { at: number; action: 'Clock In' | 'Clock Out' }>
  >({});

  useEffect(() => {
    latestEmployeesRef.current = employees;
  }, [employees]);

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // ignore storage errors
    }
  }, [session]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('view')) {
      url.searchParams.delete('view');
      const cleaned = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash;
      window.history.replaceState({}, '', cleaned);
    }
  }, []);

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

  // Scoped Firestore listeners: ONLY fetch records owned by active Admin OR the logged-in Employee
  useEffect(() => {
    let unsubOrg = () => {};
    let unsubEmp = () => {};
    let unsubAtt = () => {};
    let unsubLv = () => {};
    let unsubQr = () => {};
    let unsubScans = () => {};
    let cancelled = false;

    const clearScopedState = () => {
      setEmployees([]);
      setAttendance([]);
      setLeaveRequests([]);
      setQrStations([]);
      setLiveScans([]);
    };

    const isEmployeeView =
      session.route === 'employee-portal' &&
      Boolean(session.viewedEmployerAdminId) &&
      Boolean(session.viewedEmployeeCode);

    const activeAdminId = !isEmployeeView ? session.adminSession?.adminId ?? null : null;
    setDbReady(false);

    if (isEmployeeView && session.viewedEmployerAdminId && session.viewedEmployeeCode) {
      const ownerId = session.viewedEmployerAdminId;
      const empCode = session.viewedEmployeeCode.toUpperCase();
      const ownerEmpKey = makeOwnerEmpKey(ownerId, empCode);

      if (session.viewedEmployeeId) {
        unsubEmp = onSnapshot(
          doc(db, 'employees', session.viewedEmployeeId),
          (snap) => {
            if (cancelled) return;
            if (snap.exists()) {
              const emp = snap.data() as EmployeeProfile;
              if ((emp.ownerAdminId || DEMO_ADMIN_ID) === ownerId) {
                setEmployees([emp]);
              } else {
                setEmployees([]);
              }
            } else {
              setEmployees([]);
            }
            setDbReady(true);
          },
          (error) => handleFirestoreError(error, OperationType.GET, `employees/${session.viewedEmployeeId}`)
        );
      } else {
        unsubEmp = onSnapshot(
          query(collection(db, 'employees'), where('ownerEmpKey', '==', ownerEmpKey)),
          (snap) => {
            if (cancelled) return;
            const list = snap.docs
              .map((d) => d.data() as EmployeeProfile)
              .filter((e) => e.ownerAdminId === ownerId);
            setEmployees(list);
            setDbReady(true);
          },
          (error) => handleFirestoreError(error, OperationType.LIST, 'employees')
        );
      }

      unsubOrg = onSnapshot(
        doc(db, 'orgSettings', ownerId),
        (snap) => {
          if (cancelled) return;
          if (snap.exists()) {
            setOrgSettings(snap.data() as OrganizationSettings);
          } else {
            setOrgSettings(buildDefaultOrgSettings(ownerId));
          }
          setDbReady(true);
        },
        (error) => handleFirestoreError(error, OperationType.GET, `orgSettings/${ownerId}`)
      );

      unsubAtt = onSnapshot(
        query(collection(db, 'attendance'), where('ownerEmpKey', '==', ownerEmpKey)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as DailyAttendanceEntry)
            .filter((a) => a.ownerAdminId === ownerId && a.empCode.toUpperCase() === empCode);
          setAttendance(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'attendance')
      );

      unsubLv = onSnapshot(
        query(collection(db, 'leaveRequests'), where('ownerEmpKey', '==', ownerEmpKey)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as LeaveRequestItem)
            .filter((l) => l.ownerAdminId === ownerId && l.empCode.toUpperCase() === empCode);
          setLeaveRequests(list.sort((a, b) => b.appliedOn.localeCompare(a.appliedOn)));
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'leaveRequests')
      );

      unsubQr = onSnapshot(
        query(collection(db, 'qrStations'), where('ownerAdminId', '==', ownerId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as QrStation)
            .filter((q) => q.ownerAdminId === ownerId);
          setQrStations(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'qrStations')
      );

      unsubScans = onSnapshot(
        query(collection(db, 'liveScans'), where('ownerEmpKey', '==', ownerEmpKey)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as LiveScanEvent)
            .filter((s) => s.ownerAdminId === ownerId && s.empCode.toUpperCase() === empCode);
          list.sort((a, b) => {
            const cmpDate = b.date.localeCompare(a.date);
            if (cmpDate !== 0) return cmpDate;
            return b.time24Ist.localeCompare(a.time24Ist);
          });
          setLiveScans(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'liveScans')
      );
    } else if (activeAdminId && session.adminSession) {
      const adminName = session.adminSession.name;
      const companyName = session.adminSession.companyName;

      unsubOrg = onSnapshot(
        doc(db, 'orgSettings', activeAdminId),
        (snap) => {
          if (cancelled) return;
          if (snap.exists()) {
            setOrgSettings(snap.data() as OrganizationSettings);
          } else {
            const def = buildDefaultOrgSettings(activeAdminId, adminName, companyName);
            setOrgSettings(def);
            void setDoc(doc(db, 'orgSettings', activeAdminId), stripUndefined({ ...def })).catch(() => {});
          }
          setDbReady(true);
        },
        (error) => handleFirestoreError(error, OperationType.GET, `orgSettings/${activeAdminId}`)
      );

      unsubEmp = onSnapshot(
        query(collection(db, 'employees'), where('ownerAdminId', '==', activeAdminId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as EmployeeProfile)
            .filter((e) => e.ownerAdminId === activeAdminId);
          setEmployees(list.sort((a, b) => a.empCode.localeCompare(b.empCode)));
          setDbReady(true);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'employees')
      );

      unsubAtt = onSnapshot(
        query(collection(db, 'attendance'), where('ownerAdminId', '==', activeAdminId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as DailyAttendanceEntry)
            .filter((a) => a.ownerAdminId === activeAdminId);
          setAttendance(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'attendance')
      );

      unsubLv = onSnapshot(
        query(collection(db, 'leaveRequests'), where('ownerAdminId', '==', activeAdminId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as LeaveRequestItem)
            .filter((l) => l.ownerAdminId === activeAdminId);
          setLeaveRequests(list.sort((a, b) => b.appliedOn.localeCompare(a.appliedOn)));
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'leaveRequests')
      );

      unsubQr = onSnapshot(
        query(collection(db, 'qrStations'), where('ownerAdminId', '==', activeAdminId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as QrStation)
            .filter((q) => q.ownerAdminId === activeAdminId);
          if (list.length === 0 && ensuringQrRef.current !== activeAdminId) {
            ensuringQrRef.current = activeAdminId;
            const defaultStation = buildDefaultQrStation(activeAdminId, companyName);
            setQrStations([defaultStation]);
            void setDoc(
              doc(db, 'qrStations', defaultStation.id),
              stripUndefined({ ...defaultStation })
            ).catch(() => {});
          } else {
            setQrStations(list);
          }
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'qrStations')
      );

      unsubScans = onSnapshot(
        query(collection(db, 'liveScans'), where('ownerAdminId', '==', activeAdminId)),
        (snap) => {
          if (cancelled) return;
          const list = snap.docs
            .map((d) => d.data() as LiveScanEvent)
            .filter((s) => s.ownerAdminId === activeAdminId);
          list.sort((a, b) => {
            const cmpDate = b.date.localeCompare(a.date);
            if (cmpDate !== 0) return cmpDate;
            return b.time24Ist.localeCompare(a.time24Ist);
          });
          setLiveScans(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'liveScans')
      );
    } else {
      clearScopedState();
      void getDoc(doc(db, 'test', 'connection'))
        .then(() => {
          if (!cancelled) setDbReady(true);
        })
        .catch(() => {
          if (!cancelled) setDbReady(true);
        });
    }

    return () => {
      cancelled = true;
      unsubOrg();
      unsubEmp();
      unsubAtt();
      unsubLv();
      unsubQr();
      unsubScans();
    };
  }, [
    session.adminSession,
    session.route,
    session.viewedEmployeeCode,
    session.viewedEmployeeId,
    session.viewedEmployerAdminId,
  ]);

  const navigate = useCallback((route: AppRoute) => {
    setSession((prev) => {
      if (route.startsWith('admin-') && !prev.adminSession) {
        return { ...prev, route: 'landing', userRole: 'employee' };
      }
      if (
        route === 'employee-portal' &&
        prev.adminSession &&
        prev.viewedEmployerAdminId &&
        prev.viewedEmployerAdminId !== prev.adminSession.adminId
      ) {
        return {
          ...prev,
          route,
          userRole: 'employee',
          viewedEmployeeId: null,
          viewedEmployeeCode: '',
          viewedEmployerAdminId: null,
        };
      }
      return {
        ...prev,
        route,
        userRole:
          route === 'employee-portal'
            ? 'employee'
            : route.startsWith('admin-')
            ? 'admin'
            : prev.userRole,
      };
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const createAdminAccount = useCallback(
    async (payload: {
      adminId: string;
      name: string;
      companyName: string;
      password: string;
    }): Promise<{ ok: boolean; message: string }> => {
      const normalizedId = normalizeAdminId(payload.adminId);
      const cleanName = payload.name.trim();
      const cleanCompany = payload.companyName.trim() || 'AttendPro India';
      const password = payload.password;

      if (!isValidAdminIdFormat(normalizedId)) {
        return {
          ok: false,
          message: 'Admin ID must be 3–32 characters using letters, numbers, hyphens (-), or underscores (_).',
        };
      }
      if (!cleanName) {
        return { ok: false, message: 'Please enter your full name.' };
      }
      if (password.length < 6) {
        return { ok: false, message: 'Password must be at least 6 characters long.' };
      }

      try {
        const ref = doc(db, 'admins', normalizedId);
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          return {
            ok: false,
            message: `Admin ID "${normalizedId}" is already saved in the database. Use Admin Login with your password instead.`,
          };
        }

        const salt = generateSaltHex();
        const hash = await hashAdminPassword(password, salt);
        const account: AdminAccount = {
          adminId: normalizedId,
          name: cleanName,
          companyName: cleanCompany,
          passwordSalt: salt,
          passwordHash: hash,
          createdAt: new Date().toISOString(),
        };

        const scopedOrg = buildDefaultOrgSettings(normalizedId, cleanName, cleanCompany);
        const scopedStation = buildDefaultQrStation(normalizedId, cleanCompany);

        const batch = writeBatch(db);
        batch.set(ref, account);
        batch.set(doc(db, 'orgSettings', normalizedId), stripUndefined({ ...scopedOrg }));
        batch.set(doc(db, 'qrStations', scopedStation.id), stripUndefined({ ...scopedStation }));
        await batch.commit();

        setEmployees([]);
        setAttendance([]);
        setLeaveRequests([]);
        setLiveScans([]);
        setQrStations([scopedStation]);
        setOrgSettings(scopedOrg);

        setSession((prev) => ({
          ...prev,
          userRole: 'admin',
          route: 'admin-dashboard',
          viewedEmployeeId: null,
          viewedEmployeeCode: '',
          viewedEmployerAdminId: null,
          employeeSession: null,
          adminSession: { adminId: normalizedId, name: cleanName, companyName: cleanCompany },
          rememberedAdminIds: Array.from(new Set([normalizedId, ...prev.rememberedAdminIds])).slice(0, 5),
        }));

        addToast({
          title: 'Private Admin Workspace Created',
          description: `ID "${normalizedId}" is saved. Only employees you add will appear in your panel.`,
          tone: 'success',
        });
        return { ok: true, message: 'Account created and signed in.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to save admin account.';
        addToast({ title: 'Sign Up Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast]
  );

  const signInWithAdminCredentials = useCallback(
    async (
      adminIdInput: string,
      password: string
    ): Promise<{ ok: boolean; message: string }> => {
      const normalizedId = normalizeAdminId(adminIdInput);
      if (!isValidAdminIdFormat(normalizedId)) {
        return { ok: false, message: 'Enter a valid Admin ID (3–32 characters).' };
      }
      if (!password) {
        return { ok: false, message: 'Please enter your Admin password.' };
      }

      try {
        const snap = await getDoc(doc(db, 'admins', normalizedId));
        if (!snap.exists()) {
          return {
            ok: false,
            message: `Admin ID "${normalizedId}" was not found in the database. Create an Admin ID first.`,
          };
        }
        const data = snap.data() as AdminAccount;
        const matched = await verifyAdminPassword(password, data.passwordSalt, data.passwordHash);
        if (!matched) {
          return { ok: false, message: 'Incorrect password for this Admin ID.' };
        }

        setEmployees([]);
        setAttendance([]);
        setLeaveRequests([]);
        setLiveScans([]);
        setQrStations([]);
        setOrgSettings(buildDefaultOrgSettings(data.adminId, data.name, data.companyName));

        setSession((prev) => ({
          ...prev,
          userRole: 'admin',
          route: 'admin-dashboard',
          viewedEmployeeId: null,
          viewedEmployeeCode: '',
          viewedEmployerAdminId: null,
          employeeSession: null,
          adminSession: {
            adminId: data.adminId,
            name: data.name,
            companyName: data.companyName,
          },
          rememberedAdminIds: Array.from(new Set([data.adminId, ...prev.rememberedAdminIds])).slice(0, 5),
        }));

        addToast({
          title: `Welcome back, ${data.name}`,
          description: `Loaded private Admin workspace (${data.adminId}).`,
          tone: 'success',
        });
        return { ok: true, message: 'Signed in.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to verify credentials.';
        addToast({ title: 'Login Error', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast]
  );

  const validateEmployeeCredentialAvailability = useCallback(
    async (empIdInput: string, password: string): Promise<{ ok: boolean; message: string }> => {
      const normalizedId = normalizeAdminId(empIdInput);
      const cleanCode = empIdInput.trim().toUpperCase();
      if (!isValidAdminIdFormat(normalizedId)) {
        return {
          ok: false,
          message: 'Employee ID must be 3–32 characters using letters, numbers, hyphens (-), or underscores (_).',
        };
      }
      if (password.length < 6) {
        return { ok: false, message: 'Password must be at least 6 characters long.' };
      }
      if (password.trim().toLowerCase() === normalizedId) {
        return { ok: false, message: 'Password must be different from your Employee ID.' };
      }

      try {
        const [accSnap, pwDigest] = await Promise.all([
          getDoc(doc(db, 'employeeAccounts', normalizedId)),
          hashPasswordDigestHex(password),
        ]);
        if (accSnap.exists()) {
          return {
            ok: false,
            message: `Employee ID "${cleanCode}" is already registered in the database. Use Employee Login or pick a unique Employee ID.`,
          };
        }
        const lockSnap = await getDoc(doc(db, 'employeePasswordLocks', pwDigest));
        if (lockSnap.exists()) {
          return {
            ok: false,
            message: 'This password is already in use by another employee account. Please choose a unique password.',
          };
        }
        return { ok: true, message: 'Unique ID and password available.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to verify credential uniqueness.';
        return { ok: false, message: msg };
      }
    },
    []
  );

  const createEmployeeAccount = useCallback(
    async (payload: {
      empId: string;
      password: string;
      name?: string;
      employerAdminId?: string;
      autoSignIn?: boolean;
      existingProfile?: { id: string; ownerAdminId: string; name: string };
    }): Promise<{ ok: boolean; ambiguous?: boolean; message: string }> => {
      const normalizedId = normalizeAdminId(payload.empId);
      const cleanCode = payload.empId.trim().toUpperCase();
      const password = payload.password;
      const shouldSignIn = payload.autoSignIn !== false;

      const availability = await validateEmployeeCredentialAvailability(payload.empId, password);
      if (!availability.ok) {
        return availability;
      }

      const explicitAdminId = payload.employerAdminId?.trim()
        ? normalizeAdminId(payload.employerAdminId)
        : '';

      try {
        let targetDocId = payload.existingProfile?.id || '';
        let targetAdminId = payload.existingProfile?.ownerAdminId || '';
        let targetName = payload.existingProfile?.name || (payload.name || '').trim();
        let newProfileToCreate: EmployeeProfile | null = null;

        if (!targetDocId) {
          const stateMatch = latestEmployeesRef.current.find(
            (e) =>
              e.empCode.toUpperCase() === cleanCode &&
              (!explicitAdminId || e.ownerAdminId === explicitAdminId) &&
              (!session.adminSession || Boolean(explicitAdminId) || e.ownerAdminId === session.adminSession.adminId)
          );
          if (stateMatch) {
            targetDocId = stateMatch.id;
            targetAdminId = stateMatch.ownerAdminId;
            targetName = stateMatch.name;
          }
        }

        if (!targetDocId) {
          const qRef = explicitAdminId
            ? query(
                collection(db, 'employees'),
                where('ownerEmpKey', '==', makeOwnerEmpKey(explicitAdminId, cleanCode))
              )
            : query(collection(db, 'employees'), where('empCode', '==', cleanCode));

          const snap = await getDocs(qRef);
          let matches = snap.docs.map((d) => {
            const raw = d.data() as EmployeeProfile;
            const ownerId = raw.ownerAdminId || DEMO_ADMIN_ID;
            return {
              ...raw,
              ownerAdminId: ownerId,
              ownerEmpKey: raw.ownerEmpKey || makeOwnerEmpKey(ownerId, raw.empCode),
            };
          });

          if (session.adminSession && !explicitAdminId) {
            matches = matches.filter((m) => m.ownerAdminId === session.adminSession!.adminId);
          }

          if (matches.length > 1) {
            return {
              ok: false,
              ambiguous: true,
              message:
                'More than one employer has this Employee ID. Enter your Employer Admin ID to link your account.',
            };
          }

          if (matches.length === 1) {
            const found = matches[0];
            targetDocId = found.id;
            targetAdminId = found.ownerAdminId;
            targetName = found.name;
          } else {
            if (!targetName) {
              return {
                ok: false,
                message: `Employee ID "${cleanCode}" is new. Please enter your Full Name to register.`,
              };
            }

            if (explicitAdminId) {
              if (!isValidAdminIdFormat(explicitAdminId)) {
                return { ok: false, message: 'Enter a valid Employer Admin ID (3–32 characters).' };
              }
              const adminSnap = await getDoc(doc(db, 'admins', explicitAdminId));
              if (!adminSnap.exists()) {
                return {
                  ok: false,
                  message: `Employer Admin ID "${explicitAdminId}" was not found. Check the Admin ID from your employer or leave it blank.`,
                };
              }
              targetAdminId = explicitAdminId;
            } else {
              targetAdminId = session.adminSession?.adminId || DEMO_ADMIN_ID;
            }

            const cleanTargetName = truncateStr(targetName, 100);
            const initials =
              cleanTargetName
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase() || '')
                .join('') || 'EM';

            const defShift = SHIFT_DEFINITIONS['Shift A'];
            targetDocId = `emp-${targetAdminId}-${Date.now()}`;
            newProfileToCreate = {
              id: targetDocId,
              ownerAdminId: targetAdminId,
              ownerEmpKey: makeOwnerEmpKey(targetAdminId, cleanCode),
              empCode: cleanCode,
              name: cleanTargetName,
              initials,
              email: truncateStr(`${normalizedId}@attendpro.in`, 120),
              phone: '+91 98000 00000',
              designation: 'Team Member',
              department: 'Operations',
              location: 'Bengaluru HQ',
              joiningDate: getIstTodayIso(),
              status: 'Active',
              avatarUrl: AVATARS.sarah,
              shift: 'Shift A',
              shiftStart: defShift.startTime,
              shiftEnd: defShift.endTime,
              customWorkHours: defShift.defaultHours,
              weekOffDays: [0],
              leaveBalances: { paid: 12, sick: 6, casual: 5 },
              autoShiftOnQr: true,
            };
          }
        }

        const salt = generateSaltHex();
        const [pwHash, pwDigest] = await Promise.all([
          hashAdminPassword(password, salt),
          hashPasswordDigestHex(password),
        ]);
        const createdAt = new Date().toISOString().slice(0, 32);

        const accountDoc: EmployeeAccount = {
          empId: normalizedId,
          empCode: cleanCode,
          ownerAdminId: targetAdminId,
          employeeDocId: targetDocId,
          name: targetName,
          passwordSalt: salt,
          passwordHash: pwHash,
          passwordDigest: pwDigest,
          createdAt,
        };

        const batch = writeBatch(db);
        if (newProfileToCreate) {
          batch.set(doc(db, 'employees', newProfileToCreate.id), stripUndefined({ ...newProfileToCreate }));
          if (targetAdminId === DEMO_ADMIN_ID) {
            const orgSnap = await getDoc(doc(db, 'orgSettings', DEMO_ADMIN_ID));
            if (!orgSnap.exists()) {
              const defOrg = buildDefaultOrgSettings(DEMO_ADMIN_ID, 'Admin', 'AttendPro India');
              const defStation = buildDefaultQrStation(DEMO_ADMIN_ID, 'AttendPro India');
              batch.set(doc(db, 'orgSettings', DEMO_ADMIN_ID), stripUndefined({ ...defOrg }));
              batch.set(doc(db, 'qrStations', defStation.id), stripUndefined({ ...defStation }));
            }
          }
        }
        batch.set(doc(db, 'employeeAccounts', normalizedId), accountDoc);
        batch.set(doc(db, 'employeePasswordLocks', pwDigest), {
          digest: pwDigest,
          empId: normalizedId,
          createdAt,
        });
        await batch.commit();

        if (shouldSignIn) {
          if (newProfileToCreate) {
            setEmployees([newProfileToCreate]);
          }
          setAttendance([]);
          setLeaveRequests([]);
          setLiveScans([]);

          const empSession: EmployeeSession = {
            empId: normalizedId,
            empCode: cleanCode,
            name: targetName,
            ownerAdminId: targetAdminId,
            employeeDocId: targetDocId,
            signedInAt: createdAt,
          };

          setSession((prev) => ({
            ...prev,
            userRole: 'employee',
            adminSession: null,
            employeeSession: empSession,
            viewedEmployeeId: targetDocId,
            viewedEmployeeCode: cleanCode,
            viewedEmployerAdminId: targetAdminId,
            route: 'employee-portal',
            rememberedEmployeeIds: Array.from(new Set([cleanCode, ...prev.rememberedEmployeeIds])).slice(0, 5),
          }));

          addToast({
            title: 'Employee Credentials Saved',
            description: `${cleanCode} registered and saved in this browser — no need to log in again.`,
            tone: 'success',
          });
        } else {
          addToast({
            title: 'Employee Login Credentials Created',
            description: `Unique ID (${cleanCode}) & password saved in database.`,
            tone: 'success',
          });
        }

        return { ok: true, message: 'Employee credentials saved.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to save employee credentials.';
        addToast({ title: 'Employee Sign Up Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast, session.adminSession, validateEmployeeCredentialAvailability]
  );

  const signInWithEmployeeCredentials = useCallback(
    async (
      empIdInput: string,
      password: string
    ): Promise<{ ok: boolean; needsSignup?: boolean; message: string }> => {
      const normalizedId = normalizeAdminId(empIdInput);
      const cleanCode = empIdInput.trim().toUpperCase();
      if (!isValidAdminIdFormat(normalizedId)) {
        return { ok: false, message: 'Enter a valid Employee ID (3–32 characters).' };
      }
      if (!password) {
        return { ok: false, message: 'Please enter your employee password.' };
      }

      try {
        const accSnap = await getDoc(doc(db, 'employeeAccounts', normalizedId));
        if (!accSnap.exists()) {
          return {
            ok: false,
            needsSignup: true,
            message: `No saved login found for Employee ID "${cleanCode}". Switch to Employee Sign Up to set your unique ID & password.`,
          };
        }

        const acc = accSnap.data() as EmployeeAccount;
        const matched = await verifyAdminPassword(password, acc.passwordSalt, acc.passwordHash);
        if (!matched) {
          return { ok: false, message: 'Incorrect password for this Employee ID.' };
        }

        let resolvedEmp: EmployeeProfile | null = null;
        const empSnap = await getDoc(doc(db, 'employees', acc.employeeDocId));
        if (empSnap.exists()) {
          resolvedEmp = empSnap.data() as EmployeeProfile;
        } else {
          const fallbackSnap = await getDocs(
            query(
              collection(db, 'employees'),
              where('ownerEmpKey', '==', makeOwnerEmpKey(acc.ownerAdminId, acc.empCode))
            )
          );
          if (!fallbackSnap.empty) {
            resolvedEmp = fallbackSnap.docs[0].data() as EmployeeProfile;
          }
        }

        if (!resolvedEmp) {
          return {
            ok: false,
            message: `Employee profile for "${acc.empCode}" was removed by your Admin. Please contact your Admin or sign up with a new ID.`,
          };
        }

        const resolvedDocId = resolvedEmp.id;
        const resolvedEmpCode = resolvedEmp.empCode;
        const resolvedName = resolvedEmp.name;

        setEmployees([resolvedEmp]);
        setAttendance([]);
        setLeaveRequests([]);
        setLiveScans([]);

        const empSession: EmployeeSession = {
          empId: acc.empId,
          empCode: resolvedEmpCode,
          name: resolvedName,
          ownerAdminId: acc.ownerAdminId,
          employeeDocId: resolvedDocId,
          signedInAt: new Date().toISOString().slice(0, 32),
        };

        setSession((prev) => ({
          ...prev,
          userRole: 'employee',
          adminSession: null,
          employeeSession: empSession,
          viewedEmployeeId: resolvedDocId,
          viewedEmployeeCode: resolvedEmpCode,
          viewedEmployerAdminId: acc.ownerAdminId,
          route: 'employee-portal',
          rememberedEmployeeIds: Array.from(new Set([resolvedEmpCode, ...prev.rememberedEmployeeIds])).slice(0, 5),
        }));

        addToast({
          title: `Welcome, ${resolvedName}`,
          description: `${resolvedEmpCode} signed in and remembered on this browser.`,
          tone: 'success',
        });
        return { ok: true, message: 'Signed in.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to verify employee credentials.';
        addToast({ title: 'Employee Login Error', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast]
  );

  const lookupEmployeeById = useCallback(
    async (empCodeInput: string, employerAdminIdInput?: string): Promise<EmployeeLookupResult> => {
      const normalizedCode = empCodeInput.trim().toUpperCase();
      if (!normalizedCode) {
        return { ok: false, message: 'Please enter your Employee ID.' };
      }

      const explicitAdminId = employerAdminIdInput?.trim()
        ? normalizeAdminId(employerAdminIdInput)
        : '';

      try {
        const qRef = explicitAdminId
          ? query(
              collection(db, 'employees'),
              where('ownerEmpKey', '==', makeOwnerEmpKey(explicitAdminId, normalizedCode))
            )
          : query(collection(db, 'employees'), where('empCode', '==', normalizedCode));

        const snap = await getDocs(qRef);
        let matches = snap.docs.map((d) => {
          const raw = d.data() as EmployeeProfile;
          const ownerId = raw.ownerAdminId || DEMO_ADMIN_ID;
          return {
            ...raw,
            ownerAdminId: ownerId,
            ownerEmpKey: raw.ownerEmpKey || makeOwnerEmpKey(ownerId, raw.empCode),
          };
        });

        // If an Admin is currently signed in and switches to Employee Dashboard without an explicit admin override,
        // keep lookup scoped strictly to that Admin's employees so one Admin can never view another Admin's staff.
        if (session.adminSession && !explicitAdminId) {
          matches = matches.filter((m) => m.ownerAdminId === session.adminSession!.adminId);
        }

        if (matches.length === 0) {
          const msg = session.adminSession
            ? `Employee ID "${normalizedCode}" was not found under Admin "${session.adminSession.adminId}".`
            : explicitAdminId
            ? `No employee "${normalizedCode}" found for Employer Admin ID "${explicitAdminId}".`
            : `No employee found with ID "${normalizedCode}". Check the ID given by your Admin.`;
          addToast({
            title: 'Employee ID Not Found',
            description: msg,
            tone: 'error',
          });
          return { ok: false, message: msg };
        }

        if (matches.length > 1) {
          const msg =
            'More than one employer uses this Employee ID. Enter your Employer Admin ID to open your account.';
          addToast({
            title: 'Employer Admin ID Required',
            description: msg,
            tone: 'warning',
          });
          return { ok: false, ambiguous: true, message: msg };
        }

        const found = matches[0];
        setEmployees([found]);
        setAttendance([]);
        setLeaveRequests([]);
        setLiveScans([]);

        setSession((prev) => ({
          ...prev,
          userRole: 'employee',
          viewedEmployeeId: found.id,
          viewedEmployeeCode: found.empCode,
          viewedEmployerAdminId: found.ownerAdminId,
          route: 'employee-portal',
        }));

        addToast({
          title: `Signed In as ${found.name}`,
          description: `Loaded attendance calendar, QR scanner, and leave for ${found.empCode}.`,
          tone: 'success',
        });
        return { ok: true, message: 'Signed in.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to look up Employee ID.';
        addToast({ title: 'Lookup Error', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast, session.adminSession]
  );

  const signOutEmployee = useCallback(() => {
    setEmployees([]);
    setAttendance([]);
    setLeaveRequests([]);
    setQrStations([]);
    setLiveScans([]);
    setSession((prev) => ({
      ...prev,
      userRole: 'employee',
      employeeSession: null,
      viewedEmployeeId: null,
      viewedEmployeeCode: '',
      viewedEmployerAdminId: null,
      route: 'landing',
    }));
  }, []);

  const signOut = useCallback(() => {
    setEmployees([]);
    setAttendance([]);
    setLeaveRequests([]);
    setQrStations([]);
    setLiveScans([]);
    setSession((prev) => ({
      ...prev,
      adminSession: null,
      employeeSession: null,
      userRole: 'employee',
      viewedEmployeeId: null,
      viewedEmployeeCode: '',
      viewedEmployerAdminId: null,
      route: 'landing',
    }));
  }, []);

  const updateOrgSettings = useCallback(
    (partial: Partial<OrganizationSettings>) => {
      const activeAdminId = session.adminSession?.adminId;
      if (!activeAdminId) return;
      setOrgSettings((prev) => {
        const merged = { ...prev, ...partial };
        const next: OrganizationSettings = {
          ...merged,
          ownerAdminId: activeAdminId,
          companyName: truncateStr(merged.companyName, 120) || 'AttendPro India',
          timezone: truncateStr(merged.timezone, 80) || 'Asia/Kolkata (IST)',
          adminName: truncateStr(merged.adminName, 80) || 'Admin',
          adminEmail: truncateStr(merged.adminEmail, 120) || 'admin@attendpro.in',
          defaultWeekOffDays: (merged.defaultWeekOffDays || [0]).slice(0, 7),
        };
        void setDoc(doc(db, 'orgSettings', activeAdminId), stripUndefined({ ...next })).catch((err) =>
          handleFirestoreError(err, OperationType.WRITE, `orgSettings/${activeAdminId}`)
        );
        return next;
      });
      addToast({
        title: 'Settings Saved',
        description: 'Company and shift defaults saved for your Admin workspace.',
        tone: 'success',
      });
    },
    [addToast, session.adminSession]
  );

  const addEmployee = useCallback(
    (
      payload: Omit<EmployeeProfile, 'id' | 'initials' | 'ownerAdminId' | 'ownerEmpKey'>
    ): boolean => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) {
        addToast({ title: 'Admin Login Required', description: 'Please sign in as Admin first.', tone: 'error' });
        return false;
      }

      const normalizedCode = sanitizeEmpCode(payload.empCode);
      const cleanName = truncateStr(payload.name, 100);
      if (!normalizedCode || !cleanName) {
        addToast({
          title: 'Missing Details',
          description: 'Valid Employee ID (letters/numbers/-/_) and Name are required.',
          tone: 'error',
        });
        return false;
      }
      if (
        employees.some(
          (e) => e.ownerAdminId === ownerAdminId && e.empCode.toUpperCase() === normalizedCode
        )
      ) {
        addToast({
          title: 'Duplicate Employee ID',
          description: `${normalizedCode} is already assigned to another employee in your panel.`,
          tone: 'error',
        });
        return false;
      }

      const initials =
        cleanName
          .split(/\s+/)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() || '')
          .join('') || 'EM';

      const safeDailyRate = Math.max(0, Math.min(1000000, Number(payload.dailyRate) || 0));
      const safeOtRate = Math.max(0, Math.min(100000, Number(payload.otHourlyRate) || 0));

      const newEmp: EmployeeProfile = {
        ...payload,
        id: `emp-${ownerAdminId}-${Date.now()}`,
        ownerAdminId,
        ownerEmpKey: makeOwnerEmpKey(ownerAdminId, normalizedCode),
        empCode: normalizedCode,
        name: cleanName,
        initials,
        email: truncateStr(payload.email, 120),
        phone: truncateStr(payload.phone, 32),
        designation: truncateStr(payload.designation, 80) || 'Team Member',
        department: truncateStr(payload.department, 80) || 'Operations',
        location: truncateStr(payload.location, 80) || 'Bengaluru HQ',
        joiningDate: truncateStr(payload.joiningDate, 20) || getIstTodayIso(),
        shiftStart: truncateStr(payload.shiftStart, 10) || '06:00',
        shiftEnd: truncateStr(payload.shiftEnd, 10) || '14:30',
        customWorkHours: Math.max(0.5, Math.min(24, Number(payload.customWorkHours) || 8.5)),
        weekOffDays: (payload.weekOffDays.length > 0 ? payload.weekOffDays : [0]).slice(0, 7),
        avatarUrl: payload.avatarUrl?.trim() ? payload.avatarUrl.trim() : undefined,
        dailyRate: safeDailyRate,
        otHourlyRate: safeOtRate,
        payrollSharedMonths: Array.isArray(payload.payrollSharedMonths)
          ? Array.from(new Set(payload.payrollSharedMonths.filter((m) => typeof m === 'string' && m.length > 0))).slice(-60)
          : undefined,
        nextShiftOverride: sanitizeNextShiftOverride(payload.nextShiftOverride),
        autoShiftOnQr: payload.autoShiftOnQr ?? true,
      };

      latestEmployeesRef.current = [newEmp, ...latestEmployeesRef.current];
      setEmployees((prev) => [newEmp, ...prev]);

      void setDoc(doc(db, 'employees', newEmp.id), stripUndefined({ ...newEmp })).catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `employees/${newEmp.id}`)
      );

      addToast({
        title: 'Employee Saved',
        description: `${newEmp.name} (${newEmp.empCode}) added to your Admin panel under ${newEmp.shift}.`,
        tone: 'success',
      });
      return true;
    },
    [addToast, employees, session.adminSession]
  );

  const computeEmployeeAndDependentUpdates = useCallback(
    (
      ownerAdminId: string,
      currentEmployees: EmployeeProfile[],
      currentAttendance: DailyAttendanceEntry[],
      currentLeaves: LeaveRequestItem[],
      items: Array<{ empId: string; updates: Partial<EmployeeProfile>; recalculateOt?: boolean }>
    ) => {
      const updatedEmpMap = new Map<string, EmployeeProfile>();
      const codeMigrationMap = new Map<string, { oldCode: string; nextEmp: EmployeeProfile; recalc: boolean }>();
      let duplicateCodeError: string | null = null;

      for (const item of items) {
        const existing = currentEmployees.find(
          (e) => e.id === item.empId && e.ownerAdminId === ownerAdminId
        );
        if (!existing) continue;

        const oldCode = existing.empCode;
        const candidateCode = item.updates.empCode !== undefined
          ? sanitizeEmpCode(item.updates.empCode)
          : existing.empCode;
        const nextCode = candidateCode || existing.empCode;

        if (
          nextCode !== oldCode &&
          currentEmployees.some(
            (e) =>
              e.id !== item.empId &&
              e.ownerAdminId === ownerAdminId &&
              e.empCode.toUpperCase() === nextCode
          )
        ) {
          duplicateCodeError = nextCode;
          continue;
        }

        const nextOwnerEmpKey = makeOwnerEmpKey(ownerAdminId, nextCode);
        const nextDailyRate =
          item.updates.dailyRate !== undefined
            ? Math.max(0, Math.min(1000000, Number(item.updates.dailyRate) || 0))
            : existing.dailyRate;
        const nextOtRate =
          item.updates.otHourlyRate !== undefined
            ? Math.max(0, Math.min(100000, Number(item.updates.otHourlyRate) || 0))
            : existing.otHourlyRate;
        const nextNextShiftOverride =
          'nextShiftOverride' in item.updates
            ? sanitizeNextShiftOverride(item.updates.nextShiftOverride)
            : sanitizeNextShiftOverride(existing.nextShiftOverride);

        const cleanName =
          item.updates.name !== undefined
            ? truncateStr(item.updates.name, 100) || existing.name
            : existing.name;

        const nextEmp: EmployeeProfile = {
          ...existing,
          ...item.updates,
          ownerAdminId,
          ownerEmpKey: nextOwnerEmpKey,
          empCode: nextCode,
          name: cleanName,
          email:
            item.updates.email !== undefined
              ? truncateStr(item.updates.email, 120)
              : existing.email,
          phone:
            item.updates.phone !== undefined
              ? truncateStr(item.updates.phone, 32)
              : existing.phone,
          designation:
            item.updates.designation !== undefined
              ? truncateStr(item.updates.designation, 80) || existing.designation
              : existing.designation,
          department:
            item.updates.department !== undefined
              ? truncateStr(item.updates.department, 80) || existing.department
              : existing.department,
          location:
            item.updates.location !== undefined
              ? truncateStr(item.updates.location, 80) || existing.location
              : existing.location,
          joiningDate:
            item.updates.joiningDate !== undefined
              ? truncateStr(item.updates.joiningDate, 20) || existing.joiningDate
              : existing.joiningDate,
          shiftStart:
            item.updates.shiftStart !== undefined
              ? truncateStr(item.updates.shiftStart, 10) || existing.shiftStart
              : existing.shiftStart,
          shiftEnd:
            item.updates.shiftEnd !== undefined
              ? truncateStr(item.updates.shiftEnd, 10) || existing.shiftEnd
              : existing.shiftEnd,
          customWorkHours:
            item.updates.customWorkHours !== undefined
              ? Math.max(0.5, Math.min(24, Number(item.updates.customWorkHours) || existing.customWorkHours))
              : existing.customWorkHours,
          weekOffDays:
            item.updates.weekOffDays !== undefined
              ? (item.updates.weekOffDays.length > 0 ? item.updates.weekOffDays : [0]).slice(0, 7)
              : existing.weekOffDays,
          avatarUrl:
            'avatarUrl' in item.updates
              ? item.updates.avatarUrl?.trim()
                ? item.updates.avatarUrl.trim()
                : undefined
              : existing.avatarUrl,
          dailyRate: nextDailyRate,
          otHourlyRate: nextOtRate,
          nextShiftOverride: nextNextShiftOverride,
          autoShiftOnQr:
            item.updates.autoShiftOnQr !== undefined
              ? item.updates.autoShiftOnQr
              : existing.autoShiftOnQr ?? true,
          initials:
            cleanName
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() || '')
              .join('') || existing.initials,
        };

        updatedEmpMap.set(existing.id, nextEmp);
        codeMigrationMap.set(oldCode, {
          oldCode,
          nextEmp,
          recalc: item.recalculateOt !== false,
        });
      }

      const changedAttendance: DailyAttendanceEntry[] = [];
      const nextAttendance = currentAttendance.map((entry) => {
        if (entry.ownerAdminId !== ownerAdminId) return entry;
        const migration = codeMigrationMap.get(entry.empCode);
        if (!migration) return entry;
        const { nextEmp, recalc } = migration;
        const weekday = getIsoWeekday(entry.date);
        const isWeekOff = nextEmp.weekOffDays.includes(weekday);

        const hasTimedEntry = Boolean(entry.checkIn);
        const dayShift =
          hasTimedEntry && nextEmp.autoShiftOnQr !== false
            ? detectShiftFromCheckInOut(entry.checkIn, entry.checkOut, nextEmp)
            : null;
        const resolvedShift = dayShift?.shift ?? nextEmp.shift;
        const resolvedTarget = dayShift?.targetHours ?? nextEmp.customWorkHours;

        let updatedEntry: DailyAttendanceEntry;
        if (!recalc) {
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextEmp.ownerEmpKey,
            empCode: nextEmp.empCode,
            shift: resolvedShift,
            targetHours: resolvedTarget,
          };
        } else if (
          entry.source === 'qr' &&
          entry.checkOut &&
          entry.workedHours > 0 &&
          !entry.otManualOverride
        ) {
          const classified = classifyAttendanceFromHours(entry.workedHours, resolvedTarget);
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextEmp.ownerEmpKey,
            empCode: nextEmp.empCode,
            shift: resolvedShift,
            targetHours: resolvedTarget,
            status: classified.status,
            otHours: classified.otHours,
          };
        } else if (entry.status === 'Present') {
          const nextOt = entry.otManualOverride
            ? entry.otHours
            : calculateOtHours(entry.workedHours, resolvedTarget, isWeekOff);
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextEmp.ownerEmpKey,
            empCode: nextEmp.empCode,
            shift: resolvedShift,
            targetHours: resolvedTarget,
            otHours: nextOt,
          };
        } else {
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextEmp.ownerEmpKey,
            empCode: nextEmp.empCode,
            shift: resolvedShift,
            targetHours: resolvedTarget,
          };
        }
        changedAttendance.push(updatedEntry);
        return updatedEntry;
      });

      const changedLeaves: LeaveRequestItem[] = [];
      const nextLeaves = currentLeaves.map((lv) => {
        if (lv.ownerAdminId !== ownerAdminId) return lv;
        const migration = codeMigrationMap.get(lv.empCode);
        if (!migration) return lv;
        const { nextEmp } = migration;
        const nextLv: LeaveRequestItem = {
          ...lv,
          ownerAdminId,
          ownerEmpKey: nextEmp.ownerEmpKey,
          empCode: nextEmp.empCode,
          empName: nextEmp.name,
          department: nextEmp.department,
        };
        changedLeaves.push(nextLv);
        return nextLv;
      });

      return {
        duplicateCodeError,
        updatedEmployees: Array.from(updatedEmpMap.values()),
        nextEmployees: currentEmployees.map((e) => updatedEmpMap.get(e.id) ?? e),
        changedAttendance,
        nextAttendance,
        changedLeaves,
        nextLeaves,
      };
    },
    []
  );

  const updateEmployee = useCallback(
    (empId: string, updates: Partial<EmployeeProfile>, recalculateOt = true) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;

      const res = computeEmployeeAndDependentUpdates(
        ownerAdminId,
        employees,
        attendance,
        leaveRequests,
        [{ empId, updates, recalculateOt }]
      );

      if (res.duplicateCodeError) {
        addToast({
          title: 'Duplicate Employee ID',
          description: `${res.duplicateCodeError} is already assigned in your Admin panel.`,
          tone: 'error',
        });
        return;
      }

      if (res.updatedEmployees.length === 0) return;
      const savedEmp = res.updatedEmployees[0];

      setEmployees(res.nextEmployees);
      setAttendance(res.nextAttendance);
      setLeaveRequests(res.nextLeaves);
      setSession((prev) => ({
        ...prev,
        viewedEmployeeCode:
          prev.viewedEmployeeId === empId ? savedEmp.empCode : prev.viewedEmployeeCode,
      }));

      const ops = [
        { type: 'set' as const, col: 'employees', id: savedEmp.id, data: stripUndefined({ ...savedEmp }) },
        ...res.changedAttendance.map((entry) => ({
          type: 'set' as const,
          col: 'attendance',
          id: entry.id,
          data: stripUndefined({ ...entry }),
        })),
        ...res.changedLeaves.map((lv) => ({
          type: 'set' as const,
          col: 'leaveRequests',
          id: lv.id,
          data: stripUndefined({ ...lv }),
        })),
      ];
      void commitChunkedWrites(ops).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `employees/${empId}`)
      );

      addToast({
        title: 'Employee Updated',
        description: 'Employee profile, work hours, and OT rules saved to your Admin panel.',
        tone: 'success',
      });
    },
    [addToast, attendance, computeEmployeeAndDependentUpdates, employees, leaveRequests, session.adminSession]
  );

  const updateEmployeesBatch = useCallback(
    (
      items: Array<{ empId: string; updates: Partial<EmployeeProfile>; recalculateOt?: boolean }>
    ): number => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId || items.length === 0) return 0;

      const res = computeEmployeeAndDependentUpdates(
        ownerAdminId,
        employees,
        attendance,
        leaveRequests,
        items
      );

      if (res.updatedEmployees.length === 0) return 0;

      setEmployees(res.nextEmployees);
      setAttendance(res.nextAttendance);
      setLeaveRequests(res.nextLeaves);

      const ops = [
        ...res.updatedEmployees.map((emp) => ({
          type: 'set' as const,
          col: 'employees',
          id: emp.id,
          data: stripUndefined({ ...emp }),
        })),
        ...res.changedAttendance.map((entry) => ({
          type: 'set' as const,
          col: 'attendance',
          id: entry.id,
          data: stripUndefined({ ...entry }),
        })),
        ...res.changedLeaves.map((lv) => ({
          type: 'set' as const,
          col: 'leaveRequests',
          id: lv.id,
          data: stripUndefined({ ...lv }),
        })),
      ];
      void commitChunkedWrites(ops).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, 'employees')
      );

      addToast({
        title: 'Employee List Saved',
        description: `Updated ${res.updatedEmployees.length} employee${res.updatedEmployees.length === 1 ? '' : 's'} in your Admin panel.`,
        tone: 'success',
      });
      return res.updatedEmployees.length;
    },
    [addToast, attendance, computeEmployeeAndDependentUpdates, employees, leaveRequests, session.adminSession]
  );

  const updateEmployeePayroll = useCallback(
    (empId: string, dailyRate: number, otHourlyRate: number) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const existing = employees.find((e) => e.id === empId && e.ownerAdminId === ownerAdminId);
      if (!existing) return;

      const safeDailyRate = Math.max(0, Math.min(1000000, Math.round((Number(dailyRate) || 0) * 100) / 100));
      const safeOtRate = Math.max(0, Math.min(100000, Math.round((Number(otHourlyRate) || 0) * 100) / 100));
      const nextEmp: EmployeeProfile = {
        ...existing,
        dailyRate: safeDailyRate,
        otHourlyRate: safeOtRate,
      };

      setEmployees((prev) => prev.map((e) => (e.id === empId ? nextEmp : e)));
      void setDoc(doc(db, 'employees', nextEmp.id), stripUndefined({ ...nextEmp })).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `employees/${empId}`)
      );

      addToast({
        title: 'Payroll Rates Saved',
        description: `${existing.name} (${existing.empCode}): ₹${safeDailyRate}/day · ₹${safeOtRate}/hr OT.`,
        tone: 'success',
      });
    },
    [addToast, employees, session.adminSession]
  );

  const bulkUpdatePayrollRates = useCallback(
    (dailyRate: number, otHourlyRate: number, onlyUnset = false) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;

      const safeDailyRate = Math.max(0, Math.min(1000000, Math.round((Number(dailyRate) || 0) * 100) / 100));
      const safeOtRate = Math.max(0, Math.min(100000, Math.round((Number(otHourlyRate) || 0) * 100) / 100));

      const updatedList: EmployeeProfile[] = [];
      const nextEmployees = employees.map((emp) => {
        if (emp.ownerAdminId !== ownerAdminId) return emp;
        const shouldSkip =
          onlyUnset && ((emp.dailyRate ?? 0) > 0 || (emp.otHourlyRate ?? 0) > 0);
        if (shouldSkip) return emp;
        const updated: EmployeeProfile = {
          ...emp,
          dailyRate: safeDailyRate,
          otHourlyRate: safeOtRate,
        };
        updatedList.push(updated);
        return updated;
      });

      if (updatedList.length === 0) {
        addToast({
          title: 'No Employees Updated',
          description: 'All employees already have custom rates configured.',
          tone: 'info',
        });
        return;
      }

      setEmployees(nextEmployees);
      void commitChunkedWrites(
        updatedList.map((emp) => ({
          type: 'set' as const,
          col: 'employees',
          id: emp.id,
          data: stripUndefined({ ...emp }),
        }))
      ).catch((err) => handleFirestoreError(err, OperationType.UPDATE, 'employees'));

      addToast({
        title: 'Payroll Rates Applied',
        description: `Updated ₹${safeDailyRate}/day & ₹${safeOtRate}/hr OT for ${updatedList.length} employees.`,
        tone: 'success',
      });
    },
    [addToast, employees, session.adminSession]
  );

  const sharePayrollWithEmployee = useCallback(
    (empId: string, yearMonth: string) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const existing = employees.find((e) => e.id === empId && e.ownerAdminId === ownerAdminId);
      if (!existing) return;

      const existingMonths = Array.isArray(existing.payrollSharedMonths)
        ? existing.payrollSharedMonths.filter((m) => typeof m === 'string' && m.length > 0)
        : [];
      const nextMonths = Array.from(new Set([...existingMonths, yearMonth])).sort().slice(-60);
      const nextEmp: EmployeeProfile = {
        ...existing,
        payrollSharedMonths: nextMonths,
      };

      setEmployees((prev) => prev.map((e) => (e.id === empId ? nextEmp : e)));
      void setDoc(doc(db, 'employees', nextEmp.id), stripUndefined({ ...nextEmp })).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `employees/${empId}`)
      );
    },
    [employees, session.adminSession]
  );

  const shareAllPayrollsForMonth = useCallback(
    (yearMonth: string) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;

      const updatedList: EmployeeProfile[] = [];
      const nextEmployees = employees.map((emp) => {
        if (emp.ownerAdminId !== ownerAdminId) return emp;
        const existingMonths = Array.isArray(emp.payrollSharedMonths)
          ? emp.payrollSharedMonths.filter((m) => typeof m === 'string' && m.length > 0)
          : [];
        if (existingMonths.includes(yearMonth)) return emp;
        const nextMonths = Array.from(new Set([...existingMonths, yearMonth])).sort().slice(-60);
        const updated: EmployeeProfile = { ...emp, payrollSharedMonths: nextMonths };
        updatedList.push(updated);
        return updated;
      });

      if (updatedList.length > 0) {
        setEmployees(nextEmployees);
        void commitChunkedWrites(
          updatedList.map((emp) => ({
            type: 'set' as const,
            col: 'employees',
            id: emp.id,
            data: stripUndefined({ ...emp }),
          }))
        ).catch((err) => handleFirestoreError(err, OperationType.UPDATE, 'employees'));
      }

      addToast({
        title: 'Payslips Shared with Employees',
        description: `Employees can now view and download their ${yearMonth} payslip in their Employee Dashboard.`,
        tone: 'success',
      });
    },
    [addToast, employees, session.adminSession]
  );

  const setEmployeeNextDayShift = useCallback(
    (empId: string, override: NextShiftOverride | null) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const existing = employees.find((e) => e.id === empId && e.ownerAdminId === ownerAdminId);
      if (!existing) return;

      const cleanOverride = sanitizeNextShiftOverride(override);
      const nextEmp: EmployeeProfile = {
        ...existing,
        nextShiftOverride: cleanOverride,
      };

      setEmployees((prev) => prev.map((e) => (e.id === empId ? nextEmp : e)));
      void setDoc(doc(db, 'employees', nextEmp.id), stripUndefined({ ...nextEmp })).catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `employees/${empId}`)
      );

      addToast({
        title: cleanOverride ? 'Next-Day Shift Scheduled' : 'Next-Day Shift Cleared',
        description: cleanOverride
          ? `${existing.name} (${existing.empCode}) scheduled for ${cleanOverride.shift} on ${formatShortDate(cleanOverride.effectiveDate)}.`
          : `Removed upcoming shift override for ${existing.name}.`,
        tone: cleanOverride ? 'success' : 'info',
      });
    },
    [addToast, employees, session.adminSession]
  );

  const bulkUpdateEmployees = useCallback(
    (
      empIds: string[],
      patch: {
        department?: string;
        status?: EmployeeProfile['status'];
        shift?: ShiftCode;
        shiftStart?: string;
        shiftEnd?: string;
        customWorkHours?: number;
        autoShiftOnQr?: boolean;
        nextShiftOverride?: NextShiftOverride | null;
      }
    ) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId || empIds.length === 0) return;

      const idSet = new Set(empIds);
      const updatedList: EmployeeProfile[] = [];
      const nextEmployees = employees.map((emp) => {
        if (!idSet.has(emp.id) || emp.ownerAdminId !== ownerAdminId) return emp;

        const nextOverride =
          patch.nextShiftOverride !== undefined
            ? sanitizeNextShiftOverride(patch.nextShiftOverride)
            : sanitizeNextShiftOverride(emp.nextShiftOverride);

        const nextEmp: EmployeeProfile = {
          ...emp,
          department: patch.department ? patch.department : emp.department,
          status: patch.status ? patch.status : emp.status,
          shift: patch.shift ? patch.shift : emp.shift,
          shiftStart: patch.shiftStart ? patch.shiftStart : emp.shiftStart,
          shiftEnd: patch.shiftEnd ? patch.shiftEnd : emp.shiftEnd,
          customWorkHours:
            patch.customWorkHours !== undefined
              ? Math.max(1, Math.min(24, Number(patch.customWorkHours) || emp.customWorkHours))
              : emp.customWorkHours,
          autoShiftOnQr:
            patch.autoShiftOnQr !== undefined ? patch.autoShiftOnQr : emp.autoShiftOnQr ?? true,
          nextShiftOverride: nextOverride,
        };
        updatedList.push(nextEmp);
        return nextEmp;
      });

      if (updatedList.length === 0) return;
      setEmployees(nextEmployees);

      void commitChunkedWrites(
        updatedList.map((emp) => ({
          type: 'set' as const,
          col: 'employees',
          id: emp.id,
          data: stripUndefined({ ...emp }),
        }))
      ).catch((err) => handleFirestoreError(err, OperationType.UPDATE, 'employees'));

      addToast({
        title: 'Employee List Updated',
        description: `Saved changes for ${updatedList.length} selected employee${updatedList.length === 1 ? '' : 's'}.`,
        tone: 'success',
      });
    },
    [addToast, employees, session.adminSession]
  );

  const bulkDeleteEmployees = useCallback(
    (empIds: string[]) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId || empIds.length === 0) return;

      const idSet = new Set(empIds);
      const targets = employees.filter((e) => idSet.has(e.id) && e.ownerAdminId === ownerAdminId);
      if (targets.length === 0) return;

      const targetCodes = new Set(targets.map((t) => t.empCode));
      const targetIdSet = new Set(targets.map((t) => t.id));

      const attToDelete = attendance.filter(
        (a) => a.ownerAdminId === ownerAdminId && targetCodes.has(a.empCode)
      );
      const lvToDelete = leaveRequests.filter(
        (l) => l.ownerAdminId === ownerAdminId && targetCodes.has(l.empCode)
      );

      setEmployees((prev) => prev.filter((e) => !targetIdSet.has(e.id)));
      setAttendance((prev) =>
        prev.filter((a) => !(a.ownerAdminId === ownerAdminId && targetCodes.has(a.empCode)))
      );
      setLeaveRequests((prev) =>
        prev.filter((l) => !(l.ownerAdminId === ownerAdminId && targetCodes.has(l.empCode)))
      );
      setSession((prev) => ({
        ...prev,
        viewedEmployeeId:
          prev.viewedEmployeeId && targetIdSet.has(prev.viewedEmployeeId)
            ? null
            : prev.viewedEmployeeId,
        viewedEmployeeCode:
          prev.viewedEmployeeId && targetIdSet.has(prev.viewedEmployeeId)
            ? ''
            : prev.viewedEmployeeCode,
      }));

      const ops = [
        ...targets.map((emp) => ({ type: 'delete' as const, col: 'employees', id: emp.id })),
        ...attToDelete.map((a) => ({ type: 'delete' as const, col: 'attendance', id: a.id })),
        ...lvToDelete.map((l) => ({ type: 'delete' as const, col: 'leaveRequests', id: l.id })),
      ];
      void commitChunkedWrites(ops).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, 'employees')
      );

      addToast({
        title: 'Employees Deleted',
        description: `Removed ${targets.length} employee${targets.length === 1 ? '' : 's'} from your Admin panel.`,
        tone: 'info',
      });
    },
    [addToast, attendance, employees, leaveRequests, session.adminSession]
  );

  const deleteEmployee = useCallback(
    (empId: string) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const target = employees.find((e) => e.id === empId && e.ownerAdminId === ownerAdminId);
      if (!target) return;

      const remaining = employees.filter((e) => e.id !== empId);
      const attToDelete = attendance.filter(
        (a) => a.empCode === target.empCode && a.ownerAdminId === ownerAdminId
      );
      const lvToDelete = leaveRequests.filter(
        (l) => l.empCode === target.empCode && l.ownerAdminId === ownerAdminId
      );

      setEmployees(remaining);
      setAttendance((prev) =>
        prev.filter((a) => !(a.empCode === target.empCode && a.ownerAdminId === ownerAdminId))
      );
      setLeaveRequests((prev) =>
        prev.filter((l) => !(l.empCode === target.empCode && l.ownerAdminId === ownerAdminId))
      );
      setSession((prev) => ({
        ...prev,
        viewedEmployeeId: prev.viewedEmployeeId === empId ? null : prev.viewedEmployeeId,
        viewedEmployeeCode: prev.viewedEmployeeId === empId ? '' : prev.viewedEmployeeCode,
      }));

      const ops = [
        { type: 'delete' as const, col: 'employees', id: empId },
        ...attToDelete.map((a) => ({ type: 'delete' as const, col: 'attendance', id: a.id })),
        ...lvToDelete.map((l) => ({ type: 'delete' as const, col: 'leaveRequests', id: l.id })),
      ];
      void commitChunkedWrites(ops).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `employees/${empId}`)
      );

      addToast({
        title: 'Employee Removed',
        description: 'The employee and their attendance records were removed.',
        tone: 'info',
      });
    },
    [addToast, attendance, employees, leaveRequests, session.adminSession]
  );

  const getMonthEntriesForEmployee = useCallback(
    (empCode: string, yearMonth: string): DailyAttendanceEntry[] => {
      return attendance
        .filter((item) => item.empCode === empCode && item.date.startsWith(yearMonth))
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    [attendance]
  );

  const getTrackedEntriesForEmployee = useCallback(
    (empCode: string, yearMonth: string): DailyAttendanceEntry[] => {
      return attendance
        .filter((item) => {
          if (item.empCode !== empCode || !item.date.startsWith(yearMonth)) return false;
          const isLegacySynthetic =
            !item.source &&
            (!item.note ||
              item.note === 'Weekly off' ||
              item.note === 'Unplanned absence' ||
              item.note === 'Extended shift coverage' ||
              item.note === 'Approved leave' ||
              item.note === 'Missed shift' ||
              item.note === 'Not clocked in yet');
          if (isLegacySynthetic) return false;
          if (item.status === 'Leave' || item.status === 'Week Off' || item.source === 'leave') {
            return false;
          }
          return (
            item.status === 'Present' ||
            item.status === 'Half Day' ||
            (item.status === 'Absent' &&
              (Boolean(item.checkIn) ||
                item.workedHours > 0 ||
                item.source === 'qr' ||
                item.source === 'admin'))
          );
        })
        .sort((a, b) => a.date.localeCompare(b.date));
    },
    [attendance]
  );

  const updateAttendanceDay = useCallback(
    (
      empCode: string,
      date: string,
      patch: {
        status: DayAttendanceStatus;
        shift?: ShiftCode;
        targetHours?: number;
        checkIn?: string;
        checkOut?: string;
        workedHours: number;
        otHours: number;
        otManualOverride?: boolean;
        note?: string;
      }
    ) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const emp = employees.find(
        (e) => e.empCode === empCode && e.ownerAdminId === ownerAdminId
      );
      if (!emp) return;

      const hasTimedWork =
        patch.status === 'Present' ||
        patch.status === 'Half Day' ||
        (patch.status === 'Absent' && (patch.workedHours > 0 || Boolean(patch.checkIn)));

      // Always resolve shift & targetHours dynamically from that day's Check-In / Check-Out inputs
      const detected =
        hasTimedWork && patch.checkIn
          ? detectShiftFromCheckInOut(patch.checkIn, patch.checkOut, emp)
          : null;
      const shift: ShiftCode = detected?.shift ?? patch.shift ?? emp.shift ?? 'Shift A';
      const targetHours = Math.max(
        0.5,
        Math.min(
          24,
          Number(
            detected?.targetHours ??
              patch.targetHours ??
              emp.customWorkHours ??
              SHIFT_DEFINITIONS[shift].defaultHours
          ) || 8.5
        )
      );
      const safeWorked = hasTimedWork
        ? Math.max(0, Math.min(24, Number(patch.workedHours) || 0))
        : 0;
      const safeOt =
        patch.status === 'Present'
          ? Math.max(0, Math.min(24, Number(patch.otHours) || 0))
          : 0;
      const cleanNote = patch.note?.trim() ? truncateStr(patch.note, 300) : undefined;

      const idx = attendance.findIndex(
        (a) => a.empCode === empCode && a.date === date && a.ownerAdminId === ownerAdminId
      );
      const recordId = idx >= 0 ? attendance[idx].id : `${ownerAdminId}__${empCode}-${date}`;

      const updatedRecord: DailyAttendanceEntry = {
        id: recordId,
        ownerAdminId,
        ownerEmpKey: makeOwnerEmpKey(ownerAdminId, empCode),
        empCode,
        date,
        status: patch.status,
        shift,
        targetHours,
        checkIn: hasTimedWork && patch.checkIn ? truncateStr(patch.checkIn, 10) : undefined,
        checkOut: hasTimedWork && patch.checkOut ? truncateStr(patch.checkOut, 10) : undefined,
        workedHours: safeWorked,
        otHours: safeOt,
        otManualOverride: patch.otManualOverride,
        source: 'admin',
        note: cleanNote,
      };

      setAttendance((prev) => {
        const i = prev.findIndex(
          (a) => a.empCode === empCode && a.date === date && a.ownerAdminId === ownerAdminId
        );
        return i >= 0
          ? prev.map((item, pos) => (pos === i ? updatedRecord : item))
          : [updatedRecord, ...prev];
      });

      void setDoc(doc(db, 'attendance', recordId), stripUndefined({ ...updatedRecord })).catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `attendance/${recordId}`)
      );

      addToast({
        title: 'Attendance Saved',
        description: `Updated ${formatShortDate(date)} (${patch.status} · ${shift}) in database.`,
        tone: 'success',
      });
    },
    [addToast, attendance, employees, session.adminSession]
  );

  const decideLeaveRequest = useCallback(
    (leaveId: string, decision: 'Approved' | 'Declined') => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const req = leaveRequests.find((l) => l.id === leaveId && l.ownerAdminId === ownerAdminId);
      if (!req || req.status === decision) return;
      if (req.status !== 'Pending') return;

      const emp = employees.find(
        (e) => e.empCode === req.empCode && e.ownerAdminId === ownerAdminId
      );
      const batch = writeBatch(db);

      const updatedLeave: LeaveRequestItem = { ...req, status: decision };
      batch.set(doc(db, 'leaveRequests', leaveId), stripUndefined({ ...updatedLeave }));

      if (decision === 'Approved') {
        const dates = expandDates(req.startDate, req.endDate);
        const createdEntries: DailyAttendanceEntry[] = [];
        for (const date of dates) {
          const existing = attendance.find(
            (a) => a.empCode === req.empCode && a.date === date && a.ownerAdminId === ownerAdminId
          );
          const leaveEntry: DailyAttendanceEntry = {
            id: existing?.id || `${ownerAdminId}__${req.empCode}-${date}`,
            ownerAdminId,
            ownerEmpKey: makeOwnerEmpKey(ownerAdminId, req.empCode),
            empCode: req.empCode,
            date,
            status: 'Leave',
            shift: emp?.shift ?? 'Shift A',
            targetHours: emp?.customWorkHours ?? 8.5,
            workedHours: 0,
            otHours: 0,
            source: 'leave',
            note: truncateStr(`${req.leaveType}: ${req.reason}`, 300),
          };
          createdEntries.push(leaveEntry);
          batch.set(doc(db, 'attendance', leaveEntry.id), stripUndefined({ ...leaveEntry }));
        }

        if (emp) {
          const bal = { ...emp.leaveBalances };
          if (req.leaveType === 'Paid Leave') bal.paid = Math.max(0, bal.paid - req.days);
          if (req.leaveType === 'Sick Leave') bal.sick = Math.max(0, bal.sick - req.days);
          if (req.leaveType === 'Casual Leave') bal.casual = Math.max(0, bal.casual - req.days);
          const nextEmp = { ...emp, leaveBalances: bal };
          batch.set(doc(db, 'employees', emp.id), stripUndefined({ ...nextEmp }));
          setEmployees((prev) => prev.map((e) => (e.id === emp.id ? nextEmp : e)));
        }

        setAttendance((prev) => {
          const next = [...prev];
          for (const entry of createdEntries) {
            const idx = next.findIndex(
              (a) =>
                a.empCode === entry.empCode &&
                a.date === entry.date &&
                a.ownerAdminId === ownerAdminId
            );
            if (idx >= 0) next[idx] = entry;
            else next.push(entry);
          }
          return next;
        });
      }

      setLeaveRequests((prev) => prev.map((l) => (l.id === leaveId ? updatedLeave : l)));
      void batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.UPDATE, `leaveRequests/${leaveId}`)
      );

      addToast({
        title: decision === 'Approved' ? 'Leave Approved' : 'Leave Rejected',
        description:
          decision === 'Approved'
            ? `${req.empName} (${req.days}d) approved — calendar updated to Leave.`
            : `${req.empName}'s ${req.leaveType} request was rejected.`,
        tone: decision === 'Approved' ? 'success' : 'warning',
      });
    },
    [addToast, attendance, employees, leaveRequests, session.adminSession]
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
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const emp = employees.find(
        (e) => e.empCode === payload.empCode && e.ownerAdminId === ownerAdminId
      );
      if (!emp) return;

      const dates = expandDates(payload.startDate, payload.endDate);
      const ownerEmpKey = makeOwnerEmpKey(ownerAdminId, emp.empCode);
      const cleanReason = truncateStr(payload.reason, 300) || 'Leave entry added by admin';
      const newReq: LeaveRequestItem = {
        id: `lv-${ownerAdminId}-${Date.now()}`,
        ownerAdminId,
        ownerEmpKey,
        empCode: emp.empCode,
        empName: emp.name,
        department: emp.department,
        leaveType: payload.leaveType,
        startDate: payload.startDate,
        endDate: payload.endDate,
        days: dates.length,
        reason: cleanReason,
        status: payload.status,
        appliedOn: getIstTodayIso(),
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'leaveRequests', newReq.id), stripUndefined({ ...newReq }));

      if (payload.status === 'Approved') {
        const createdEntries: DailyAttendanceEntry[] = [];
        for (const date of dates) {
          const existing = attendance.find(
            (a) => a.empCode === emp.empCode && a.date === date && a.ownerAdminId === ownerAdminId
          );
          const leaveEntry: DailyAttendanceEntry = {
            id: existing?.id || `${ownerAdminId}__${emp.empCode}-${date}`,
            ownerAdminId,
            ownerEmpKey,
            empCode: emp.empCode,
            date,
            status: 'Leave',
            shift: emp.shift,
            targetHours: emp.customWorkHours,
            workedHours: 0,
            otHours: 0,
            source: 'leave',
            note: truncateStr(`${payload.leaveType}: ${newReq.reason}`, 300),
          };
          createdEntries.push(leaveEntry);
          batch.set(doc(db, 'attendance', leaveEntry.id), stripUndefined({ ...leaveEntry }));
        }

        const bal = { ...emp.leaveBalances };
        if (payload.leaveType === 'Paid Leave') bal.paid = Math.max(0, bal.paid - dates.length);
        if (payload.leaveType === 'Sick Leave') bal.sick = Math.max(0, bal.sick - dates.length);
        if (payload.leaveType === 'Casual Leave') bal.casual = Math.max(0, bal.casual - dates.length);
        const nextEmp = { ...emp, leaveBalances: bal };
        batch.set(doc(db, 'employees', emp.id), stripUndefined({ ...nextEmp }));

        setEmployees((prev) => prev.map((e) => (e.id === emp.id ? nextEmp : e)));
        setAttendance((prev) => {
          const next = [...prev];
          for (const entry of createdEntries) {
            const idx = next.findIndex(
              (a) =>
                a.empCode === entry.empCode &&
                a.date === entry.date &&
                a.ownerAdminId === ownerAdminId
            );
            if (idx >= 0) next[idx] = entry;
            else next.push(entry);
          }
          return next;
        });
      }

      setLeaveRequests((prev) => [newReq, ...prev]);
      void batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `leaveRequests/${newReq.id}`)
      );

      addToast({
        title: 'Leave Added',
        description: `${payload.leaveType} recorded for ${emp.name}.`,
        tone: 'success',
      });
    },
    [addToast, attendance, employees, session.adminSession]
  );

  const applyEmployeeLeave = useCallback(
    async (payload: {
      leaveType: LeaveRequestItem['leaveType'];
      startDate: string;
      endDate: string;
      reason: string;
    }): Promise<{ ok: boolean; message: string }> => {
      const emp = employees.find(
        (e) =>
          (session.viewedEmployeeId && e.id === session.viewedEmployeeId) ||
          (session.viewedEmployeeCode &&
            e.empCode.toUpperCase() === session.viewedEmployeeCode.toUpperCase())
      );
      if (!emp) {
        return { ok: false, message: 'Employee profile not found. Please sign in again.' };
      }

      const start = (payload.startDate || '').trim();
      const end = (payload.endDate || start).trim();
      if (start.length !== 10 || end.length !== 10) {
        return { ok: false, message: 'Please select valid Start and End dates.' };
      }
      if (end < start) {
        return { ok: false, message: 'End date cannot be earlier than Start date.' };
      }

      const [sy, sm, sd] = start.split('-').map(Number);
      const [ey, em, ed] = end.split('-').map(Number);
      const diffDays =
        Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000) + 1;
      if (!Number.isFinite(diffDays) || diffDays < 1) {
        return { ok: false, message: 'Invalid leave date range.' };
      }
      if (diffDays > 60) {
        return { ok: false, message: 'A single leave request can cover up to 60 days.' };
      }

      const cleanReason = truncateStr(payload.reason, 300);
      if (!cleanReason) {
        return { ok: false, message: 'Please enter a reason for your leave application.' };
      }

      const hasOverlap = leaveRequests.some(
        (lv) =>
          lv.empCode.toUpperCase() === emp.empCode.toUpperCase() &&
          lv.ownerAdminId === emp.ownerAdminId &&
          (lv.status === 'Pending' || lv.status === 'Approved') &&
          lv.startDate <= end &&
          lv.endDate >= start
      );
      if (hasOverlap) {
        return {
          ok: false,
          message: 'You already have a Pending or Approved leave request covering these dates.',
        };
      }

      const ownerAdminId = emp.ownerAdminId || session.viewedEmployerAdminId || DEMO_ADMIN_ID;
      const ownerEmpKey = emp.ownerEmpKey || makeOwnerEmpKey(ownerAdminId, emp.empCode);
      const newReq: LeaveRequestItem = {
        id: `lv-${ownerAdminId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        ownerAdminId,
        ownerEmpKey,
        empCode: emp.empCode,
        empName: truncateStr(emp.name, 100) || emp.empCode,
        department: truncateStr(emp.department, 80) || 'Operations',
        leaveType: payload.leaveType,
        startDate: start,
        endDate: end,
        days: diffDays,
        reason: cleanReason,
        status: 'Pending',
        appliedOn: getIstTodayIso(),
      };

      try {
        await setDoc(doc(db, 'leaveRequests', newReq.id), stripUndefined({ ...newReq }));
        setLeaveRequests((prev) =>
          prev.some((l) => l.id === newReq.id) ? prev : [newReq, ...prev]
        );
        addToast({
          title: 'Leave Request Submitted',
          description: `${payload.leaveType} (${diffDays}d) sent to Admin for approval.`,
          tone: 'success',
        });
        return { ok: true, message: 'Leave request sent to Admin for approval.' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not submit leave request.';
        addToast({ title: 'Leave Submit Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [
      addToast,
      employees,
      leaveRequests,
      session.viewedEmployeeCode,
      session.viewedEmployeeId,
      session.viewedEmployerAdminId,
    ]
  );

  const cancelEmployeeLeave = useCallback(
    (leaveId: string) => {
      const target = leaveRequests.find(
        (l) =>
          l.id === leaveId &&
          l.status === 'Pending' &&
          l.empCode.toUpperCase() === session.viewedEmployeeCode.toUpperCase()
      );
      if (!target) return;

      setLeaveRequests((prev) => prev.filter((l) => l.id !== leaveId));
      void deleteDoc(doc(db, 'leaveRequests', leaveId)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `leaveRequests/${leaveId}`)
      );
      addToast({
        title: 'Leave Request Cancelled',
        description: `Withdrew pending ${target.leaveType} (${formatShortDate(target.startDate)}).`,
        tone: 'info',
      });
    },
    [addToast, leaveRequests, session.viewedEmployeeCode]
  );

  const recordQrScan = useCallback(
    (
      empCode: string,
      qrPayload: string,
      actionOverride?: 'Clock In' | 'Clock Out'
    ): {
      ok: boolean;
      alreadyRecorded?: 'Clock In' | 'Clock Out' | 'Both';
      action?: 'Clock In' | 'Clock Out';
      statusResult?: DayAttendanceStatus;
      timeIst?: string;
      message: string;
    } => {
      const emp = employees.find((e) => e.empCode.toUpperCase() === empCode.toUpperCase());
      if (!emp) {
        const msg = 'Employee profile not found.';
        addToast({ title: 'Scan Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const ownerAdminId = emp.ownerAdminId || session.viewedEmployerAdminId || DEMO_ADMIN_ID;
      const ownerEmpKey = emp.ownerEmpKey || makeOwnerEmpKey(ownerAdminId, emp.empCode);
      const todayIso = getIstTodayIso();
      const now24 = getIstTime24();

      const empEntries = attendance.filter(
        (a) => a.empCode === emp.empCode && a.ownerAdminId === ownerAdminId
      );
      const activeShift = findActiveShiftEntry(empEntries, todayIso, now24);
      const targetDate = activeShift.targetDate;
      const current = activeShift.entry;

      const hasIn = Boolean(current?.checkIn);
      const hasOut = Boolean(current?.checkOut);
      const action: 'Clock In' | 'Clock Out' =
        actionOverride ?? (hasIn && !hasOut ? 'Clock Out' : 'Clock In');

      const dayRefLabel =
        targetDate !== todayIso ? `your overnight shift (${formatShortDate(targetDate)})` : 'today';

      if (hasIn && hasOut) {
        const inTimeIst = `${formatTime12Ist(current!.checkIn)} IST`;
        const outTimeIst = `${formatTime12Ist(current!.checkOut)} IST`;
        const msg = `Thank you, ${emp.name}. You have already added both your In Time (${inTimeIst}) and Out Time (${outTimeIst}) for ${dayRefLabel}. Taking you to your In & Out Time summary.`;
        addToast({
          title: 'In & Out Time Already Recorded',
          description: msg,
          tone: 'info',
        });
        return {
          ok: false,
          alreadyRecorded: 'Both',
          action,
          timeIst: outTimeIst,
          message: msg,
        };
      }

      if (action === 'Clock In' && hasIn) {
        const inTimeIst = `${formatTime12Ist(current!.checkIn)} IST`;
        const msg = `Thank you, ${emp.name}. You have already added your In Time (${inTimeIst}) for ${dayRefLabel}. Taking you to your In & Out Time summary.`;
        addToast({
          title: 'In Time Already Added',
          description: msg,
          tone: 'info',
        });
        return {
          ok: false,
          alreadyRecorded: 'Clock In',
          action: 'Clock In',
          timeIst: inTimeIst,
          message: msg,
        };
      }

      if (action === 'Clock Out' && !hasIn) {
        const msg = `Please scan QR to Clock In first. In Time and Out Time cannot be saved together in a single scan.`;
        addToast({
          title: 'Clock In Required First',
          description: msg,
          tone: 'warning',
        });
        return {
          ok: false,
          action: 'Clock In',
          message: msg,
        };
      }

      if (action === 'Clock Out' && hasOut) {
        const outTimeIst = `${formatTime12Ist(current!.checkOut)} IST`;
        const msg = `Thank you, ${emp.name}. You have already added your Out Time (${outTimeIst}) for ${dayRefLabel}. Taking you to your In & Out Time summary.`;
        addToast({
          title: 'Out Time Already Added',
          description: msg,
          tone: 'info',
        });
        return {
          ok: false,
          alreadyRecorded: 'Clock Out',
          action: 'Clock Out',
          timeIst: outTimeIst,
          message: msg,
        };
      }

      // Brief 2.5s double-trigger guard so simultaneous camera frames/clicks cannot save In & Out at the exact same instant,
      // while still allowing the employee's intentional 2nd scan to Clock Out immediately afterward.
      const recentScan = lastQrScanRef.current[ownerEmpKey];
      if (recentScan && Date.now() - recentScan.at < 2500) {
        const inTimeIst = `${formatTime12Ist(current?.checkIn || now24)} IST`;
        const msg = `Your ${recentScan.action} (${inTimeIst}) was just recorded. Scan again when you are ready to Clock Out.`;
        return {
          ok: false,
          alreadyRecorded: recentScan.action,
          action: recentScan.action,
          timeIst: inTimeIst,
          message: msg,
        };
      }

      const cleanedPayload = qrPayload.trim().toUpperCase();
      const ownerStations = qrStations.filter((s) => s.ownerAdminId === ownerAdminId);
      const matchedStation = ownerStations.find(
        (s) => s.code.toUpperCase() === cleanedPayload || s.id.toUpperCase() === cleanedPayload
      );
      const employerQrPrefix = `ATTENDPRO:STATION:${ownerAdminId.toUpperCase()}`;
      const isValidFormat =
        Boolean(matchedStation) || cleanedPayload.startsWith(employerQrPrefix);

      if (!isValidFormat) {
        const msg =
          'Invalid QR code. Please scan an official QR poster printed by your Employer Admin.';
        addToast({ title: 'Invalid QR Code', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const time12Ist = `${formatTime12Ist(now24)} IST`;
      const stationLabel = truncateStr(matchedStation?.label || 'Office QR Station', 80);

      let finalWorked = 0;
      let finalOt = 0;
      let finalStatus: DayAttendanceStatus = 'Present';
      let updatedEntry: DailyAttendanceEntry;
      let updatedEmpProfile: EmployeeProfile | null = null;
      let appliedShift: ShiftCode = emp.shift;
      let appliedShiftNote = '';
      let saveDate = targetDate;

      if (action === 'Clock In') {
        saveDate = todayIso;
        const consumesNextShift = Boolean(
          emp.nextShiftOverride && todayIso >= emp.nextShiftOverride.effectiveDate
        );
        const resolvedIn = resolveShiftForQrClockIn(emp, todayIso, now24);
        appliedShift = resolvedIn.shift;
        const targetHours = resolvedIn.customWorkHours;

        if (consumesNextShift) {
          updatedEmpProfile = {
            ...emp,
            nextShiftOverride: undefined,
          };
        }

        appliedShiftNote =
          appliedShift !== emp.shift ? ` · ${resolvedIn.sourceLabel}` : '';

        updatedEntry = {
          id: `${ownerAdminId}__${emp.empCode}-${saveDate}`,
          ownerAdminId,
          ownerEmpKey,
          empCode: emp.empCode,
          date: saveDate,
          status: 'Present',
          shift: appliedShift,
          targetHours,
          checkIn: now24,
          workedHours: 0,
          otHours: 0,
          otManualOverride: false,
          source: 'qr',
          note: truncateStr(`QR Clock In (${stationLabel} · ${appliedShift}${appliedShiftNote})`, 300),
        };
      } else {
        const checkInDate = targetDate;
        saveDate = checkInDate;
        const scheduledForCheckInDate = getEffectiveShiftForDate(emp, checkInDate);
        const checkInTime = current!.checkIn!;

        let activeShiftCode: ShiftCode;
        let activeTargetHours: number;

        if (emp.autoShiftOnQr === false) {
          activeShiftCode = current?.shift ?? scheduledForCheckInDate.shift;
          activeTargetHours = current?.targetHours ?? scheduledForCheckInDate.customWorkHours;
        } else {
          const dayDetected = detectShiftFromCheckInOut(checkInTime, now24, emp);
          activeShiftCode = dayDetected.shift;
          activeTargetHours =
            current?.shift === dayDetected.shift && current.targetHours > 0
              ? current.targetHours
              : scheduledForCheckInDate.shift === dayDetected.shift
              ? scheduledForCheckInDate.customWorkHours
              : dayDetected.targetHours;
        }

        appliedShift = activeShiftCode;
        finalWorked = calculateActualElapsedHours(checkInDate, checkInTime, todayIso, now24);
        const classified = classifyAttendanceFromHours(finalWorked, activeTargetHours);
        finalStatus = classified.status;
        finalOt = classified.otHours;

        const ruleNote =
          finalStatus === 'Absent'
            ? 'Under 4h worked -> Absent'
            : finalStatus === 'Half Day'
            ? `4h to ${formatHoursLabel(activeTargetHours)} -> Half Day`
            : finalOt > 0
            ? `+${formatHoursLabel(finalOt)} OT`
            : 'Full shift completed';

        const overnightTag =
          checkInDate !== todayIso ? ` · Overnight shift (${formatShortDate(checkInDate)})` : '';

        updatedEntry = {
          id: current?.id || `${ownerAdminId}__${emp.empCode}-${checkInDate}`,
          ownerAdminId,
          ownerEmpKey,
          empCode: emp.empCode,
          date: checkInDate,
          status: finalStatus,
          shift: activeShiftCode,
          targetHours: activeTargetHours,
          checkIn: checkInTime,
          checkOut: now24,
          workedHours: finalWorked,
          otHours: finalOt,
          otManualOverride: false,
          source: 'qr',
          note: truncateStr(
            `QR Clock Out (${stationLabel} · ${activeShiftCode}${overnightTag} · ${ruleNote})`,
            300
          ),
        };
      }

      const scanEvent: LiveScanEvent = {
        id: `scan-${ownerAdminId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        ownerAdminId,
        ownerEmpKey,
        empCode: emp.empCode,
        empName: truncateStr(emp.name, 100),
        department: truncateStr(emp.department, 80) || 'Operations',
        shift: appliedShift,
        action,
        time24Ist: now24,
        date: todayIso,
        stationLabel: truncateStr(
          saveDate !== todayIso
            ? `${stationLabel} · Shift Date ${formatShortDate(saveDate)}`
            : stationLabel,
          80
        ),
        workedHours: action === 'Clock Out' ? finalWorked : undefined,
        otHours: action === 'Clock Out' ? finalOt : undefined,
        statusResult: finalStatus,
      };

      if (updatedEmpProfile) {
        const savedProfile = updatedEmpProfile;
        setEmployees((prev) => prev.map((e) => (e.id === savedProfile.id ? savedProfile : e)));
      }

      lastQrScanRef.current[ownerEmpKey] = { at: Date.now(), action };

      setAttendance((prev) => {
        const idx = prev.findIndex(
          (a) =>
            a.empCode === emp.empCode &&
            a.date === saveDate &&
            a.ownerAdminId === ownerAdminId
        );
        return idx >= 0
          ? prev.map((item, i) => (i === idx ? updatedEntry : item))
          : [updatedEntry, ...prev];
      });
      setLiveScans((prev) => [scanEvent, ...prev].slice(0, 40));

      const batch = writeBatch(db);
      if (updatedEmpProfile) {
        batch.set(doc(db, 'employees', updatedEmpProfile.id), stripUndefined({ ...updatedEmpProfile }));
      }
      batch.set(doc(db, 'attendance', updatedEntry.id), stripUndefined({ ...updatedEntry }));
      batch.set(doc(db, 'liveScans', scanEvent.id), stripUndefined({ ...scanEvent }));
      void batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `liveScans/${scanEvent.id}`)
      );

      const statusText =
        finalStatus === 'Absent'
          ? 'Marked Absent (< 4h worked)'
          : finalStatus === 'Half Day'
          ? `Marked Half Day (above 4h, below ${formatHoursLabel(updatedEntry.targetHours)})`
          : `Marked Present${finalOt > 0 ? ` · OT ${formatHoursLabel(finalOt)}` : ''}`;

      const dateSuffix =
        saveDate !== todayIso ? ` Saved to ${formatShortDate(saveDate)} (${appliedShift}).` : '';

      const successMsg =
        action === 'Clock In'
          ? `${emp.name} clocked in at ${time12Ist} (${stationLabel}) under ${appliedShift}.`
          : `${emp.name} clocked out at ${time12Ist}. Worked ${formatHoursLabel(finalWorked)} — ${statusText}.${dateSuffix}`;

      addToast({
        title:
          action === 'Clock In'
            ? `Clocked In · ${appliedShift}`
            : `Clocked Out · ${finalStatus}`,
        description: successMsg,
        tone: finalStatus === 'Absent' ? 'warning' : 'success',
      });

      return { ok: true, action, statusResult: finalStatus, timeIst: time12Ist, message: successMsg };
    },
    [addToast, attendance, employees, qrStations, session.viewedEmployerAdminId]
  );

  const addQrStation = useCallback(
    (label: string, location: string) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const adminSlug = ownerAdminId.toUpperCase().replace(/[^A-Z0-9_-]+/g, '-');
      const slug =
        label
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `GATE-${Date.now().toString().slice(-4)}`;
      const cleanLabel = truncateStr(label, 80) || 'Office Entrance';
      const cleanLocation = truncateStr(location, 80) || 'Main Building';
      const station: QrStation = {
        id: `qr-${ownerAdminId}-${Date.now()}`,
        ownerAdminId,
        code: truncateStr(`ATTENDPRO:STATION:${adminSlug}-${slug}`, 120),
        label: cleanLabel,
        location: cleanLocation,
        createdAt: getIstTodayIso(),
      };
      setQrStations((prev) => [station, ...prev]);
      void setDoc(doc(db, 'qrStations', station.id), stripUndefined({ ...station })).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `qrStations/${station.id}`)
      );
      addToast({
        title: 'QR Station Saved',
        description: `${station.label} QR code is saved for your Admin panel.`,
        tone: 'success',
      });
    },
    [addToast, session.adminSession]
  );

  const deleteQrStation = useCallback(
    (id: string) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const target = qrStations.find((s) => s.id === id && s.ownerAdminId === ownerAdminId);
      if (!target) return;

      setQrStations((prev) => prev.filter((s) => s.id !== id));
      void deleteDoc(doc(db, 'qrStations', id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `qrStations/${id}`)
      );
      addToast({ title: 'QR Station Removed', tone: 'info' });
    },
    [addToast, qrStations, session.adminSession]
  );

  const resetDemoData = useCallback(() => {
    const ownerAdminId = session.adminSession?.adminId;
    if (!ownerAdminId || ownerAdminId !== DEMO_ADMIN_ID) {
      addToast({
        title: 'Private Workspace',
        description: 'Demo sample data can only be restored inside the demo-admin account.',
        tone: 'info',
      });
      return;
    }

    const existingIds = attendance.map((a) => a.id);
    setOrgSettings(INITIAL_ORG_SETTINGS);
    setEmployees(INITIAL_EMPLOYEES);
    setAttendance(INITIAL_ATTENDANCE);
    setLeaveRequests(INITIAL_LEAVE_REQUESTS);
    setQrStations(INITIAL_QR_STATIONS);
    setLiveScans(INITIAL_LIVE_SCANS);

    void (async () => {
      try {
        const keepIds = new Set(INITIAL_ATTENDANCE.map((i) => i.id));
        const toDelete = existingIds.filter((id) => !keepIds.has(id));
        for (let i = 0; i < toDelete.length; i += 300) {
          const b = writeBatch(db);
          for (const id of toDelete.slice(i, i + 300)) {
            b.delete(doc(db, 'attendance', id));
          }
          await b.commit();
        }
        await seedDemoAdminWorkspace();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'employees');
      }
    })();

    addToast({
      title: 'Sample Data Restored',
      description: 'Restored default IST shifts, QR stations, and tracked sample records.',
      tone: 'info',
    });
  }, [addToast, attendance, session.adminSession]);

  const value = useMemo<AppContextValue>(
    () => ({
      route: session.route,
      userRole: session.userRole,
      viewedEmployeeId: session.viewedEmployeeId,
      viewedEmployeeCode: session.viewedEmployeeCode,
      viewedEmployerAdminId: session.viewedEmployerAdminId,
      adminSession: session.adminSession,
      employeeSession: session.employeeSession,
      rememberedAdminIds: session.rememberedAdminIds,
      rememberedEmployeeIds: session.rememberedEmployeeIds,
      dbReady,
      orgSettings,
      employees,
      attendance,
      leaveRequests,
      qrStations,
      liveScans,
      toasts,
      addToast,
      dismissToast,
      navigate,
      createAdminAccount,
      signInWithAdminCredentials,
      validateEmployeeCredentialAvailability,
      createEmployeeAccount,
      signInWithEmployeeCredentials,
      lookupEmployeeById,
      signOutEmployee,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      updateEmployeesBatch,
      updateEmployeePayroll,
      bulkUpdatePayrollRates,
      sharePayrollWithEmployee,
      shareAllPayrollsForMonth,
      setEmployeeNextDayShift,
      bulkUpdateEmployees,
      bulkDeleteEmployees,
      deleteEmployee,
      getMonthEntriesForEmployee,
      getTrackedEntriesForEmployee,
      updateAttendanceDay,
      decideLeaveRequest,
      applyEmployeeLeave,
      cancelEmployeeLeave,
      addAdminLeave,
      recordQrScan,
      addQrStation,
      deleteQrStation,
      resetDemoData,
    }),
    [
      session,
      dbReady,
      orgSettings,
      employees,
      attendance,
      leaveRequests,
      qrStations,
      liveScans,
      toasts,
      addToast,
      dismissToast,
      navigate,
      createAdminAccount,
      signInWithAdminCredentials,
      validateEmployeeCredentialAvailability,
      createEmployeeAccount,
      signInWithEmployeeCredentials,
      lookupEmployeeById,
      signOutEmployee,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      updateEmployeesBatch,
      updateEmployeePayroll,
      bulkUpdatePayrollRates,
      sharePayrollWithEmployee,
      shareAllPayrollsForMonth,
      setEmployeeNextDayShift,
      bulkUpdateEmployees,
      bulkDeleteEmployees,
      deleteEmployee,
      getMonthEntriesForEmployee,
      getTrackedEntriesForEmployee,
      updateAttendanceDay,
      decideLeaveRequest,
      applyEmployeeLeave,
      cancelEmployeeLeave,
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
