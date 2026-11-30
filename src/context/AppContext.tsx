import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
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
  generateMonthEntriesForEmployee,
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_LEAVE_REQUESTS,
  INITIAL_LIVE_SCANS,
  INITIAL_ORG_SETTINGS,
  INITIAL_QR_STATIONS,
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

interface SessionState {
  route: AppRoute;
  userRole: UserRole;
  viewedEmployeeCode: string;
  adminSession: AdminSession | null;
  rememberedAdminIds: string[];
}

const SESSION_STORAGE_KEY = 'attendpro_session_v4';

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
      return {
        route,
        userRole: parsed.userRole ?? (adminSession ? 'admin' : 'employee'),
        viewedEmployeeCode: parsed.viewedEmployeeCode ?? 'EMP-101',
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
    viewedEmployeeCode: 'EMP-101',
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

async function seedFirestoreBaseline() {
  const ops: Array<{ col: string; id: string; data: Record<string, unknown> }> = [
    { col: 'orgSettings', id: 'default', data: stripUndefined({ ...INITIAL_ORG_SETTINGS }) },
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
  viewedEmployeeCode: string;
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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<SessionState>(() => getInitialSession());
  const [dbReady, setDbReady] = useState(false);

  const [orgSettings, setOrgSettings] = useState<OrganizationSettings>(INITIAL_ORG_SETTINGS);
  const [employees, setEmployees] = useState<EmployeeProfile[]>(INITIAL_EMPLOYEES);
  const [attendance, setAttendance] = useState<DailyAttendanceEntry[]>(INITIAL_ATTENDANCE);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestItem[]>(INITIAL_LEAVE_REQUESTS);
  const [qrStations, setQrStations] = useState<QrStation[]>(INITIAL_QR_STATIONS);
  const [liveScans, setLiveScans] = useState<LiveScanEvent[]>(INITIAL_LIVE_SCANS);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const seededRef = useRef(false);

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

  // Initialize Firestore baseline & live listeners
  useEffect(() => {
    let unsubOrg = () => {};
    let unsubEmp = () => {};
    let unsubAtt = () => {};
    let unsubLv = () => {};
    let unsubQr = () => {};
    let unsubScans = () => {};
    let cancelled = false;

    const initFirestore = async () => {
      try {
        const orgSnap = await getDoc(doc(db, 'orgSettings', 'default'));
        const empSnap = await getDocs(collection(db, 'employees'));

        if (!orgSnap.exists() && empSnap.empty && !seededRef.current) {
          seededRef.current = true;
          await seedFirestoreBaseline();
        }
      } catch (err) {
        console.error('Initial Firestore bootstrap error:', err);
      }

      if (cancelled) return;

      unsubOrg = onSnapshot(
        doc(db, 'orgSettings', 'default'),
        (snap) => {
          if (snap.exists()) {
            setOrgSettings(snap.data() as OrganizationSettings);
          }
          setDbReady(true);
        },
        (error) => handleFirestoreError(error, OperationType.GET, 'orgSettings/default')
      );

      unsubEmp = onSnapshot(
        collection(db, 'employees'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as EmployeeProfile);
          if (list.length > 0 || seededRef.current) {
            setEmployees(list.sort((a, b) => a.empCode.localeCompare(b.empCode)));
          }
          setDbReady(true);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'employees')
      );

      unsubAtt = onSnapshot(
        collection(db, 'attendance'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as DailyAttendanceEntry);
          setAttendance(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'attendance')
      );

      unsubLv = onSnapshot(
        collection(db, 'leaveRequests'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as LeaveRequestItem);
          setLeaveRequests(list.sort((a, b) => b.appliedOn.localeCompare(a.appliedOn)));
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'leaveRequests')
      );

      unsubQr = onSnapshot(
        collection(db, 'qrStations'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as QrStation);
          if (list.length > 0) setQrStations(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'qrStations')
      );

      unsubScans = onSnapshot(
        collection(db, 'liveScans'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as LiveScanEvent);
          list.sort((a, b) => {
            const cmpDate = b.date.localeCompare(a.date);
            if (cmpDate !== 0) return cmpDate;
            return b.time24Ist.localeCompare(a.time24Ist);
          });
          setLiveScans(list);
        },
        (error) => handleFirestoreError(error, OperationType.LIST, 'liveScans')
      );
    };

    void initFirestore();

    return () => {
      cancelled = true;
      unsubOrg();
      unsubEmp();
      unsubAtt();
      unsubLv();
      unsubQr();
      unsubScans();
    };
  }, []);

  const navigate = useCallback((route: AppRoute) => {
    setSession((prev) => {
      if (route.startsWith('admin-') && !prev.adminSession) {
        return { ...prev, route: 'landing', userRole: 'employee' };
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
      const cleanCompany = payload.companyName.trim() || orgSettings.companyName || 'AttendPro India';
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

        await setDoc(ref, account);

        const nextOrg: OrganizationSettings = {
          ...orgSettings,
          companyName: cleanCompany,
          adminName: cleanName,
        };
        await setDoc(doc(db, 'orgSettings', 'default'), stripUndefined({ ...nextOrg }));
        setOrgSettings(nextOrg);

        setSession((prev) => ({
          ...prev,
          userRole: 'admin',
          route: 'admin-dashboard',
          adminSession: { adminId: normalizedId, name: cleanName, companyName: cleanCompany },
          rememberedAdminIds: Array.from(new Set([normalizedId, ...prev.rememberedAdminIds])).slice(0, 5),
        }));

        addToast({
          title: 'Admin Account Saved',
          description: `ID "${normalizedId}" is saved in the database. You can log in anytime without recreating it.`,
          tone: 'success',
        });
        return { ok: true, message: 'Account created and signed in.' };
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unable to save admin account.';
        addToast({ title: 'Sign Up Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }
    },
    [addToast, orgSettings]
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

        setSession((prev) => ({
          ...prev,
          userRole: 'admin',
          route: 'admin-dashboard',
          adminSession: {
            adminId: data.adminId,
            name: data.name,
            companyName: data.companyName,
          },
          rememberedAdminIds: Array.from(new Set([data.adminId, ...prev.rememberedAdminIds])).slice(0, 5),
        }));

        addToast({
          title: `Welcome back, ${data.name}`,
          description: `Signed in as Admin (${data.adminId}) with full access to all employees.`,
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
    (empCodeInput: string): boolean => {
      const normalized = empCodeInput.trim().toUpperCase();
      const found = employees.find((e) => e.empCode.toUpperCase() === normalized);
      if (!found) {
        addToast({
          title: 'Employee ID Not Found',
          description: `No employee found with ID "${empCodeInput.trim()}".`,
          tone: 'error',
        });
        return false;
      }
      setSession((prev) => ({
        ...prev,
        userRole: 'employee',
        viewedEmployeeCode: found.empCode,
        route: 'employee-portal',
      }));
      addToast({
        title: `Signed In as ${found.name}`,
        description: `Loaded attendance calendar, QR scanner, and leave for ${found.empCode}.`,
        tone: 'success',
      });
      return true;
    },
    [addToast, employees]
  );

  const signOut = useCallback(() => {
    setSession((prev) => ({
      ...prev,
      adminSession: null,
      userRole: 'employee',
      route: 'landing',
    }));
  }, []);

  const updateOrgSettings = useCallback(
    (partial: Partial<OrganizationSettings>) => {
      setOrgSettings((prev) => {
        const next = { ...prev, ...partial };
        void setDoc(doc(db, 'orgSettings', 'default'), stripUndefined({ ...next })).catch((err) =>
          handleFirestoreError(err, OperationType.WRITE, 'orgSettings/default')
        );
        return next;
      });
      addToast({
        title: 'Settings Saved',
        description: 'Company and shift defaults saved to database.',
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
      if (employees.some((e) => e.empCode.toUpperCase() === normalizedCode)) {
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
      const entries = [...generatedNov, ...generatedOct];

      setEmployees((prev) => [newEmp, ...prev]);
      setAttendance((prev) => [...entries, ...prev]);

      const batch = writeBatch(db);
      batch.set(doc(db, 'employees', newEmp.id), stripUndefined({ ...newEmp }));
      for (const entry of entries) {
        batch.set(doc(db, 'attendance', entry.id), stripUndefined({ ...entry }));
      }
      void batch.commit().catch((err) => handleFirestoreError(err, OperationType.WRITE, 'employees'));

      addToast({
        title: 'Employee Saved',
        description: `${newEmp.name} (${newEmp.empCode}) saved to database under ${newEmp.shift}.`,
        tone: 'success',
      });
      return true;
    },
    [addToast, employees]
  );

  const updateEmployee = useCallback(
    (empId: string, updates: Partial<EmployeeProfile>, recalculateOt = true) => {
      const existing = employees.find((e) => e.id === empId);
      if (!existing) return;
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

      const changedAttendance: DailyAttendanceEntry[] = [];
      const nextAttendance = attendance.map((entry) => {
        if (entry.empCode !== oldCode) return entry;
        const updatedCode = nextEmp.empCode;
        const weekday = new Date(`${entry.date}T00:00:00`).getDay();
        const isWeekOff = nextEmp.weekOffDays.includes(weekday);

        let updatedEntry: DailyAttendanceEntry;
        if (!recalculateOt) {
          updatedEntry = {
            ...entry,
            empCode: updatedCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
          };
        } else if (entry.status === 'Present') {
          const nextOt = entry.otManualOverride
            ? entry.otHours
            : calculateOtHours(entry.workedHours, nextEmp.customWorkHours, isWeekOff);
          updatedEntry = {
            ...entry,
            empCode: updatedCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
            otHours: nextOt,
          };
        } else {
          updatedEntry = {
            ...entry,
            empCode: updatedCode,
            shift: nextEmp.shift,
            targetHours: nextEmp.customWorkHours,
          };
        }
        changedAttendance.push(updatedEntry);
        return updatedEntry;
      });

      const changedLeaves: LeaveRequestItem[] = [];
      const nextLeaves = leaveRequests.map((lv) => {
        if (lv.empCode !== oldCode) return lv;
        const nextLv = {
          ...lv,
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
        viewedEmployeeCode: prev.viewedEmployeeCode === oldCode ? nextEmp.empCode : prev.viewedEmployeeCode,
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
        description: 'Employee profile, work hours, and OT rules saved to database.',
        tone: 'success',
      });
    },
    [addToast, attendance, employees, leaveRequests]
  );

  const deleteEmployee = useCallback(
    (empId: string) => {
      const target = employees.find((e) => e.id === empId);
      if (!target) return;
      const remaining = employees.filter((e) => e.id !== empId);
      const attToDelete = attendance.filter((a) => a.empCode === target.empCode);
      const lvToDelete = leaveRequests.filter((l) => l.empCode === target.empCode);

      setEmployees(remaining);
      setAttendance((prev) => prev.filter((a) => a.empCode !== target.empCode));
      setLeaveRequests((prev) => prev.filter((l) => l.empCode !== target.empCode));
      setSession((prev) => ({
        ...prev,
        viewedEmployeeCode:
          prev.viewedEmployeeCode === target.empCode
            ? remaining[0]?.empCode || ''
            : prev.viewedEmployeeCode,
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
    [addToast, attendance, employees, leaveRequests]
  );

  const getMonthEntriesForEmployee = useCallback(
    (empCode: string, yearMonth: string): DailyAttendanceEntry[] => {
      const emp = employees.find((e) => e.empCode === empCode);
      if (!emp) return [];
      const existingMap = new Map<string, DailyAttendanceEntry>();
      for (const item of attendance) {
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
    [attendance, employees]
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
      const emp = employees.find((e) => e.empCode === empCode);
      const shift: ShiftCode = emp?.shift ?? 'Shift A';
      const targetHours = emp?.customWorkHours ?? SHIFT_DEFINITIONS[shift].defaultHours;

      const idx = attendance.findIndex((a) => a.empCode === empCode && a.date === date);
      const recordId = idx >= 0 ? attendance[idx].id : `${empCode}-${date}`;
      const updatedRecord: DailyAttendanceEntry = {
        id: recordId,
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

      setAttendance((prev) => {
        const i = prev.findIndex((a) => a.empCode === empCode && a.date === date);
        return i >= 0
          ? prev.map((item, pos) => (pos === i ? updatedRecord : item))
          : [updatedRecord, ...prev];
      });

      void setDoc(doc(db, 'attendance', recordId), stripUndefined({ ...updatedRecord })).catch((err) =>
        handleFirestoreError(err, OperationType.WRITE, `attendance/${recordId}`)
      );

      addToast({
        title: 'Attendance Saved',
        description: `Updated ${date} work hours and OT in database.`,
        tone: 'success',
      });
    },
    [addToast, attendance, employees]
  );

  const decideLeaveRequest = useCallback(
    (leaveId: string, decision: 'Approved' | 'Declined') => {
      const req = leaveRequests.find((l) => l.id === leaveId);
      if (!req) return;
      const emp = employees.find((e) => e.empCode === req.empCode);
      const batch = writeBatch(db);

      const updatedLeave: LeaveRequestItem = { ...req, status: decision };
      batch.set(doc(db, 'leaveRequests', leaveId), stripUndefined({ ...updatedLeave }));

      if (decision === 'Approved' && req.status !== 'Approved') {
        const dates = expandDates(req.startDate, req.endDate);
        const createdEntries: DailyAttendanceEntry[] = [];
        for (const date of dates) {
          const existing = attendance.find((a) => a.empCode === req.empCode && a.date === date);
          const leaveEntry: DailyAttendanceEntry = {
            id: existing?.id || `${req.empCode}-${date}`,
            empCode: req.empCode,
            date,
            status: 'Leave',
            shift: emp?.shift ?? 'Shift A',
            targetHours: emp?.customWorkHours ?? 8.5,
            workedHours: 0,
            otHours: 0,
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
            const idx = next.findIndex((a) => a.empCode === entry.empCode && a.date === entry.date);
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
    [addToast, attendance, employees, leaveRequests]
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
      const emp = employees.find((e) => e.empCode === payload.empCode);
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

      const batch = writeBatch(db);
      batch.set(doc(db, 'leaveRequests', newReq.id), stripUndefined({ ...newReq }));

      if (payload.status === 'Approved') {
        const createdEntries: DailyAttendanceEntry[] = [];
        for (const date of dates) {
          const existing = attendance.find((a) => a.empCode === emp.empCode && a.date === date);
          const leaveEntry: DailyAttendanceEntry = {
            id: existing?.id || `${emp.empCode}-${date}`,
            empCode: emp.empCode,
            date,
            status: 'Leave',
            shift: emp.shift,
            targetHours: emp.customWorkHours,
            workedHours: 0,
            otHours: 0,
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
            const idx = next.findIndex((a) => a.empCode === entry.empCode && a.date === entry.date);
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
    [addToast, attendance, employees]
  );

  const recordQrScan = useCallback(
    (
      empCode: string,
      qrPayload: string,
      actionOverride?: 'Clock In' | 'Clock Out'
    ): { ok: boolean; action?: 'Clock In' | 'Clock Out'; timeIst?: string; message: string } => {
      const cleanedPayload = qrPayload.trim().toUpperCase();
      const matchedStation = qrStations.find(
        (s) => s.code.toUpperCase() === cleanedPayload || s.id.toUpperCase() === cleanedPayload
      );
      const isValidFormat = Boolean(matchedStation) || cleanedPayload.startsWith('ATTENDPRO:');
      if (!isValidFormat) {
        const msg = 'Invalid QR code. Please scan an official AttendPro QR poster from your Admin.';
        addToast({ title: 'Invalid QR Code', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const emp = employees.find((e) => e.empCode.toUpperCase() === empCode.toUpperCase());
      if (!emp) {
        const msg = 'Employee profile not found.';
        addToast({ title: 'Scan Failed', description: msg, tone: 'error' });
        return { ok: false, message: msg };
      }

      const todayIso = getIstTodayIso();
      const now24 = getIstTime24();
      const time12Ist = `${formatTime12Ist(now24)} IST`;
      const stationLabel = matchedStation?.label || 'Office QR Station';

      const current = attendance.find((a) => a.empCode === emp.empCode && a.date === todayIso);
      const action: 'Clock In' | 'Clock Out' =
        actionOverride ??
        (current?.status === 'Present' && current.checkIn && !current.checkOut
          ? 'Clock Out'
          : current?.status === 'Present' && current.checkIn && current.checkOut
          ? 'Clock Out'
          : 'Clock In');

      const weekday = new Date(`${todayIso}T00:00:00`).getDay();
      const isWo = emp.weekOffDays.includes(weekday);

      let finalWorked = 0;
      let finalOt = 0;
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

      setAttendance((prev) => {
        const idx = prev.findIndex((a) => a.empCode === emp.empCode && a.date === todayIso);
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
    [addToast, attendance, employees, qrStations]
  );

  const addQrStation = useCallback(
    (label: string, location: string) => {
      const slug =
        label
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
      setQrStations((prev) => [station, ...prev]);
      void setDoc(doc(db, 'qrStations', station.id), stripUndefined({ ...station })).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `qrStations/${station.id}`)
      );
      addToast({
        title: 'QR Station Saved',
        description: `${station.label} QR code is saved and ready to print.`,
        tone: 'success',
      });
    },
    [addToast]
  );

  const deleteQrStation = useCallback(
    (id: string) => {
      setQrStations((prev) => prev.filter((s) => s.id !== id));
      void deleteDoc(doc(db, 'qrStations', id)).catch((err) =>
        handleFirestoreError(err, OperationType.DELETE, `qrStations/${id}`)
      );
      addToast({ title: 'QR Station Removed', tone: 'info' });
    },
    [addToast]
  );

  const resetDemoData = useCallback(() => {
    setOrgSettings(INITIAL_ORG_SETTINGS);
    setEmployees(INITIAL_EMPLOYEES);
    setAttendance(INITIAL_ATTENDANCE);
    setLeaveRequests(INITIAL_LEAVE_REQUESTS);
    setQrStations(INITIAL_QR_STATIONS);
    setLiveScans(INITIAL_LIVE_SCANS);
    void seedFirestoreBaseline().catch((err) =>
      handleFirestoreError(err, OperationType.WRITE, 'employees')
    );
    addToast({
      title: 'Sample Data Restored',
      description: 'Restored default IST shifts, QR stations, and employee records (saved Admin IDs kept intact).',
      tone: 'info',
    });
  }, [addToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      route: session.route,
      userRole: session.userRole,
      viewedEmployeeCode: session.viewedEmployeeCode,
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
