import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { EmployeeProfile, ShiftCode } from '../../types/attendpro';
import {
  formatHoursLabel,
  getIstTodayIso,
  SHIFT_DEFINITIONS,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

interface EmployeeFormModalProps {
  open: boolean;
  employee?: EmployeeProfile | null;
  onClose: () => void;
}

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({ open, employee, onClose }) => {
  const { addEmployee, updateEmployee, employees } = useApp();
  const isEdit = Boolean(employee);

  const [empCode, setEmpCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [location, setLocation] = useState('Bengaluru HQ');
  const [joiningDate, setJoiningDate] = useState(getIstTodayIso());
  const [status, setStatus] = useState<EmployeeProfile['status']>('Active');

  const [shift, setShift] = useState<ShiftCode>('Shift A');
  const [shiftStart, setShiftStart] = useState('06:00');
  const [shiftEnd, setShiftEnd] = useState('14:30');
  const [customWorkHours, setCustomWorkHours] = useState<number>(8.5);
  const [weekOffDays, setWeekOffDays] = useState<number[]>([0]);

  const [paidLeave, setPaidLeave] = useState(12);
  const [sickLeave, setSickLeave] = useState(6);
  const [casualLeave, setCasualLeave] = useState(5);
  const [dailyRate, setDailyRate] = useState<number>(0);
  const [otHourlyRate, setOtHourlyRate] = useState<number>(0);
  const [recalcOt, setRecalcOt] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (employee) {
      setEmpCode(employee.empCode);
      setName(employee.name);
      setEmail(employee.email);
      setPhone(employee.phone);
      setDesignation(employee.designation);
      setDepartment(employee.department);
      setLocation(employee.location);
      setJoiningDate(employee.joiningDate);
      setStatus(employee.status);
      setShift(employee.shift);
      setShiftStart(employee.shiftStart);
      setShiftEnd(employee.shiftEnd);
      setCustomWorkHours(employee.customWorkHours);
      setWeekOffDays(employee.weekOffDays);
      setPaidLeave(employee.leaveBalances.paid);
      setSickLeave(employee.leaveBalances.sick);
      setCasualLeave(employee.leaveBalances.casual);
      setDailyRate(employee.dailyRate ?? 0);
      setOtHourlyRate(employee.otHourlyRate ?? 0);
      setRecalcOt(true);
    } else {
      const nextNum = 101 + employees.length;
      setEmpCode(`EMP-${nextNum}`);
      setName('');
      setEmail('');
      setPhone('+91 ');
      setDesignation('');
      setDepartment('Operations');
      setLocation('Bengaluru HQ');
      setJoiningDate(getIstTodayIso());
      setStatus('Active');
      setShift('Shift A');
      setShiftStart(SHIFT_DEFINITIONS['Shift A'].startTime);
      setShiftEnd(SHIFT_DEFINITIONS['Shift A'].endTime);
      setCustomWorkHours(SHIFT_DEFINITIONS['Shift A'].defaultHours);
      setWeekOffDays([0]);
      setPaidLeave(12);
      setSickLeave(6);
      setCasualLeave(5);
      setDailyRate(0);
      setOtHourlyRate(0);
    }
  }, [open, employee, employees.length]);

  if (!open) return null;

  const handleSelectShift = (code: ShiftCode) => {
    setShift(code);
    const def = SHIFT_DEFINITIONS[code];
    setShiftStart(def.startTime);
    setShiftEnd(def.endTime);
    setCustomWorkHours(def.defaultHours);
  };

  const toggleWeekOffDay = (dayIdx: number) => {
    setWeekOffDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeHours = Math.max(1, Math.min(24, Number(customWorkHours) || 8.5));
    const safeWeekOff = weekOffDays.length > 0 ? weekOffDays : [0];

    const cleanCode = empCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '') || `EMP-${101 + employees.length}`;

    if (isEdit && employee) {
      updateEmployee(
        employee.id,
        {
          empCode: cleanCode,
          name: name.trim() || employee.name,
          email: email.trim(),
          phone: phone.trim(),
          designation: designation.trim() || employee.designation || 'Team Member',
          department: department.trim() || employee.department || 'Operations',
          location: location.trim() || employee.location || 'Bengaluru HQ',
          joiningDate: joiningDate || employee.joiningDate,
          status,
          shift,
          shiftStart,
          shiftEnd,
          customWorkHours: safeHours,
          weekOffDays: safeWeekOff,
          leaveBalances: {
            paid: Math.max(0, Number(paidLeave) || 0),
            sick: Math.max(0, Number(sickLeave) || 0),
            casual: Math.max(0, Number(casualLeave) || 0),
          },
          dailyRate: Math.max(0, Number(dailyRate) || 0),
          otHourlyRate: Math.max(0, Number(otHourlyRate) || 0),
        },
        recalcOt
      );
      onClose();
    } else {
      const ok = addEmployee({
        empCode: cleanCode,
        name: name.trim(),
        email: email.trim() || `${name.trim().toLowerCase().replace(/\s+/g, '.')}@attendpro.in`,
        phone: phone.trim() || '+91 98000 00000',
        designation: designation.trim() || 'Team Member',
        department: department.trim() || 'Operations',
        location: location.trim() || 'Bengaluru HQ',
        joiningDate,
        status,
        shift,
        shiftStart,
        shiftEnd,
        customWorkHours: safeHours,
        weekOffDays: safeWeekOff,
        leaveBalances: {
          paid: Math.max(0, Number(paidLeave) || 0),
          sick: Math.max(0, Number(sickLeave) || 0),
          casual: Math.max(0, Number(casualLeave) || 0),
        },
        dailyRate: Math.max(0, Number(dailyRate) || 0),
        otHourlyRate: Math.max(0, Number(otHourlyRate) || 0),
      });
      if (ok) onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden my-6">
        <div className="px-6 py-4 bg-primary text-white flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg">
              {isEdit ? `Edit Employee · ${employee?.empCode}` : 'Add New Employee'}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Customize profile details, IST shift, daily work hours, and overtime rules
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-5 max-h-[82vh] overflow-y-auto">
          {/* Basic Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employee ID *</label>
              <input
                type="text"
                required
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                placeholder="EMP-107"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rajesh Kumar"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.in"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98xxx xxxxx"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role / Designation</label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="Operations Executive"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              >
                <option value="Operations">Operations</option>
                <option value="Support">Support</option>
                <option value="IT & Infra">IT &amp; Infra</option>
                <option value="Quality Assurance">Quality Assurance</option>
                <option value="Logistics">Logistics</option>
                <option value="HR & Admin">HR &amp; Admin</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Office Location</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Bengaluru HQ"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Joining Date</label>
              <input
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employee Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EmployeeProfile['status'])}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              >
                <option value="Active">Active</option>
                <option value="On Leave">On Leave</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Shift Selection & Custom Work Hours */}
          <div className="pt-3 border-t border-slate-200 flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900">
                Assign Shift (Indian Time · IST) &amp; Daily Work Hours
              </h3>
              <p className="text-xs text-slate-500">
                Select a shift preset and customize daily work hours. Any extra time worked beyond daily work hours calculates automatically as OT.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(['Shift A', 'Shift B', 'Shift C', 'Custom'] as ShiftCode[]).map((code) => {
                const def = SHIFT_DEFINITIONS[code];
                const selected = shift === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleSelectShift(code)}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      selected
                        ? 'border-secondary bg-blue-50/70 ring-1 ring-secondary'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">{def.name}</span>
                      <span className="text-xs font-mono font-semibold text-secondary tabular-nums">
                        {formatHoursLabel(def.defaultHours)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 mt-1">{def.timeLabelIst}</div>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Shift Start (IST)</label>
                <input
                  type="time"
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Shift End (IST)</label>
                <input
                  type="time"
                  value={shiftEnd}
                  onChange={(e) => setShiftEnd(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Daily Work Hours (for OT)
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="16"
                  value={customWorkHours}
                  onChange={(e) => setCustomWorkHours(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono font-bold text-secondary"
                />
                <span className="text-[11px] text-slate-500 mt-0.5 block">
                  {formatHoursLabel(customWorkHours)} / day before OT starts
                </span>
              </div>
            </div>

            {isEdit && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recalcOt}
                  onChange={(e) => setRecalcOt(e.target.checked)}
                  className="w-4 h-4 accent-secondary rounded"
                />
                <span>Recalculate existing month OT hours using {formatHoursLabel(customWorkHours)} daily target</span>
              </label>
            )}
          </div>

          {/* Week Offs & Leave Balances */}
          <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Week Off Days</label>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_NAMES.map((day, idx) => {
                  const active = weekOffDays.includes(idx);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekOffDay(idx)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-primary text-white border-primary'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">Leave Balances (Days)</label>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="text-[11px] text-slate-500 block mb-0.5">Paid</span>
                  <input
                    type="number"
                    min="0"
                    value={paidLeave}
                    onChange={(e) => setPaidLeave(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block mb-0.5">Sick</span>
                  <input
                    type="number"
                    min="0"
                    value={sickLeave}
                    onChange={(e) => setSickLeave(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-slate-500 block mb-0.5">Casual</span>
                  <input
                    type="number"
                    min="0"
                    value={casualLeave}
                    onChange={(e) => setCasualLeave(Number(e.target.value))}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Payroll Rates */}
          <div className="pt-3 border-t border-slate-200">
            <div className="mb-2">
              <h3 className="text-sm font-display font-bold text-slate-900">
                Payroll Rates (INR ₹)
              </h3>
              <p className="text-xs text-slate-500">
                Used to calculate whole-month salary: (Present + 0.5 &times; Half Day) &times; Per-Day Rate + (OT Hours &times; OT Rate/Hr).
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Per-Day Rate (₹)</label>
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  step="10"
                  value={dailyRate}
                  onChange={(e) => setDailyRate(Number(e.target.value))}
                  placeholder="e.g. 950"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">OT Rate / Hour (₹)</label>
                <input
                  type="number"
                  min="0"
                  max="100000"
                  step="5"
                  value={otHourlyRate}
                  onChange={(e) => setOtHourlyRate(Number(e.target.value))}
                  placeholder="e.g. 180"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-sm font-semibold"
            >
              {isEdit ? 'Save Changes' : 'Add Employee'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
