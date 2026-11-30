import React, { useState } from 'react';
import { BrandLogo } from '../components/common/BrandLogo';
import { useApp } from '../context/AppContext';

export const SignInPage: React.FC = () => {
  const { signInAsAdmin, lookupEmployeeById, employees, orgSettings } = useApp();
  const [mode, setMode] = useState<'admin' | 'employee'>('admin');
  const [empCode, setEmpCode] = useState('EMP-101');
  const [adminEmail, setAdminEmail] = useState(orgSettings.adminEmail);
  const [password, setPassword] = useState('••••••••••••');
  const [errorMsg, setErrorMsg] = useState('');

  const handleAdminSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!adminEmail.trim() || !password.trim()) {
      setErrorMsg('Please enter your admin email and password.');
      return;
    }
    signInAsAdmin();
  };

  const handleEmployeeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const ok = lookupEmployeeById(empCode);
    if (!ok) {
      setErrorMsg(`Employee ID "${empCode}" not found. Try one of the IDs below.`);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8 flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <BrandLogo variant="light" />
          <h1 className="font-display font-bold text-xl text-slate-900 mt-3">
            {orgSettings.companyName}
          </h1>
          <p className="text-xs text-slate-500">
            Admin console for shifts &amp; QR posters, or Employee ID login with inbuilt QR attendance scanner.
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setErrorMsg('');
            }}
            className={`py-2 rounded-md text-xs font-semibold transition-colors ${
              mode === 'admin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Admin Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('employee');
              setErrorMsg('');
            }}
            className={`py-2 rounded-md text-xs font-semibold transition-colors ${
              mode === 'employee' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Employee ID Login
          </button>
        </div>

        {mode === 'admin' ? (
          <form onSubmit={handleAdminSubmit} className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email</label>
              <input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900"
              />
            </div>
            {errorMsg && <div className="text-xs text-rose-700 bg-rose-50 p-2.5 rounded-lg">{errorMsg}</div>}
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-secondary hover:bg-secondary-container text-white text-sm font-semibold"
            >
              Sign In as Admin
            </button>
          </form>
        ) : (
          <form onSubmit={handleEmployeeSubmit} className="flex flex-col gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Employee ID</label>
              <input
                type="text"
                value={empCode}
                onChange={(e) => setEmpCode(e.target.value)}
                placeholder="e.g. EMP-101"
                className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Open your dashboard to scan QR for In/Out time and check calendar-wise attendance, shifts, work hours &amp; OT.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {employees.slice(0, 6).map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setEmpCode(emp.empCode)}
                  className={`px-2 py-1 rounded border text-[11px] font-mono ${
                    empCode.toUpperCase() === emp.empCode
                      ? 'bg-secondary text-white border-secondary'
                      : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {emp.empCode}
                </button>
              ))}
            </div>
            {errorMsg && <div className="text-xs text-rose-700 bg-rose-50 p-2.5 rounded-lg">{errorMsg}</div>}
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-primary hover:bg-primary-container text-white text-sm font-semibold"
            >
              Open My Dashboard
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
