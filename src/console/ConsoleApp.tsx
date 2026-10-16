import React, { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../lib/queryClient';
import { ThemeProvider } from '../lib/ThemeContext';
import { LanguageProvider } from '../lib/LanguageContext';
import { AuthProvider } from '../lib/AuthContext';
import { ToastProvider } from '../lib/ToastContext';
import { AdminDashboardSkeleton } from '../components/ui/Skeleton';
import { ConsoleGate } from './ConsoleGate';

const AdminPage = lazy(() => import('../pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const EmployeeDashboardPage = lazy(() => import('../pages/EmployeeDashboardPage').then((m) => ({ default: m.EmployeeDashboardPage })));

/**
 * The staff console: the admin dashboard at "/" and the employee panel at "/employee", and
 * nothing else. The query cache is the platform's one client WITHOUT the persistence layer the
 * public app uses: staff data never leaves this tab's memory.
 */
export function ConsoleApp() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <LanguageProvider>
          <AuthProvider>
            <ToastProvider>
              <ConsoleGate>
                <Suspense fallback={<AdminDashboardSkeleton />}>
                  <Routes>
                    <Route path="/" element={<AdminPage />} />
                    <Route path="/employee" element={<EmployeeDashboardPage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ConsoleGate>
            </ToastProvider>
          </AuthProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
