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
  KNOWN_OWNER_EMAILS,
  isKnownOwnerEmail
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

    let cleanEmail = email.trim().toLowerCase();
    // Auto-Sanitize Pratham's Email (strictly with "e"):
    if (cleanEmail.includes('prathamsolanki')) {
      cleanEmail = cleanEmail.replace(/prathamsolanki/g, 'prathamsolanke');
    }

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
    // 1. Executive Owners may authenticate using personal emails (jayjalpa2002@gmail.com, deepdavara23@gmail.com) or official work emails.
    // 2. Employees must authenticate strictly using their official @solarithmdesign.com work email.
    const isOwnerTarget = isKnownOwnerEmail(cleanEmail);
    if (!isOwnerTarget && !cleanEmail.endsWith('@solarithmdesign.com')) {
      let isOwnerDoc = false;
      if (db) {
        try {
          const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
          if (match.isOwner) {
            isOwnerDoc = true;
          }
        } catch {}
      }
      if (!isOwnerDoc) {
        setError('Employees must authenticate using their official @solarithmdesign.com work email address.');
        return;
      }
    }

    setLoading(true);
    setError(null);

    try {
      // 1. Firebase Auth sign in with alias & typo tolerance
      let userCredential = null;
      let effectiveEmail = cleanEmail;

      // Build candidate emails to check (e.g. solanke vs solanki, .19 vs .05)
      const candidateEmails: string[] = [cleanEmail];
      if (cleanEmail.includes('prathamsolanke')) {
        candidateEmails.push(
          'prathamsolanke.19@solarithmdesign.com',
          'prathamsolanki.19@solarithmdesign.com',
          'prathamsolanke.05@solarithmdesign.com'
        );
      } else if (cleanEmail.includes('kaushilparmar')) {
        candidateEmails.push('kaushilparmar.04@solarithmdesign.com');
      } else if (cleanEmail.includes('sheladiyaom')) {
        candidateEmails.push('sheladiyaom.08@solarithmdesign.com');
      } else if (cleanEmail.includes('hastisavani')) {
        candidateEmails.push('hastisavani.07@solarithmdesign.com');
      }

      // Check Firestore directory for the exact registered email
      if (db) {
        try {
          const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
          if (match.docData?.email) {
            const regEmail = match.docData.email.toLowerCase().trim();
            if (!candidateEmails.includes(regEmail)) {
              candidateEmails.unshift(regEmail);
            }
          }
        } catch {}
      }

      const deduplicatedCandidates = Array.from(new Set(candidateEmails));
      let lastAuthErr: any = null;

      for (const candEmail of deduplicatedCandidates) {
        try {
          userCredential = await signInWithEmailAndPassword(auth, candEmail, cleanPassword);
          if (userCredential?.user) {
            effectiveEmail = candEmail;
            break;
          }
        } catch (candErr: any) {
          lastAuthErr = candErr;
        }
      }

      if (!userCredential?.user) {
        throw lastAuthErr || new Error('Authentication failed');
      }

      const user = userCredential.user;

      // 2. Dual-collection verification check against Firestore (/users and /employees)
      let isOwner = isKnownOwnerEmail(cleanEmail) || isKnownOwnerEmail(effectiveEmail) || isKnownOwnerEmail(user.email);
      let userProfileData: any = null;

      if (db) {
        // Direct UID lookup in /users
        try {
          const userDocSnap = await getDoc(doc(db, COLLECTIONS.USERS, user.uid));
          if (userDocSnap.exists()) {
            const data = userDocSnap.data();
            if (isOwnerRecord(data)) {
              isOwner = true;
              userProfileData = { id: userDocSnap.id, uid: user.uid, email: user.email, ...data };
            } else {
              userProfileData = { id: userDocSnap.id, uid: user.uid, email: user.email, ...data };
            }
          }
        } catch (docErr) {
          console.warn('[OwnerLogin] User doc lookup warning:', docErr);
        }

        // Dual-collection search across /users and /employees if not yet verified
        if (!isOwner) {
          try {
            const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
            if (match.isOwner && match.docData) {
              isOwner = true;
              userProfileData = { id: match.docId || user.uid, uid: user.uid, email: cleanEmail, ...match.docData };
              // Auto-mirror to /users under user.uid
              await mirrorOwnerToUsers(db, cleanEmail, match.docData, user.uid);
            } else if (match.docData && !userProfileData) {
              userProfileData = { id: match.docId || user.uid, uid: user.uid, email: cleanEmail, ...match.docData };
            }
          } catch (lookupErr) {
            console.warn('[OwnerLogin] Dual-collection search warning:', lookupErr);
          }
        }
      }

      // If user is not found in either collection, deny access
      if (!isOwner && !userProfileData) {
        await signOut(auth).catch(() => {});
        setError('This email is not registered in the Solarithm directory. Please contact your administrator.');
        setLoading(false);
        return;
      }

      // Employee official email domain enforcement
      if (!isOwner) {
        const empEmail = (user.email || cleanEmail).toLowerCase().trim();
        if (!empEmail.endsWith('@solarithmdesign.com')) {
          await signOut(auth).catch(() => {});
          setError('Employees must authenticate using their official @solarithmdesign.com work email address.');
          setLoading(false);
          return;
        }
      }

      if (isOwner) {
        // Executive Owner Profile
        const profile: OwnerProfile = {
          uid: user.uid,
          email: user.email || cleanEmail,
          name: user.displayName || userProfileData?.name || 'Executive Owner',
          role: 'owner',
          assignedRole: 'owner',
          ...userProfileData
        };

        if (db) {
          try {
            await setDoc(doc(db, COLLECTIONS.USERS, user.uid), {
              ...profile,
              lastLoginAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            }, { merge: true });
          } catch (updateErr) {
            console.warn('[OwnerLogin] Firestore user update notice:', updateErr);
          }
        }

        if (setAuthorizedOwner) {
          setAuthorizedOwner(user, profile);
        }
        onSuccess(profile);
      } else {
        // Registered Employee Profile
        const empRole = userProfileData?.role || userProfileData?.designation || 'employee';
        const profile: OwnerProfile = {
          uid: user.uid,
          id: userProfileData?.id || user.uid,
          email: user.email || cleanEmail,
          name: user.displayName || userProfileData?.name || userProfileData?.employeeName || 'Solarithm Staff',
          role: empRole,
          department: userProfileData?.department || 'General',
          designation: userProfileData?.designation || 'Staff',
          employeeId: userProfileData?.employeeId || userProfileData?.id || '',
          ...userProfileData
        };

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
          errorMsg = 'This account has been deactivated. Please contact your administrator.';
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

    let cleanEmail = modalEmail.trim().toLowerCase();
    // Auto-Sanitize Pratham's Email (strictly with "e"):
    if (cleanEmail.includes('prathamsolanki')) {
      cleanEmail = cleanEmail.replace(/prathamsolanki/g, 'prathamsolanke');
    }
    setModalEmail(cleanEmail);

    if (!cleanEmail) {
      setModalError('Please enter your work or registered email address.');
      return;
    }

    // Dual-Identity Access Policy:
    // - Executive Owners may verify using personal emails (jayjalpa2002@gmail.com, deepdavara23@gmail.com) or official work emails.
    // - Employees must verify strictly using their official @solarithmdesign.com work email.
    const isOwnerTarget = isKnownOwnerEmail(cleanEmail);
    if (!isOwnerTarget && !cleanEmail.endsWith('@solarithmdesign.com')) {
      let isOwnerDoc = false;
      if (db) {
        try {
          const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
          if (match.isOwner) {
            isOwnerDoc = true;
          }
        } catch {}
      }
      if (!isOwnerDoc) {
        setModalError('Employees must verify eligibility using their official @solarithmdesign.com work email address.');
        return;
      }
    }

    setModalLoading(true);
    setModalError(null);
    setModalSuccess(null);

    try {
      if (!db) {
        throw new Error('Database connection is not initialized.');
      }

      // Query BOTH /users and /employees collections with normalized prefix & alias tolerance
      const match = await findOwnerRecordAcrossCollections(db, cleanEmail);

      // Eligibility Rule:
      // If the email is completely missing from both collections, deny eligibility
      if (!match.docData) {
        setModalError('This email is not registered in the Solarithm employee directory. Please contact HR.');
        setModalLoading(false);
        return;
      }

      const d = match.docData;
      const isOwner = match.isOwner || isOwnerRecord(d);
      const authenticRole = isOwner
        ? 'owner'
        : (d.role || d.assignedRole || d.designation || 'employee').toString().toLowerCase().trim();

      // Mirror account into /users while strictly preserving their authentic role
      if (isOwner) {
        await mirrorOwnerToUsers(db, cleanEmail, d);
      } else {
        await mirrorAccountToUsers(db, cleanEmail, d);
      }

      setVerifiedAccountData({
        name: d.name || d.employeeName || d.displayName || (isOwner ? 'Executive Owner' : 'Solarithm Staff'),
        email: cleanEmail,
        docId: match.docId || undefined,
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

    let cleanEmail = modalEmail.trim().toLowerCase();
    if (cleanEmail.includes('prathamsolanki')) {
      cleanEmail = cleanEmail.replace(/prathamsolanki/g, 'prathamsolanke');
    }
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
          // B) Try signing in with the user's chosen plainPassword
          try {
            const loginCred = await signInWithEmailAndPassword(auth, cleanEmail, plainPassword);
            authUser = loginCred.user;
          } catch {
            // C) Try signing in with common initial/temporary setup credentials to take ownership and update
            const tempCreds = ['Solarithm@2026', 'Solarithm@123', 'Solarithm2026', 'Admin@12345'];
            for (const tmp of tempCreds) {
              try {
                const tmpCred = await signInWithEmailAndPassword(auth, cleanEmail, tmp);
                if (tmpCred.user) {
                  await updatePassword(tmpCred.user, plainPassword);
                  authUser = tmpCred.user;
                  break;
                }
              } catch {}
            }
          }

          // D) If still not authenticated, dispatch a real password reset link
          if (!authUser) {
            await sendPasswordResetEmail(auth, cleanEmail);
            const docId = verifiedAccountData?.docId || cleanEmail.replace(/[^a-zA-Z0-9_]/g, '_');
            if (db) {
              await setDoc(doc(db, COLLECTIONS.USERS, docId), {
                role: authenticRole,
                assignedRole: authenticRole,
                systemRole: authenticRole,
                email: cleanEmail,
                status: 'active',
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
      }

      // 3. User created or updated directly: sync Firestore records with passwordActivatedAt
      if (authUser) {
        const docId = verifiedAccountData?.docId || authUser.uid;
        const empId = verifiedAccountData?.employeeId || verifiedAccountData?.userData?.employeeId || verifiedAccountData?.userData?.empId || verifiedAccountData?.userData?.id || '';
        const now = new Date().toISOString();
        
        const accountPayload = {
          ...(verifiedAccountData?.userData || {}),
          uid: authUser.uid,
          authUid: authUser.uid,
          email: cleanEmail,
          name: verifiedAccountData?.name || verifiedAccountData?.userData?.name || authUser.displayName || (isOwner ? 'Executive Owner' : 'Solarithm Staff'),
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
          // Save to /users/{authUser.uid}
          await setDoc(doc(db, COLLECTIONS.USERS, authUser.uid), accountPayload, { merge: true });
          if (docId !== authUser.uid) {
            await setDoc(doc(db, COLLECTIONS.USERS, docId), accountPayload, { merge: true });
          }
          // Sync with /employees/{empId} if employee ID exists
          if (empId) {
            try {
              await setDoc(doc(db, COLLECTIONS.EMPLOYEES, empId), {
                authUid: authUser.uid,
                uid: authUser.uid,
                email: cleanEmail,
                passwordActivatedAt: now,
                updatedAt: now
              }, { merge: true });
            } catch (empErr) {
              console.warn('[OwnerLogin] Sync to /employees notice:', empErr);
            }
          }
          if (isOwner) {
            await mirrorOwnerToUsers(db, cleanEmail, accountPayload, authUser.uid);
          } else {
            await mirrorAccountToUsers(db, cleanEmail, accountPayload, authUser.uid);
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
        if (!match.docData) {
          setModalError('This email is not registered in the Solarithm employee directory. Please contact HR.');
          setModalLoading(false);
          return;
        }
        if (match.isOwner) {
          await mirrorOwnerToUsers(db, cleanEmail, match.docData);
        } else {
          await mirrorAccountToUsers(db, cleanEmail, match.docData);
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
              Work Email Address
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
                  Enter your registered Solarithm work email. We will verify your account in the company directory before enabling password initialization.
                </p>

                <div>
                  <label htmlFor="modal-owner-email" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5 uppercase tracking-wider">
                    Company Work Email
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
