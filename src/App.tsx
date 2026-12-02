/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ToastContainer } from './components/common/ToastContainer';
import { AdminShell } from './components/layouts/AdminShell';
import { AppProvider, useApp } from './context/AppContext';
import { LandingPage } from './pages/LandingPage';
import { AdminCalendarPage } from './pages/admin/AdminCalendarPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminEmployeesPage } from './pages/admin/AdminEmployeesPage';
import { AdminLeavePage } from './pages/admin/AdminLeavePage';
import { AdminQrPage } from './pages/admin/AdminQrPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminSettingsPage } from './pages/admin/AdminSecondaryPages';
import { EmployeePortalPage } from './pages/employee/EmployeePortalPage';

const AppRouter: React.FC = () => {
  const { route, navigate, employees, adminSession } = useApp();
  const [selectedCalendarEmpCode, setSelectedCalendarEmpCode] = useState<string>(
    employees[0]?.empCode || ''
  );

  useEffect(() => {
    setSelectedCalendarEmpCode(employees[0]?.empCode || '');
  }, [adminSession?.adminId]);

  useEffect(() => {
    if (employees.length > 0 && (!selectedCalendarEmpCode || !employees.some((e) => e.empCode === selectedCalendarEmpCode))) {
      setSelectedCalendarEmpCode(employees[0].empCode);
    }
  }, [employees, selectedCalendarEmpCode]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [route]);

  const openEmployeeCalendar = (empCode: string) => {
    setSelectedCalendarEmpCode(empCode);
    navigate('admin-calendar');
  };

  const renderPage = () => {
    if (route === 'landing' || route === 'signin') {
      return <LandingPage />;
    }
    if (route === 'employee-portal') {
      return <EmployeePortalPage />;
    }
    // Require saved Admin ID + Password authentication for all Admin panels
    if (!adminSession) {
      return <LandingPage />;
    }

    switch (route) {
      case 'admin-employees':
        return (
          <AdminShell>
            <AdminEmployeesPage onOpenEmployeeCalendar={openEmployeeCalendar} />
          </AdminShell>
        );
      case 'admin-calendar':
        return (
          <AdminShell>
            <AdminCalendarPage initialEmpCode={selectedCalendarEmpCode} />
          </AdminShell>
        );
      case 'admin-qr':
        return (
          <AdminShell>
            <AdminQrPage />
          </AdminShell>
        );
      case 'admin-leave':
        return (
          <AdminShell>
            <AdminLeavePage />
          </AdminShell>
        );
      case 'admin-reports':
        return (
          <AdminShell>
            <AdminReportsPage onOpenEmployeeCalendar={openEmployeeCalendar} />
          </AdminShell>
        );
      case 'admin-settings':
        return (
          <AdminShell>
            <AdminSettingsPage />
          </AdminShell>
        );
      case 'admin-dashboard':
      default:
        return (
          <AdminShell>
            <AdminDashboardPage onOpenEmployeeCalendar={openEmployeeCalendar} />
          </AdminShell>
        );
    }
  };

  return (
    <>
      {renderPage()}
      <ToastContainer />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
