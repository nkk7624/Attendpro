export type AppRoute =
  | 'landing'
  | 'admin-dashboard'
  | 'admin-employees'
  | 'admin-calendar'
  | 'admin-leave'
  | 'admin-reports'
  | 'admin-qr'
  | 'admin-settings'
  | 'employee-portal'
  | 'signin';

export type UserRole = 'admin' | 'employee';

export interface AdminSession {
  adminId: string;
  name: string;
  companyName: string;
}

export interface AdminAccount {
  adminId: string;
  name: string;
  companyName: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
}

export interface EmployeeSession {
  empId: string;
  empCode: string;
  name: string;
  ownerAdminId: string;
  employeeDocId: string;
  signedInAt: string;
}

export interface EmployeeAccount {
  empId: string;
  empCode: string;
  ownerAdminId: string;
  employeeDocId: string;
  name: string;
  passwordSalt: string;
  passwordHash: string;
  passwordDigest: string;
  createdAt: string;
}

export type ShiftCode = 'Shift A' | 'Shift B' | 'Shift C' | 'Custom';

export type DayAttendanceStatus = 'Present' | 'Half Day' | 'Absent' | 'Week Off' | 'Leave';

export interface ShiftDefinition {
  code: ShiftCode;
  name: string;
  timeLabelIst: string;
  startTime: string; // 24h HH:MM
  endTime: string;   // 24h HH:MM
  defaultHours: number;
  overnight: boolean;
}

export interface NextShiftOverride {
  effectiveDate: string; // YYYY-MM-DD (e.g. tomorrow IST)
  shift: ShiftCode;
  shiftStart: string; // HH:MM 24h IST
  shiftEnd: string;   // HH:MM 24h IST
  customWorkHours: number;
  note?: string;
  updatedAt?: string;
}

export interface EmployeeProfile {
  id: string;
  ownerAdminId: string;
  ownerEmpKey: string; // `${ownerAdminId}__${empCode}`
  empCode: string;
  name: string;
  initials: string;
  email: string;
  phone: string;
  designation: string;
  department: string;
  location: string;
  joiningDate: string;
  status: 'Active' | 'On Leave' | 'Inactive';
  avatarUrl?: string;
  shift: ShiftCode;
  shiftStart: string; // HH:MM 24h IST
  shiftEnd: string;   // HH:MM 24h IST
  customWorkHours: number; // customizable daily standard hours (e.g. 8.5, 7.0, 8.0)
  weekOffDays: number[];   // 0 = Sun .. 6 = Sat
  leaveBalances: {
    paid: number;
    sick: number;
    casual: number;
  };
  dailyRate?: number;        // Per-day pay rate in INR
  otHourlyRate?: number;     // Overtime pay rate per hour in INR
  payrollSharedMonths?: string[]; // YYYY-MM months shared with the employee
  nextShiftOverride?: NextShiftOverride; // Scheduled shift change for next day / upcoming date
  autoShiftOnQr?: boolean;   // Auto-fetch shift based on QR Clock-In IST time (defaults true)
}

export interface DailyAttendanceEntry {
  id: string;
  ownerAdminId: string;
  ownerEmpKey: string;
  empCode: string;
  date: string; // YYYY-MM-DD
  status: DayAttendanceStatus;
  shift: ShiftCode;
  targetHours: number;
  checkIn?: string;  // HH:MM 24h IST
  checkOut?: string; // HH:MM 24h IST
  workedHours: number;
  otHours: number;
  otManualOverride?: boolean;
  source?: 'qr' | 'admin' | 'leave' | 'seed';
  note?: string;
}

export interface LeaveRequestItem {
  id: string;
  ownerAdminId: string;
  ownerEmpKey: string;
  empCode: string;
  empName: string;
  department: string;
  leaveType: 'Paid Leave' | 'Sick Leave' | 'Casual Leave';
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  days: number;
  reason: string;
  status: 'Pending' | 'Approved' | 'Declined';
  appliedOn: string;
}

export interface QrStation {
  id: string;
  ownerAdminId: string;
  code: string;     // e.g. ATTENDPRO:STATION:ADMIN-MAIN
  label: string;    // e.g. Main Office Entrance
  location: string; // e.g. Bengaluru HQ
  createdAt: string;
}

export interface LiveScanEvent {
  id: string;
  ownerAdminId: string;
  ownerEmpKey: string;
  empCode: string;
  empName: string;
  department: string;
  shift: ShiftCode;
  action: 'Clock In' | 'Clock Out';
  time24Ist: string;
  date: string;
  stationLabel: string;
  workedHours?: number;
  otHours?: number;
  statusResult?: DayAttendanceStatus;
}

export interface OrganizationSettings {
  ownerAdminId: string;
  companyName: string;
  timezone: string;
  adminName: string;
  adminEmail: string;
  defaultWeekOffDays: number[];
}
