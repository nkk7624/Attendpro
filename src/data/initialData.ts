import type {
  DailyAttendanceEntry,
  EmployeeProfile,
  LeaveRequestItem,
  LiveScanEvent,
  OrganizationSettings,
  QrStation,
} from '../types/attendpro';
import {
  calculateOtHours,
  calculateWorkedFromTimes,
  getIstTodayIso,
  SHIFT_DEFINITIONS,
} from '../utils/shiftEngine';

export const DEMO_ADMIN_ID = 'demo-admin';

export const AVATARS = {
  sarah: '/src/assets/images/avatar_sarah_jenkins_1796012755597.jpg',
  marcus: '/src/assets/images/avatar_marcus_vance_1796012755965.jpg',
  elena: '/src/assets/images/avatar_elena_rostova_1796012756186.jpg',
  david: '/src/assets/images/avatar_david_chen_1796012757766.jpg',
  priya: '/src/assets/images/avatar_priya_sharma_1796012756967.jpg',
  rachel: '/src/assets/images/avatar_rachel_adams_1796012757860.jpg',
};

export function makeOwnerEmpKey(ownerAdminId: string, empCode: string): string {
  return `${ownerAdminId.trim().toLowerCase()}__${empCode.trim().toUpperCase()}`;
}

export function buildDefaultOrgSettings(
  ownerAdminId: string,
  adminName = 'Admin',
  companyName = 'AttendPro India'
): OrganizationSettings {
  return {
    ownerAdminId,
    companyName: companyName.trim() || 'AttendPro India',
    timezone: 'Asia/Kolkata (IST +05:30)',
    adminName: adminName.trim() || 'Admin',
    adminEmail: `${ownerAdminId.toLowerCase()}@attendpro.in`,
    defaultWeekOffDays: [0],
  };
}

export function buildDefaultQrStation(ownerAdminId: string, companyName = 'Main Office'): QrStation {
  const safeSlug = ownerAdminId
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-|-$/g, '');
  return {
    id: `qr-${ownerAdminId}-main`,
    ownerAdminId,
    code: `ATTENDPRO:STATION:${safeSlug}-MAIN-GATE`,
    label: 'Main Office Entrance',
    location: `${companyName.trim() || 'Office'} · Main Gate`,
    createdAt: getIstTodayIso(),
  };
}

export const INITIAL_ORG_SETTINGS: OrganizationSettings = {
  ownerAdminId: DEMO_ADMIN_ID,
  companyName: 'AttendPro India',
  timezone: 'Asia/Kolkata (IST +05:30)',
  adminName: 'Meera Deshmukh',
  adminEmail: 'admin@attendpro.in',
  defaultWeekOffDays: [0],
};

export const INITIAL_EMPLOYEES: EmployeeProfile[] = [
  {
    id: `emp-${DEMO_ADMIN_ID}-1`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-101'),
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
    dailyRate: 950,
    otHourlyRate: 180,
    payrollSharedMonths: ['2026-11'],
  },
  {
    id: `emp-${DEMO_ADMIN_ID}-2`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-102'),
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
    dailyRate: 1100,
    otHourlyRate: 200,
    payrollSharedMonths: ['2026-11'],
  },
  {
    id: `emp-${DEMO_ADMIN_ID}-3`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-103'),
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
    dailyRate: 1350,
    otHourlyRate: 250,
    payrollSharedMonths: ['2026-11'],
  },
  {
    id: `emp-${DEMO_ADMIN_ID}-4`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-104'),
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
    customWorkHours: 8.0,
    weekOffDays: [0],
    leaveBalances: { paid: 9, sick: 6, casual: 3 },
    dailyRate: 900,
    otHourlyRate: 165,
  },
  {
    id: `emp-${DEMO_ADMIN_ID}-5`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-105'),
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
    avatarUrl: AVATARS.sarah,
    shift: 'Shift B',
    shiftStart: SHIFT_DEFINITIONS['Shift B'].startTime,
    shiftEnd: SHIFT_DEFINITIONS['Shift B'].endTime,
    customWorkHours: 8.5,
    weekOffDays: [0],
    leaveBalances: { paid: 11, sick: 4, casual: 5 },
    dailyRate: 1200,
    otHourlyRate: 220,
  },
  {
    id: `emp-${DEMO_ADMIN_ID}-6`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-106'),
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
    customWorkHours: 7.5,
    weekOffDays: [0, 6],
    leaveBalances: { paid: 8, sick: 6, casual: 4 },
    dailyRate: 1000,
    otHourlyRate: 190,
  },
];

