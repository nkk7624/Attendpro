import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { formatHoursLabel, SHIFT_DEFINITIONS } from '../utils/shiftEngine';

type AuthTab = 'admin-login' | 'admin-signup' | 'employee-login' | 'employee-signup';

export const LandingPage: React.FC = () => {
  const {
    createAdminAccount,
    signInWithAdminCredentials,
    createEmployeeAccount,
    signInWithEmployeeCredentials,
    adminSession,
    employeeSession,
    rememberedAdminIds,
    rememberedEmployeeIds,
    navigate,
    signOut,
    signOutEmployee,
    orgSettings,
    dbReady,
  } = useApp();

  const authCardRef = useRef<HTMLDivElement | null>(null);
  const [activeTab, setActiveTab] = useState<AuthTab>('employee-login');

  // Admin Login state
  const [loginAdminId, setLoginAdminId] = useState(rememberedAdminIds[0] || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Admin Sign Up state
  const [signupAdminId, setSignupAdminId] = useState('');
  const [signupName, setSignupName] = useState('');
  const [signupCompany, setSignupCompany] = useState(orgSettings.companyName || 'AttendPro India');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirm, setSignupConfirm] = useState('');
  const [showSignupPw, setShowSignupPw] = useState(false);

  // Employee Login state
  const [empLoginId, setEmpLoginId] = useState(rememberedEmployeeIds[0] || '');
  const [empLoginPw, setEmpLoginPw] = useState('');
  const [showEmpLoginPw, setShowEmpLoginPw] = useState(false);
  const [needsEmpSignupPrompt, setNeedsEmpSignupPrompt] = useState(false);

  // Employee Sign Up state
  const [empSignupId, setEmpSignupId] = useState('');
  const [empSignupName, setEmpSignupName] = useState('');
  const [empSignupAdminId, setEmpSignupAdminId] = useState('');
  const [showEmpAdminField, setShowEmpAdminField] = useState(false);
  const [empSignupPw, setEmpSignupPw] = useState('');
  const [empSignupConfirm, setEmpSignupConfirm] = useState('');
  const [showEmpSignupPw, setShowEmpSignupPw] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!loginAdminId && rememberedAdminIds.length > 0) {
      setLoginAdminId(rememberedAdminIds[0]);
    }
  }, [loginAdminId, rememberedAdminIds]);

  useEffect(() => {
    if (!empLoginId && rememberedEmployeeIds.length > 0) {
      setEmpLoginId(rememberedEmployeeIds[0]);
    }
  }, [empLoginId, rememberedEmployeeIds]);

  const focusAuthTab = (tab: AuthTab) => {
    setActiveTab(tab);
    setErrorMsg('');
    setNeedsEmpSignupPrompt(false);
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    const res = await signInWithAdminCredentials(loginAdminId, loginPassword);
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.message);
    }
  };

  const handleAdminSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (signupPassword !== signupConfirm) {
      setErrorMsg('Passwords do not match. Please enter the same password twice.');
      return;
    }
    setSubmitting(true);
    const res = await createAdminAccount({
      adminId: signupAdminId,
      name: signupName,
      companyName: signupCompany,
      password: signupPassword,
    });
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.message);
    }
  };

  const handleEmployeeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsEmpSignupPrompt(false);
    setSubmitting(true);
    const res = await signInWithEmployeeCredentials(empLoginId, empLoginPw);
    setSubmitting(false);
    if (!res.ok) {
      if (res.needsSignup) {
        setNeedsEmpSignupPrompt(true);
      }
      setErrorMsg(res.message);
    }
  };

  const handleEmployeeSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (empSignupPw !== empSignupConfirm) {
      setErrorMsg('Passwords do not match. Please enter the same password twice.');
      return;
    }
    setSubmitting(true);
    const res = await createEmployeeAccount({
      empId: empSignupId,
      password: empSignupPw,
      name: empSignupName,
      employerAdminId: showEmpAdminField ? empSignupAdminId : undefined,
      autoSignIn: true,
    });
    setSubmitting(false);
    if (!res.ok) {
      if (res.ambiguous) {
        setShowEmpAdminField(true);
      }
      setErrorMsg(res.message);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            className="font-display font-extrabold text-xl tracking-tight text-primary whitespace-nowrap shrink-0"
          >
            AttendPro
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#features" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#shifts" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              IST Shifts
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              How It Works
            </a>
            <button
              type="button"
              onClick={() => focusAuthTab('employee-login')}
              className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Employee Login
            </button>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => focusAuthTab('admin-signup')}
              className="px-4 py-2 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Create Admin ID
            </button>
          </div>
        </div>
      </header>

      {/* Hero Split + Live Sign Up & Login Portal */}
      <section id="top" className="max-w-[1320px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          {/* Left Column: Value Proposition */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-5">
              <div className="text-xs font-semibold text-secondary">
                Workforce Attendance &amp; IST Shift Management
              </div>

              <h1
                className="font-display font-extrabold text-slate-900 tracking-tight leading-[1.1] max-w-xl"
                style={{ fontSize: 'clamp(2.25rem, 3.8vw, 3.35rem)', textWrap: 'balance' }}
              >
                Manage All Employees, IST Shifts &amp; QR Check-Ins in One Place
              </h1>

              <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                Each Admin creates a private saved ID and password to manage only the employees they add—custom daily work hours, Shift A/B/C schedules, next-day shifts, overtime, payroll, and PDF/Excel reports. Employees register a unique Employee ID and password (saved in the database and remembered in their browser) to view their dashboard and scan QR codes.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => focusAuthTab('admin-signup')}
                  className="px-5 py-2.5 rounded-lg bg-primary hover:bg-primary-container text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Create Admin Account
                </button>
                <button
                  type="button"
                  onClick={() => focusAuthTab('employee-login')}
                  className="px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Employee Login / Sign Up
                </button>
              </div>
            </div>

            {/* Clean Unboxed Quantitative Proof Row */}
            <div className="grid grid-cols-3 gap-4 pt-6 border-t border-slate-200">
              <div>
                <div className="font-display font-bold text-xl text-slate-900 font-mono tabular-nums">
                  3 IST Shifts
                </div>
                <div className="text-xs text-slate-500 mt-0.5">Shift A, B &amp; C overnight</div>
              </div>
              <div>
                <div className="font-display font-bold text-xl text-slate-900 font-mono tabular-nums">
                  Auto OT
                </div>
                <div className="text-xs text-slate-500 mt-0.5">Per-employee hour rules</div>
              </div>
              <div>
                <div className="font-display font-bold text-xl text-slate-900 font-mono tabular-nums">
                  QR + Reports
                </div>
                <div className="text-xs text-slate-500 mt-0.5">Live scans, PDF &amp; Excel</div>
              </div>
            </div>
          </div>

          {/* Right Column: Interactive Sign Up & Login Card */}
          <div ref={authCardRef} className="lg:col-span-6 flex items-stretch">
            <div className="w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display font-bold text-lg text-slate-900">
                      Sign In or Create Account
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {dbReady
                        ? 'Connected to cloud database · Unique IDs & passwords stay saved in browser'
                        : 'Connecting to cloud database...'}
                    </p>
                  </div>
                </div>

                {/* Saved Browser Session Quick Continue */}
                {employeeSession && (
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-emerald-900">
                        Saved Employee Session in Browser
                      </div>
                      <div className="text-xs text-emerald-800 mt-0.5">
                        Signed in as <strong>{employeeSession.name}</strong> (
                        <span className="font-mono font-semibold">{employeeSession.empCode}</span>)
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate('employee-portal')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Open Dashboard
                      </button>
                      <button
                        type="button"
                        onClick={signOutEmployee}
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-xs font-semibold text-emerald-800"
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}

                {adminSession && (
                  <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Saved Admin Session in Browser
                      </div>
                      <div className="text-xs text-slate-700 mt-0.5">
                        Signed in as <strong>{adminSession.name}</strong> (
                        <span className="font-mono font-semibold">{adminSession.adminId}</span>)
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate('admin-dashboard')}
                        className="px-3 py-1.5 rounded-lg bg-secondary hover:bg-secondary-container text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Open Admin Panel
                      </button>
                      <button
                        type="button"
                        onClick={signOut}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                      >
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}

                {/* 4 Segmented Portal Tabs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => focusAuthTab('employee-login')}
                    className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'employee-login'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Employee Login
                  </button>
                  <button
                    type="button"
                    onClick={() => focusAuthTab('employee-signup')}
                    className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'employee-signup'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Employee Sign Up
                  </button>
                  <button
                    type="button"
                    onClick={() => focusAuthTab('admin-login')}
                    className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'admin-login'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Admin Login
                  </button>
                  <button
                    type="button"
                    onClick={() => focusAuthTab('admin-signup')}
                    className={`py-2 px-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'admin-signup'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Create Admin ID
                  </button>
                </div>

                {/* Tab 1: Admin Login */}
                {activeTab === 'admin-login' && (
                  <form onSubmit={handleAdminLogin} className="flex flex-col gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Saved Admin ID
                      </label>
                      <input
                        type="text"
                        required
                        value={loginAdminId}
                        onChange={(e) => setLoginAdminId(e.target.value)}
                        placeholder="Enter your Admin ID (e.g. admin-01)"
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                      />
                      {rememberedAdminIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <span className="text-[11px] text-slate-500">Saved on this device:</span>
                          {rememberedAdminIds.map((id) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setLoginAdminId(id)}
                              className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                                loginAdminId.trim().toLowerCase() === id
                                  ? 'bg-secondary text-white border-secondary'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {id}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Password
                      </label>
                      <div className="relative">
                        <input
                          type={showLoginPw ? 'text' : 'password'}
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter your saved password"
                          className="w-full h-10 pl-3 pr-16 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLoginPw((v) => !v)}
                          className="absolute right-2.5 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
                        >
                          {showLoginPw ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>

                    {errorMsg && (
                      <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-lg">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-10 rounded-lg bg-secondary hover:bg-secondary-container disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                    >
                      {submitting ? 'Verifying...' : 'Sign In to Admin Panel'}
                    </button>

                    <div className="text-xs text-slate-500 flex items-center justify-between pt-1">
                      <span>First time here?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('admin-signup');
                          setErrorMsg('');
                        }}
                        className="font-semibold text-secondary hover:underline"
                      >
                        Create Admin ID &amp; Password
                      </button>
                    </div>
                  </form>
                )}

                {/* Tab 2: Admin Sign Up (Create ID & Password) */}
                {activeTab === 'admin-signup' && (
                  <form onSubmit={handleAdminSignup} className="flex flex-col gap-3.5 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Choose Admin ID
                        </label>
                        <input
                          type="text"
                          required
                          value={signupAdminId}
                          onChange={(e) => setSignupAdminId(e.target.value)}
                          placeholder="e.g. admin-01"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Your Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={signupName}
                          onChange={(e) => setSignupName(e.target.value)}
                          placeholder="e.g. Meera Deshmukh"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Company / Organization Name
                      </label>
                      <input
                        type="text"
                        required
                        value={signupCompany}
                        onChange={(e) => setSignupCompany(e.target.value)}
                        placeholder="e.g. AttendPro India"
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Create Password (6+ chars)
                        </label>
                        <div className="relative">
                          <input
                            type={showSignupPw ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={signupPassword}
                            onChange={(e) => setSignupPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full h-10 pl-3 pr-14 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                          <button
                            type="button"
                            onClick={() => setShowSignupPw((v) => !v)}
                            className="absolute right-2 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1"
                          >
                            {showSignupPw ? 'Hide' : 'Show'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Confirm Password
                        </label>
                        <input
                          type={showSignupPw ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={signupConfirm}
                          onChange={(e) => setSignupConfirm(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Use letters, numbers, hyphens (-) or underscores (_) for your Admin ID. Once saved to the database, you never need to create it again.
                    </p>

                    {errorMsg && (
                      <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-lg">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-10 rounded-lg bg-primary hover:bg-primary-container disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                    >
                      {submitting ? 'Saving to Database...' : 'Save Admin ID & Open Admin Panel'}
                    </button>
                  </form>
                )}

                {/* Tab 3: Employee Login (Unique ID + Password) */}
                {activeTab === 'employee-login' && (
                  <form onSubmit={handleEmployeeLogin} className="flex flex-col gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Employee ID
                      </label>
                      <input
                        type="text"
                        required
                        value={empLoginId}
                        onChange={(e) => setEmpLoginId(e.target.value)}
                        placeholder="Enter your Employee ID (e.g. EMP-101)"
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                      />
                      {rememberedEmployeeIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <span className="text-[11px] text-slate-500">Saved on this browser:</span>
                          {rememberedEmployeeIds.map((code) => (
                            <button
                              key={code}
                              type="button"
                              onClick={() => setEmpLoginId(code)}
                              className={`px-2 py-0.5 rounded border text-[11px] font-mono ${
                                empLoginId.trim().toUpperCase() === code
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {code}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Employee Password
                      </label>
                      <div className="relative">
                        <input
                          type={showEmpLoginPw ? 'text' : 'password'}
                          required
                          value={empLoginPw}
                          onChange={(e) => setEmpLoginPw(e.target.value)}
                          placeholder="Enter your unique employee password"
                          className="w-full h-10 pl-3 pr-16 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                        <button
                          type="button"
                          onClick={() => setShowEmpLoginPw((v) => !v)}
                          className="absolute right-2.5 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1.5 py-0.5"
                        >
                          {showEmpLoginPw ? 'Hide' : 'Show'}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        Your login stays saved in this browser so you won&apos;t need to sign in again.
                      </p>
                    </div>

                    {errorMsg && (
                      <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-lg flex flex-col gap-2">
                        <span>{errorMsg}</span>
                        {needsEmpSignupPrompt && (
                          <button
                            type="button"
                            onClick={() => {
                              setEmpSignupId(empLoginId);
                              focusAuthTab('employee-signup');
                            }}
                            className="w-fit px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                          >
                            Sign Up {empLoginId.trim().toUpperCase() || 'Employee ID'} Now
                          </button>
                        )}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                    >
                      {submitting ? 'Signing In...' : 'Sign In & Save in Browser'}
                    </button>

                    <div className="text-xs text-slate-500 flex items-center justify-between pt-1">
                      <span>New employee?</span>
                      <button
                        type="button"
                        onClick={() => focusAuthTab('employee-signup')}
                        className="font-semibold text-emerald-700 hover:underline"
                      >
                        Sign Up with Unique ID &amp; Password
                      </button>
                    </div>
                  </form>
                )}

                {/* Tab 4: Employee Sign Up (Unique ID + Unique Password) */}
                {activeTab === 'employee-signup' && (
                  <form onSubmit={handleEmployeeSignup} className="flex flex-col gap-3.5 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Unique Employee ID *
                        </label>
                        <input
                          type="text"
                          required
                          value={empSignupId}
                          onChange={(e) => setEmpSignupId(e.target.value)}
                          placeholder="e.g. EMP-107"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          value={empSignupName}
                          onChange={(e) => setEmpSignupName(e.target.value)}
                          placeholder="Required if ID is new"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Unique Password (6+ chars) *
                        </label>
                        <div className="relative">
                          <input
                            type={showEmpSignupPw ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={empSignupPw}
                            onChange={(e) => setEmpSignupPw(e.target.value)}
                            placeholder="Minimum 6 characters"
                            className="w-full h-10 pl-3 pr-14 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEmpSignupPw((v) => !v)}
                            className="absolute right-2 top-2 text-xs font-semibold text-slate-500 hover:text-slate-800 px-1"
                          >
                            {showEmpSignupPw ? 'Hide' : 'Show'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Confirm Password *
                        </label>
                        <input
                          type={showEmpSignupPw ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={empSignupConfirm}
                          onChange={(e) => setEmpSignupConfirm(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                    </div>

                    {showEmpAdminField ? (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-xs font-semibold text-slate-700">
                            Employer Admin ID (Optional)
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setShowEmpAdminField(false);
                              setEmpSignupAdminId('');
                            }}
                            className="text-[11px] text-slate-500 hover:text-slate-800"
                          >
                            Hide
                          </button>
                        </div>
                        <input
                          type="text"
                          value={empSignupAdminId}
                          onChange={(e) => setEmpSignupAdminId(e.target.value)}
                          placeholder="Enter Admin ID (e.g. admin-01)"
                          className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-secondary/30"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowEmpAdminField(true)}
                        className="text-[11px] font-medium text-secondary hover:underline w-fit text-left"
                      >
                        Optional: Link to a specific Employer Admin ID
                      </button>
                    )}

                    <p className="text-[11px] text-slate-500">
                      Every Employee ID and Password must be unique in the database. Your credentials are saved permanently and remembered in this browser.
                    </p>

                    {errorMsg && (
                      <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 p-2.5 rounded-lg">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                    >
                      {submitting ? 'Saving Credentials...' : 'Sign Up & Open Employee Dashboard'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities / Features Bento Grid */}
      <section id="features" className="border-t border-slate-200 bg-white">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-14 flex flex-col gap-8">
          <div className="flex flex-col gap-2 max-w-2xl">
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
              Built for Simple Daily Team Attendance
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every rule—from custom daily shift hours and overtime calculation to printable QR check-in posters—lives in one clean system synced in real time.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-secondary">01. Full Admin Control &amp; Saved Accounts</div>
                <h3 className="font-display font-bold text-lg text-slate-900 mt-1">
                  Manage Every Employee&apos;s Hours, Shifts &amp; Week Offs
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Create your Admin ID and password once and access all employees from any browser. Add new staff, update departments, set custom daily work hour targets per employee, approve leave requests, and edit any day on the attendance calendar.
                </p>
              </div>
              <div className="text-xs text-slate-500 border-t border-slate-200 pt-3">
                Saved Admin Credentials · Multi-Employee Roster · Custom Daily Work Hours
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-secondary">02. Printable QR Check-In</div>
                <h3 className="font-display font-bold text-lg text-slate-900 mt-1">
                  Scan QR for Real-Time In &amp; Out
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Print A4 QR posters per gate from the Admin panel. Employees log in with their Employee ID and scan the poster using the inbuilt camera scanner to log IST Clock In and Clock Out immediately.
                </p>
              </div>
              <div className="text-xs text-slate-500 border-t border-slate-200 pt-3">
                A4 Print Poster · PNG &amp; PDF Poster · Camera + Upload
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-secondary">03. Automatic Overtime (OT)</div>
                <h3 className="font-display font-bold text-lg text-slate-900 mt-1">
                  Instant Extra-Hours Calculation
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Whenever an employee works longer than their customized daily shift hours (including overnight Shift C), the extra time is automatically calculated and recorded as OT.
                </p>
              </div>
              <div className="text-xs text-slate-500 border-t border-slate-200 pt-3">
                Overnight Shift Math · Automatic + Editable OT
              </div>
            </div>

            <div className="lg:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-secondary">04. Employee Calendar &amp; PDF / Excel Reports</div>
                <h3 className="font-display font-bold text-lg text-slate-900 mt-1">
                  Day-by-Day Calendar Tracking &amp; One-Click Export
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Inspect any employee&apos;s monthly calendar showing Present, Absent, Week Off, Leave, Shift, Work Hours, and OT. Export accurate latest totals across all employees directly to formatted PDF or Excel (.xlsx).
                </p>
              </div>
              <div className="text-xs text-slate-500 border-t border-slate-200 pt-3">
                Single-Employee Calendar · Latest Database Totals · PDF &amp; Excel (.xlsx)
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Indian Standard Time (IST) Shift Schedule Section */}
      <section id="shifts" className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-14 flex flex-col gap-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-2xl text-slate-900">
                Indian Standard Time (IST) Shifts
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Standard schedules ready out of the box, with customizable daily work hours for every employee.
              </p>
            </div>
            <span className="text-xs font-mono font-semibold text-slate-500">Asia/Kolkata (IST +05:30)</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(['Shift A', 'Shift B', 'Shift C'] as const).map((code) => {
              const def = SHIFT_DEFINITIONS[code];
              return (
                <div key={code} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-base text-slate-900">{def.name}</span>
                    <span className="font-mono text-sm font-bold text-secondary tabular-nums">
                      {formatHoursLabel(def.defaultHours)}
                    </span>
                  </div>
                  <div className="text-sm font-mono text-slate-700 tabular-nums">{def.timeLabelIst}</div>
                  <div className="text-xs text-slate-500 mt-1">
                    {def.overnight
                      ? 'Overnight shift · Extra hours past target auto-calculate as OT'
                      : 'Daytime shift · Extra hours past target auto-calculate as OT'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How the App Works Section */}
      <section id="how-it-works" className="border-t border-slate-200 bg-white">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-14 flex flex-col gap-8">
          <div className="max-w-2xl">
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
              How AttendPro Works in 4 Steps
            </h2>
            <p className="text-sm text-slate-600 mt-1.5">
              Start in under two minutes with permanent database storage for your credentials and attendance records.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="border border-slate-200 rounded-xl p-5 flex flex-col gap-2 bg-slate-50/60">
              <div className="font-mono text-xs font-bold text-secondary">Step 01</div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Create Admin ID &amp; Password
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Open the <strong>Create Admin ID</strong> tab above once. Your ID and password hash save permanently in the cloud database so you can sign in anytime without recreating an account.
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-5 flex flex-col gap-2 bg-slate-50/60">
              <div className="font-mono text-xs font-bold text-secondary">Step 02</div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Add Team &amp; Print QR Poster
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Inside the Admin Panel, assign each employee an ID (like <span className="font-mono">EMP-101</span>), pick Shift A/B/C and daily work hours, and print the QR Check-In poster.
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-5 flex flex-col gap-2 bg-slate-50/60">
              <div className="font-mono text-xs font-bold text-secondary">Step 03</div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Employee Sign Up &amp; QR Scan
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Employees register once with a unique Employee ID and unique password (kept saved in their browser so they never need to log in again) and tap <em>Scan QR to Clock In / Clock Out</em>.
              </p>
            </div>

            <div className="border border-slate-200 rounded-xl p-5 flex flex-col gap-2 bg-slate-50/60">
              <div className="font-mono text-xs font-bold text-secondary">Step 04</div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Track Calendar &amp; Export
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Admin sees live check-ins instantly, reviews Present/Absent/Week Off calendars, approves leaves, and exports updated totals to PDF or Excel (.xlsx).
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-slate-50 mt-auto">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-slate-900">AttendPro</span>
            <span aria-hidden="true">·</span>
            <span>IST Workforce Attendance &amp; QR Check-In</span>
          </div>
          <div className="flex items-center gap-5">
            <button type="button" onClick={() => focusAuthTab('admin-login')} className="hover:text-slate-900">
              Admin Login
            </button>
            <button type="button" onClick={() => focusAuthTab('admin-signup')} className="hover:text-slate-900">
              Create Admin ID
            </button>
            <button type="button" onClick={() => focusAuthTab('employee-login')} className="hover:text-slate-900">
              Employee Login
            </button>
            <button type="button" onClick={() => focusAuthTab('employee-signup')} className="hover:text-slate-900">
              Employee Sign Up
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
