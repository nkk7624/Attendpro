import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { LeaveRequestItem } from '../../types/attendpro';
import { formatShortDate, getIstTodayIso } from '../../utils/shiftEngine';

export const AdminLeavePage: React.FC = () => {
  const { employees, leaveRequests, decideLeaveRequest, addAdminLeave } = useApp();
  const [filter, setFilter] = useState<'All' | 'Pending' | 'Approved' | 'Declined'>('All');
  const [addOpen, setAddOpen] = useState(false);

  const [empCode, setEmpCode] = useState(employees[0]?.empCode || '');
  const [leaveType, setLeaveType] = useState<LeaveRequestItem['leaveType']>('Paid Leave');
  const [startDate, setStartDate] = useState(getIstTodayIso());
  const [endDate, setEndDate] = useState(getIstTodayIso());
  const [reason, setReason] = useState('');
  const [initialStatus, setInitialStatus] = useState<'Approved' | 'Pending'>('Approved');

  useEffect(() => {
    if (employees.length > 0 && !employees.some((e) => e.empCode === empCode)) {
      setEmpCode(employees[0].empCode);
    } else if (employees.length === 0) {
      setEmpCode('');
    }
  }, [empCode, employees]);

  const empMap = useMemo(() => {
    const map = new Map(employees.map((e) => [e.empCode, e]));
    return map;
  }, [employees]);

  const counts = useMemo(() => {
    return {
      pending: leaveRequests.filter((l) => l.status === 'Pending').length,
      approved: leaveRequests.filter((l) => l.status === 'Approved').length,
      declined: leaveRequests.filter((l) => l.status === 'Declined').length,
    };
  }, [leaveRequests]);

  const filtered = useMemo(() => {
    if (filter === 'All') return leaveRequests;
    return leaveRequests.filter((l) => l.status === filter);
  }, [filter, leaveRequests]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    addAdminLeave({
      empCode,
      leaveType,
      startDate,
      endDate: endDate < startDate ? startDate : endDate,
      reason,
      status: initialStatus,
    });
    setAddOpen(false);
    setReason('');
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900">Leave &amp; Approvals</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Approve or reject employee leave applications. Approved leaves automatically update the employee&apos;s attendance calendar.
          </p>
        </div>
        <button
          type="button"
          disabled={employees.length === 0}
          onClick={() => setAddOpen(true)}
          className="px-4 py-2.5 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 w-fit whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-base">add</span>
          <span>Add Leave</span>
        </button>
      </div>

      {/* Summary Row */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Waiting Review</div>
          <div className="text-2xl font-display font-bold text-amber-700 font-mono tabular-nums mt-1">
            {counts.pending}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Approved</div>
          <div className="text-2xl font-display font-bold text-emerald-700 font-mono tabular-nums mt-1">
            {counts.approved}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Rejected</div>
          <div className="text-2xl font-display font-bold text-rose-700 font-mono tabular-nums mt-1">
            {counts.declined}
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { key: 'All', label: 'All' },
            { key: 'Pending', label: 'Pending' },
            { key: 'Approved', label: 'Approved' },
            { key: 'Declined', label: 'Rejected' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
              filter === tab.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Leave Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-4">Employee</th>
                <th className="py-3 px-4">Leave Type</th>
                <th className="py-3 px-4">Dates</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((req) => {
                const emp = empMap.get(req.empCode);
                const leftBal = emp
                  ? req.leaveType === 'Paid Leave'
                    ? emp.leaveBalances.paid
                    : req.leaveType === 'Sick Leave'
                    ? emp.leaveBalances.sick
                    : emp.leaveBalances.casual
                  : null;
                const badgeClass =
                  req.status === 'Approved'
                    ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                    : req.status === 'Declined'
                    ? 'text-rose-700 bg-rose-50 border-rose-200'
                    : 'text-amber-700 bg-amber-50 border-amber-200';
                return (
                  <tr key={req.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{req.empName}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {req.empCode} · {req.department}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-semibold text-slate-800">{req.leaveType}</div>
                      {leftBal !== null && (
                        <div className="text-[11px] font-mono text-slate-500">
                          Balance: {leftBal}d left
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                      {formatShortDate(req.startDate)}
                      {req.endDate !== req.startDate ? ` – ${formatShortDate(req.endDate)}` : ''}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {req.days}d
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate" title={req.reason}>
                      {req.reason}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold ${badgeClass}`}
                      >
                        {req.status === 'Declined' ? 'Rejected' : req.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {req.status === 'Pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => decideLeaveRequest(req.id, 'Approved')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => decideLeaveRequest(req.id, 'Declined')}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {req.status === 'Approved' ? 'Approved' : 'Rejected'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                    No leave records in this category.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Leave Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-4">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-primary text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Add Leave for Employee</h3>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="text-slate-300 hover:text-white p-1"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-5 flex flex-col gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Employee</label>
                <select
                  value={empCode}
                  onChange={(e) => setEmpCode(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.empCode}>
                      {e.empCode} — {e.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Leave Type</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveRequestItem['leaveType'])}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                  >
                    <option value="Paid Leave">Paid Leave</option>
                    <option value="Sick Leave">Sick Leave</option>
                    <option value="Casual Leave">Casual Leave</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as 'Approved' | 'Pending')}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                  >
                    <option value="Approved">Approved (Mark Calendar)</option>
                    <option value="Pending">Pending Review</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setStartDate(nextStart);
                      if (endDate < nextStart) {
                        setEndDate(nextStart);
                      }
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">End Date</label>
                  <input
                    type="date"
                    min={startDate}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
                <input
                  type="text"
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Optional reason..."
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold"
                >
                  Save Leave
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