function buildInitialAttendance(): DailyAttendanceEntry[] {
  const empByCode = new Map(INITIAL_EMPLOYEES.map((e) => [e.empCode, e]));

  const tracked: Array<{
    empCode: string;
    date: string;
    status: DailyAttendanceEntry['status'];
    checkIn?: string;
    checkOut?: string;
    workedHours?: number;
    otHours?: number;
    source: DailyAttendanceEntry['source'];
    note?: string;
  }> = [
    {
      empCode: 'EMP-101',
      date: '2026-11-26',
      status: 'Present',
      checkIn: '06:00',
      checkOut: '15:30',
      source: 'qr',
      note: 'QR Clock Out (Main Office Entrance)',
    },
    {
      empCode: 'EMP-101',
      date: '2026-11-28',
      status: 'Half Day',
      checkIn: '06:00',
      checkOut: '11:30',
      source: 'qr',
      note: 'QR Clock Out (Main Office Entrance · Half Day)',
    },
    {
      empCode: 'EMP-101',
      date: '2026-11-29',
      status: 'Absent',
      checkIn: '06:00',
      checkOut: '08:30',
      source: 'qr',
      note: 'QR Clock Out (Under 4h worked -> Absent)',
    },
    {
      empCode: 'EMP-101',
      date: '2026-11-30',
      status: 'Present',
      checkIn: '05:58',
      workedHours: 0,
      otHours: 0,
      source: 'qr',
      note: 'QR Clock In (Main Office Entrance · Active shift)',
    },
    {
      empCode: 'EMP-102',
      date: '2026-11-27',
      status: 'Present',
      checkIn: '14:30',
      checkOut: '00:00',
      source: 'qr',
      note: 'QR Clock Out (Mumbai Support Floor)',
    },
    {
      empCode: 'EMP-102',
      date: '2026-11-29',
      status: 'Half Day',
      checkIn: '14:30',
      checkOut: '20:00',
      source: 'qr',
      note: 'QR Clock Out (Mumbai Support Floor · Half Day)',
    },
    {
      empCode: 'EMP-102',
      date: '2026-11-30',
      status: 'Present',
      checkIn: '14:25',
      workedHours: 0,
      otHours: 0,
      source: 'qr',
      note: 'QR Clock In (Mumbai Support Floor · Active shift)',
    },
    {
      empCode: 'EMP-103',
      date: '2026-11-27',
      status: 'Present',
      checkIn: '23:00',
      checkOut: '07:30',
      source: 'qr',
      note: 'QR Clock Out (Pune Night Ops Gate)',
    },
    {
      empCode: 'EMP-103',
      date: '2026-11-30',
      status: 'Present',
      checkIn: '22:55',
      checkOut: '06:00',
      source: 'qr',
      note: 'QR Clock Out (Pune Night Ops Gate)',
    },
    {
      empCode: 'EMP-104',
      date: '2026-11-28',
      status: 'Half Day',
      checkIn: '06:00',
      checkOut: '11:00',
      source: 'qr',
      note: 'QR Clock Out (Main Office Entrance · Half Day)',
    },
    {
      empCode: 'EMP-104',
      date: '2026-11-30',
      status: 'Present',
      checkIn: '06:00',
      checkOut: '14:30',
      source: 'qr',
      note: 'QR Clock Out (Main Office Entrance · 0h 30m OT vs 8h custom)',
    },
    {
      empCode: 'EMP-105',
      date: '2026-11-28',
      status: 'Absent',
      checkIn: '14:30',
      checkOut: '17:45',
      source: 'qr',
      note: 'QR Clock Out (Under 4h worked -> Absent)',
    },
    {
      empCode: 'EMP-106',
      date: '2026-11-28',
      status: 'Leave',
      workedHours: 0,
      otHours: 0,
      source: 'leave',
      note: 'Paid Leave: Out of station family trip',
    },
    {
      empCode: 'EMP-106',
      date: '2026-11-29',
      status: 'Week Off',
      workedHours: 0,
      otHours: 0,
      source: 'admin',
      note: 'Weekly off',
    },
    {
      empCode: 'EMP-106',
      date: '2026-11-30',
      status: 'Leave',
      workedHours: 0,
      otHours: 0,
      source: 'leave',
      note: 'Paid Leave: Out of station family trip',
    },
  ];

  return tracked.map((item) => {
    const emp = empByCode.get(item.empCode);
    const targetHours = emp?.customWorkHours ?? 8.5;
    const worked =
      item.workedHours !== undefined
        ? item.workedHours
        : item.checkIn && item.checkOut
        ? calculateWorkedFromTimes(item.checkIn, item.checkOut)
        : 0;
    const ot =
      item.otHours !== undefined
        ? item.otHours
        : item.status === 'Present' && item.checkOut
        ? calculateOtHours(worked, targetHours, false)
        : 0;

    return {
      id: `${DEMO_ADMIN_ID}__${item.empCode}-${item.date}`,
      ownerAdminId: DEMO_ADMIN_ID,
      ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, item.empCode),
      empCode: item.empCode,
      date: item.date,
      status: item.status,
      shift: emp?.shift ?? 'Shift A',
      targetHours,
      checkIn: item.checkIn,
      checkOut: item.checkOut,
      workedHours: worked,
      otHours: ot,
      source: item.source,
      note: item.note,
    };
  });
}

