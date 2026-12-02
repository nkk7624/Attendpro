import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { EmployeeProfile, NextShiftOverride, ShiftCode } from '../../types/attendpro';
import { formatFileSize, optimizeEmployeePhotoToWebp } from '../../utils/imageOptimize';
import {
  formatHoursLabel,
  getIstTodayIso,
  getIstTomorrowIso,
  SHIFT_DEFINITIONS,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';
import { Avatar } from './Avatar';

interface EmployeeFormModalProps {
  open: boolean;
  employee?: EmployeeProfile | null;
  onClose: () => void;
}

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({ open, employee, onClose }) => {
  const {
    addEmployee,
    updateEmployee,
    employees,
    adminSession,
    validateEmployeeCredentialAvailability,
    createEmployeeAccount,
  } = useApp();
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
  const [autoShiftOnQr, setAutoShiftOnQr] = useState<boolean>(true);

  const [hasNextShift, setHasNextShift] = useState<boolean>(false);
  const [nextShiftDate, setNextShiftDate] = useState<string>(getIstTomorrowIso());
  const [nextShiftCode, setNextShiftCode] = useState<ShiftCode>('Shift B');
  const [nextShiftStart, setNextShiftStart] = useState<string>(SHIFT_DEFINITIONS['Shift B'].startTime);
  const [nextShiftEnd, setNextShiftEnd] = useState<string>(SHIFT_DEFINITIONS['Shift B'].endTime);
  const [nextShiftHours, setNextShiftHours] = useState<number>(SHIFT_DEFINITIONS['Shift B'].defaultHours);
  const [nextShiftNote, setNextShiftNote] = useState<string>('');

  const [paidLeave, setPaidLeave] = useState(12);
  const [sickLeave, setSickLeave] = useState(6);
  const [casualLeave, setCasualLeave] = useState(5);
  const [dailyRate, setDailyRate] = useState<number>(0);
  const [otHourlyRate, setOtHourlyRate] = useState<number>(0);
  const [recalcOt, setRecalcOt] = useState(true);
  const [empPassword, setEmpPassword] = useState('');
  const [showEmpPw, setShowEmpPw] = useState(false);
  const [credError, setCredError] = useState('');
  const [saving, setSaving] = useState(false);

  const [avatarUrl, setAvatarUrl] = useState('');
  const [photoInfo, setPhotoInfo] = useState<{
    originalBytes: number;
    optimizedBytes: number;
    width: number;
    height: number;
  } | null>(null);
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [photoError, setPhotoError] = useState('');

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
      setAutoShiftOnQr(employee.autoShiftOnQr ?? true);
      if (employee.nextShiftOverride) {
        setHasNextShift(true);
        setNextShiftDate(employee.nextShiftOverride.effectiveDate);
        setNextShiftCode(employee.nextShiftOverride.shift);
        setNextShiftStart(employee.nextShiftOverride.shiftStart);
        setNextShiftEnd(employee.nextShiftOverride.shiftEnd);
        setNextShiftHours(employee.nextShiftOverride.customWorkHours);
        setNextShiftNote(employee.nextShiftOverride.note || '');
      } else {
        setHasNextShift(false);
        setNextShiftDate(getIstTomorrowIso());
        const fallbackCode: ShiftCode = employee.shift === 'Shift A' ? 'Shift B' : 'Shift A';
        setNextShiftCode(fallbackCode);
        setNextShiftStart(SHIFT_DEFINITIONS[fallbackCode].startTime);
        setNextShiftEnd(SHIFT_DEFINITIONS[fallbackCode].endTime);
        setNextShiftHours(SHIFT_DEFINITIONS[fallbackCode].defaultHours);
        setNextShiftNote('');
      }
      setRecalcOt(true);
      setAvatarUrl(employee.avatarUrl || '');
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
      setAutoShiftOnQr(true);
      setHasNextShift(false);
      setNextShiftDate(getIstTomorrowIso());
      setNextShiftCode('Shift B');
      setNextShiftStart(SHIFT_DEFINITIONS['Shift B'].startTime);
      setNextShiftEnd(SHIFT_DEFINITIONS['Shift B'].endTime);
      setNextShiftHours(SHIFT_DEFINITIONS['Shift B'].defaultHours);
      setNextShiftNote('');
      setAvatarUrl('');
    }
    setPhotoInfo(null);
    setPhotoProcessing(false);
    setPhotoError('');
    setEmpPassword('');
    setShowEmpPw(false);
    setCredError('');
    setSaving(false);
  }, [open, employee, employees.length]);

  if (!open || !adminSession) return null;

  const previewInitials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') ||
    employee?.initials ||
    'EM';

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    setPhotoProcessing(true);
    try {
      const optimized = await optimizeEmployeePhotoToWebp(file);
      setAvatarUrl(optimized.webpDataUrl);
      setPhotoInfo({
        originalBytes: optimized.originalBytes,
        optimizedBytes: optimized.optimizedBytes,
        width: optimized.width,
        height: optimized.height,
      });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Unable to process photograph.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleSelectShift = (code: ShiftCode) => {
    setShift(code);
    const def = SHIFT_DEFINITIONS[code];
    setShiftStart(def.startTime);
    setShiftEnd(def.endTime);
    setCustomWorkHours(def.defaultHours);
  };

  const handleSelectNextShift = (code: ShiftCode) => {
    setNextShiftCode(code);
    const def = SHIFT_DEFINITIONS[code];
    setNextShiftStart(def.startTime);
    setNextShiftEnd(def.endTime);
    setNextShiftHours(def.defaultHours);
  };

  const toggleWeekOffDay = (dayIdx: number) => {
    setWeekOffDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCredError('');
    const safeHours = Math.max(0.5, Math.min(24, Number(customWorkHours) || 8.5));
    const safeWeekOff = weekOffDays.length > 0 ? weekOffDays : [0];

    const cleanCode = (
      empCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '') || `EMP-${101 + employees.length}`
    ).slice(0, 32);

    const trimmedPw = empPassword.trim();
    if (trimmedPw) {
      setSaving(true);
      const check = await validateEmployeeCredentialAvailability(cleanCode, trimmedPw);
      if (!check.ok) {
        setSaving(false);
        setCredError(check.message);
        return;
      }
    }

    const builtNextShift: NextShiftOverride | undefined =
      hasNextShift && nextShiftDate.length === 10
        ? {
            effectiveDate: nextShiftDate,
            shift: nextShiftCode,
            shiftStart: nextShiftStart,
            shiftEnd: nextShiftEnd,
            customWorkHours: Math.max(0.5, Math.min(24, Number(nextShiftHours) || 8.5)),
            ...(nextShiftNote.trim() ? { note: nextShiftNote.trim().slice(0, 200) } : {}),
            updatedAt: new Date().toISOString().slice(0, 32),
          }
        : undefined;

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
          avatarUrl: avatarUrl.trim() || undefined,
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
          autoShiftOnQr,
          nextShiftOverride: builtNextShift,
        },
        recalcOt
      );
      if (trimmedPw) {
        const res = await createEmployeeAccount({
          empId: cleanCode,
          password: trimmedPw,
          name: name.trim() || employee.name,
          employerAdminId: adminSession.adminId,
          autoSignIn: false,
          existingProfile: {
            id: employee.id,
            ownerAdminId: adminSession.adminId,
            name: name.trim() || employee.name,
          },
        });
        setSaving(false);
        if (!res.ok) {
          setCredError(res.message);
          return;
        }
      }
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
        avatarUrl: avatarUrl.trim() || undefined,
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
        autoShiftOnQr,
        nextShiftOverride: builtNextShift,
      });
      if (ok && trimmedPw) {
        const res = await createEmployeeAccount({
          empId: cleanCode,
          password: trimmedPw,
          name: name.trim(),
          employerAdminId: adminSession.adminId,
          autoSignIn: false,
        });
        setSaving(false);
        if (!res.ok) {
          setCredError(res.message);
          return;
        }
      } else {
        setSaving(false);
      }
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
          {/* Optional Employee Photograph (Auto-Converted to Fast WebP) */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <Avatar
                src={avatarUrl || undefined}
                name={name || 'New Employee'}
                initials={previewInitials}
                size="xl"
              />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900">
                  Employee Photograph <span className="font-normal text-slate-500">(Optional)</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                  Upload any photo format (JPG, PNG, GIF, HEIC, SVG). Automatically optimized to lightweight WebP for instant loading.
                </p>
                {photoInfo && (
                  <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                    <span>
                      WebP {photoInfo.width}&times;{photoInfo.height} · {formatFileSize(photoInfo.optimizedBytes)}
                    </span>
                    {photoInfo.originalBytes > photoInfo.optimizedBytes && (
                      <span>
                        ({Math.round((1 - photoInfo.optimizedBytes / photoInfo.originalBytes) * 100)}% smaller)
                      </span>
                    )}
                  </div>
                )}
                {photoError && (
                  <div className="mt-1 text-[11px] font-medium text-rose-600">{photoError}</div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                <span className="material-symbols-outlined text-base text-secondary">add_a_photo</span>
                <span>
                  {photoProcessing ? 'Converting...' : avatarUrl ? 'Change Photo' : 'Upload Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={photoProcessing}
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
              {avatarUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setAvatarUrl('');
                    setPhotoInfo(null);
                    setPhotoError('');
                  }}
                  className="px-3 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700"
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          {/* Basic Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employee ID *</label>
              <input
                type="text"
                required
                maxLength={32}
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
                maxLength={100}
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
                maxLength={120}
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
                maxLength={32}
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
                maxLength={80}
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
                maxLength={80}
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
                  min="0.5"
                  max="24"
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

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoShiftOnQr}
                onChange={(e) => setAutoShiftOnQr(e.target.checked)}
                className="w-4 h-4 accent-secondary rounded"
              />
              <span>
                Auto-fetch shift on QR scan based on IST scan time (Shift A 6AM–2:30PM · Shift B 2:30PM–11PM · Shift C 11PM–6AM)
              </span>
            </label>
          </div>

          {/* Next-Day / Scheduled Shift Override */}
          <div className="pt-3 border-t border-slate-200 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-bold text-slate-900">
                  Next-Day Shift Change (Admin Schedule)
                </h3>
                <p className="text-xs text-slate-500">
                  Schedule a shift for tomorrow or an upcoming date. Visible immediately in the Employee Dashboard.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-secondary cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={hasNextShift}
                  onChange={(e) => setHasNextShift(e.target.checked)}
                  className="w-4 h-4 accent-secondary rounded"
                />
                <span>Schedule Shift</span>
              </label>
            </div>

            {hasNextShift && (
              <div className="rounded-xl bg-blue-50/50 border border-blue-200/80 p-3.5 flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Effective Date (Default: Tomorrow IST)
                    </label>
                    <input
                      type="date"
                      value={nextShiftDate}
                      onChange={(e) => setNextShiftDate(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Next Shift Preset
                    </label>
                    <select
                      value={nextShiftCode}
                      onChange={(e) => handleSelectNextShift(e.target.value as ShiftCode)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                    >
                      {(['Shift A', 'Shift B', 'Shift C', 'Custom'] as ShiftCode[]).map((code) => (
                        <option key={code} value={code}>
                          {SHIFT_DEFINITIONS[code].name} ({SHIFT_DEFINITIONS[code].timeLabelIst})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Start (IST)</label>
                    <input
                      type="time"
                      value={nextShiftStart}
                      onChange={(e) => setNextShiftStart(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">End (IST)</label>
                    <input
                      type="time"
                      value={nextShiftEnd}
                      onChange={(e) => setNextShiftEnd(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Daily Target Hrs</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.5"
                      max="24"
                      value={nextShiftHours}
                      onChange={(e) => setNextShiftHours(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono font-bold text-secondary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Note for Employee (optional)</label>
                  <input
                    type="text"
                    maxLength={200}
                    value={nextShiftNote}
                    onChange={(e) => setNextShiftNote(e.target.value)}
                    placeholder="e.g. Covering afternoon rotation tomorrow"
                    className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs"
                  />
                </div>
              </div>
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

          {/* Employee Login Credential (Unique ID & Password) */}
          <div className="pt-3 border-t border-slate-200 flex flex-col gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-slate-900">
                Employee Portal Login Password (Optional)
              </h3>
              <p className="text-xs text-slate-500">
                Assign a unique password (6+ chars) so the employee can log in with {empCode || 'their ID'} right away, or let them sign up themselves from the Landing Page.
              </p>
            </div>
            <div className="relative">
              <input
                type={showEmpPw ? 'text' : 'password'}
                value={empPassword}
                onChange={(e) => {
                  setEmpPassword(e.target.value);
                  setCredError('');
                }}
                placeholder={isEdit ? 'Leave blank unless setting first-time password' : 'Set unique password (minimum 6 characters)'}
                className="w-full h-10 pl-3 pr-16 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
              />
              <button
                type="button"
                onClick={() => setShowEmpPw((v) => !v)}
                className="absolute right-2.5 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
              >
                {showEmpPw ? 'Hide' : 'Show'}
              </button>
            </div>
            {credError && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-lg">
                {credError}
              </div>
            )}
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
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-60 text-white text-sm font-semibold"
            >
              {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Employee'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
