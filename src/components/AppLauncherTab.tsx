'use client';

import React from 'react';
import AppLauncher from './AppLauncher/AppLauncher';

interface AppLauncherTabProps {
  currentEmail?: string | null;
  currentRole?: string;
  currentDepartment?: string;
  currentEmployeeId?: string;
  onNavigateToRegistry?: () => void;
  portalMode?: 'executive' | 'employee';
}

export default function AppLauncherTab({
  currentEmail,
  currentRole = 'owner',
  currentDepartment = '',
  currentEmployeeId = '',
  onNavigateToRegistry,
  portalMode = 'executive'
}: AppLauncherTabProps) {
  return (
    <AppLauncher
      currentEmail={currentEmail}
      currentRole={currentRole}
      currentDepartment={currentDepartment}
      currentEmployeeId={currentEmployeeId}
      onNavigateToRegistry={onNavigateToRegistry}
      portalMode={portalMode}
    />
  );
}
