import React, { useMemo, useState } from 'react';
import { Avatar } from '../../components/common/Avatar';
import { EmployeeFormModal } from '../../components/common/EmployeeFormModal';
import { useApp } from '../../context/AppContext';
import type { EmployeeProfile, ShiftCode } from '../../types/attendpro';
import {
  formatHoursLabel,
  formatTime12Ist,
  getIstTodayIso,
  WEEKDAY_NAMES,
} from '../../utils/shiftEngine';

export const AdminEmployeesPage: React.FC<{
  onOpenEmployeeCalendar?: (empCode: string) => void;
}> = ({ onOpenEmployeeCalendar }) => {
  const { employees, deleteEmployee, getMonthEntriesForEmployee, navigate, adminSession } = useApp();
  const [search, setSearch] = useState('');
  const [shiftFilter, setShiftFilter] = useState<'All' | ShiftCode>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeProfile | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">Employees &amp; Shift Customization</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Only employees added under Admin <span className="font-mono font-semibold text-slate-700">{adminSession?.adminId}</span> appear here. Add staff, assign IST shifts (Shift A, B, C), and customize daily work hours.
          </p>
        </div>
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

      {/* Employee Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Shift &amp; Timing (IST)</th>
                <th className="py-3 px-4">Daily Work Hours</th>
                <th className="py-3 px-4">Week Off</th>
                <th className="py-3 px-4">Leave Balance</th>
                <th className="py-3 px-4 text-right">Month OT</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((emp) => {
                const entries = getMonthEntriesForEmployee(emp.empCode, currentYearMonth);
                const monthOt = entries.reduce((sum, e) => sum + e.otHours, 0);
                const weekOffText = emp.weekOffDays.map((d) => WEEKDAY_NAMES[d]).join(', ');
                const totalLeaves = emp.leaveBalances.paid + emp.leaveBalances.sick + emp.leaveBalances.casual;

                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar src={emp.avatarUrl} name={emp.name} initials={emp.initials} size="sm" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{emp.name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {emp.empCode} · {emp.designation}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {emp.department} · {emp.location}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900 text-xs">{emp.shift}</div>
                      <div className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                        {formatTime12Ist(emp.shiftStart)} – {formatTime12Ist(emp.shiftEnd)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-xs font-bold text-secondary tabular-nums">
                        {formatHoursLabel(emp.customWorkHours)} / day
                      </div>
                      <div className="text-[11px] text-slate-500">Extra time = OT</div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 font-medium">{weekOffText}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {totalLeaves} days left
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        P:{emp.leaveBalances.paid} · S:{emp.leaveBalances.sick} · C:{emp.leaveBalances.casual}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-bold tabular-nums">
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
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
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

      <EmployeeFormModal
        open={modalOpen}
        employee={editingEmp}
        onClose={() => {
          setModalOpen(false);
          setEditingEmp(null);
        }}
      />
    </div>
  );
};
