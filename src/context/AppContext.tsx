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
  EmployeeProfile,
  LeaveRequestItem,
  LiveScanEvent,
  OrganizationSettings,
  QrStation,
  ShiftCode,
  UserRole,
} from '../types/attendpro';
import {
  generateSaltHex,
  hashAdminPassword,
  isValidAdminIdFormat,
  normalizeAdminId,
  verifyAdminPassword,
} from '../utils/adminAuthCrypto';
import {
  calculateOtHours,
  calculateWorkedFromTimes,
  classifyAttendanceFromHours,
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
  rememberedAdminIds: string[];
}

const SESSION_STORAGE_KEY = 'attendpro_session_v5';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function getInitialSession(): SessionState {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionState>;
      const adminSession = parsed.adminSession ?? null;
      let route: AppRoute = parsed.route ?? 'landing';
      if (route.startsWith('admin-') && !adminSession) {
        route = 'landing';
      }
      if (route === 'employee-portal' && (!parsed.viewedEmployeeCode || !parsed.viewedEmployerAdminId)) {
        route = 'landing';
      }
      return {
        route,
        userRole: parsed.userRole ?? (adminSession ? 'admin' : 'employee'),
        viewedEmployeeId: parsed.viewedEmployeeId ?? null,
        viewedEmployeeCode: parsed.viewedEmployeeCode ?? '',
        viewedEmployerAdminId: parsed.viewedEmployerAdminId ?? null,
        adminSession,
        rememberedAdminIds: Array.isArray(parsed.rememberedAdminIds) ? parsed.rememberedAdminIds : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    route: 'landing',
    userRole: 'employee',
    viewedEmployeeId: null,
    viewedEmployeeCode: '',
    viewedEmployerAdminId: null,
    adminSession: null,
    rememberedAdminIds: [],
  };
}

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
  rememberedAdminIds: string[];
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
  lookupEmployeeById: (
    empCode: string,
    employerAdminId?: string
  ) => Promise<EmployeeLookupResult>;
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
  updateEmployeePayroll: (empId: string, dailyRate: number, otHourlyRate: number) => void;
  bulkUpdatePayrollRates: (dailyRate: number, otHourlyRate: number, onlyUnset?: boolean) => void;
  sharePayrollWithEmployee: (empId: string, yearMonth: string) => void;
  shareAllPayrollsForMonth: (yearMonth: string) => void;
  deleteEmployee: (empId: string) => void;
  getMonthEntriesForEmployee: (empCode: string, yearMonth: string) => DailyAttendanceEntry[];
  getTrackedEntriesForEmployee: (empCode: string, yearMonth: string) => DailyAttendanceEntry[];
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
  ) => {
    ok: boolean;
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

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // ignore storage errors
    }
  }, [session]);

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

  const signOut = useCallback(() => {
    setEmployees([]);
    setAttendance([]);
    setLeaveRequests([]);
    setQrStations([]);
    setLiveScans([]);
    setSession((prev) => ({
      ...prev,
      adminSession: null,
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
        const next: OrganizationSettings = {
          ...prev,
          ...partial,
          ownerAdminId: activeAdminId,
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

      const normalizedCode = payload.empCode.trim().toUpperCase();
      if (!normalizedCode || !payload.name.trim()) {
        addToast({ title: 'Missing Details', description: 'Employee ID and Name are required.', tone: 'error' });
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
        payload.name
          .trim()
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
        initials,
        avatarUrl: payload.avatarUrl || AVATARS.sarah,
        dailyRate: safeDailyRate,
        otHourlyRate: safeOtRate,
        payrollSharedMonths: Array.isArray(payload.payrollSharedMonths)
          ? Array.from(new Set(payload.payrollSharedMonths.filter((m) => typeof m === 'string' && m.length > 0))).slice(-60)
          : undefined,
      };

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

  const updateEmployee = useCallback(
    (empId: string, updates: Partial<EmployeeProfile>, recalculateOt = true) => {
      const ownerAdminId = session.adminSession?.adminId;
      if (!ownerAdminId) return;
      const existing = employees.find((e) => e.id === empId && e.ownerAdminId === ownerAdminId);
      if (!existing) return;

      const oldCode = existing.empCode;
      const nextCode = (updates.empCode ?? existing.empCode).trim().toUpperCase();
      if (
        nextCode !== oldCode &&
        employees.some(
          (e) =>
            e.id !== empId &&
            e.ownerAdminId === ownerAdminId &&
            e.empCode.toUpperCase() === nextCode
        )
      ) {
        addToast({
          title: 'Duplicate Employee ID',
          description: `${nextCode} is already assigned in your Admin panel.`,
          tone: 'error',
        });
        return;
      }

      const nextOwnerEmpKey = makeOwnerEmpKey(ownerAdminId, nextCode);
      const nextDailyRate =
        updates.dailyRate !== undefined
          ? Math.max(0, Math.min(1000000, Number(updates.dailyRate) || 0))
          : existing.dailyRate;
      const nextOtRate =
        updates.otHourlyRate !== undefined
          ? Math.max(0, Math.min(100000, Number(updates.otHourlyRate) || 0))
          : existing.otHourlyRate;
      const nextEmp: EmployeeProfile = {
        ...existing,
        ...updates,
        ownerAdminId,
        ownerEmpKey: nextOwnerEmpKey,
        empCode: nextCode,
        dailyRate: nextDailyRate,
        otHourlyRate: nextOtRate,
        initials: updates.name
          ? updates.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() || '')
              .join('') || existing.initials
          : existing.initials,
      };

      const changedAttendance: DailyAttendanceEntry[] = [];
      const nextAttendance = attendance.map((entry) => {
        if (entry.empCode !== oldCode || entry.ownerAdminId !== ownerAdminId) return entry;
        const weekday = new Date(`${entry.date}T00:00:00`).getDay();
        const isWeekOff = nextEmp.weekOffDays.includes(weekday);

        let updatedEntry: DailyAttendanceEntry;
        if (!recalculateOt) {
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextOwnerEmpKey,
            empCode: nextCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
          };
        } else if (
          entry.source === 'qr' &&
          entry.checkOut &&
          entry.workedHours > 0 &&
          !entry.otManualOverride
        ) {
          const classified = classifyAttendanceFromHours(entry.workedHours, nextEmp.customWorkHours);
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextOwnerEmpKey,
            empCode: nextCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
            status: classified.status,
            otHours: classified.otHours,
          };
        } else if (entry.status === 'Present') {
          const nextOt = entry.otManualOverride
            ? entry.otHours
            : calculateOtHours(entry.workedHours, nextEmp.customWorkHours, isWeekOff);
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextOwnerEmpKey,
            empCode: nextCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
            otHours: nextOt,
          };
        } else {
          updatedEntry = {
            ...entry,
            ownerAdminId,
            ownerEmpKey: nextOwnerEmpKey,
            empCode: nextCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
          };
        }
        changedAttendance.push(updatedEntry);
        return updatedEntry;
      });

      const changedLeaves: LeaveRequestItem[] = [];
      const nextLeaves = leaveRequests.map((lv) => {
        if (lv.empCode !== oldCode || lv.ownerAdminId !== ownerAdminId) return lv;
        const nextLv: LeaveRequestItem = {
          ...lv,
          ownerAdminId,
          ownerEmpKey: nextOwnerEmpKey,
          empCode: nextEmp.empCode,
          empName: nextEmp.name,
          department: nextEmp.department,
        };
        changedLeaves.push(nextLv);
        return nextLv;
      });

      setEmployees((prev) => prev.map((e) => (e.id === empId ? nextEmp : e)));
      setAttendance(nextAttendance);
      setLeaveRequests(nextLeaves);
      setSession((prev) => ({
        ...prev,
        viewedEmployeeCode:
          prev.viewedEmployeeId === empId ? nextEmp.empCode : prev.viewedEmployeeCode,
      }));

      const batch = writeBatch(db);
      batch.set(doc(db, 'employees', nextEmp.id), stripUndefined({ ...nextEmp }));
      for (const entry of changedAttendance.slice(0, 300)) {
        batch.set(doc(db, 'attendance', entry.id), stripUndefined({ ...entry }));
      }
      for (const lv of changedLeaves) {
        batch.set(doc(db, 'leaveRequests', lv.id), stripUndefined({ ...lv }));
      }
      void batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, `employees/${empId}`));

      addToast({
        title: 'Employee Updated',
        description: 'Employee profile, work hours, and OT rules saved to your Admin panel.',
        tone: 'success',
      });
    },
    [addToast, attendance, employees, leaveRequests, session.adminSession]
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
      const batch = writeBatch(db);
      for (const emp of updatedList.slice(0, 300)) {
        batch.set(doc(db, 'employees', emp.id), stripUndefined({ ...emp }));
      }
      void batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, 'employees'));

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
        const batch = writeBatch(db);
        for (const emp of updatedList.slice(0, 300)) {
          batch.set(doc(db, 'employees', emp.id), stripUndefined({ ...emp }));
        }
        void batch.commit().catch((err) => handleFirestoreError(err, OperationType.UPDATE, 'employees'));
      }

      addToast({
        title: 'Payslips Shared with Employees',
        description: `Employees can now view and download their ${yearMonth} payslip in their Employee Dashboard.`,
        tone: 'success',
      });
    },
    [addToast, employees, session.adminSession]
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

      const batch = writeBatch(db);
      batch.delete(doc(db, 'employees', empId));
      for (const a of attToDelete.slice(0, 300)) {
        batch.delete(doc(db, 'attendance', a.id));
      }
      for (const l of lvToDelete) {
        batch.delete(doc(db, 'leaveRequests', l.id));
      }
      void batch.commit().catch((err) => handleFirestoreError(err, OperationType.DELETE, `employees/${empId}`));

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

      const shift: ShiftCode = emp.shift ?? 'Shift A';
      const targetHours = emp.customWorkHours ?? SHIFT_DEFINITIONS[shift].defaultHours;

      const idx = attendance.findIndex(
        (a) => a.empCode === empCode && a.date === date && a.ownerAdminId === ownerAdminId
      );
      const recordId = idx >= 0 ? attendance[idx].id : `${ownerAdminId}__${empCode}-${date}`;
      const hasTimedWork =
        patch.status === 'Present' ||
        patch.status === 'Half Day' ||
        (patch.status === 'Absent' && (patch.workedHours > 0 || Boolean(patch.checkIn)));

      const updatedRecord: DailyAttendanceEntry = {
        id: recordId,
        ownerAdminId,
        ownerEmpKey: makeOwnerEmpKey(ownerAdminId, empCode),
        empCode,
        date,
        status: patch.status,
        shift,
        targetHours,
        checkIn: hasTimedWork ? patch.checkIn : undefined,
        checkOut: hasTimedWork ? patch.checkOut : undefined,
        workedHours: hasTimedWork ? patch.workedHours : 0,
        otHours: patch.status === 'Present' ? patch.otHours : 0,
        otManualOverride: patch.otManualOverride,
        source: 'admin',
        note: patch.note,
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
        description: `Updated ${date} (${patch.status}) in database.`,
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
      if (!req) return;
      const emp = employees.find(
        (e) => e.empCode === req.empCode && e.ownerAdminId === ownerAdminId
      );
      const batch = writeBatch(db);

      const updatedLeave: LeaveRequestItem = { ...req, status: decision };
      batch.set(doc(db, 'leaveRequests', leaveId), stripUndefined({ ...updatedLeave }));

      if (decision === 'Approved' && req.status !== 'Approved') {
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
            note: `${req.leaveType}: ${req.reason}`,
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
        title: `Leave ${decision}`,
        description: decision === 'Approved' ? 'Calendar days updated to Leave.' : 'Leave request marked declined.',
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
        reason: payload.reason.trim() || 'Leave entry added by admin',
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
            note: `${payload.leaveType}: ${newReq.reason}`,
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

  const recordQrScan = useCallback(
    (
      empCode: string,
      qrPayload: string,
      actionOverride?: 'Clock In' | 'Clock Out'
    ): {
      ok: boolean;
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

      const todayIso = getIstTodayIso();
      const now24 = getIstTime24();
      const time12Ist = `${formatTime12Ist(now24)} IST`;
      const stationLabel = matchedStation?.label || 'Office QR Station';

      const current = attendance.find(
        (a) => a.empCode === emp.empCode && a.date === todayIso && a.ownerAdminId === ownerAdminId
      );
      const action: 'Clock In' | 'Clock Out' =
        actionOverride ??
        (current?.checkIn && !current.checkOut
          ? 'Clock Out'
          : current?.checkIn && current.checkOut
          ? 'Clock Out'
          : 'Clock In');

      let finalWorked = 0;
      let finalOt = 0;
      let finalStatus: DayAttendanceStatus = 'Present';
      let updatedEntry: DailyAttendanceEntry;

      if (action === 'Clock In') {
        updatedEntry = {
          id: current?.id || `${ownerAdminId}__${emp.empCode}-${todayIso}`,
          ownerAdminId,
          ownerEmpKey,
          empCode: emp.empCode,
          date: todayIso,
          status: 'Present',
          shift: emp.shift,
          targetHours: emp.customWorkHours,
          checkIn: now24,
          workedHours: 0,
          otHours: 0,
          otManualOverride: false,
          source: 'qr',
          note: `QR Clock In (${stationLabel} · Active shift)`,
        };
      } else {
        const checkInTime = current?.checkIn || emp.shiftStart;
        finalWorked = calculateWorkedFromTimes(checkInTime, now24);
        const classified = classifyAttendanceFromHours(finalWorked, emp.customWorkHours);
        finalStatus = classified.status;
        finalOt = classified.otHours;

        const ruleNote =
          finalStatus === 'Absent'
            ? 'Under 4h worked -> Absent'
            : finalStatus === 'Half Day'
            ? `4h to ${formatHoursLabel(emp.customWorkHours)} -> Half Day`
            : finalOt > 0
            ? `+${formatHoursLabel(finalOt)} OT`
            : 'Full shift completed';

        updatedEntry = {
          id: current?.id || `${ownerAdminId}__${emp.empCode}-${todayIso}`,
          ownerAdminId,
          ownerEmpKey,
          empCode: emp.empCode,
          date: todayIso,
          status: finalStatus,
          shift: emp.shift,
          targetHours: emp.customWorkHours,
          checkIn: checkInTime,
          checkOut: now24,
          workedHours: finalWorked,
          otHours: finalOt,
          otManualOverride: false,
          source: 'qr',
          note: `QR Clock Out (${stationLabel} · ${ruleNote})`,
        };
      }

      const scanEvent: LiveScanEvent = {
        id: `scan-${ownerAdminId}-${Date.now()}`,
        ownerAdminId,
        ownerEmpKey,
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
        statusResult: finalStatus,
      };

      setAttendance((prev) => {
        const idx = prev.findIndex(
          (a) =>
            a.empCode === emp.empCode &&
            a.date === todayIso &&
            a.ownerAdminId === ownerAdminId
        );
        return idx >= 0
          ? prev.map((item, i) => (i === idx ? updatedEntry : item))
          : [updatedEntry, ...prev];
      });
      setLiveScans((prev) => [scanEvent, ...prev].slice(0, 40));

      const batch = writeBatch(db);
      batch.set(doc(db, 'attendance', updatedEntry.id), stripUndefined({ ...updatedEntry }));
      batch.set(doc(db, 'liveScans', scanEvent.id), stripUndefined({ ...scanEvent }));
      void batch.commit().catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `liveScans/${scanEvent.id}`)
      );

      const statusText =
        finalStatus === 'Absent'
          ? 'Marked Absent (< 4h worked)'
          : finalStatus === 'Half Day'
          ? 'Marked Half Day (above 4h, below shift target)'
          : `Marked Present${finalOt > 0 ? ` · OT ${formatHoursLabel(finalOt)}` : ''}`;

      const successMsg =
        action === 'Clock In'
          ? `${emp.name} clocked in at ${time12Ist} (${stationLabel}).`
          : `${emp.name} clocked out at ${time12Ist}. Worked ${formatHoursLabel(finalWorked)} — ${statusText}.`;

      addToast({
        title: action === 'Clock In' ? 'Clocked In (QR Verified)' : `Clocked Out · ${finalStatus}`,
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
      const station: QrStation = {
        id: `qr-${ownerAdminId}-${Date.now()}`,
        ownerAdminId,
        code: `ATTENDPRO:STATION:${adminSlug}-${slug}`,
        label: label.trim() || 'Office Entrance',
        location: location.trim() || 'Main Building',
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
      rememberedAdminIds: session.rememberedAdminIds,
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
      lookupEmployeeById,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      updateEmployeePayroll,
      bulkUpdatePayrollRates,
      sharePayrollWithEmployee,
      shareAllPayrollsForMonth,
      deleteEmployee,
      getMonthEntriesForEmployee,
      getTrackedEntriesForEmployee,
      updateAttendanceDay,
      decideLeaveRequest,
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
      lookupEmployeeById,
      signOut,
      updateOrgSettings,
      addEmployee,
      updateEmployee,
      updateEmployeePayroll,
      bulkUpdatePayrollRates,
      sharePayrollWithEmployee,
      shareAllPayrollsForMonth,
      deleteEmployee,
      getMonthEntriesForEmployee,
      getTrackedEntriesForEmployee,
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
