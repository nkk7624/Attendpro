import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import type { AppRoute } from '../../types/attendpro';
import { getIstNowString } from '../../utils/shiftEngine';
import { BrandLogo } from '../common/BrandLogo';

const PAGE_TITLES: Record<string, string> = {
  'admin-dashboard': 'Admin Overview',
  'admin-employees': 'Employees & Shifts',
  'admin-calendar': 'Employee Calendar',
  'admin-qr': 'QR Check-In & Live Scans',
  'admin-leave': 'Leave & Approvals',
  'admin-reports': 'Reports & Export',
  'admin-settings': 'Shift Rules & Settings',
};

export const AdminShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { route, navigate, orgSettings, leaveRequests, adminSession, signOut } = useApp();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [istClock, setIstClock] = useState(() => getIstNowString());

  const employeeLoginHref = (() => {
    if (typeof window === 'undefined') return '?view=employee-login';
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'employee-login');
    return url.toString();
  })();

  useEffect(() => {
    const t = window.setInterval(() => setIstClock(getIstNowString()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const pendingLeaves = leaveRequests.filter((l) => l.status === 'Pending').length;

  const navItems: { route: AppRoute; label: string; icon: string; badge?: number }[] = [
    { route: 'admin-dashboard', label: 'Overview', icon: 'dashboard' },
    { route: 'admin-employees', label: 'Employees & Shifts', icon: 'groups' },
    { route: 'admin-calendar', label: 'Employee Calendar', icon: 'calendar_month' },
    { route: 'admin-qr', label: 'QR Check-In', icon: 'qr_code_2' },
    { route: 'admin-leave', label: 'Leave & Approvals', icon: 'event_available', badge: pendingLeaves },
    { route: 'admin-reports', label: 'Reports & Export', icon: 'picture_as_pdf' },
    { route: 'admin-settings', label: 'Shift Rules', icon: 'schedule' },
  ];

  const handleNav = (r: AppRoute) => {
    navigate(r);
    setMobileMenuOpen(false);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between select-none">
      <div>
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <button type="button" onClick={() => handleNav('admin-dashboard')} className="text-left">
            <BrandLogo variant="dark" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white p-1"
            aria-label="Close menu"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        </div>

        <div className="px-4 py-4 border-b border-white/10">
          <div className="text-xs font-semibold text-white truncate">{orgSettings.companyName}</div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">{orgSettings.timezone}</div>
        </div>

        <nav className="p-3 flex flex-col gap-1">
          {navItems.map((item) => {
            const active = route === item.route;
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-secondary text-white font-semibold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[19px] shrink-0">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[11px] font-bold">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="p-3 border-t border-white/10 flex flex-col gap-2">
        {adminSession && (
          <div className="px-3 py-2 rounded-lg bg-white/5 text-xs">
            <div className="font-semibold text-white truncate">{adminSession.name}</div>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              Admin ID: {adminSession.adminId}
            </div>
          </div>
        )}
        <a
          href={employeeLoginHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setMobileMenuOpen(false)}
          className="w-full py-2.5 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white flex items-center justify-between transition-colors"
        >
          <span>Employee ID Dashboard</span>
          <span className="material-symbols-outlined text-base">open_in_new</span>
        </a>
        <button
          type="button"
          onClick={signOut}
          className="w-full py-2 px-3 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white flex items-center justify-between transition-colors"
        >
          <span>Sign Out</span>
          <span className="material-symbols-outlined text-base">logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 print:bg-white">
      <aside className="fixed left-0 top-0 h-full w-60 bg-primary text-white z-40 hidden lg:flex flex-col print:hidden">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[70] lg:hidden flex print:hidden">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 h-full bg-primary text-white z-10">{sidebarContent}</aside>
        </div>
      )}

      <div className="lg:pl-60 print:pl-0">
        <header className="sticky top-0 h-16 bg-white border-b border-slate-200 z-30 px-4 lg:px-6 flex items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-700"
              aria-label="Open menu"
            >
              <span className="material-symbols-outlined text-xl">menu</span>
            </button>
            <h1 className="font-display font-bold text-base text-slate-900 truncate">
              {PAGE_TITLES[route] || 'Admin'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono font-semibold text-slate-600 tabular-nums">
              <span className="material-symbols-outlined text-base text-secondary">schedule</span>
              <span>{istClock}</span>
            </div>
            <a
              href={employeeLoginHref}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <span>Employee ID Login</span>
              <span className="material-symbols-outlined text-sm text-slate-500">open_in_new</span>
            </a>
          </div>
        </header>

        <main className="p-4 lg:p-6 max-w-[1400px] mx-auto print:p-0 print:max-w-none">{children}</main>
      </div>
    </div>
  );
};
