import type {
  DailyAttendanceEntry,
  EmployeeProfile,
  LeaveRequestItem,
  LiveScanEvent,
  OrganizationSettings,
  QrStation,
} from '../types/attendpro';
import {
  addMinutesToTime,
  calculateOtHours,
  calculateWorkedFromTimes,
  SHIFT_DEFINITIONS,
} from '../utils/shiftEngine';

export const AVATARS = {
  sarah: '/src/assets/images/avatar_sarah_jenkins_1796012755597.jpg',
  marcus: '/src/assets/images/avatar_marcus_vance_1796012755965.jpg',
  elena: '/src/assets/images/avatar_elena_rostova_1796012756186.jpg',
  david: '/src/assets/images/avatar_david_chen_1796012757766.jpg',
  priya: '/src/assets/images/avatar_priya_sharma_1796012756967.jpg',
  rachel: '/src/assets/images/avatar_rachel_adams_1796012757860.jpg',
};

export const INITIAL_ORG_SETTINGS: OrganizationSettings = {
  companyName: 'AttendPro India',
  timezone: 'Asia/Kolkata (IST +05:30)',
  adminName: 'Meera Deshmukh',
  adminEmail: 'admin@attendpro.in',
  defaultWeekOffDays: [0], // Sunday
};

export const INITIAL_EMPLOYEES: EmployeeProfile[] = [
  {
    id: 'emp-1',
    empCode: 'EMP-101',
    name: 'Aarav Sharma',
    initials: 'AS',
    email: 'aarav.sharma@attendpro.in',
    phone: '+91 98201 44210',
    designation: 'Operations Executive',
    department: 'Operations',
    location: 'Bengaluru HQ',
    joiningDate: '2024-03-15',
    status: 'Active',
    avatarUrl: AVATARS.marcus,
    shift: 'Shift A',
    shiftStart: SHIFT_DEFINITIONS['Shift A'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift A'].endTime,
    customWorkHours: 8.5,
    weekOffDays: [0],
    leaveBalances: { paid: 12, sick: 6, casual: 5 },
  },
  {
    id: 'emp-2',
    empCode: 'EMP-102',
    name: 'Priya Nair',
    initials: 'PN',
    email: 'priya.nair@attendpro.in',
    phone: '+91 98450 77123',
    designation: 'Customer Support Lead',
    department: 'Support',
    location: 'Mumbai Hub',
    joiningDate: '2023-11-01',
    status: 'Active',
    avatarUrl: AVATARS.priya,
    shift: 'Shift B',
    shiftStart: SHIFT_DEFINITIONS['Shift B'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift B'].endTime,
    customWorkHours: 8.5,
    weekOffDays: [0],
    leaveBalances: { paid: 10, sick: 5, casual: 4 },
  },
  {
    id: 'emp-3',
    empCode: 'EMP-103',
    name: 'Rohan Verma',
    initials: 'RV',
    email: 'rohan.verma@attendpro.in',
    phone: '+91 97110 88234',
    designation: 'Night Systems Engineer',
    department: 'IT & Infra',
    location: 'Pune Tech Center',
    joiningDate: '2024-01-10',
    status: 'Active',
    avatarUrl: AVATARS.david,
    shift: 'Shift C',
    shiftStart: SHIFT_DEFINITIONS['Shift C'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift C'].endTime,
    customWorkHours: 7.0,
    weekOffDays: [0, 6],
    leaveBalances: { paid: 14, sick: 7, casual: 6 },
  },
  {
    id: 'emp-4',
    empCode: 'EMP-104',
    name: 'Ananya Iyer',
    initials: 'AI',
    email: 'ananya.iyer@attendpro.in',
    phone: '+91 99001 55312',
    designation: 'Quality Analyst',
    department: 'Quality Assurance',
    location: 'Bengaluru HQ',
    joiningDate: '2024-06-05',
    status: 'Active',
    avatarUrl: AVATARS.elena,
    shift: 'Shift A',
    shiftStart: SHIFT_DEFINITIONS['Shift A'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift A'].endTime,
    customWorkHours: 8.0, // Customized daily target (8h instead of 8.5h)
    weekOffDays: [0],
    leaveBalances: { paid: 9, sick: 6, casual: 3 },
  },
  {
    id: 'emp-5',
    empCode: 'EMP-105',
    name: 'Vikram Patel',
    initials: 'VP',
    email: 'vikram.patel@attendpro.in',
    phone: '+91 98982 31094',
    designation: 'Floor Supervisor',
    department: 'Logistics',
    location: 'Ahmedabad Hub',
    joiningDate: '2023-08-20',
    status: 'Active',
    shift: 'Shift B',
    shiftStart: SHIFT_DEFINITIONS['Shift B'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift B'].endTime,
    customWorkHours: 8.5,
    weekOffDays: [0],
    leaveBalances: { paid: 11, sick: 4, casual: 5 },
  },
  {
    id: 'emp-6',
    empCode: 'EMP-106',
    name: 'Sneha Kulkarni',
    initials: 'SK',
    email: 'sneha.kulkarni@attendpro.in',
    phone: '+91 98230 61908',
    designation: 'Night Ops Coordinator',
    department: 'Operations',
    location: 'Pune Tech Center',
    joiningDate: '2025-02-12',
    status: 'On Leave',
    avatarUrl: AVATARS.rachel,
    shift: 'Shift C',
    shiftStart: SHIFT_DEFINITIONS['Shift C'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift C'].endTime,
    customWorkHours: 7.5, // Customized daily target for Shift C
    weekOffDays: [0, 6],
    leaveBalances: { paid: 8, sick: 6, casual: 4 },
  },
];

export function generateMonthEntriesForEmployee(
  emp: EmployeeProfile,
  yearMonth: string,
  seededOverrides?: Record<string, Partial<DailyAttendanceEntry>>
): DailyAttendanceEntry[] {
  const [yStr, mStr] = yearMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(year, month, 0).getDate();
  const entries: DailyAttendanceEntry[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const iso = `${yearMonth}-${String(day).padStart(2, '0')}`;
    const weekday = new Date(year, month - 1, day).getDay();
    const isWeekOff = emp.weekOffDays.includes(weekday);
    const seed = seededOverrides?.[iso];

    if (seed) {
      const status = seed.status ?? (isWeekOff ? 'Week Off' : 'Present');
      const checkIn = seed.checkIn ?? (status === 'Present' ? emp.shiftStart : undefined);
      const checkOut = seed.checkOut ?? (status === 'Present' ? emp.shiftEnd : undefined);
      const workedHours =
        seed.workedHours !== undefined
          ? seed.workedHours
          : status === 'Present'
          ? calculateWorkedFromTimes(checkIn, checkOut)
          : 0;
      const otHours =
        seed.otHours !== undefined
          ? seed.otHours
          : status === 'Present'
          ? calculateOtHours(workedHours, emp.customWorkHours, isWeekOff)
          : 0;
      entries.push({
        id: `${emp.empCode}-${iso}`,
        empCode: emp.empCode,
        date: iso,
        status,
        shift: seed.shift ?? emp.shift,
        targetHours: emp.customWorkHours,
        checkIn,
        checkOut,
        workedHours,
        otHours,
        otManualOverride: seed.otManualOverride,
        note: seed.note,
      });
      continue;
    }

    if (isWeekOff) {
      entries.push({
        id: `${emp.empCode}-${iso}`,
        empCode: emp.empCode,
        date: iso,
        status: 'Week Off',
        shift: emp.shift,
        targetHours: emp.customWorkHours,
        workedHours: 0,
        otHours: 0,
        note: 'Weekly off',
      });
      continue;
    }

    // Deterministic pattern for realistic demo data
    const hash = (day * 7 + emp.empCode.charCodeAt(emp.empCode.length - 1)) % 19;
    if (hash === 3) {
      entries.push({
        id: `${emp.empCode}-${iso}`,
        empCode: emp.empCode,
        date: iso,
        status: 'Absent',
        shift: emp.shift,
        targetHours: emp.customWorkHours,
        workedHours: 0,
        otHours: 0,
        note: 'Unplanned absence',
      });
    } else if (hash === 11) {
      entries.push({
        id: `${emp.empCode}-${iso}`,
        empCode: emp.empCode,
        date: iso,
        status: 'Leave',
        shift: emp.shift,
        targetHours: emp.customWorkHours,
        workedHours: 0,
        otHours: 0,
        note: 'Approved leave',
      });
    } else {
      // Standard present day, with occasional OT
      const extraMins = hash === 1 ? 90 : hash === 5 ? 60 : hash === 9 ? 120 : hash === 14 ? 45 : 0;
      const checkIn = emp.shiftStart;
      const baseEndMinutes = Math.round(emp.customWorkHours * 60);
      const checkOut = addMinutesToTime(checkIn, baseEndMinutes + extraMins);
      const workedHours = calculateWorkedFromTimes(checkIn, checkOut);
      const otHours = calculateOtHours(workedHours, emp.customWorkHours, false);
      entries.push({
        id: `${emp.empCode}-${iso}`,
        empCode: emp.empCode,
        date: iso,
        status: 'Present',
        shift: emp.shift,
        targetHours: emp.customWorkHours,
        checkIn,
        checkOut,
        workedHours,
        otHours,
        note: otHours > 0 ? 'Extended shift coverage' : undefined,
      });
    }
  }

  return entries;
}

function buildInitialAttendance(): DailyAttendanceEntry[] {
  const months = ['2026-10', '2026-11'];
  const all: DailyAttendanceEntry[] = [];

  const overrides: Record<string, Record<string, Partial<DailyAttendanceEntry>>> = {
    'EMP-101': {
      '2026-11-04': { status: 'Present', checkIn: '06:00', checkOut: '16:00', note: 'Morning handover OT' },
      '2026-11-11': { status: 'Absent', note: 'Missed shift' },
      '2026-11-18': { status: 'Leave', note: 'Casual Leave' },
      '2026-11-25': { status: 'Present', checkIn: '06:00', checkOut: '15:30', note: 'Extra 1h stock check' },
      '2026-11-30': { status: 'Present', checkIn: '05:58', checkOut: '14:30' },
    },
    'EMP-102': {
      '2026-11-06': { status: 'Present', checkIn: '14:30', checkOut: '00:30', note: 'Late escalation OT' },
      '2026-11-12': { status: 'Leave', note: 'Sick Leave' },
      '2026-11-30': { status: 'Present', checkIn: '14:25', checkOut: '23:00' },
    },
    'EMP-103': {
      '2026-11-05': { status: 'Present', checkIn: '23:00', checkOut: '07:30', note: 'Night maintenance OT' },
      '2026-11-19': { status: 'Present', checkIn: '23:00', checkOut: '08:00', note: 'Server backup OT' },
      '2026-11-30': { status: 'Present', checkIn: '22:55', checkOut: '06:00' },
    },
    'EMP-104': {
      '2026-11-30': { status: 'Present', checkIn: '06:00', checkOut: '14:30', note: 'Worked 8h 30m (0h 30m OT vs 8h custom)' },
    },
    'EMP-105': {
      '2026-11-30': { status: 'Absent', note: 'Not clocked in yet' },
    },
    'EMP-106': {
      '2026-11-28': { status: 'Leave', note: 'Paid Leave' },
      '2026-11-29': { status: 'Week Off', note: 'Weekly off' },
      '2026-11-30': { status: 'Leave', note: 'Paid Leave' },
    },
  };

  for (const emp of INITIAL_EMPLOYEES) {
    for (const ym of months) {
      all.push(...generateMonthEntriesForEmployee(emp, ym, overrides[emp.empCode]));
    }
  }
  return all;
}

export const INITIAL_ATTENDANCE: DailyAttendanceEntry[] = buildInitialAttendance();

export const INITIAL_LEAVE_REQUESTS: LeaveRequestItem[] = [
  {
    id: 'lv-1',
    empCode: 'EMP-101',
    empName: 'Aarav Sharma',
    department: 'Operations',
    leaveType: 'Casual Leave',
    startDate: '2026-11-18',
    endDate: '2026-11-18',
    days: 1,
    reason: 'Family function in Pune',
    status: 'Approved',
    appliedOn: '2026-11-12',
  },
  {
    id: 'lv-2',
    empCode: 'EMP-102',
    empName: 'Priya Nair',
    department: 'Support',
    leaveType: 'Sick Leave',
    startDate: '2026-11-12',
    endDate: '2026-11-12',
    days: 1,
    reason: 'Seasonal fever and doctor visit',
    status: 'Approved',
    appliedOn: '2026-11-11',
  },
  {
    id: 'lv-3',
    empCode: 'EMP-104',
    empName: 'Ananya Iyer',
    department: 'Quality Assurance',
    leaveType: 'Paid Leave',
    startDate: '2026-12-03',
    endDate: '2026-12-04',
    days: 2,
    reason: 'Personal travel to Mysuru',
    status: 'Pending',
    appliedOn: '2026-11-27',
  },
  {
    id: 'lv-4',
    empCode: 'EMP-103',
    empName: 'Rohan Verma',
    department: 'IT & Infra',
    leaveType: 'Casual Leave',
    startDate: '2026-12-08',
    endDate: '2026-12-08',
    days: 1,
    reason: 'Personal bank and passport appointment',
    status: 'Pending',
    appliedOn: '2026-11-28',
  },
  {
    id: 'lv-5',
    empCode: 'EMP-106',
    empName: 'Sneha Kulkarni',
    department: 'Operations',
    leaveType: 'Paid Leave',
    startDate: '2026-11-28',
    endDate: '2026-11-30',
    days: 2,
    reason: 'Out of station family trip',
    status: 'Approved',
    appliedOn: '2026-11-20',
  },
];

export const INITIAL_QR_STATIONS: QrStation[] = [
  {
    id: 'qr-main',
    code: 'ATTENDPRO:STATION:MAIN-GATE',
    label: 'Main Office Entrance',
    location: 'Bengaluru HQ · Ground Floor',
    createdAt: '2026-11-01',
  },
  {
    id: 'qr-mumbai',
    code: 'ATTENDPRO:STATION:MUMBAI-HUB',
    label: 'Mumbai Support Floor',
    location: 'Mumbai Hub · Reception',
    createdAt: '2026-11-05',
  },
  {
    id: 'qr-pune',
    code: 'ATTENDPRO:STATION:PUNE-TECH',
    label: 'Pune Night Ops Gate',
    location: 'Pune Tech Center · Bay 2',
    createdAt: '2026-11-10',
  },
];

export const INITIAL_LIVE_SCANS: LiveScanEvent[] = [
  {
    id: 'sc-1',
    empCode: 'EMP-101',
    empName: 'Aarav Sharma',
    department: 'Operations',
    shift: 'Shift A',
    action: 'Clock In',
    time24Ist: '05:58',
    date: '2026-11-30',
    stationLabel: 'Main Office Entrance',
  },
  {
    id: 'sc-2',
    empCode: 'EMP-104',
    empName: 'Ananya Iyer',
    department: 'Quality Assurance',
    shift: 'Shift A',
    action: 'Clock Out',
    time24Ist: '14:30',
    date: '2026-11-30',
    stationLabel: 'Main Office Entrance',
    workedHours: 8.5,
    otHours: 0.5,
  },
  {
    id: 'sc-3',
    empCode: 'EMP-102',
    empName: 'Priya Nair',
    department: 'Support',
    shift: 'Shift B',
    action: 'Clock In',
    time24Ist: '14:25',
    date: '2026-11-30',
    stationLabel: 'Mumbai Support Floor',
  },
];