export const INITIAL_ATTENDANCE: DailyAttendanceEntry[] = buildInitialAttendance();

export const INITIAL_LEAVE_REQUESTS: LeaveRequestItem[] = [
  {
    id: `lv-${DEMO_ADMIN_ID}-1`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-101'),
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
    id: `lv-${DEMO_ADMIN_ID}-2`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-102'),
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
    id: `lv-${DEMO_ADMIN_ID}-3`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-104'),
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
    id: `lv-${DEMO_ADMIN_ID}-4`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-103'),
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
    id: `lv-${DEMO_ADMIN_ID}-5`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-106'),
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
    id: `qr-${DEMO_ADMIN_ID}-main`,
    ownerAdminId: DEMO_ADMIN_ID,
    code: 'ATTENDPRO:STATION:DEMO-ADMIN-MAIN-GATE',
    label: 'Main Office Entrance',
    location: 'Bengaluru HQ · Ground Floor',
    createdAt: '2026-11-01',
  },
  {
    id: `qr-${DEMO_ADMIN_ID}-mumbai`,
    ownerAdminId: DEMO_ADMIN_ID,
    code: 'ATTENDPRO:STATION:DEMO-ADMIN-MUMBAI-HUB',
    label: 'Mumbai Support Floor',
    location: 'Mumbai Hub · Reception',
    createdAt: '2026-11-05',
  },
  {
    id: `qr-${DEMO_ADMIN_ID}-pune`,
    ownerAdminId: DEMO_ADMIN_ID,
    code: 'ATTENDPRO:STATION:DEMO-ADMIN-PUNE-TECH',
    label: 'Pune Night Ops Gate',
    location: 'Pune Tech Center · Bay 2',
    createdAt: '2026-11-10',
  },
];

export const INITIAL_LIVE_SCANS: LiveScanEvent[] = [
  {
    id: `sc-${DEMO_ADMIN_ID}-1`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-101'),
    empCode: 'EMP-101',
    empName: 'Aarav Sharma',
    department: 'Operations',
    shift: 'Shift A',
    action: 'Clock In',
    time24Ist: '05:58',
    date: '2026-11-30',
    stationLabel: 'Main Office Entrance',
    statusResult: 'Present',
  },
  {
    id: `sc-${DEMO_ADMIN_ID}-2`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-104'),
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
    statusResult: 'Present',
  },
  {
    id: `sc-${DEMO_ADMIN_ID}-3`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-102'),
    empCode: 'EMP-102',
    empName: 'Priya Nair',
    department: 'Support',
    shift: 'Shift B',
    action: 'Clock In',
    time24Ist: '14:25',
    date: '2026-11-30',
    stationLabel: 'Mumbai Support Floor',
    statusResult: 'Present',
  },
  {
    id: `sc-${DEMO_ADMIN_ID}-4`,
    ownerAdminId: DEMO_ADMIN_ID,
    ownerEmpKey: makeOwnerEmpKey(DEMO_ADMIN_ID, 'EMP-101'),
    empCode: 'EMP-101',
    empName: 'Aarav Sharma',
    department: 'Operations',
    shift: 'Shift A',
    action: 'Clock Out',
    time24Ist: '11:30',
    date: '2026-11-28',
    stationLabel: 'Main Office Entrance',
    workedHours: 5.5,
    otHours: 0,
    statusResult: 'Half Day',
  },
];
