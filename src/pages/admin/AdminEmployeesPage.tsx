import React, { useEffect, useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { EmployeeFormModal } from '../../components/common/EmployeeFormModal';
import { useApp } from '../../context/AppContext';
import type { EmployeeProfile, NextShiftOverride, ShiftCode } from '../../types/attendpro';
import { formatFileSize, optimizeEmployeePhotoToWebp } from '../../utils/imageOptimize';
import {
  formatHoursLabel,
  formatShortDate,
  formatTime12Ist,
  getIstTodayIso,
  getIstTomorrowIso,
  SHIFT_DEFINITIONS,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

interface InlineDraft {
  name: string;
  department: string;
  status: EmployeeProfile['status'];
  avatarUrl: string;
  shift: ShiftCode;
  shiftStart: string;
  shiftEnd: string;
  customWorkHours: string;
  autoShiftOnQr: boolean;
}

export const AdminEmployeesPage: React.FC<{
  onOpenEmployeeCalendar?: (empCode: string) => void;
}> = ({ onOpenEmployeeCalendar }) => {
  const {
    employees,
    updateEmployeesBatch,
    deleteEmployee,
    bulkUpdateEmployees,
    bulkDeleteEmployees,
    setEmployeeNextDayShift,
    getMonthEntriesForEmployee,
    navigate,
    adminSession,
    addToast,
  } = useApp();

  const [search, setSearch] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeProfile | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Admin-only Inline List Edit Mode
  const [listEditMode, setListEditMode] = useState(false);
  const [inlineDrafts, setInlineDrafts] = useState<Record<string, InlineDraft>>({});

  // Multi-select & Bulk Actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkPanelOpen, setBulkPanelOpen] = useState<'none' | 'next-shift' | 'shift'>('none');
  const [bulkNextDate, setBulkNextDate] = useState(() => getIstTomorrowIso());
  const [bulkNextShift, setBulkNextShift] = useState<ShiftCode>('Shift B');
  const [bulkNextStart, setBulkNextStart] = useState('14:30');
  const [bulkNextEnd, setBulkNextEnd] = useState('23:00');
  const [bulkNextHours, setBulkNextHours] = useState(8.5);
  const [bulkNextNote, setBulkNextNote] = useState('');

  // Single-employee Next-Day Shift modal
  const [nextShiftEmp, setNextShiftEmp] = useState<EmployeeProfile | null>(null);
  const [nsDate, setNsDate] = useState(() => getIstTomorrowIso());
  const [nsShift, setNsShift] = useState<ShiftCode>('Shift B');
  const [nsStart, setNsStart] = useState('14:30');
  const [nsEnd, setNsEnd] = useState('23:00');
  const [nsHours, setNsHours] = useState(8.5);
  const [nsNote, setNsNote] = useState('');

  const currentYearMonth = useMemo(() => getIstTodayIso().slice(0, 7), []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (shiftFilter !== 'All' && emp.shift !== shiftFilter) return false;
      if (q) {
        return (
          emp.name.toLowerCase().includes(q) ||
          emp.empCode.toLowerCase().includes(q) ||
          emp.department.toLowerCase().includes(q) ||
          emp.location.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [employees, search, shiftFilter]);

  useEffect(() => {
    const validIds = new Set(employees.map((e) => e.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    if (confirmDeleteId && !validIds.has(confirmDeleteId)) {
      setConfirmDeleteId(null);
    }
  }, [confirmDeleteId, employees]);

  if (!adminSession) return null;

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((emp) => selectedIds.includes(emp.id));

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filtered.map((e) => e.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((e) => e.id)]);
      setSelectedIds(Array.from(merged));
    }
    setConfirmBulkDelete(false);
  };

  const toggleSelectOne = (empId: string) => {
    setSelectedIds((prev) =>
      prev.includes(empId) ? prev.filter((id) => id !== empId) : [...prev, empId]
    );
    setConfirmBulkDelete(false);
  };

  const enterListEditMode = () => {
    const drafts: Record<string, InlineDraft> = {};
    for (const emp of employees) {
      drafts[emp.id] = {
        name: emp.name,
        department: emp.department,
        status: emp.status,
        avatarUrl: emp.avatarUrl || '',
        shift: emp.shift,
        shiftStart: emp.shiftStart,
        shiftEnd: emp.shiftEnd,
        customWorkHours: String(emp.customWorkHours),
        autoShiftOnQr: emp.autoShiftOnQr !== false,
      };
    }
    setInlineDrafts(drafts);
    setListEditMode(true);
  };

  const handleInlineField = <K extends keyof InlineDraft>(
    empId: string,
    field: K,
    value: InlineDraft[K]
  ) => {
    setInlineDrafts((prev) => {
      const current = prev[empId];
      if (!current) return prev;
      const next: InlineDraft = { ...current, [field]: value };
      if (field === 'shift') {
        const sc = value as ShiftCode;
        const def = SHIFT_DEFINITIONS[sc];
        if (sc !== 'Custom') {
          next.shiftStart = def.startTime;
          next.shiftEnd = def.endTime;
          next.customWorkHours = String(def.defaultHours);
        }
      }
      return { ...prev, [empId]: next };
    });
  };

  const handleInlinePhotoUpload = async (empId: string, file: File) => {
    try {
      const optimized = await optimizeEmployeePhotoToWebp(file);
      handleInlineField(empId, 'avatarUrl', optimized.webpDataUrl);
      addToast({
        title: 'Photo Converted to WebP',
        description: `Optimized (${optimized.width}×${optimized.height} · ${formatFileSize(optimized.optimizedBytes)}). Click Save List Changes to keep.`,
        tone: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Photo Upload Failed',
        description: err instanceof Error ? err.message : 'Unable to optimize image.',
        tone: 'error',
      });
    }
  };

  const saveAllListEdits = () => {
    const batchItems: Array<{ empId: string; updates: Partial<EmployeeProfile>; recalculateOt?: boolean }> = [];
    for (const emp of employees) {
      const d = inlineDrafts[emp.id];
      if (!d) continue;
      const parsedHours = Math.max(0.5, Math.min(24, Number(d.customWorkHours) || emp.customWorkHours));
      const isChanged =
        d.name.trim() !== emp.name ||
        d.department.trim() !== emp.department ||
        d.status !== emp.status ||
        (d.avatarUrl || '') !== (emp.avatarUrl || '') ||
        d.shift !== emp.shift ||
        d.shiftStart !== emp.shiftStart ||
        d.shiftEnd !== emp.shiftEnd ||
        parsedHours !== emp.customWorkHours ||
        d.autoShiftOnQr !== (emp.autoShiftOnQr !== false);

      if (isChanged && d.name.trim()) {
        batchItems.push({
          empId: emp.id,
          updates: {
            name: d.name.trim().slice(0, 100),
            department: d.department.trim().slice(0, 80) || emp.department,
            status: d.status,
            avatarUrl: d.avatarUrl.trim() || undefined,
            shift: d.shift,
            shiftStart: d.shiftStart,
            shiftEnd: d.shiftEnd,
            customWorkHours: parsedHours,
            autoShiftOnQr: d.autoShiftOnQr,
          },
          recalculateOt: true,
        });
      }
    }
    setListEditMode(false);
    if (batchItems.length === 0) {
      addToast({
        title: 'No List Changes',
        description: 'Employee list is already up to date.',
        tone: 'info',
      });
      return;
    }
    updateEmployeesBatch(batchItems);
  };

  const openNextShiftModal = (emp: EmployeeProfile) => {
    const existing = emp.nextShiftOverride;
    const defaultShift: ShiftCode = existing?.shift ?? (emp.shift === 'Shift A' ? 'Shift B' : 'Shift A');
    const def = SHIFT_DEFINITIONS[defaultShift];
    setNextShiftEmp(emp);
    setNsDate(existing?.effectiveDate ?? getIstTomorrowIso());
    setNsShift(defaultShift);
    setNsStart(existing?.shiftStart ?? def.startTime);
    setNsEnd(existing?.shiftEnd ?? def.endTime);
    setNsHours(existing?.customWorkHours ?? def.defaultHours);
    setNsNote(existing?.note ?? '');
  };

  const handleSaveSingleNextShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nextShiftEmp) return;
    const override: NextShiftOverride = {
      effectiveDate: nsDate || getIstTomorrowIso(),
      shift: nsShift,
      shiftStart: nsStart,
      shiftEnd: nsEnd,
      customWorkHours: Math.max(1, Math.min(24, Number(nsHours) || 8.5)),
      note: nsNote.trim() || undefined,
      updatedAt: new Date().toISOString().slice(0, 32),
    };
    setEmployeeNextDayShift(nextShiftEmp.id, override);
    setNextShiftEmp(null);
  };

  const handleApplyBulkAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;

    if (bulkPanelOpen === 'next-shift') {
      bulkUpdateEmployees(selectedIds, {
        nextShiftOverride: {
          effectiveDate: bulkNextDate || getIstTomorrowIso(),
          shift: bulkNextShift,
          shiftStart: bulkNextStart,
          shiftEnd: bulkNextEnd,
          customWorkHours: Math.max(1, Math.min(24, Number(bulkNextHours) || 8.5)),
          note: bulkNextNote.trim() || undefined,
          updatedAt: new Date().toISOString().slice(0, 32),
        },
      });
    } else if (bulkPanelOpen === 'shift') {
      bulkUpdateEmployees(selectedIds, {
        shift: bulkNextShift,
        shiftStart: bulkNextStart,
        shiftEnd: bulkNextEnd,
        customWorkHours: Math.max(1, Math.min(24, Number(bulkNextHours) || 8.5)),
      });
    }
    setBulkPanelOpen('none');
  };

  const handleBulkShiftPreset = (sc: ShiftCode) => {
    setBulkNextShift(sc);
    if (sc !== 'Custom') {
      const def = SHIFT_DEFINITIONS[sc];
      setBulkNextStart(def.startTime);
      setBulkNextEnd(def.endTime);
      setBulkNextHours(def.defaultHours);
    }
  };

  const handleSingleNsShiftPreset = (sc: ShiftCode) => {
    setNsShift(sc);
    if (sc !== 'Custom') {
      const def = SHIFT_DEFINITIONS[sc];
      setNsStart(def.startTime);
      setNsEnd(def.endTime);
      setNsHours(def.defaultHours);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display font-bold text-2xl text-slate-900">
              Employees &amp; Shift Customization
            </h2>
            <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700">
              Admin Panel Only
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Admin <span className="font-mono font-semibold text-slate-700">{adminSession.adminId}</span> can add, edit employee lists, delete staff, and schedule next-day shifts. QR clock-ins also auto-fetch IST shifts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {listEditMode ? (
            <>
              <button
                type="button"
                onClick={() => setListEditMode(false)}
                className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
              >
                Cancel List Edit
              </button>
              <button
                type="button"
                onClick={saveAllListEdits}
                className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-base">save</span>
                <span>Save List Changes</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={enterListEditMode}
              disabled={employees.length === 0}
              className="px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-base text-secondary">edit_note</span>
              <span>Edit Employee List</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setEditingEmp(null);
              setModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold flex items-center gap-1.5 w-fit whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base">person_add</span>
            <span>Add Employee</span>
          </button>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <span className="material-symbols-outlined text-slate-400 text-lg absolute left-3 top-2.5">search</span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Employee ID, name, department..."
            className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {(['All', 'Shift A', 'Shift B', 'Shift C', 'Custom'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setShiftFilter(s)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
                shiftFilter === s ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Bulk Action Bar (when rows selected) */}
      {selectedIds.length > 0 && (
        <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="px-2.5 py-1 rounded bg-white/15 font-mono font-bold">
                {selectedIds.length} selected
              </span>
              <span className="text-slate-300">
                Apply shift schedules or delete selected employees in bulk
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setBulkPanelOpen((p) => (p === 'next-shift' ? 'none' : 'next-shift'))
                }
                className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-sm">event_upcoming</span>
                <span>Schedule Next-Day Shift</span>
              </button>

              <button
                type="button"
                onClick={() => setBulkPanelOpen((p) => (p === 'shift' ? 'none' : 'shift'))}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-sm">schedule</span>
                <span>Change Current Shift</span>
              </button>

              {confirmBulkDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      bulkDeleteEmployees(selectedIds);
                      setSelectedIds([]);
                      setConfirmBulkDelete(false);
                      setBulkPanelOpen('none');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    Confirm Delete ({selectedIds.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-sm">delete</span>
                  <span>Delete Selected</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedIds([]);
                  setConfirmBulkDelete(false);
                  setBulkPanelOpen('none');
                }}
                className="px-2.5 py-1.5 rounded-lg text-slate-300 hover:text-white text-xs"
              >
                Clear
              </button>
            </div>
          </div>

          {bulkPanelOpen !== 'none' && (
            <form
              onSubmit={handleApplyBulkAction}
              className="border-t border-white/15 pt-3 grid grid-cols-1 sm:grid-cols-6 gap-2.5 items-end"
            >
              {bulkPanelOpen === 'next-shift' && (
                <div>
                  <label className="block text-[11px] text-slate-300 mb-1">Effective Date</label>
                  <input
                    type="date"
                    required
                    value={bulkNextDate}
                    onChange={(e) => setBulkNextDate(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">
                  {bulkPanelOpen === 'next-shift' ? 'Next Shift' : 'New Shift'}
                </label>
                <select
                  value={bulkNextShift}
                  onChange={(e) => handleBulkShiftPreset(e.target.value as ShiftCode)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white"
                >
                  <option value="Shift A">Shift A (06:00–14:30)</option>
                  <option value="Shift B">Shift B (14:30–23:00)</option>
                  <option value="Shift C">Shift C (23:00–06:00)</option>
                  <option value="Custom">Custom Shift</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Start (IST)</label>
                <input
                  type="time"
                  value={bulkNextStart}
                  onChange={(e) => setBulkNextStart(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">End (IST)</label>
                <input
                  type="time"
                  value={bulkNextEnd}
                  onChange={(e) => setBulkNextEnd(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-300 mb-1">Target Hours</label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="24"
                  value={bulkNextHours}
                  onChange={(e) => setBulkNextHours(Number(e.target.value) || 8.5)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-mono text-white"
                />
              </div>

              <div className="flex items-center gap-2">
                {bulkPanelOpen === 'next-shift' && (
                  <input
                    type="text"
                    value={bulkNextNote}
                    onChange={(e) => setBulkNextNote(e.target.value)}
                    placeholder="Optional note"
                    className="flex-1 h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white"
                  />
                )}
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Apply to {selectedIds.length}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Employee Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAll}
                    aria-label="Select all filtered employees"
                    className="w-4 h-4 rounded border-slate-300 text-secondary"
                  />
                </th>
                <th className="py-3 px-3">Employee</th>
                <th className="py-3 px-3">Shift &amp; Next-Day Schedule (IST)</th>
                <th className="py-3 px-3">Daily Hours &amp; Auto-QR</th>
                <th className="py-3 px-3">Week Off</th>
                <th className="py-3 px-3">Status / Leaves</th>
                <th className="py-3 px-3 text-right">Month OT</th>
                <th className="py-3 px-4 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((emp) => {
                const entries = getMonthEntriesForEmployee(emp.empCode, currentYearMonth);
                const monthOt = entries.reduce((sum, e) => sum + e.otHours, 0);
                const weekOffText = emp.weekOffDays.map((d) => WEEKDAY_NAMES[d]).join(', ');
                const totalLeaves = emp.leaveBalances.paid + emp.leaveBalances.sick + emp.leaveBalances.casual;
                const draft = inlineDrafts[emp.id];
                const isSelected = selectedIds.includes(emp.id);

                return (
                  <tr
                    key={emp.id}
                    className={`transition-colors ${
                      isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3.5 pl-4 pr-2 align-top">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOne(emp.id)}
                        aria-label={`Select ${emp.name}`}
                        className="w-4 h-4 mt-1 rounded border-slate-300 text-secondary"
                      />
                    </td>

                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        <Avatar
                          src={listEditMode && draft ? draft.avatarUrl || undefined : emp.avatarUrl}
                          name={listEditMode && draft ? draft.name || emp.name : emp.name}
                          initials={emp.initials}
                          size="sm"
                        />
                        <div className="min-w-0">
                          {listEditMode && draft ? (
                            <div className="flex flex-col gap-1">
                              <input
                                type="text"
                                value={draft.name}
                                onChange={(e) => handleInlineField(emp.id, 'name', e.target.value)}
                                className="h-8 px-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-900 w-40"
                              />
                              <input
                                type="text"
                                value={draft.department}
                                onChange={(e) => handleInlineField(emp.id, 'department', e.target.value)}
                                className="h-7 px-2 rounded border border-slate-200 bg-slate-50 text-[11px] text-slate-700 w-40"
                              />
                              <div className="flex items-center gap-2 pt-0.5">
                                <label className="text-[11px] font-semibold text-secondary hover:underline cursor-pointer">
                                  {draft.avatarUrl ? 'Change Photo' : 'Upload Photo'}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (f) void handleInlinePhotoUpload(emp.id, f);
                                    }}
                                    className="hidden"
                                  />
                                </label>
                                {draft.avatarUrl && (
                                  <button
                                    type="button"
                                    onClick={() => handleInlineField(emp.id, 'avatarUrl', '')}
                                    className="text-[11px] font-medium text-rose-600 hover:underline"
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="font-semibold text-slate-900 truncate">{emp.name}</div>
                              <div className="text-xs font-mono text-slate-500">
                                {emp.empCode} · {emp.designation}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {emp.department} · {emp.location}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-3">
                      {listEditMode && draft ? (
                        <div className="flex flex-col gap-1">
                          <select
                            value={draft.shift}
                            onChange={(e) =>
                              handleInlineField(emp.id, 'shift', e.target.value as ShiftCode)
                            }
                            className="h-8 px-2 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                          >
                            <option value="Shift A">Shift A</option>
                            <option value="Shift B">Shift B</option>
                            <option value="Shift C">Shift C</option>
                            <option value="Custom">Custom</option>
                          </select>
                          <div className="flex items-center gap-1">
                            <input
                              type="time"
                              value={draft.shiftStart}
                              onChange={(e) => handleInlineField(emp.id, 'shiftStart', e.target.value)}
                              className="h-7 px-1.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono"
                            />
                            <span className="text-[10px] text-slate-400">–</span>
                            <input
                              type="time"
                              value={draft.shiftEnd}
                              onChange={(e) => handleInlineField(emp.id, 'shiftEnd', e.target.value)}
                              className="h-7 px-1.5 rounded border border-slate-200 bg-slate-50 text-[11px] font-mono"
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="font-semibold text-slate-900 text-xs">{emp.shift}</div>
                          <div className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                            {formatTime12Ist(emp.shiftStart)} – {formatTime12Ist(emp.shiftEnd)}
                          </div>
                          {emp.nextShiftOverride && (
                            <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-800">
                              <span className="font-semibold">
                                Next ({formatShortDate(emp.nextShiftOverride.effectiveDate)}):{' '}
                                {emp.nextShiftOverride.shift}
                              </span>
                              <button
                                type="button"
                                onClick={() => setEmployeeNextDayShift(emp.id, null)}
                                className="text-indigo-500 hover:text-rose-600 font-bold"
                                title="Clear scheduled next-day shift"
                              >
                                &times;
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </td>

                    <td className="py-3.5 px-3">
                      {listEditMode && draft ? (
                        <div className="flex flex-col gap-1.5">
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            max="24"
                            value={draft.customWorkHours}
                            onChange={(e) =>
                              handleInlineField(emp.id, 'customWorkHours', e.target.value)
                            }
                            className="h-8 w-24 px-2 rounded border border-slate-300 bg-white text-xs font-mono font-bold text-secondary"
                          />
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.autoShiftOnQr}
                              onChange={(e) =>
                                handleInlineField(emp.id, 'autoShiftOnQr', e.target.checked)
                              }
                            />
                            <span>Auto-QR Shift</span>
                          </label>
                        </div>
                      ) : (
                        <>
                          <div className="font-mono text-xs font-bold text-secondary tabular-nums">
                            {formatHoursLabel(emp.customWorkHours)} / day
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {emp.autoShiftOnQr !== false ? (
                              <span className="text-emerald-700 font-medium">Auto-QR Shift On</span>
                            ) : (
                              <span className="text-slate-500">Fixed Shift on QR</span>
                            )}
                          </div>
                        </>
                      )}
                    </td>

                    <td className="py-3.5 px-3 text-xs text-slate-700 font-medium">{weekOffText}</td>

                    <td className="py-3.5 px-3">
                      {listEditMode && draft ? (
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            handleInlineField(
                              emp.id,
                              'status',
                              e.target.value as EmployeeProfile['status']
                            )
                          }
                          className="h-8 px-2 rounded border border-slate-300 bg-white text-xs text-slate-800"
                        >
                          <option value="Active">Active</option>
                          <option value="On Leave">On Leave</option>
                          <option value="Inactive">Inactive</option>
                        </select>
                      ) : (
                        <>
                          <div className="text-xs font-semibold text-slate-800">{emp.status}</div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {totalLeaves}d (P:{emp.leaveBalances.paid} S:{emp.leaveBalances.sick} C:{emp.leaveBalances.casual})
                          </div>
                        </>
                      )}
                    </td>

                    <td className="py-3.5 px-3 text-right font-mono text-xs font-bold tabular-nums">
                      {monthOt > 0 ? (
                        <span className="text-amber-700">+{formatHoursLabel(monthOt)}</span>
                      ) : (
                        <span className="text-slate-400">0h 00m</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openNextShiftModal(emp)}
                          className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-800 whitespace-nowrap"
                          title="Schedule Next-Day Shift"
                        >
                          Next Shift
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEmp(emp);
                            setModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenEmployeeCalendar) onOpenEmployeeCalendar(emp.empCode);
                            else navigate('admin-calendar');
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Calendar
                        </button>
                        {confirmDeleteId === emp.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              deleteEmployee(emp.id);
                              setConfirmDeleteId(null);
                              setSelectedIds((prev) => prev.filter((id) => id !== emp.id));
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(emp.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            aria-label={`Remove ${emp.name}`}
                          >
                            <span className="material-symbols-outlined text-base">delete</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    {employees.length === 0
                      ? 'No employees added to your Admin panel yet. Click "Add Employee" above to add your team.'
                      : 'No employees match your filter.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Full Profile Modal */}
      <EmployeeFormModal
        open={modalOpen}
        employee={editingEmp}
        onClose={() => {
          setModalOpen(false);
          setEditingEmp(null);
        }}
      />

      {/* Quick Next-Day Shift Modal */}
      {nextShiftEmp && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Schedule Next-Day Shift
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {nextShiftEmp.name} ({nextShiftEmp.empCode}) · Currently {nextShiftEmp.shift}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNextShiftEmp(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <span className="material-symbols-outlined text-xl">close</span>
              </button>
            </div>

            <form onSubmit={handleSaveSingleNextShift} className="p-5 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Effective Date (IST)
                </label>
                <input
                  type="date"
                  required
                  value={nsDate}
                  onChange={(e) => setNsDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Next-Day Shift
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['Shift A', 'Shift B', 'Shift C', 'Custom'] as ShiftCode[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => handleSingleNsShiftPreset(sc)}
                      className={`p-2 rounded-lg border text-left transition-colors ${
                        nsShift === sc
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold">{sc}</div>
                      <div className="text-[10px] text-slate-500">{SHIFT_DEFINITIONS[sc].timeLabelIst}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Start</label>
                  <input
                    type="time"
                    value={nsStart}
                    onChange={(e) => setNsStart(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">End</label>
                  <input
                    type="time"
                    value={nsEnd}
                    onChange={(e) => setNsEnd(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Target Hrs</label>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="24"
                    value={nsHours}
                    onChange={(e) => setNsHours(Number(e.target.value) || 8.5)}
                    className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-mono font-bold text-secondary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Note for Employee (Optional)
                </label>
                <input
                  type="text"
                  value={nsNote}
                  onChange={(e) => setNsNote(e.target.value)}
                  placeholder="e.g. Covering afternoon line batch"
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {nextShiftEmp.nextShiftOverride ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEmployeeNextDayShift(nextShiftEmp.id, null);
                      setNextShiftEmp(null);
                    }}
                    className="px-3 py-2 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-semibold"
                  >
                    Clear Schedule
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setNextShiftEmp(null)}
                    className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                  >
                    Save Next-Day Shift
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
