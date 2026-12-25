'use client';

import React, { useState } from 'react';
import BrandingIcon from '@/src/components/BrandingIcon';
import { 
  ShieldCheck, 
  Lock, 
  Mail, 
  Eye, 
  EyeOff, 
  AlertCircle, 
  ArrowRight,
  LayoutGrid,
  Clock,
  KeyRound,
  CheckCircle2,
  X,
  Sparkles,
  Send
} from 'lucide-react';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  signOut 
} from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  doc, 
  getDoc, 
  setDoc
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { COLLECTIONS } from '@/src/config/schema';
import { 
  useOwnerAuth, 
  OwnerProfile, 
  isOwnerRecord, 
  findOwnerRecordAcrossCollections, 
  mirrorOwnerToUsers,
  mirrorAccountToUsers,
  isKnownOwnerEmail,
  isRecordDeactivated,
  isOfficialWorkEmailForRecord,
  getOwnerPairedEmails,
  EMPLOYEE_WORK_EMAIL_POLICY_ERROR
} from '@/src/context/OwnerAuthContext';
import { logAuditEvent } from '@/src/lib/masterHub';

interface OwnerLoginProps {
  onSuccess: (userProfile: any) => void;
  externalError?: string | null;
  externalNotice?: string | null;
}

export default function OwnerLogin({ onSuccess, externalError, externalNotice }: OwnerLoginProps) {
  const { setAuthorizedOwner, setAuthorizedEmployee } = useOwnerAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(externalError || null);

  // Set / Reset Password Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalStep, setModalStep] = useState<'verify' | 'set_password' | 'reset_dispatched' | 'success'>('verify');
  const [modalEmail, setModalEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState<string | null>(null);
  const [verifiedAccountData, setVerifiedAccountData] = useState<{
    name?: string;
    email: string;
    docId?: string;
    source?: 'users' | 'employees' | null;
    userData?: any;
    isOwner?: boolean;
    role?: string;
    department?: string;
    designation?: string;
    employeeId?: string;
  } | null>(null);

  /**
   * Primary Login Handler
   * Authenticates both Executive Owners and Registered Employees
   */
  const handleLogin = async (e?: React.FormEvent | React.MouseEvent) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setError('Please enter your work or registered email address.');
      return;
    }

    // Direct fix for cleanPassword:
    const cleanPassword = password;
    if (!cleanPassword) {
      setError('Please enter your access password or security PIN.');
      return;
    }

    // Dual-Identity Email Access Policy:
    // Rule A — Employees (role !== 'owner') MUST authenticate ONLY using their Official Work Email from Employee Directory.
    // Rule B — Verified Owners (role === 'owner' or verified owner emails) may sign in with Official Work Email OR Personal Email.
    setLoading(true);
    setError(null);

    try {
      let preMatchedDirectoryRecord: any = null;
      if (db) {
        try {
          preMatchedDirectoryRecord = await findOwnerRecordAcrossCollections(db, cleanEmail);
        } catch {}
      }

      const isOwnerCandidate =
        isKnownOwnerEmail(cleanEmail) ||
        Boolean(preMatchedDirectoryRecord?.isOwner) ||
        isOwnerRecord(preMatchedDirectoryRecord?.docData);

      if (
        !isOwnerCandidate &&
        preMatchedDirectoryRecord?.docData &&
        isRecordDeactivated(preMatchedDirectoryRecord.docData)
      ) {
        setError('Directory record is marked inactive in /employees (Contact HR).');
        setLoading(false);
        return;
      }

      if (!isOwnerCandidate) {
        const isAllowedEmployeeEmail = preMatchedDirectoryRecord?.docData
          ? isOfficialWorkEmailForRecord(cleanEmail, preMatchedDirectoryRecord.docData)
          : cleanEmail.endsWith('@solarithmdesign.com');

        if (!isAllowedEmployeeEmail) {
          setError(EMPLOYEE_WORK_EMAIL_POLICY_ERROR);
          setLoading(false);
          return;
        }
      }

      // 1. Firebase Auth sign in: try entered email FIRST; if Owner entered Personal Email and Firebase
      // returns auth/user-not-found, auth/invalid-credential, auth/wrong-password, or auth/user-disabled,
      // automatically retry paired work/personal email.
      let userCredential = null;
      let effectiveEmail = cleanEmail;

      const candidateEmails: string[] = [cleanEmail];
      if (isOwnerCandidate) {
        for (const paired of getOwnerPairedEmails(cleanEmail, preMatchedDirectoryRecord?.docData)) {
          if (!candidateEmails.includes(paired)) {
            candidateEmails.push(paired);
          }
        }
      }

      let lastAuthErr: any = null;
      const attemptErrors: Array<{ email: string; code: string; err: any }> = [];

      for (const candEmail of candidateEmails) {
        try {
          userCredential = await signInWithEmailAndPassword(auth, candEmail, cleanPassword);
          if (userCredential?.user) {
            effectiveEmail = candEmail;
            break;
          }
        } catch (candErr: any) {
          const errCode = String(candErr?.code || '');
          lastAuthErr = candErr;
          attemptErrors.push({ email: candEmail, code: errCode, err: candErr });

          const isRetryableCode =
            errCode === 'auth/user-not-found' ||
            errCode === 'auth/invalid-credential' ||
            errCode === 'auth/wrong-password' ||
            (isOwnerCandidate && errCode === 'auth/user-disabled');

          if (!isRetryableCode) {
            break;
          }
        }
      }

      if (!userCredential?.user) {
        if (attemptErrors.length > 0 && attemptErrors.every((a) => a.code === 'auth/user-disabled')) {
          setError(
            `Firebase Auth account is disabled in Firebase Console for ${attemptErrors.map((a) => a.email).join(', ')}.`
          );
          setLoading(false);
          return;
        }

        if (
          isOwnerCandidate &&
          !cleanEmail.endsWith('@solarithmdesign.com') &&
          (lastAuthErr?.code === 'auth/user-not-found' ||
            lastAuthErr?.code === 'auth/invalid-credential' ||
            lastAuthErr?.code === 'auth/wrong-password')
        ) {
          setError(
            `Could not sign in with ${cleanEmail}${
              candidateEmails.length > 1 ? ' or your paired work email' : ''
            }. If you have not initialized your personal email in Firebase Auth yet, click 'Set / Reset Password' below to set a password directly.`
          );
          setLoading(false);
          return;
        }
        throw lastAuthErr || new Error('Authentication failed');
      }

      const user = userCredential.user;

      // 2. Dual-collection verification check against Firestore (/employees SSOT + /users)
      let isOwner = isKnownOwnerEmail(cleanEmail) || isKnownOwnerEmail(effectiveEmail) || isKnownOwnerEmail(user.email);
      let userProfileData: any = null;
      let resolvedDirMatch: any = preMatchedDirectoryRecord;

      if (db) {
        const [directUserSnap, dirMatch] = await Promise.all([
          getDoc(doc(db, COLLECTIONS.USERS, user.uid)).catch(() => null),
          preMatchedDirectoryRecord?.docData
            ? Promise.resolve(preMatchedDirectoryRecord)
            : findOwnerRecordAcrossCollections(db, cleanEmail)
        ]);
        resolvedDirMatch = dirMatch;

        const directData = directUserSnap && directUserSnap.exists() ? directUserSnap.data() : null;
        const dirData = dirMatch?.docData || null;

        if (
          Boolean(dirMatch?.isOwner) ||
          isOwnerRecord(dirData) ||
          isOwnerRecord(directData)
        ) {
          isOwner = true;
        }

        // Reject disabled/inactive accounts ONLY for non-owner employees
        if (
          !isOwner &&
          ((dirData && isRecordDeactivated(dirData)) ||
            (!dirData && directData && isRecordDeactivated(directData)))
        ) {
          await signOut(auth).catch(() => {});
          setError('Directory record is marked inactive in /employees (Contact HR).');
          setLoading(false);
          return;
        }

        if (dirData && directData) {
          userProfileData = {
            id: dirMatch.docId || directUserSnap!.id,
            uid: user.uid,
            email: dirData.email || user.email || cleanEmail,
            ...directData,
            ...dirData
          };
        } else if (dirData) {
          userProfileData = {
            id: dirMatch.docId || user.uid,
            uid: user.uid,
            email: dirData.email || user.email || cleanEmail,
            ...dirData
          };
        } else if (directData) {
          userProfileData = {
            id: directUserSnap!.id,
            uid: user.uid,
            email: user.email || cleanEmail,
            ...directData
          };
        }

        if (userProfileData && isOwnerRecord(userProfileData)) {
          isOwner = true;
        }
      }

      // If user is not found in either collection, deny access
      if (!isOwner && !userProfileData) {
        await signOut(auth).catch(() => {});
        setError('This email is not registered in the Solarithm directory. Please contact your administrator.');
        setLoading(false);
        return;
      }

      // Employee official work email enforcement (Rule A)
      if (!isOwner && !isOfficialWorkEmailForRecord(effectiveEmail, userProfileData)) {
        await signOut(auth).catch(() => {});
        setError(EMPLOYEE_WORK_EMAIL_POLICY_ERROR);
        setLoading(false);
        return;
      }

      if (isOwner) {
        const profile: OwnerProfile = {
          uid: user.uid,
          email: userProfileData?.email || user.email || cleanEmail,
          name: userProfileData?.name || user.displayName || 'Executive Owner',
          role: 'owner',
          assignedRole: 'owner',
          ...userProfileData,
          status: 'active',
          active: true
        };

        if (db) {
          await mirrorOwnerToUsers(db, userProfileData?.email || cleanEmail, profile, user.uid);
          if (resolvedDirMatch?.source === 'employees' && resolvedDirMatch?.docId) {
            await setDoc(
              doc(db, COLLECTIONS.EMPLOYEES, resolvedDirMatch.docId),
              {
                status: 'active',
                active: true,
                updatedAt: new Date().toISOString()
              },
              { merge: true }
            ).catch((empErr) => {
              console.warn('[OwnerLogin] Owner /employees reactivation notice:', empErr);
            });
          }
        }

        if (setAuthorizedOwner) {
          setAuthorizedOwner(user, profile);
        }
        onSuccess(profile);
      } else {
        const empRole = userProfileData?.role || userProfileData?.designation || 'employee';
        const profile: OwnerProfile = {
          uid: user.uid,
          id: userProfileData?.id || user.uid,
          email: userProfileData?.email || user.email || cleanEmail,
          name: userProfileData?.name || userProfileData?.employeeName || user.displayName || cleanEmail,
          role: empRole,
          department: userProfileData?.department || 'General',
          designation: userProfileData?.designation || 'Staff',
          employeeId: userProfileData?.employeeId || userProfileData?.empId || userProfileData?.id || '',
          ...userProfileData
        };

        if (db) {
          await mirrorAccountToUsers(db, userProfileData?.email || cleanEmail, userProfileData, user.uid);
        }

        if (setAuthorizedEmployee) {
          setAuthorizedEmployee(user, profile);
        }
        onSuccess(profile);
      }
    } catch (authErr: any) {
      console.warn('[OwnerLogin] Firebase auth error:', authErr);
      let errorMsg = 'Authentication failed. Please verify your credentials.';

      switch (authErr.code) {
        case 'auth/invalid-credential':
        case 'auth/wrong-password':
        case 'auth/user-not-found':
          errorMsg = "Invalid work email or password. If you have not activated your account yet, click 'Set / Reset Password' below to set your password directly.";
          break;
        case 'auth/too-many-requests':
          errorMsg = 'Access temporarily restricted due to multiple failed login attempts. Please reset your password or try again later.';
          break;
        case 'auth/user-disabled':
          errorMsg = `Firebase Auth account is disabled in Firebase Console for ${cleanEmail}.`;
          break;
        case 'auth/invalid-email':
          errorMsg = 'Please enter a valid work email address.';
          break;
        case 'auth/network-request-failed':
          errorMsg = 'Network connection failed. Please check your internet connection.';
          break;
        default:
          errorMsg = authErr.message || errorMsg;
      }

      setError(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Open the Set / Reset Password Modal
   */
  const handleOpenSetPasswordModal = () => {
    setModalEmail(email.trim());
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setModalStep('verify');
    setModalError(null);
    setModalSuccess(null);
    setVerifiedAccountData(null);
    setIsModalOpen(true);
  };

  /**
   * Modal Step 1: Universal Account Verification
   * Queries BOTH /users and /employees collections for entered work email.
   * Grants eligibility to ANY registered staff member (Designer, Sales, Engineer, Manager, Admin, Owner).
   */
  const handleVerifyAccountEmail = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    const cleanEmail = modalEmail.trim().toLowerCase();
    setModalEmail(cleanEmail);

    if (!cleanEmail) {
      setModalError('Please enter your work or registered email address.');
      return;
    }

    setModalLoading(true);
    setModalError(null);
    setModalSuccess(null);

    try {
      if (!db) {
        throw new Error('Database connection is not initialized.');
      }

      // Query BOTH /employees and /users collections dynamically
      const match = await findOwnerRecordAcrossCollections(db, cleanEmail);

      // Eligibility Rule:
      // If the email is missing or deactivated in the directory, deny eligibility
      const d = match.docData;
      const isOwner = Boolean(match.isOwner) || isOwnerRecord(d) || isKnownOwnerEmail(cleanEmail);
      if (!d || (!isOwner && isRecordDeactivated(d))) {
        setModalError(
          d && !isOwner && isRecordDeactivated(d)
            ? 'Directory record is marked inactive in /employees (Contact HR).'
            : 'This email is not active in the Solarithm employee directory. Please contact HR.'
        );
        setModalLoading(false);
        return;
      }

      // Rule A: Non-owner employees may ONLY verify using their Official Work Email
      if (!isOwner && !isOfficialWorkEmailForRecord(cleanEmail, d)) {
        setModalError(EMPLOYEE_WORK_EMAIL_POLICY_ERROR);
        setModalLoading(false);
        return;
      }

      const authenticRole = isOwner
        ? 'owner'
        : (d.role || d.assignedRole || d.designation || 'employee').toString().toLowerCase().trim();

      setVerifiedAccountData({
        name: d.name || d.employeeName || d.displayName || (isOwner ? 'Executive Owner' : 'Solarithm Staff'),
        email: cleanEmail,
        docId: match.docId || undefined,
        source: match.source,
        userData: d,
        isOwner,
        role: authenticRole,
        department: d.department || (isOwner ? 'Management' : 'Engineering'),
        designation: d.designation || (isOwner ? 'Owner' : 'Staff'),
        employeeId: d.employeeId || d.empId || d.id || ''
      });

      // Advance directly to Step 2: Set Access Password (NO fake reset link dispatch in Step 1)
      setModalStep('set_password');
      setModalSuccess(
        `Account verified for ${d.name || d.employeeName || cleanEmail}! Please set your access password below.`
      );
      setModalError(null);
    } catch (err: any) {
      console.error('[OwnerLogin] Account verification error:', err);
      setModalError(err.message || 'Unable to verify account eligibility. Please check network connection.');
    } finally {
      setModalLoading(false);
    }
  };

  /**
   * Modal Step 2: Set New Password
   * Creates or updates Firebase Authentication credentials directly while preserving authentic employee roles.
   */
  const handleSetPasswordSubmit = async (e?: React.FormEvent) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    const plainPassword = newPassword.trim();
    if (plainPassword.length < 6) {
      setModalError('Password must be at least 6 characters long.');
      return;
    }

    if (plainPassword !== confirmPassword.trim()) {
      setModalError('Passwords do not match. Please ensure both passwords match.');
      return;
    }

    const cleanEmail = modalEmail.trim().toLowerCase();
    setModalLoading(true);
    setModalError(null);
    setModalSuccess(null);

    const isOwner = verifiedAccountData?.isOwner ?? false;
    const authenticRole = isOwner
      ? 'owner'
      : (verifiedAccountData?.role || verifiedAccountData?.userData?.role || verifiedAccountData?.userData?.designation || 'employee').toString().toLowerCase().trim();

    try {
      let authUser: any = null;
      let alreadyExists = false;

      // 1. Attempt direct user credential creation in Firebase Auth
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, plainPassword);
        authUser = cred.user;
      } catch (createErr: any) {
        if (createErr.code === 'auth/email-already-in-use') {
          alreadyExists = true;
        } else {
          throw createErr;
        }
      }

      // 2. If user is already registered in Firebase Auth:
      if (alreadyExists) {
        // A) If current authenticated session matches, update password directly
        if (auth.currentUser && auth.currentUser.email?.toLowerCase() === cleanEmail) {
          await updatePassword(auth.currentUser, plainPassword);
          authUser = auth.currentUser;
        } else {
          // B) Account already exists and user is not signed in as that account: dispatch reset email directly
          await sendPasswordResetEmail(auth, cleanEmail);
          const existingUid = verifiedAccountData?.userData?.authUid || verifiedAccountData?.userData?.uid;
          if (db && existingUid && !String(existingUid).includes('@')) {
            await setDoc(doc(db, COLLECTIONS.USERS, existingUid), {
              passwordResetRequestedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }, { merge: true });
          }
          await logAuditEvent({
            action: isOwner ? 'OWNER_PASSWORD_RESET_DISPATCHED' : 'EMPLOYEE_PASSWORD_RESET_DISPATCHED',
            target: cleanEmail,
            details: { role: authenticRole, source: 'account_login_modal' }
          });
          setModalStep('reset_dispatched');
          setModalSuccess(
            `Your account exists in Auth. A real reset link has been dispatched to your verified inbox (${cleanEmail}). Please check your inbox (and spam folder), click the link to reset your password, then return here to sign in.`
          );
          setModalLoading(false);
          return;
        }
      }

      // 3. User created or updated directly: sync auth link & password activation without overwriting HR fields
      if (authUser) {
        const docId = verifiedAccountData?.docId || authUser.uid;
        const empId = verifiedAccountData?.employeeId || verifiedAccountData?.userData?.employeeId || verifiedAccountData?.userData?.empId || verifiedAccountData?.userData?.id || '';
        const now = new Date().toISOString();

        const accountPayload = {
          ...(verifiedAccountData?.userData || {}),
          uid: authUser.uid,
          authUid: authUser.uid,
          email: verifiedAccountData?.userData?.email || cleanEmail,
          name: verifiedAccountData?.name || verifiedAccountData?.userData?.name || authUser.displayName || cleanEmail,
          role: authenticRole,
          assignedRole: authenticRole,
          systemRole: authenticRole,
          status: 'active',
          department: verifiedAccountData?.department || verifiedAccountData?.userData?.department || (isOwner ? 'Management' : 'Engineering'),
          designation: verifiedAccountData?.designation || verifiedAccountData?.userData?.designation || (isOwner ? 'Owner' : 'Staff'),
          employeeId: empId,
          passwordActivatedAt: now,
          passwordUpdatedAt: now,
          updatedAt: now
        };

        if (db) {
          if (isOwner) {
            await mirrorOwnerToUsers(db, verifiedAccountData?.userData?.email || cleanEmail, accountPayload, authUser.uid);
          } else {
            await mirrorAccountToUsers(db, verifiedAccountData?.userData?.email || cleanEmail, accountPayload, authUser.uid);
          }
          await setDoc(doc(db, COLLECTIONS.USERS, authUser.uid), {
            uid: authUser.uid,
            authUid: authUser.uid,
            passwordActivatedAt: now,
            passwordUpdatedAt: now,
            updatedAt: now
          }, { merge: true });

          // Link Auth UID & activation timestamp on existing /employees/{docId} without mutating HR profile fields
          if (verifiedAccountData?.source === 'employees' && verifiedAccountData?.docId) {
            try {
              await setDoc(doc(db, COLLECTIONS.EMPLOYEES, verifiedAccountData.docId), {
                authUid: authUser.uid,
                uid: authUser.uid,
                passwordActivatedAt: now,
                updatedAt: now
              }, { merge: true });
            } catch (empErr) {
              console.warn('[OwnerLogin] Sync to /employees notice:', empErr);
            }
          }
        }

        await logAuditEvent({
          action: isOwner ? 'OWNER_PASSWORD_INITIALIZED' : 'EMPLOYEE_PASSWORD_INITIALIZED',
          target: cleanEmail,
          details: { uid: authUser.uid, role: authenticRole }
        });

        const profile: OwnerProfile = {
          ...accountPayload,
          id: docId
        };

        setModalStep('success');
        setModalSuccess('Password successfully set! Signing you in to your Solarithm workspace...');

        setTimeout(() => {
          setIsModalOpen(false);
          if (isOwner) {
            if (setAuthorizedOwner) {
              setAuthorizedOwner(authUser, profile);
            }
          } else {
            if (setAuthorizedEmployee) {
              setAuthorizedEmployee(authUser, profile);
            }
          }
          onSuccess(profile);
        }, 1200);
      }
    } catch (err: any) {
      console.error('[OwnerLogin] Set password error:', err);
      let msg = err.message || 'Failed to set password. Please try again.';
      if (err.code === 'auth/weak-password') {
        msg = 'Password is too weak. Please use at least 6 characters.';
      } else if (err.code === 'auth/invalid-email') {
        msg = 'The email address is invalid.';
      }
      setModalError(msg);
    } finally {
      setModalLoading(false);
    }
  };

  /**
   * Direct Reset Email Trigger
   */
  const handleSendResetEmailDirectly = async () => {
    const cleanEmail = modalEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setModalError('Please enter your company work email address.');
      return;
    }

    setModalLoading(true);
    setModalError(null);
    setModalSuccess(null);

    try {
      if (db) {
        const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
        const isOwner = Boolean(match.isOwner) || isOwnerRecord(match.docData) || isKnownOwnerEmail(cleanEmail);
        if (!match.docData || (!isOwner && isRecordDeactivated(match.docData))) {
          setModalError(
            match.docData && !isOwner && isRecordDeactivated(match.docData)
              ? 'Directory record is marked inactive in /employees (Contact HR).'
              : 'This email is not registered or active in the Solarithm employee directory. Please contact HR.'
          );
          setModalLoading(false);
          return;
        }
        if (!isOwner && !isOfficialWorkEmailForRecord(cleanEmail, match.docData)) {
          setModalError(EMPLOYEE_WORK_EMAIL_POLICY_ERROR);
          setModalLoading(false);
          return;
        }
        if (isOwner) {
          await mirrorOwnerToUsers(db, match.docData?.email || cleanEmail, match.docData);
        } else {
          await mirrorAccountToUsers(db, match.docData?.email || cleanEmail, match.docData);
        }
      }

      await sendPasswordResetEmail(auth, cleanEmail);
      await logAuditEvent({
        action: 'PASSWORD_RESET_DISPATCHED',
        target: cleanEmail,
        details: { source: 'direct_modal_trigger' }
      });
      setModalStep('reset_dispatched');
      setModalSuccess(`A secure password reset link has been dispatched to ${cleanEmail}. Please check your inbox.`);
    } catch (err: any) {
      console.error('[OwnerLogin] Send reset email error:', err);
      setModalError(err.message || 'Failed to send password reset email.');
    } finally {
      setModalLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#121212] flex flex-col justify-center items-center px-4 sm:px-6 lg:px-8 relative overflow-hidden font-sans transition-colors">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#D4AF37]/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-72 h-72 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />

      {/* Main card */}
      <div className="w-full max-w-md bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/50 rounded-2xl shadow-xl p-8 relative z-10 transition-colors">
        {/* Brand header */}
        <div className="text-center mb-6">
          <div className="mb-3 flex justify-center">
            <BrandingIcon className="w-14 h-14" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            Solarithm Universe
          </h1>
        </div>

        {/* Login Form */}
        <form id="owner-login-form" onSubmit={handleLogin} noValidate className="space-y-4">
          <div>
            <label htmlFor="owner-email-input" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wider">
              Work Email (or Owner Personal Email)
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                <Mail className="h-4 w-4" />
              </div>
              <input
                id="owner-email-input"
                type="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="user@solarithmdesign.com"
                className="block w-full pl-10 pr-3 py-2.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] transition-colors"
                autoComplete="email"
              />
            </div>
          </div>

          <div>
            <label htmlFor="owner-password-input" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Access Password / PIN
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                <Lock className="h-4 w-4" />
              </div>
              <input
                id="owner-password-input"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="••••••••••••"
                className="block w-full pl-10 pr-10 py-2.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] transition-colors"
                autoComplete="current-password"
              />
              <button
                id="owner-toggle-password-btn"
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 focus:outline-none cursor-pointer"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* External informational notice banner */}
          {externalNotice && !error && (
            <div
              id="owner-auth-notice-banner"
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2.5"
              role="status"
            >
              <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed font-medium">{externalNotice}</div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div 
              id="owner-auth-error-banner"
              className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-500/50 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2.5"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed font-medium">{error}</div>
            </div>
          )}

          {/* Sign In Button */}
          <button
            id="owner-sign-in-btn"
            type="submit"
            disabled={loading}
            className="w-full mt-2 flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] active:bg-[#b59024] text-black font-bold text-sm transition-all duration-150 shadow-lg shadow-[#D4AF37]/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                Signing in to Solarithm Universe...
              </span>
            ) : (
              <>
                <span>Sign In to Universe</span>
                <ArrowRight className="w-4 h-4 text-black" />
              </>
            )}
          </button>

          {/* Dedicated "Set / Reset Password" Button */}
          <div className="pt-2">
            <button
              id="owner-set-password-btn"
              type="button"
              onClick={handleOpenSetPasswordModal}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-[#D4AF37]/40 hover:border-[#D4AF37] bg-[#D4AF37]/5 hover:bg-[#D4AF37]/10 text-[#D4AF37] hover:text-[#e5c148] font-semibold text-xs transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Set / Reset Password</span>
            </button>
          </div>
        </form>

      </div>

      {/* Set / Reset Owner Password Modal */}
      {isModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm transition-opacity"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-headline"
        >
          <div className="relative w-full max-w-md bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl p-6 sm:p-7 overflow-hidden">
            {/* Modal Close Button */}
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg transition-colors cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Modal Header */}
            <div className="flex items-center gap-3 mb-5">
              <div className="h-10 w-10 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5 text-[#D4AF37]" />
              </div>
              <div>
                <h2 id="modal-headline" className="text-lg font-bold text-gray-900 dark:text-white">
                  Solarithm Account Security Portal
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Enterprise Identity &amp; Password Management
                </p>
              </div>
            </div>

            {/* Modal Notification / Error Banner */}
            {modalError && (
              <div 
                className="mb-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-500/50 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2.5"
                role="alert"
              >
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                <div className="flex-1 font-medium leading-relaxed">{modalError}</div>
              </div>
            )}

            {/* Modal Success Banner */}
            {modalSuccess && (
              <div 
                className="mb-4 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2.5"
                role="status"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div className="flex-1 font-medium leading-relaxed">{modalSuccess}</div>
              </div>
            )}

            {/* STEP 1: Verify Account Email */}
            {modalStep === 'verify' && (
              <form onSubmit={handleVerifyAccountEmail} className="space-y-4">
                <p className="text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                  Enter your Official Work Email (or registered Owner Personal Email). We will verify your account in the Employee Directory before enabling password setup.
                </p>

                <div>
                  <label htmlFor="modal-owner-email" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wider">
                    Official Work Email (or Owner Email)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Mail className="h-4 w-4" />
                    </div>
                    <input
                      id="modal-owner-email"
                      type="email"
                      required
                      value={modalEmail}
                      onChange={(e) => {
                        setModalEmail(e.target.value);
                        if (modalError) setModalError(null);
                      }}
                      placeholder="employee@solarithmdesign.com"
                      className="block w-full pl-10 pr-3 py-2.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] transition-colors"
                      autoComplete="email"
                      autoFocus
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    id="verify-owner-eligibility-btn"
                    type="submit"
                    disabled={modalLoading}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] active:bg-[#b59024] text-black font-bold text-sm transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50 cursor-pointer"
                  >
                    {modalLoading ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                        Verifying Account Eligibility...
                      </span>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4 text-black" />
                        <span>Verify Account Eligibility</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}

            {/* STEP 2: Set New Password */}
            {modalStep === 'set_password' && (
              <form onSubmit={handleSetPasswordSubmit} className="space-y-4">
                <div className="p-3 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <div className="text-xs text-gray-800 dark:text-gray-200 truncate">
                      <span className="font-semibold text-[#D4AF37]">Verified Account:</span>{' '}
                      <span className="font-mono">{modalEmail}</span>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/40 uppercase tracking-wider shrink-0">
                    {verifiedAccountData?.role || 'Staff'}
                  </span>
                </div>

                <div>
                  <label htmlFor="new-owner-password" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wider">
                    New Access Password (Min 6 chars)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="new-owner-password"
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (modalError) setModalError(null);
                      }}
                      placeholder="••••••••••••"
                      className="block w-full pl-10 pr-10 py-2.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] transition-colors"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 focus:outline-none cursor-pointer"
                      aria-label={showNewPassword ? "Hide password" : "Show password"}
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirm-owner-password" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wider">
                    Confirm New Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="confirm-owner-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (modalError) setModalError(null);
                      }}
                      placeholder="••••••••••••"
                      className="block w-full pl-10 pr-10 py-2.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/40 focus:border-[#D4AF37] transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 focus:outline-none cursor-pointer"
                      aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <button
                    id="set-activate-password-btn"
                    type="submit"
                    disabled={modalLoading}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] active:bg-[#b59024] text-black font-bold text-sm transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50 cursor-pointer"
                  >
                    {modalLoading ? (
                      <span className="flex items-center gap-2">
                        <span className="h-4 w-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                        Saving &amp; Activating Credentials...
                      </span>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4 text-black" />
                        <span>Set &amp; Activate Password</span>
                      </>
                    )}
                  </button>

                  <div className="text-center">
                    <span className="text-[11px] text-gray-400 dark:text-gray-500 uppercase tracking-wider">— OR —</span>
                  </div>

                  <button
                    type="button"
                    disabled={modalLoading}
                    onClick={handleSendResetEmailDirectly}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-gray-300 dark:border-[#333333] hover:border-[#D4AF37]/50 bg-gray-50 dark:bg-[#161616] text-gray-700 dark:text-gray-300 hover:text-[#D4AF37] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Password Reset Link to Inbox Instead</span>
                  </button>
                </div>
              </form>
            )}

            {/* STEP: Reset Link Dispatched (Accurate User Guidance) */}
            {modalStep === 'reset_dispatched' && (
              <div className="text-center py-2 space-y-4">
                <div className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37]">
                  <Send className="w-6 h-6 text-[#D4AF37]" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    Password Reset Link Dispatched
                  </h3>
                  <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-left space-y-2">
                    <p className="text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
                      Your account exists in the Solarithm directory. For security, a password reset link has been dispatched to <strong className="font-mono text-[#D4AF37]">{modalEmail}</strong>.
                    </p>
                    <p className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                      Please check your inbox (and spam folder), click the link to set your password, then return here to sign in.
                    </p>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-[#121212] border border-gray-200 dark:border-[#333333] text-[11px] text-gray-500 dark:text-gray-400 text-left space-y-1">
                  <div className="font-semibold text-gray-700 dark:text-gray-300">Authorized Domain Notice:</div>
                  <div>Ensure you are accessing via an authorized Firebase Authentication domain (e.g. localhost, Cloudflare Pages, or solarithm-master.firebaseapp.com).</div>
                </div>

                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    disabled={modalLoading}
                    onClick={handleSendResetEmailDirectly}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-gray-300 dark:border-[#333333] hover:border-[#D4AF37]/60 bg-gray-50 dark:bg-[#161616] text-gray-800 dark:text-gray-200 hover:text-[#D4AF37] text-xs font-bold transition-all cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Resend Password Reset Email</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsModalOpen(false);
                      setEmail(modalEmail);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-sm transition-all shadow-md shadow-[#D4AF37]/20 cursor-pointer"
                  >
                    Return to Sign In
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: Success Confirmation */}
            {modalStep === 'success' && (
              <div className="text-center py-4 space-y-4">
                <div className="inline-flex items-center justify-center h-12 w-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-500">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-gray-900 dark:text-white">
                  Password Configured Successfully
                </h3>
                <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
                  Your credentials have been activated. You can now sign in to access your designated Solarithm workspace.
                </p>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-sm transition-all cursor-pointer"
                >
                  Return to Sign In
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
