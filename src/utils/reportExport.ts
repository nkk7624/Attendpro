import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { DailyAttendanceEntry, EmployeeProfile, OrganizationSettings } from '../types/attendpro';
import {
  calculateOtHours,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIsoWeekday,
  getIstNowString,
  getIstTodayIso,
  getMonthLabel,
} from './shiftEngine';

export interface EmployeeMonthlySummaryRow {
  emp: EmployeeProfile;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  weekOffDays: number;
  leaveDays: number;
  totalDays: number;
  dailyTargetHours: number;
  regularHours: number;
  otHours: number;
  totalWorkedHours: number;
  payableDays: number;
  dailyRate: number;
  otHourlyRate: number;
  basePay: number;
  otPay: number;
  totalEarning: number;
  entries: DailyAttendanceEntry[];
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

export function formatPdfRs(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

function hasTrackedTime(d: DailyAttendanceEntry): boolean {
  return (
    d.status === 'Present' ||
    d.status === 'Half Day' ||
    (d.status === 'Absent' && (Boolean(d.checkIn) || d.workedHours > 0))
  );
}

export function buildEmployeeMonthlySummaryRow(
  emp: EmployeeProfile,
  rawEntries: DailyAttendanceEntry[]
): EmployeeMonthlySummaryRow {
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let weekOffDays = 0;
  let leaveDays = 0;
  let regularHours = 0;
  let otHours = 0;
  let totalWorkedHours = 0;

  const normalizedEntries = rawEntries.map((entry) => {
    const weekday = getIsoWeekday(entry.date);
    const isWo = emp.weekOffDays.includes(weekday);
    const targetHours = entry.targetHours > 0 ? entry.targetHours : emp.customWorkHours;

    if (entry.status === 'Present') {
      presentDays++;
      const worked = Math.max(0, Number(entry.workedHours) || 0);
      const ot =
        entry.otManualOverride || entry.source === 'qr'
          ? Math.max(0, Number(entry.otHours) || 0)
          : calculateOtHours(worked, targetHours, isWo);
      const reg = Math.max(0, Math.round((worked - ot) * 100) / 100);
      totalWorkedHours += worked;
      otHours += ot;
      regularHours += reg;
      return { ...entry, targetHours, workedHours: worked, otHours: ot };
    }
    if (entry.status === 'Half Day') {
      halfDays++;
      const worked = Math.max(0, Number(entry.workedHours) || 0);
      totalWorkedHours += worked;
      regularHours += worked;
      return { ...entry, targetHours, workedHours: worked, otHours: 0 };
    }
    if (entry.status === 'Absent') {
      absentDays++;
      const worked = Math.max(0, Number(entry.workedHours) || 0);
      if (worked > 0) {
        totalWorkedHours += worked;
        regularHours += worked;
      }
      return { ...entry, targetHours, workedHours: worked, otHours: 0 };
    }
    if (entry.status === 'Week Off') weekOffDays++;
    if (entry.status === 'Leave') leaveDays++;
    return { ...entry, targetHours, workedHours: 0, otHours: 0 };
  });

  const roundedReg = Math.round(regularHours * 100) / 100;
  const roundedOt = Math.round(otHours * 100) / 100;
  const roundedWorked = Math.round(totalWorkedHours * 100) / 100;

  const payableDays = Math.round((presentDays + halfDays * 0.5) * 100) / 100;
  const dailyRate = Math.max(0, Number(emp.dailyRate) || 0);
  const otHourlyRate = Math.max(0, Number(emp.otHourlyRate) || 0);
  const basePay = Math.round(payableDays * dailyRate * 100) / 100;
  const otPay = Math.round(roundedOt * otHourlyRate * 100) / 100;
  const totalEarning = Math.round((basePay + otPay) * 100) / 100;

  return {
    emp,
    presentDays,
    halfDays,
    absentDays,
    weekOffDays,
    leaveDays,
    totalDays: normalizedEntries.length,
    dailyTargetHours: emp.customWorkHours,
    regularHours: roundedReg,
    otHours: roundedOt,
    totalWorkedHours: roundedWorked,
    payableDays,
    dailyRate,
    otHourlyRate,
    basePay,
    otPay,
    totalEarning,
    entries: normalizedEntries,
  };
}

export function buildAllEmployeesMonthlySummary(
  employees: EmployeeProfile[],
  yearMonth: string,
  getMonthEntriesForEmployee: (empCode: string, ym: string) => DailyAttendanceEntry[]
): EmployeeMonthlySummaryRow[] {
  return employees.map((emp) =>
    buildEmployeeMonthlySummaryRow(emp, getMonthEntriesForEmployee(emp.empCode, yearMonth))
  );
}

export function computeSummaryTotals(rows: EmployeeMonthlySummaryRow[]) {
  return rows.reduce(
    (acc, r) => {
      acc.presentDays += r.presentDays;
      acc.halfDays += r.halfDays;
      acc.absentDays += r.absentDays;
      acc.weekOffDays += r.weekOffDays;
      acc.leaveDays += r.leaveDays;
      acc.payableDays = Math.round((acc.payableDays + r.payableDays) * 100) / 100;
      acc.regularHours = Math.round((acc.regularHours + r.regularHours) * 100) / 100;
      acc.otHours = Math.round((acc.otHours + r.otHours) * 100) / 100;
      acc.totalWorkedHours = Math.round((acc.totalWorkedHours + r.totalWorkedHours) * 100) / 100;
      acc.basePay = Math.round((acc.basePay + r.basePay) * 100) / 100;
      acc.otPay = Math.round((acc.otPay + r.otPay) * 100) / 100;
      acc.totalEarning = Math.round((acc.totalEarning + r.totalEarning) * 100) / 100;
      return acc;
    },
    {
      presentDays: 0,
      halfDays: 0,
      absentDays: 0,
      weekOffDays: 0,
      leaveDays: 0,
      payableDays: 0,
      regularHours: 0,
      otHours: 0,
      totalWorkedHours: 0,
      basePay: 0,
      otPay: 0,
      totalEarning: 0,
    }
  );
}

export function getTopOvertimeEmployees(
  rows: EmployeeMonthlySummaryRow[],
  limit = 3
): EmployeeMonthlySummaryRow[] {
  return [...rows]
    .filter((r) => r.otHours > 0)
    .sort((a, b) => {
      if (b.otHours !== a.otHours) return b.otHours - a.otHours;
      return b.totalWorkedHours - a.totalWorkedHours;
    })
    .slice(0, limit);
}

export function buildPayslipShareText(
  row: EmployeeMonthlySummaryRow,
  yearMonth: string,
  orgSettings: OrganizationSettings
): string {
  const monthLabel = getMonthLabel(yearMonth);
  return [
    `${orgSettings.companyName} — Monthly Payslip (${monthLabel})`,
    `Employee: ${row.emp.name} (${row.emp.empCode})`,
    `Department: ${row.emp.department} | Shift: ${row.emp.shift} (${formatTime12Ist(row.emp.shiftStart)}-${formatTime12Ist(row.emp.shiftEnd)} IST)`,
    `Attendance: ${row.presentDays} Present, ${row.halfDays} Half Day, ${row.absentDays} Absent (Payable Days: ${row.payableDays})`,
    `Work Hours: ${formatHoursLabel(row.totalWorkedHours)} (${row.totalWorkedHours.toFixed(2)}h) | OT Hours: +${formatHoursLabel(row.otHours)} (${row.otHours.toFixed(2)}h)`,
    `Base Pay: ${row.payableDays} days x ${formatInr(row.dailyRate)}/day = ${formatInr(row.basePay)}`,
    `OT Pay: ${row.otHours.toFixed(2)} hrs x ${formatInr(row.otHourlyRate)}/hr = ${formatInr(row.otPay)}`,
    `Total Monthly Earning: ${formatInr(row.totalEarning)}`,
  ].join('\n');
}

export function exportAllEmployeesPdf(
  rows: EmployeeMonthlySummaryRow[],
  yearMonth: string,
  orgSettings: OrganizationSettings,
  includeDailyBreakdown = false
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const monthLabel = getMonthLabel(yearMonth);
  const generatedAt = `${formatShortDate(getIstTodayIso())} · ${getIstNowString()}`;
  const totals = computeSummaryTotals(rows);

  // Header
  doc.setFillColor(9, 20, 38); // #091426
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`${orgSettings.companyName} — Attendance, OT & Payroll Report`, 32, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(`Month: ${monthLabel}   |   Timezone: ${orgSettings.timezone}   |   Generated: ${generatedAt}`, 32, 47);

  // KPI strip
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  const kpiText = `Employees: ${rows.length}   •   Present: ${totals.presentDays}   •   Half Day: ${totals.halfDays}   •   Worked: ${formatHoursLabel(totals.totalWorkedHours)}   •   OT: ${formatHoursLabel(totals.otHours)}   •   Total Payroll: ${formatPdfRs(totals.totalEarning)}`;
  doc.text(kpiText, 32, 86);

  const bodyRows = rows.map((r) => [
    r.emp.empCode,
    r.emp.name,
    `${r.emp.shift}`,
    String(r.presentDays),
    String(r.halfDays),
    String(r.absentDays),
    `${r.payableDays}`,
    `${formatHoursLabel(r.totalWorkedHours)}\n(${r.totalWorkedHours.toFixed(2)}h)`,
    `${formatHoursLabel(r.otHours)}\n(${r.otHours.toFixed(2)}h)`,
    formatPdfRs(r.dailyRate),
    formatPdfRs(r.basePay),
    formatPdfRs(r.otHourlyRate),
    formatPdfRs(r.otPay),
    formatPdfRs(r.totalEarning),
  ]);

  bodyRows.push([
    'TOTAL',
    `${rows.length} Employees`,
    '—',
    String(totals.presentDays),
    String(totals.halfDays),
    String(totals.absentDays),
    `${totals.payableDays}`,
    `${formatHoursLabel(totals.totalWorkedHours)}`,
    `${formatHoursLabel(totals.otHours)}`,
    '—',
    formatPdfRs(totals.basePay),
    '—',
    formatPdfRs(totals.otPay),
    formatPdfRs(totals.totalEarning),
  ]);

  autoTable(doc, {
    startY: 100,
    margin: { left: 28, right: 28 },
    head: [
      [
        'Emp ID',
        'Employee Name',
        'Shift',
        'Present',
        'Half',
        'Absent',
        'Pay Days',
        'Worked Hrs',
        'OT Hours',
        'Day Rate',
        'Base Pay',
        'OT/Hr',
        'OT Pay',
        'Total Earning',
      ],
    ],
    body: bodyRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 4,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [0, 81, 213],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right', fontStyle: 'bold' },
      8: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
      9: { halign: 'right' },
      10: { halign: 'right' },
      11: { halign: 'right' },
      12: { halign: 'right' },
      13: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
    },
    didParseCell: (data) => {
      if (data.row.index === bodyRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  if (includeDailyBreakdown) {
    for (const r of rows) {
      doc.addPage('a4', 'landscape');
      doc.setFillColor(9, 20, 38);
      doc.rect(0, 0, doc.internal.pageSize.getWidth(), 52, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text(`${r.emp.empCode} — ${r.emp.name} (${monthLabel})`, 32, 24);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(203, 213, 225);
      doc.text(
        `${r.emp.department}  |  ${r.emp.shift} (${formatTime12Ist(r.emp.shiftStart)}–${formatTime12Ist(r.emp.shiftEnd)} IST)  |  Worked: ${formatHoursLabel(r.totalWorkedHours)}  |  OT: ${formatHoursLabel(r.otHours)}  |  Earning: ${formatPdfRs(r.totalEarning)}`,
        32,
        40
      );

      const dayRows = r.entries.map((d) => {
        const timed = hasTrackedTime(d);
        return [
          formatShortDate(d.date),
          d.status,
          d.shift,
          timed ? formatTime12Ist(d.checkIn) : '—',
          timed ? formatTime12Ist(d.checkOut) : '—',
          formatHoursLabel(d.targetHours),
          timed ? `${formatHoursLabel(d.workedHours)} (${d.workedHours.toFixed(2)}h)` : '0h 00m',
          d.otHours > 0 ? `+${formatHoursLabel(d.otHours)} (${d.otHours.toFixed(2)}h)` : '0h 00m',
          d.note || '—',
        ];
      });

      autoTable(doc, {
        startY: 66,
        margin: { left: 32, right: 32 },
        head: [['Date', 'Status', 'Shift', 'Check In (IST)', 'Check Out (IST)', 'Target', 'Worked', 'OT Time', 'Note']],
        body: dayRows,
        theme: 'grid',
        styles: { fontSize: 8, cellPadding: 4, lineColor: [226, 232, 240], lineWidth: 0.5 },
        headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
      });
    }
  }

  doc.save(`AttendPro_Report_Payroll_${yearMonth}.pdf`);
}

export function exportPayrollPdf(
  rows: EmployeeMonthlySummaryRow[],
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const monthLabel = getMonthLabel(yearMonth);
  const generatedAt = `${formatShortDate(getIstTodayIso())} · ${getIstNowString()}`;
  const totals = computeSummaryTotals(rows);

  doc.setFillColor(9, 20, 38);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(`${orgSettings.companyName} — Monthly Payroll Statement`, 32, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(`Month: ${monthLabel}   |   Currency: INR   |   Generated: ${generatedAt}`, 32, 47);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Employees: ${rows.length}   •   Total Payable Days: ${totals.payableDays}   •   Total Worked: ${formatHoursLabel(totals.totalWorkedHours)}   •   Total OT: ${formatHoursLabel(totals.otHours)}   •   Base Pay: ${formatPdfRs(totals.basePay)}   •   OT Pay: ${formatPdfRs(totals.otPay)}   •   Net Payroll: ${formatPdfRs(totals.totalEarning)}`,
    32,
    86
  );

  const bodyRows = rows.map((r) => [
    r.emp.empCode,
    r.emp.name,
    r.emp.department,
    `${r.emp.shift}`,
    String(r.presentDays),
    String(r.halfDays),
    `${r.payableDays}`,
    formatPdfRs(r.dailyRate),
    formatPdfRs(r.basePay),
    `${r.otHours.toFixed(2)}h`,
    formatPdfRs(r.otHourlyRate),
    formatPdfRs(r.otPay),
    formatPdfRs(r.totalEarning),
  ]);

  bodyRows.push([
    'TOTAL',
    `${rows.length} Employees`,
    '—',
    '—',
    String(totals.presentDays),
    String(totals.halfDays),
    `${totals.payableDays}`,
    '—',
    formatPdfRs(totals.basePay),
    `${totals.otHours.toFixed(2)}h`,
    '—',
    formatPdfRs(totals.otPay),
    formatPdfRs(totals.totalEarning),
  ]);

  autoTable(doc, {
    startY: 100,
    margin: { left: 32, right: 32 },
    head: [
      [
        'Emp ID',
        'Employee Name',
        'Department',
        'Shift',
        'Present',
        'Half Day',
        'Payable Days',
        'Per-Day Rate',
        'Base Pay',
        'OT Hours',
        'OT Rate/Hr',
        'OT Pay',
        'Total Earning',
      ],
    ],
    body: bodyRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 4.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [4, 120, 87],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right', textColor: [180, 83, 9] },
      10: { halign: 'right' },
      11: { halign: 'right' },
      12: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87] },
    },
    didParseCell: (data) => {
      if (data.row.index === bodyRows.length - 1) {
        data.cell.styles.fillColor = [236, 253, 245];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  doc.save(`AttendPro_Payroll_${yearMonth}.pdf`);
}

export function exportAllEmployeesExcel(
  rows: EmployeeMonthlySummaryRow[],
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const monthLabel = getMonthLabel(yearMonth);
  const totals = computeSummaryTotals(rows);

  const summarySheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — Monthly Attendance, OT & Payroll Report (${monthLabel})`],
    [`Timezone: ${orgSettings.timezone}`, `Generated: ${formatShortDate(getIstTodayIso())} ${getIstNowString()}`],
    [],
    [
      'Employee ID',
      'Employee Name',
      'Department',
      'Designation',
      'Location',
      'Assigned Shift',
      'Shift Timing (IST)',
      'Daily Target Hours',
      'Present Days',
      'Half Days',
      'Absent Days',
      'Week Off Days',
      'Leave Days',
      'Payable Days',
      'Regular Hours (Decimal)',
      'OT Hours (Decimal)',
      'Total Worked Hours (Decimal)',
      'Per-Day Rate (INR)',
      'Base Pay (INR)',
      'OT Rate/Hr (INR)',
      'OT Pay (INR)',
      'Total Monthly Earning (INR)',
    ],
  ];

  for (const r of rows) {
    summarySheetData.push([
      r.emp.empCode,
      r.emp.name,
      r.emp.department,
      r.emp.designation,
      r.emp.location,
      r.emp.shift,
      `${formatTime12Ist(r.emp.shiftStart)} - ${formatTime12Ist(r.emp.shiftEnd)}`,
      r.dailyTargetHours,
      r.presentDays,
      r.halfDays,
      r.absentDays,
      r.weekOffDays,
      r.leaveDays,
      r.payableDays,
      r.regularHours,
      r.otHours,
      r.totalWorkedHours,
      r.dailyRate,
      r.basePay,
      r.otHourlyRate,
      r.otPay,
      r.totalEarning,
    ]);
  }

  summarySheetData.push([
    'TOTAL',
    `${rows.length} Employees`,
    '',
    '',
    '',
    '',
    '',
    '',
    totals.presentDays,
    totals.halfDays,
    totals.absentDays,
    totals.weekOffDays,
    totals.leaveDays,
    totals.payableDays,
    totals.regularHours,
    totals.otHours,
    totals.totalWorkedHours,
    '',
    totals.basePay,
    '',
    totals.otPay,
    totals.totalEarning,
  ]);

  const payrollSheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — Monthly Payroll Statement (${monthLabel})`],
    [`Formula: Payable Days = Present + (0.5 * Half Day) | Total Earning = (Payable Days * Per-Day Rate) + (OT Hours * OT Rate/Hr)`],
    [],
    [
      'Employee ID',
      'Employee Name',
      'Department',
      'Shift',
      'Present Days',
      'Half Days',
      'Payable Days',
      'Per-Day Rate (INR)',
      'Base Pay (INR)',
      'OT Hours',
      'OT Rate/Hr (INR)',
      'OT Pay (INR)',
      'Total Earning (INR)',
    ],
  ];

  for (const r of rows) {
    payrollSheetData.push([
      r.emp.empCode,
      r.emp.name,
      r.emp.department,
      r.emp.shift,
      r.presentDays,
      r.halfDays,
      r.payableDays,
      r.dailyRate,
      r.basePay,
      r.otHours,
      r.otHourlyRate,
      r.otPay,
      r.totalEarning,
    ]);
  }

  payrollSheetData.push([
    'TOTAL',
    `${rows.length} Employees`,
    '',
    '',
    totals.presentDays,
    totals.halfDays,
    totals.payableDays,
    '',
    totals.basePay,
    totals.otHours,
    '',
    totals.otPay,
    totals.totalEarning,
  ]);

  const dailySheetData: (string | number)[][] = [
    [
      'Employee ID',
      'Employee Name',
      'Department',
      'Date',
      'Status',
      'Shift',
      'Check In (IST)',
      'Check Out (IST)',
      'Daily Target Hours',
      'Worked Hours',
      'OT Hours',
      'Note',
    ],
  ];

  for (const r of rows) {
    for (const d of r.entries) {
      const timed = hasTrackedTime(d);
      dailySheetData.push([
        r.emp.empCode,
        r.emp.name,
        r.emp.department,
        d.date,
        d.status,
        d.shift,
        timed ? formatTime12Ist(d.checkIn) : '',
        timed ? formatTime12Ist(d.checkOut) : '',
        d.targetHours,
        timed ? d.workedHours : 0,
        d.otHours,
        d.note || '',
      ]);
    }
  }

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
  wsSummary['!cols'] = [
    { wch: 13 },
    { wch: 20 },
    { wch: 18 },
    { wch: 22 },
    { wch: 16 },
    { wch: 10 },
    { wch: 22 },
    { wch: 16 },
    { wch: 12 },
    { wch: 11 },
    { wch: 12 },
    { wch: 13 },
    { wch: 11 },
    { wch: 13 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Monthly Summary');

  const wsPayroll = XLSX.utils.aoa_to_sheet(payrollSheetData);
  wsPayroll['!cols'] = [
    { wch: 13 },
    { wch: 20 },
    { wch: 18 },
    { wch: 10 },
    { wch: 13 },
    { wch: 11 },
    { wch: 13 },
    { wch: 17 },
    { wch: 16 },
    { wch: 12 },
    { wch: 16 },
    { wch: 15 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPayroll, 'Payroll Summary');

  const wsDaily = XLSX.utils.aoa_to_sheet(dailySheetData);
  wsDaily['!cols'] = [
    { wch: 13 },
    { wch: 20 },
    { wch: 18 },
    { wch: 12 },
    { wch: 11 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 13 },
    { wch: 11 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Breakdown');

  XLSX.writeFile(wb, `AttendPro_Report_Payroll_${yearMonth}.xlsx`);
}

export function exportPayrollExcel(
  rows: EmployeeMonthlySummaryRow[],
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const monthLabel = getMonthLabel(yearMonth);
  const totals = computeSummaryTotals(rows);

  const payrollSheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — Monthly Payroll Statement (${monthLabel})`],
    [`Timezone: ${orgSettings.timezone}`, `Generated: ${formatShortDate(getIstTodayIso())} ${getIstNowString()}`],
    [],
    [
      'Employee ID',
      'Employee Name',
      'Department',
      'Designation',
      'Shift',
      'Present Days',
      'Half Days',
      'Absent Days',
      'Payable Days',
      'Total Worked Hrs',
      'OT Hours',
      'Per-Day Rate (INR)',
      'Base Pay (INR)',
      'OT Rate/Hr (INR)',
      'OT Pay (INR)',
      'Total Earning (INR)',
    ],
  ];

  for (const r of rows) {
    payrollSheetData.push([
      r.emp.empCode,
      r.emp.name,
      r.emp.department,
      r.emp.designation,
      r.emp.shift,
      r.presentDays,
      r.halfDays,
      r.absentDays,
      r.payableDays,
      r.totalWorkedHours,
      r.otHours,
      r.dailyRate,
      r.basePay,
      r.otHourlyRate,
      r.otPay,
      r.totalEarning,
    ]);
  }

  payrollSheetData.push([
    'TOTAL',
    `${rows.length} Employees`,
    '',
    '',
    '',
    totals.presentDays,
    totals.halfDays,
    totals.absentDays,
    totals.payableDays,
    totals.totalWorkedHours,
    totals.otHours,
    '',
    totals.basePay,
    '',
    totals.otPay,
    totals.totalEarning,
  ]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(payrollSheetData);
  ws['!cols'] = [
    { wch: 13 },
    { wch: 20 },
    { wch: 18 },
    { wch: 22 },
    { wch: 10 },
    { wch: 12 },
    { wch: 11 },
    { wch: 12 },
    { wch: 13 },
    { wch: 16 },
    { wch: 12 },
    { wch: 17 },
    { wch: 15 },
    { wch: 16 },
    { wch: 15 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Payroll');
  XLSX.writeFile(wb, `AttendPro_Payroll_${yearMonth}.xlsx`);
}

export function exportEmployeePayslipPdf(
  row: EmployeeMonthlySummaryRow,
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const monthLabel = getMonthLabel(yearMonth);
  const generatedAt = `${formatShortDate(getIstTodayIso())} · ${getIstNowString()}`;

  doc.setFillColor(9, 20, 38);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 72, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(`${orgSettings.companyName} — Employee Payslip`, 36, 30);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(`Salary & Overtime Statement for ${monthLabel}   |   Generated: ${generatedAt}`, 36, 52);

  // Employee Details
  autoTable(doc, {
    startY: 92,
    margin: { left: 36, right: 36 },
    head: [['Employee Information', 'Work & Shift Summary']],
    body: [
      [
        `Name: ${row.emp.name}\nEmployee ID: ${row.emp.empCode}\nDepartment: ${row.emp.department}\nDesignation: ${row.emp.designation}`,
        `Shift: ${row.emp.shift} (${formatTime12Ist(row.emp.shiftStart)} - ${formatTime12Ist(row.emp.shiftEnd)} IST)\nDaily Target: ${formatHoursLabel(row.dailyTargetHours)}\nWorked Hours: ${formatHoursLabel(row.totalWorkedHours)} (${row.totalWorkedHours.toFixed(2)}h)\nOvertime (OT): +${formatHoursLabel(row.otHours)} (${row.otHours.toFixed(2)}h)`,
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 8, textColor: [15, 23, 42] },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
  });

  const afterInfoY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 200;

  // Earnings Breakdown
  autoTable(doc, {
    startY: afterInfoY + 18,
    margin: { left: 36, right: 36 },
    head: [['Earnings Component', 'Quantity / Units', 'Rate (INR)', 'Amount (INR)']],
    body: [
      [
        'Present Days Pay',
        `${row.presentDays} days`,
        `${formatPdfRs(row.dailyRate)} / day`,
        formatPdfRs(Math.round(row.presentDays * row.dailyRate * 100) / 100),
      ],
      [
        'Half Days Pay (0.5x)',
        `${row.halfDays} days (${row.halfDays * 0.5} payable)`,
        `${formatPdfRs(row.dailyRate)} / day`,
        formatPdfRs(Math.round(row.halfDays * 0.5 * row.dailyRate * 100) / 100),
      ],
      [
        'Overtime (OT) Earnings',
        `${row.otHours.toFixed(2)} hrs (${formatHoursLabel(row.otHours)})`,
        `${formatPdfRs(row.otHourlyRate)} / hr`,
        formatPdfRs(row.otPay),
      ],
      [
        'Total Payable Days / Gross Earning',
        `${row.payableDays} days + ${row.otHours.toFixed(2)}h OT`,
        '—',
        formatPdfRs(row.totalEarning),
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 9.5, cellPadding: 7, textColor: [15, 23, 42] },
    headStyles: { fillColor: [0, 81, 213], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.row.index === 3) {
        data.cell.styles.fillColor = [236, 253, 245];
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [4, 120, 87];
      }
    },
  });

  doc.save(`AttendPro_Payslip_${row.emp.empCode}_${yearMonth}.pdf`);
}

export function exportEmployeePayslipExcel(
  row: EmployeeMonthlySummaryRow,
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const monthLabel = getMonthLabel(yearMonth);
  const sheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — Employee Payslip (${monthLabel})`],
    [`Employee: ${row.emp.name} (${row.emp.empCode})`, `Department: ${row.emp.department}`, `Shift: ${row.emp.shift}`],
    [],
    ['Component', 'Units / Quantity', 'Rate (INR)', 'Amount (INR)'],
    ['Present Days Pay', row.presentDays, row.dailyRate, Math.round(row.presentDays * row.dailyRate * 100) / 100],
    ['Half Days Pay (0.5x)', row.halfDays * 0.5, row.dailyRate, Math.round(row.halfDays * 0.5 * row.dailyRate * 100) / 100],
    ['Base Pay Subtotal', row.payableDays, row.dailyRate, row.basePay],
    ['Overtime (OT) Pay', row.otHours, row.otHourlyRate, row.otPay],
    ['Total Monthly Earning (INR)', '', '', row.totalEarning],
    [],
    ['Attendance Summary', `Present: ${row.presentDays}`, `Half Day: ${row.halfDays}`, `Absent: ${row.absentDays}`],
    ['Hours Summary', `Worked: ${row.totalWorkedHours}h`, `Regular: ${row.regularHours}h`, `OT: ${row.otHours}h`],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [{ wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws, `Payslip_${row.emp.empCode}`);
  XLSX.writeFile(wb, `AttendPro_Payslip_${row.emp.empCode}_${yearMonth}.xlsx`);
}

export function exportSingleEmployeePdf(
  row: EmployeeMonthlySummaryRow,
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const monthLabel = getMonthLabel(yearMonth);

  doc.setFillColor(9, 20, 38);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 62, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(`${row.emp.name} (${row.emp.empCode}) — Attendance & OT Report`, 32, 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${orgSettings.companyName}  |  Month: ${monthLabel}  |  ${row.emp.shift} (${formatTime12Ist(row.emp.shiftStart)}–${formatTime12Ist(row.emp.shiftEnd)} IST)  |  Target: ${formatHoursLabel(row.dailyTargetHours)}/day`,
    32,
    46
  );

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `Present: ${row.presentDays}d   •   Half Day: ${row.halfDays}d   •   Absent: ${row.absentDays}d   •   Week Off: ${row.weekOffDays}d   •   Worked: ${formatHoursLabel(row.totalWorkedHours)}   •   OT: ${formatHoursLabel(row.otHours)}   •   Earning: ${formatPdfRs(row.totalEarning)}`,
    32,
    84
  );

  const dayRows = row.entries.map((d) => {
    const timed = hasTrackedTime(d);
    return [
      formatShortDate(d.date),
      d.status,
      d.shift,
      timed ? formatTime12Ist(d.checkIn) : '—',
      timed ? formatTime12Ist(d.checkOut) : '—',
      formatHoursLabel(d.targetHours),
      timed ? `${formatHoursLabel(d.workedHours)} (${d.workedHours.toFixed(2)}h)` : '0h 00m',
      d.otHours > 0 ? `+${formatHoursLabel(d.otHours)} (${d.otHours.toFixed(2)}h)` : '0h 00m',
      d.note || '—',
    ];
  });

  autoTable(doc, {
    startY: 98,
    margin: { left: 32, right: 32 },
    head: [['Date', 'Status', 'Shift', 'Check In (IST)', 'Check Out (IST)', 'Daily Target', 'Worked Hours', 'OT Hours', 'Note']],
    body: dayRows,
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 4.5, lineColor: [226, 232, 240], lineWidth: 0.5 },
    headStyles: { fillColor: [0, 81, 213], textColor: [255, 255, 255], fontStyle: 'bold' },
  });

  doc.save(`AttendPro_${row.emp.empCode}_${yearMonth}.pdf`);
}

export function exportSingleEmployeeExcel(
  row: EmployeeMonthlySummaryRow,
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const monthLabel = getMonthLabel(yearMonth);
  const sheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — ${row.emp.name} (${row.emp.empCode}) Attendance Report`],
    [
      `Month: ${monthLabel}`,
      `Shift: ${row.emp.shift} (${formatTime12Ist(row.emp.shiftStart)}–${formatTime12Ist(row.emp.shiftEnd)} IST)`,
      `Daily Target: ${row.dailyTargetHours}h`,
    ],
    [
      `Present: ${row.presentDays}`,
      `Half Day: ${row.halfDays}`,
      `Absent: ${row.absentDays}`,
      `Week Off: ${row.weekOffDays}`,
      `Leave: ${row.leaveDays}`,
      `Total Worked: ${row.totalWorkedHours}h`,
      `Total OT: ${row.otHours}h`,
      `Total Earning (INR): ${row.totalEarning}`,
    ],
    [],
    ['Date', 'Status', 'Shift', 'Check In (IST)', 'Check Out (IST)', 'Daily Target (hrs)', 'Worked Hours', 'OT Hours', 'Note'],
  ];

  for (const d of row.entries) {
    const timed = hasTrackedTime(d);
    sheetData.push([
      d.date,
      d.status,
      d.shift,
      timed ? formatTime12Ist(d.checkIn) : '',
      timed ? formatTime12Ist(d.checkOut) : '',
      d.targetHours,
      timed ? d.workedHours : 0,
      d.otHours,
      d.note || '',
    ]);
  }

  sheetData.push([
    'TOTAL',
    '',
    '',
    '',
    '',
    '',
    row.totalWorkedHours,
    row.otHours,
    `Present ${row.presentDays}d / Half Day ${row.halfDays}d / Absent ${row.absentDays}d / Total Earning INR ${row.totalEarning}`,
  ]);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 15 },
    { wch: 15 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, row.emp.empCode);
  XLSX.writeFile(wb, `AttendPro_${row.emp.empCode}_${yearMonth}.xlsx`);
}
