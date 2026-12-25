'use client';

import React from 'react';
import { useOwnerAuth } from '@/src/context/OwnerAuthContext';
import OwnerLogin from './OwnerLogin';
import AccessDenied from './AccessDenied';

interface OwnerAuthGuardProps {
  children: React.ReactNode;
}

export default function OwnerAuthGuard({ children }: OwnerAuthGuardProps) {
  const { status, user, ownerProfile, deniedEmail, deniedUid, detectedRole, authError, authNotice, signOut, refreshAuth } = useOwnerAuth();

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-white dark:bg-[#121212] flex items-center justify-center transition-colors">
        <div className="flex flex-col items-center gap-3">
          <span className="h-8 w-8 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] rounded-full animate-spin" />
          <span className="text-xs text-gray-500 dark:text-gray-400 tracking-wider uppercase">Verifying owner session...</span>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated') {
    return (
      <OwnerLogin
        onSuccess={() => {}}
        externalNotice={authNotice}
        externalError={authError}
      />
    );
  }

  // If status is authorized (either executive owner or registered employee), grant access
  if (status === 'authorized') {
    return <>{children}</>;
  }

  // Truly unregistered or denied accounts
  return (
    <AccessDenied
      type="unauthorized"
      userEmail={deniedEmail || user?.email || ownerProfile?.email}
      userId={deniedUid || user?.uid || ownerProfile?.uid}
      detectedRole={detectedRole || ownerProfile?.role || 'unregistered'}
      errorMessage={authError || 'This email is not registered in the Solarithm directory. Please contact your administrator.'}
      onSignOut={signOut}
      onRetry={async () => {
        if (refreshAuth) {
          await refreshAuth();
        } else {
          window.location.reload();
        }
      }}
      onLoginSuccess={() => {}}
    />
  );
}
