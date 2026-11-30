import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { DailyAttendanceEntry, EmployeeProfile, OrganizationSettings } from '../types/attendpro';
import {
  calculateOtHours,
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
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
  entries: DailyAttendanceEntry[];
}

function hasTrackedTime(d: DailyAttendanceEntry): boolean {
  return (
    d.status === 'Present' ||
    d.status === 'Half Day' ||
    (d.status === 'Absent' && (Boolean(d.checkIn) || d.workedHours > 0))
  );
}

export function buildAllEmployeesMonthlySummary(
  employees: EmployeeProfile[],
  yearMonth: string,
  getMonthEntriesForEmployee: (empCode: string, ym: string) => DailyAttendanceEntry[]
): EmployeeMonthlySummaryRow[] {
  return employees.map((emp) => {
    const rawEntries = getMonthEntriesForEmployee(emp.empCode, yearMonth);
    let presentDays = 0;
    let halfDays = 0;
    let absentDays = 0;
    let weekOffDays = 0;
    let leaveDays = 0;
    let regularHours = 0;
    let otHours = 0;
    let totalWorkedHours = 0;

    const normalizedEntries = rawEntries.map((entry) => {
      const weekday = new Date(`${entry.date}T00:00:00`).getDay();
      const isWo = emp.weekOffDays.includes(weekday);
      const targetHours = emp.customWorkHours;

      if (entry.status === 'Present') {
        presentDays++;
        const worked = Math.max(0, Number(entry.workedHours) || 0);
        const ot = entry.otManualOverride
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

    return {
      emp,
      presentDays,
      halfDays,
      absentDays,
      weekOffDays,
      leaveDays,
      totalDays: normalizedEntries.length,
      dailyTargetHours: emp.customWorkHours,
      regularHours: Math.round(regularHours * 100) / 100,
      otHours: Math.round(otHours * 100) / 100,
      totalWorkedHours: Math.round(totalWorkedHours * 100) / 100,
      entries: normalizedEntries,
    };
  });
}

export function computeSummaryTotals(rows: EmployeeMonthlySummaryRow[]) {
  return rows.reduce(
    (acc, r) => {
      acc.presentDays += r.presentDays;
      acc.halfDays += r.halfDays;
      acc.absentDays += r.absentDays;
      acc.weekOffDays += r.weekOffDays;
      acc.leaveDays += r.leaveDays;
      acc.regularHours = Math.round((acc.regularHours + r.regularHours) * 100) / 100;
      acc.otHours = Math.round((acc.otHours + r.otHours) * 100) / 100;
      acc.totalWorkedHours = Math.round((acc.totalWorkedHours + r.totalWorkedHours) * 100) / 100;
      return acc;
    },
    {
      presentDays: 0,
      halfDays: 0,
      absentDays: 0,
      weekOffDays: 0,
      leaveDays: 0,
      regularHours: 0,
      otHours: 0,
      totalWorkedHours: 0,
    }
  );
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
  doc.text(`${orgSettings.companyName} — Attendance & OT Report`, 32, 28);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text(`Month: ${monthLabel}   |   Timezone: ${orgSettings.timezone}   |   Generated: ${generatedAt}`, 32, 47);

  // KPI strip
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  const kpiText = `Employees: ${rows.length}   •   Present: ${totals.presentDays}   •   Half Day: ${totals.halfDays}   •   Absent: ${totals.absentDays}   •   Regular: ${formatHoursLabel(totals.regularHours)}   •   Worked: ${formatHoursLabel(totals.totalWorkedHours)} (${totals.totalWorkedHours.toFixed(2)}h)   •   OT: ${formatHoursLabel(totals.otHours)} (${totals.otHours.toFixed(2)}h)`;
  doc.text(kpiText, 32, 86);

  const bodyRows = rows.map((r) => [
    r.emp.empCode,
    r.emp.name,
    r.emp.department,
    `${r.emp.shift}\n${formatTime12Ist(r.emp.shiftStart)}–${formatTime12Ist(r.emp.shiftEnd)}`,
    `${formatHoursLabel(r.dailyTargetHours)}`,
    String(r.presentDays),
    String(r.halfDays),
    String(r.absentDays),
    String(r.weekOffDays),
    String(r.leaveDays),
    `${formatHoursLabel(r.regularHours)}`,
    `${formatHoursLabel(r.totalWorkedHours)}\n(${r.totalWorkedHours.toFixed(2)}h)`,
    `${formatHoursLabel(r.otHours)}\n(${r.otHours.toFixed(2)}h)`,
  ]);

  bodyRows.push([
    'TOTAL',
    `${rows.length} Employees`,
    '—',
    '—',
    '—',
    String(totals.presentDays),
    String(totals.halfDays),
    String(totals.absentDays),
    String(totals.weekOffDays),
    String(totals.leaveDays),
    `${formatHoursLabel(totals.regularHours)}`,
    `${formatHoursLabel(totals.totalWorkedHours)} (${totals.totalWorkedHours.toFixed(2)}h)`,
    `${formatHoursLabel(totals.otHours)} (${totals.otHours.toFixed(2)}h)`,
  ]);

  autoTable(doc, {
    startY: 100,
    margin: { left: 32, right: 32 },
    head: [
      [
        'Emp ID',
        'Employee Name',
        'Department',
        'Shift (IST)',
        'Target',
        'Present',
        'Half Day',
        'Absent',
        'Week Off',
        'Leave',
        'Regular Hrs',
        'Worked Hrs',
        'OT Hours',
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
      fillColor: [0, 81, 213],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'right' },
      11: { halign: 'right', fontStyle: 'bold' },
      12: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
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
        `${r.emp.department}  |  ${r.emp.shift} (${formatTime12Ist(r.emp.shiftStart)}–${formatTime12Ist(r.emp.shiftEnd)} IST)  |  Target: ${formatHoursLabel(r.dailyTargetHours)}  |  Present: ${r.presentDays}  |  Half Day: ${r.halfDays}  |  Absent: ${r.absentDays}  |  Worked: ${formatHoursLabel(r.totalWorkedHours)}  |  OT: ${formatHoursLabel(r.otHours)}`,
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

  doc.save(`AttendPro_All_Employees_${yearMonth}.pdf`);
}

export function exportAllEmployeesExcel(
  rows: EmployeeMonthlySummaryRow[],
  yearMonth: string,
  orgSettings: OrganizationSettings
) {
  const monthLabel = getMonthLabel(yearMonth);
  const totals = computeSummaryTotals(rows);

  const summarySheetData: (string | number)[][] = [
    [`${orgSettings.companyName} — Monthly Attendance & OT Report (${monthLabel})`],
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
      'Regular Hours (Decimal)',
      'OT Hours (Decimal)',
      'Total Worked Hours (Decimal)',
      'Regular Hours (Text)',
      'OT Hours (Text)',
      'Total Worked Hours (Text)',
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
      r.regularHours,
      r.otHours,
      r.totalWorkedHours,
      formatHoursLabel(r.regularHours),
      formatHoursLabel(r.otHours),
      formatHoursLabel(r.totalWorkedHours),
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
    totals.regularHours,
    totals.otHours,
    totals.totalWorkedHours,
    formatHoursLabel(totals.regularHours),
    formatHoursLabel(totals.otHours),
    formatHoursLabel(totals.totalWorkedHours),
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
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Monthly Summary');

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

  XLSX.writeFile(wb, `AttendPro_All_Employees_${yearMonth}.xlsx`);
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
    `Present: ${row.presentDays}d   •   Half Day: ${row.halfDays}d   •   Absent: ${row.absentDays}d   •   Week Off: ${row.weekOffDays}d   •   Leave: ${row.leaveDays}d   •   Worked: ${formatHoursLabel(row.totalWorkedHours)} (${row.totalWorkedHours.toFixed(2)}h)   •   OT: ${formatHoursLabel(row.otHours)} (${row.otHours.toFixed(2)}h)`,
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
    `Present ${row.presentDays}d / Half Day ${row.halfDays}d / Absent ${row.absentDays}d / Week Off ${row.weekOffDays}d / Leave ${row.leaveDays}d`,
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
