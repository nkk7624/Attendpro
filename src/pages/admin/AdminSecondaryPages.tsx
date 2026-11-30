import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DEMO_ADMIN_ID } from '../../data/initialData';
import { formatHoursLabel, SHIFT_DEFINITIONS } from '../../utils/shiftEngine';

export const AdminSettingsPage: React.FC = () => {
  const { orgSettings, updateOrgSettings, resetDemoData, adminSession } = useApp();
  const [companyName, setCompanyName] = useState(orgSettings.companyName);
  const [adminName, setAdminName] = useState(orgSettings.adminName);
  const [adminEmail, setAdminEmail] = useState(orgSettings.adminEmail);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setCompanyName(orgSettings.companyName);
    setAdminName(orgSettings.adminName);
    setAdminEmail(orgSettings.adminEmail);
  }, [orgSettings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateOrgSettings({
      companyName: companyName.trim() || orgSettings.companyName,
      adminName: adminName.trim() || orgSettings.adminName,
      adminEmail: adminEmail.trim() || orgSettings.adminEmail,
    });
  };

  return (
    <div className="flex flex-col gap-6 max-w-4xl">
      <div>
        <h2 className="font-display font-bold text-2xl text-slate-900">Shift Rules &amp; Company Settings</h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Standard Indian Standard Time (IST) shift timings and overtime calculation rules.
        </p>
      </div>

      {/* Standard IST Shift Reference */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display font-bold text-base text-slate-900">Indian Standard Time (IST) Shift Presets</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Each employee&apos;s daily target work hours can also be customized individually in Employees &amp; Shifts. Any hours worked above their daily target count as OT.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Shift Name</th>
                <th className="py-3 px-5">IST Schedule</th>
                <th className="py-3 px-5">Standard Hours</th>
                <th className="py-3 px-5">Overtime Rule</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {(['Shift A', 'Shift B', 'Shift C'] as const).map((code) => {
                const def = SHIFT_DEFINITIONS[code];
                return (
                  <tr key={code}>
                    <td className="py-3.5 px-5 font-semibold text-slate-900">{def.name}</td>
                    <td className="py-3.5 px-5 font-mono text-xs text-slate-700 tabular-nums">
                      {def.timeLabelIst}
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs font-bold text-secondary tabular-nums">
                      {formatHoursLabel(def.defaultHours)}
                    </td>
                    <td className="py-3.5 px-5 text-xs text-slate-600">
                      Worked hours &gt; {formatHoursLabel(def.defaultHours)} (or employee custom hours) = OT
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Company Settings Form */}
      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
        <h3 className="font-display font-bold text-base text-slate-900">Company Information</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Timezone</label>
            <input
              type="text"
              value={orgSettings.timezone}
              disabled
              className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-100 text-sm text-slate-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Name</label>
            <input
              type="text"
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email</label>
            <input
              type="email"
              value={adminEmail}
              onChange={(e) => setAdminEmail(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div>
            {adminSession?.adminId === DEMO_ADMIN_ID ? (
              confirmReset ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetDemoData();
                      setConfirmReset(false);
                    }}
                    className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    Confirm Reset Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-600"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Reset Sample Data
                </button>
              )
            ) : (
              <span className="text-xs text-slate-500">
                Private Admin Workspace · ID: <span className="font-mono font-semibold">{adminSession?.adminId}</span>
              </span>
            )}
          </div>

          <button
            type="submit"
            className="px-5 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold"
          >
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
};
