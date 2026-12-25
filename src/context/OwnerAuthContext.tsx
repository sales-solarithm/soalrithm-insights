'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { User, signOut as fbSignOut, onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, setDoc, collection, query, where, getDocs, limit } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { COLLECTIONS } from '../config/schema';
import { INACTIVITY_LOGOUT_MESSAGE, isSessionStale, clearStoredActivity } from '../lib/inactivity';

/**
 * Clears everything session-scoped that is safe to drop when a session ends:
 * all of sessionStorage, and the shared last-activity marker.
 *
 * Deliberately does NOT call localStorage.clear(). This app keeps real
 * business data in localStorage -- notably saved salary slips (which are not
 * in Firestore), the slip-number counter, and any invoices not yet migrated
 * to Firestore -- and wiping those on an idle timeout would destroy records.
 */
function clearSessionCaches(): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.clear();
      clearStoredActivity(window.localStorage);
    }
  } catch {
    // storage unavailable -- nothing to clear
  }
}

export type AuthStatus = 'unauthenticated' | 'loading' | 'unauthorized' | 'authorized';
export type PortalMode = 'executive' | 'employee' | null;

export interface OwnerProfile {
  id?: string;
  uid?: string;
  email?: string;
  name?: string;
  role?: string;
  assignedRole?: string;
  department?: string;
  designation?: string;
  employeeId?: string;
  phone?: string;
  [key: string]: any;
}
export const EMPLOYEE_WORK_EMAIL_POLICY_ERROR =
  'Employees must sign in using their Official Work Email from the Employee Directory.';

export const KNOWN_OWNER_ANCHORS = [
  {
    empId: 'SOL-JS-003',
    email: 'jayshah.03@solarithmdesign.com',
    personalEmail: 'jayjalpa2002@gmail.com'
  },
  {
    empId: 'SOL-DD-004',
    email: 'deepdavara.23@solarithmdesign.com',
    personalEmail: 'deepdavara23@gmail.com'
  },
  {
    empId: 'SGM-OW-001',
    email: 'connect@solarithmdesign.com',
    personalEmail: 'enquiries@solarithmdesign.com'
  }
] as const;

export const KNOWN_OWNER_EMAILS: string[] = KNOWN_OWNER_ANCHORS.flatMap((anchor) => [
  anchor.email,
  anchor.personalEmail
]);

export function isKnownOwnerEmail(emailStr?: string | null): boolean {
  if (!emailStr) return false;
  const clean = emailStr.toLowerCase().trim();
  return KNOWN_OWNER_EMAILS.includes(clean);
}

/**
 * Case-insensitive active-account check:
 * Treats 'active', 'ACTIVE', or missing status as active;
 * rejects ONLY when status is explicitly 'inactive' or 'disabled', or active === false.
 */
export function isRecordDeactivated(docData: any): boolean {
  if (!docData) return false;
  const st = String(docData.status ?? '').toLowerCase().trim();
  return st === 'inactive' || st === 'disabled' || docData.active === false;
}

/**
 * Returns paired emails (work + personal) for an owner record and/or verified owner anchor.
 */
export function getOwnerPairedEmails(emailStr: string, docData?: any): string[] {
  const clean = (emailStr || '').toLowerCase().trim();
  const candidates = new Set<string>();

  const pushEmail = (val: unknown) => {
    const e = String(val || '').toLowerCase().trim();
    if (e && e.includes('@')) candidates.add(e);
  };

  if (docData) {
    [
      docData.email,
      docData.officialWorkEmail,
      docData.officialEmail,
      docData.workEmail,
      docData.personalEmail,
      docData.personalEmailAddress,
      docData.authEmail
    ].forEach(pushEmail);
  }

  for (const anchor of KNOWN_OWNER_ANCHORS) {
    if (clean === anchor.email || clean === anchor.personalEmail) {
      pushEmail(anchor.email);
      pushEmail(anchor.personalEmail);
    }
  }

  return Array.from(candidates);
}

/**
 * Enforces Rule A (Employees must use Official Work Email) and Rule B (Owners may use work or personal email).
 */
export function isOfficialWorkEmailForRecord(cleanEmail: string, docData: any): boolean {
  const normalized = (cleanEmail || '').toLowerCase().trim();
  if (!normalized) return false;

  if (isKnownOwnerEmail(normalized) || isOwnerRecord(docData)) {
    return true;
  }

  const officialWorkEmails = [
    docData?.email,
    docData?.officialWorkEmail,
    docData?.officialEmail,
    docData?.workEmail
  ]
    .map((v) => String(v || '').toLowerCase().trim())
    .filter(Boolean);

  if (officialWorkEmails.length > 0) {
    return officialWorkEmails.includes(normalized);
  }

  const personalEmails = [
    docData?.personalEmail,
    docData?.personalEmailAddress
  ]
    .map((v) => String(v || '').toLowerCase().trim())
    .filter(Boolean);

  if (personalEmails.includes(normalized)) {
    return false;
  }

  return normalized.endsWith('@solarithmdesign.com');
}

/**
 * Case-insensitive helper to determine if any document (from /users or /employees)
 * represents an authorized owner based strictly on explicit owner role or verified owner emails.
 */
export function isOwnerRecord(docData: any): boolean {
  if (!docData) return false;
  const role = String(docData.role || '').toLowerCase().trim();
  const assignedRole = String(docData.assignedRole || '').toLowerCase().trim();
  const systemRole = String(docData.systemRole || '').toLowerCase().trim();
  const legacyRole = String(docData.Role || '').toLowerCase().trim();
  const email = String(docData.email || '').toLowerCase().trim();
  const personalEmail = String(docData.personalEmail || docData.personalEmailAddress || '').toLowerCase().trim();
  const officialEmail = String(docData.officialEmail || docData.officialWorkEmail || docData.workEmail || '').toLowerCase().trim();

  if (
    role === 'owner' ||
    assignedRole === 'owner' ||
    systemRole === 'owner' ||
    legacyRole === 'owner'
  ) {
    return true;
  }

  return (
    isKnownOwnerEmail(email) ||
    isKnownOwnerEmail(personalEmail) ||
    isKnownOwnerEmail(officialEmail)
  );
}

export interface OwnerLookupMatch {
  isOwner: boolean;
  docData: any | null;
  source: 'users' | 'employees' | null;
  docId: string | null;
}

/**
 * Dual-Collection Auth Verification:
 * Queries BOTH /employees and /users dynamically by email, officialEmail, officialWorkEmail,
 * workEmail, personalEmail, personalEmailAddress, and authEmail in a single Promise.all round-trip.
 * Treats /employees as the authoritative SSOT and rejects inactive/disabled accounts.
 */
export async function findOwnerRecordAcrossCollections(
  dbInstance: any,
  emailToSearch: string
): Promise<OwnerLookupMatch> {
  const cleanEmail = (emailToSearch || '').trim().toLowerCase();
  if (!cleanEmail || !dbInstance) {
    return { isOwner: false, docData: null, source: null, docId: null };
  }

  const isNetworkErr = (e: any) => {
    const errMsg = String(e?.message || e?.code || e || '').toLowerCase();
    return (
      errMsg.includes('offline') ||
      errMsg.includes('backend') ||
      errMsg.includes('unavailable') ||
      errMsg.includes('timeout') ||
      errMsg.includes('failed-precondition') ||
      errMsg.includes('deadline-exceeded') ||
      errMsg.includes('resource-exhausted')
    );
  };

  const queryFieldExact = async (
    collName: 'users' | 'employees',
    fieldName: string,
    targetValue: string = cleanEmail
  ): Promise<{ source: 'users' | 'employees'; docId: string; docData: any } | null> => {
    try {
      const q = query(collection(dbInstance, collName), where(fieldName, '==', targetValue), limit(5));
      const snap = await getDocs(q);
      if (!snap.empty) {
        // Prefer an active owner/record if multiple exist
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          if (!isRecordDeactivated(d)) {
            return { source: collName, docId: docSnap.id, docData: d };
          }
        }
        const firstDoc = snap.docs[0];
        return { source: collName, docId: firstDoc.id, docData: firstDoc.data() };
      }
    } catch (e: any) {
      console.warn(`[OwnerAuth] Query ${collName}.${fieldName} notice:`, e);
      if (isNetworkErr(e)) {
        throw e;
      }
    }
    return null;
  };

  const emailFields = [
    'email',
    'officialEmail',
    'officialWorkEmail',
    'workEmail',
    'personalEmail',
    'personalEmailAddress',
    'authEmail'
  ];

  const [empResults, userResults] = await Promise.all([
    Promise.all(emailFields.map((field) => queryFieldExact('employees', field, cleanEmail))),
    Promise.all(emailFields.map((field) => queryFieldExact('users', field, cleanEmail)))
  ]);

  let empMatch = empResults.find((res) => res && res.docData) || null;
  let userMatch = userResults.find((res) => res && res.docData) || null;

  // Fail-safe owner anchor resolution for the 6 verified owner emails:
  // If searched by personal email (e.g. jayjalpa2002@gmail.com) and Firestore hasn't indexed
  // personalEmail yet on /employees/{empId}, locate their real /employees doc by anchor empId or paired email
  // WITHOUT overwriting any HR/bank/KYC fields.
  const matchedAnchor = KNOWN_OWNER_ANCHORS.find(
    (a) => cleanEmail === a.email || cleanEmail === a.personalEmail
  );

  if (matchedAnchor && !empMatch) {
    try {
      const empByIdSnap = await getDoc(doc(dbInstance, COLLECTIONS.EMPLOYEES, matchedAnchor.empId));
      if (empByIdSnap.exists()) {
        empMatch = { source: 'employees', docId: empByIdSnap.id, docData: empByIdSnap.data() };
      } else {
        const pairedEmail = cleanEmail === matchedAnchor.email ? matchedAnchor.personalEmail : matchedAnchor.email;
        const [pairedEmpRes, pairedUserRes] = await Promise.all([
          Promise.all(emailFields.map((field) => queryFieldExact('employees', field, pairedEmail))),
          !userMatch
            ? Promise.all(emailFields.map((field) => queryFieldExact('users', field, pairedEmail)))
            : Promise.resolve([])
        ]);
        empMatch = pairedEmpRes.find((res) => res && res.docData) || empMatch;
        if (!userMatch) {
          userMatch = (pairedUserRes as any[]).find((res) => res && res.docData) || null;
        }
      }
    } catch (anchorErr: any) {
      if (isNetworkErr(anchorErr)) throw anchorErr;
    }
  }

  // Reject ONLY non-owner accounts if authoritative /employees record is explicitly deactivated
  const empIsOwner = empMatch ? (isOwnerRecord(empMatch.docData) || Boolean(matchedAnchor)) : false;
  if (empMatch && !empIsOwner && isRecordDeactivated(empMatch.docData)) {
    return { isOwner: false, docData: empMatch.docData, source: 'employees', docId: empMatch.docId };
  }

  // Merge `/users` auth metadata underneath authoritative `/employees` HR/profile SSOT
  if (empMatch && userMatch) {
    const mergedData = { ...userMatch.docData, ...empMatch.docData };
    return {
      isOwner: isOwnerRecord(mergedData) || Boolean(matchedAnchor),
      docData: mergedData,
      source: 'employees',
      docId: empMatch.docId
    };
  }

  if (empMatch) {
    return {
      isOwner: isOwnerRecord(empMatch.docData) || Boolean(matchedAnchor),
      docData: empMatch.docData,
      source: 'employees',
      docId: empMatch.docId
    };
  }

  if (userMatch) {
    const userIsOwner = isOwnerRecord(userMatch.docData) || Boolean(matchedAnchor);
    if (!userIsOwner && isRecordDeactivated(userMatch.docData)) {
      return { isOwner: false, docData: userMatch.docData, source: 'users', docId: userMatch.docId };
    }
    return {
      isOwner: userIsOwner,
      docData: userMatch.docData,
      source: 'users',
      docId: userMatch.docId
    };
  }

  // Minimal read-only fail-safe anchor ONLY for the 6 verified owner emails so owners are never locked out
  // during a roster re-import (never mutates or overwrites /employees)
  if (matchedAnchor) {
    return {
      isOwner: true,
      docData: {
        email: matchedAnchor.email,
        personalEmail: matchedAnchor.personalEmail,
        personalEmailAddress: matchedAnchor.personalEmail,
        employeeId: matchedAnchor.empId,
        empId: matchedAnchor.empId,
        role: 'owner',
        assignedRole: 'owner',
        status: 'active',
        active: true,
        isAnchorFallback: true
      },
      source: null,
      docId: null
    };
  }

  return { isOwner: false, docData: null, source: null, docId: null };
}

/**
 * Non-destructively links an authenticated session into /users/{uid}.
 * If a /users doc already exists, ONLY updates uid, authUid, lastLoginAt, and updatedAt
 * so employee HR/profile/bank/KYC fields are NEVER overwritten.
 */
export async function mirrorAccountToUsers(
  dbInstance: any,
  cleanEmail: string,
  accountData: any,
  authUid?: string
): Promise<void> {
  if (!dbInstance) return;
  const targetDocId = authUid || accountData?.uid;
  if (!targetDocId) return;

  const now = new Date().toISOString();
  const docRef = doc(dbInstance, COLLECTIONS.USERS, targetDocId);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const loginPatch: Record<string, any> = {
        lastLoginAt: now,
        updatedAt: now
      };
      if (authUid) {
        loginPatch.uid = authUid;
        loginPatch.authUid = authUid;
      }
      await setDoc(docRef, loginPatch, { merge: true });
      return;
    }

    const isOwner = isOwnerRecord(accountData);
    const role = isOwner
      ? 'owner'
      : (accountData?.role || accountData?.assignedRole || 'employee').toString().toLowerCase().trim();

    const newDocPayload: Record<string, any> = {
      email: cleanEmail,
      role,
      assignedRole: role,
      systemRole: role,
      status: accountData?.status || 'active',
      lastLoginAt: now,
      updatedAt: now
    };
    if (accountData?.name) newDocPayload.name = accountData.name;
    if (accountData?.designation) newDocPayload.designation = accountData.designation;
    if (accountData?.department) newDocPayload.department = accountData.department;
    if (accountData?.employeeId || accountData?.empId) {
      newDocPayload.employeeId = accountData.employeeId || accountData.empId;
    }
    if (authUid) {
      newDocPayload.uid = authUid;
      newDocPayload.authUid = authUid;
    }

    await setDoc(docRef, newDocPayload, { merge: true });
  } catch (err) {
    console.warn('[OwnerAuth] mirrorAccountToUsers warning:', err);
  }
}

/**
 * Non-destructively links an owner session into /users/{uid}.
 * Preserves all existing HR/profile fields on /users and /employees.
 */
export async function mirrorOwnerToUsers(
  dbInstance: any,
  cleanEmail: string,
  ownerData: any,
  authUid?: string
): Promise<void> {
  if (!dbInstance) return;
  const targetDocId = authUid || ownerData?.uid;
  if (!targetDocId) return;

  const now = new Date().toISOString();
  const docRef = doc(dbInstance, COLLECTIONS.USERS, targetDocId);

  try {
    const existingSnap = await getDoc(docRef);
    if (existingSnap.exists()) {
      const loginPatch: Record<string, any> = {
        status: 'active',
        active: true,
        lastLoginAt: now,
        updatedAt: now
      };
      if (authUid) {
        loginPatch.uid = authUid;
        loginPatch.authUid = authUid;
      }
      await setDoc(docRef, loginPatch, { merge: true });
      return;
    }

    const newDocPayload: Record<string, any> = {
      email: cleanEmail,
      role: 'owner',
      assignedRole: 'owner',
      systemRole: 'owner',
      status: 'active',
      active: true,
      lastLoginAt: now,
      updatedAt: now
    };
    if (ownerData?.name) newDocPayload.name = ownerData.name;
    if (ownerData?.designation) newDocPayload.designation = ownerData.designation;
    if (ownerData?.department) newDocPayload.department = ownerData.department;
    if (ownerData?.employeeId || ownerData?.empId) {
      newDocPayload.employeeId = ownerData.employeeId || ownerData.empId;
    }
    if (authUid) {
      newDocPayload.uid = authUid;
      newDocPayload.authUid = authUid;
    }

    await setDoc(docRef, newDocPayload, { merge: true });
  } catch (err) {
    console.warn('[OwnerAuth] mirrorOwnerToUsers warning:', err);
  }
}

interface OwnerAuthContextType {
  status: AuthStatus;
  portalMode: PortalMode;
  authUser: User | null;
  user: User | null;
  ownerProfile: OwnerProfile | null;
  deniedEmail: string | null;
  deniedUid: string | null;
  detectedRole: string | null;
  authError: string | null;
  /** Non-error informational message for the login screen (e.g. idle timeout). */
  authNotice: string | null;
  isOwnerAuthorized: boolean;
  isEmployeeAuthorized: boolean;
  signOut: () => Promise<void>;
  /** End the session because of inactivity: clear caches, sign out, show notice. */
  expireSession: (message?: string) => Promise<void>;
  refreshAuth: () => Promise<void>;
  setAuthError: (err: string | null) => void;
  setAuthorizedOwner: (user: User | any, profile: OwnerProfile) => void;
  setAuthorizedEmployee: (user: User | any, profile: OwnerProfile) => void;
  loginAsExecutive: (email: string, name?: string) => Promise<void>;
  forceShowLogin: () => void;
  verifyAndAuthorizeUser: (user: User) => Promise<boolean>;
}

const OwnerAuthContext = createContext<OwnerAuthContextType | undefined>(undefined);

// Helper to enforce strict maximum execution timeout on asynchronous operations
function withTimeout<T>(promise: Promise<T>, timeoutMs: number = 5000, errorMsg?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(errorMsg || `Operation timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function OwnerAuthProvider({ children }: { children: React.ReactNode }) {
  // Real gate: starts in 'loading' until Firebase's auth state is known, then
  // becomes 'unauthenticated' (show login), 'unauthorized' (unregistered user),
  // or 'authorized' (verified owner -> executive, or registered staff -> employee).
  const [status, setStatus] = useState<AuthStatus>(() => (auth ? 'loading' : 'unauthenticated'));
  const [portalMode, setPortalMode] = useState<PortalMode>(null);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [ownerProfile, setOwnerProfile] = useState<OwnerProfile | null>(null);
  const [deniedEmail, setDeniedEmail] = useState<string | null>(null);
  const [deniedUid, setDeniedUid] = useState<string | null>(null);
  const [detectedRole, setDetectedRole] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const statusRef = useRef<AuthStatus>(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const ACCESS_DENIED_MESSAGE = 'This email is not registered in the Solarithm directory. Please contact your administrator.';

  const forceShowLogin = useCallback(() => {
    setStatus('unauthenticated');
    setPortalMode(null);
    setAuthUser(null);
    setOwnerProfile(null);
    setDeniedEmail(null);
    setDeniedUid(null);
    setDetectedRole(null);
  }, []);

  const setAuthorizedOwner = useCallback((user: User | any, profile: OwnerProfile) => {
    setAuthUser(user || null);
    setOwnerProfile({ ...profile, status: 'active', active: true });
    setDeniedEmail(null);
    setDeniedUid(null);
    setDetectedRole('owner');
    setPortalMode('executive');
    setStatus('authorized');
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const setAuthorizedEmployee = useCallback((user: User | any, profile: OwnerProfile) => {
    const role = profile?.role || profile?.designation || profile?.assignedRole || 'employee';
    setAuthUser(user || null);
    setOwnerProfile(profile || { role });
    setDeniedEmail(null);
    setDeniedUid(null);
    setDetectedRole(role);
    setPortalMode('employee');
    setStatus('authorized');
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const loginAsExecutive = useCallback(async (email: string, name: string = 'Executive Owner') => {
    const profile: OwnerProfile = {
      email,
      name,
      role: 'owner'
    };
    setAuthorizedOwner({ email, displayName: name, uid: 'exec-owner' } as any, profile);
  }, [setAuthorizedOwner]);

  // Role verification method - invoked on every auth-state change (including
  // an existing session on page load) so a role change or revocation always
  // takes effect, not just at the moment of a fresh login.
  const verifyAndAuthorizeUser = useCallback(async (user: User): Promise<boolean> => {
    const diagEmail = user?.email || null;
    const diagUid = user?.uid || null;

    if (!db) {
      // No Firestore configured -- fail closed rather than silently granting access.
      if (isMountedRef.current) {
        setDeniedEmail(diagEmail);
        setDeniedUid(diagUid);
        setDetectedRole('unregistered');
        setAuthError(ACCESS_DENIED_MESSAGE);
        setStatus('unauthorized');
      }
      return false;
    }

    try {
      // Only show full-screen loading during initial unverified boot; never unmount an active authorized dashboard
      if (isMountedRef.current && statusRef.current !== 'authorized') {
        setStatus('loading');
      }

      let isOwner = false;
      let matchedProfile: OwnerProfile | null = null;
      let foundRole = '';
      const cleanEmail = (user.email || '').toLowerCase().trim();

      // Run direct /users/{uid} lookup and dual-collection lookup in parallel
      const [userDocResult, collectionMatch] = await Promise.all([
        (async () => {
          try {
            const snap = await getDoc(doc(db, COLLECTIONS.USERS, user.uid));
            return snap && snap.exists() ? { id: snap.id, data: snap.data() } : null;
          } catch (docErr: any) {
            console.warn('[OwnerAuth] Direct user doc lookup error:', docErr);
            const errMsg = String(docErr?.message || docErr?.code || docErr || '').toLowerCase();
            if (
              errMsg.includes('offline') ||
              errMsg.includes('backend') ||
              errMsg.includes('unavailable') ||
              errMsg.includes('timeout') ||
              errMsg.includes('failed-precondition') ||
              errMsg.includes('deadline-exceeded') ||
              errMsg.includes('resource-exhausted')
            ) {
              throw docErr;
            }
            return null;
          }
        })(),
        cleanEmail
          ? findOwnerRecordAcrossCollections(db, cleanEmail)
          : Promise.resolve({ isOwner: false, docData: null, source: null, docId: null } as OwnerLookupMatch)
      ]);

      // Authoritative merge: /employees HR fields override partial /users auth fields
      let mergedDocData: any = null;
      let resolvedDocId = user.uid;
      if (collectionMatch?.docData && userDocResult?.data) {
        mergedDocData = {
          ...userDocResult.data,
          ...collectionMatch.docData
        };
        resolvedDocId = collectionMatch.docId || userDocResult.id;
      } else if (collectionMatch?.docData) {
        mergedDocData = collectionMatch.docData;
        resolvedDocId = collectionMatch.docId || user.uid;
      } else if (userDocResult?.data) {
        mergedDocData = userDocResult.data;
        resolvedDocId = userDocResult.id;
      }

      const resolvedIsOwner =
        isKnownOwnerEmail(cleanEmail) ||
        Boolean(collectionMatch?.isOwner) ||
        (mergedDocData ? isOwnerRecord(mergedDocData) : false);

      foundRole = resolvedIsOwner
        ? 'owner'
        : String(
            mergedDocData?.role ||
            mergedDocData?.assignedRole ||
            mergedDocData?.systemRole ||
            mergedDocData?.designation ||
            ''
          ).trim();

      // Reject explicitly deactivated/inactive employee accounts ONLY for non-owners
      if (
        !resolvedIsOwner &&
        ((collectionMatch?.docData && isRecordDeactivated(collectionMatch.docData)) ||
          (!collectionMatch?.docData && userDocResult?.data && isRecordDeactivated(userDocResult.data)))
      ) {
        const deactivatedDoc = collectionMatch?.docData || userDocResult?.data;
        const deactivatedRole = foundRole || 'inactive';
        const resolvedDeniedEmail = user.email || cleanEmail || deactivatedDoc?.email || null;
        const resolvedDeniedUid = user.uid || null;
        if (isMountedRef.current) {
          setDeniedEmail(resolvedDeniedEmail);
          setDeniedUid(resolvedDeniedUid);
          setDetectedRole(deactivatedRole);
          setAuthUser(user);
          setOwnerProfile({
            id: resolvedDocId,
            uid: user.uid,
            email: resolvedDeniedEmail || undefined,
            ...deactivatedDoc,
            role: deactivatedRole
          });
          setPortalMode(null);
          setAuthError('Directory record is marked inactive in /employees (Contact HR).');
          setStatus('unauthorized');
        }
        return false;
      }

      if (mergedDocData) {
        if (resolvedIsOwner) {
          isOwner = true;
          foundRole = 'owner';
          matchedProfile = {
            id: resolvedDocId,
            uid: user.uid,
            email: mergedDocData.email || cleanEmail || user.email || undefined,
            ...mergedDocData,
            role: 'owner',
            assignedRole: 'owner',
            status: 'active',
            active: true
          };
          await mirrorOwnerToUsers(db, mergedDocData.email || cleanEmail, mergedDocData, user.uid);
          if (
            collectionMatch?.source === 'employees' &&
            collectionMatch?.docId &&
            (mergedDocData.status !== 'active' || mergedDocData.active !== true)
          ) {
            await setDoc(
              doc(db, COLLECTIONS.EMPLOYEES, collectionMatch.docId),
              {
                status: 'active',
                active: true,
                updatedAt: new Date().toISOString()
              },
              { merge: true }
            ).catch((empErr) => {
              console.warn('[OwnerAuth] Owner /employees reactivation notice:', empErr);
            });
          }
        }
      } else if (resolvedIsOwner) {
        // Minimal bootstrap only if no Firestore doc exists yet for an allowlisted owner email
        isOwner = true;
        foundRole = 'owner';
        matchedProfile = {
          uid: user.uid,
          email: cleanEmail,
          name: user.displayName || cleanEmail,
          role: 'owner',
          assignedRole: 'owner',
          status: 'active',
          active: true
        };
      }

      // 3. Routing based on verified identity
      if (isOwner && matchedProfile) {
        if (isMountedRef.current) {
          setAuthUser(user);
          setOwnerProfile(matchedProfile);
          setDeniedEmail(null);
          setDeniedUid(null);
          setDetectedRole('owner');
          setPortalMode('executive');
          setStatus('authorized');
          setAuthError(null);
          setAuthNotice(null);
        }
        return true;
      }

      if (mergedDocData) {
        // Strict employee email policy (Rule A):
        // Non-owner employees MUST authenticate ONLY using their Official Work Email from /employees.
        if (!isOfficialWorkEmailForRecord(cleanEmail, mergedDocData)) {
          const deniedRole = foundRole || 'employee';
          const resolvedDeniedEmail = user.email || cleanEmail || null;
          const resolvedDeniedUid = user.uid || null;
          if (isMountedRef.current) {
            setDeniedEmail(resolvedDeniedEmail);
            setDeniedUid(resolvedDeniedUid);
            setDetectedRole(deniedRole);
            setAuthUser(user);
            setOwnerProfile({
              id: resolvedDocId,
              uid: user.uid,
              email: resolvedDeniedEmail || undefined,
              ...mergedDocData,
              role: deniedRole
            });
            setPortalMode(null);
            setAuthError(EMPLOYEE_WORK_EMAIL_POLICY_ERROR);
            setStatus('unauthorized');
          }
          return false;
        }

        const empRole = mergedDocData.role || mergedDocData.designation || foundRole || 'employee';
        const empProfile: OwnerProfile = {
          id: resolvedDocId,
          uid: user.uid,
          email: mergedDocData.email || cleanEmail,
          name: mergedDocData.name || mergedDocData.employeeName || user.displayName || cleanEmail,
          role: empRole,
          department: mergedDocData.department || 'General',
          designation: mergedDocData.designation || 'Staff',
          employeeId: mergedDocData.employeeId || mergedDocData.empId || resolvedDocId,
          ...mergedDocData
        };

        await mirrorAccountToUsers(db, cleanEmail, mergedDocData, user.uid);

        if (isMountedRef.current) {
          setAuthUser(user);
          setOwnerProfile(empProfile);
          setDeniedEmail(null);
          setDeniedUid(null);
          setDetectedRole(empRole);
          setPortalMode('employee');
          setStatus('authorized');
          setAuthError(null);
          setAuthNotice(null);
        }
        return true;
      }

      // Neither owner nor registered employee: preserve user.email/user.uid/foundRole so AccessDenied displays real identity
      const unregisteredEmail = user.email || cleanEmail || null;
      const unregisteredUid = user.uid || null;
      const unregisteredRole = foundRole || 'unregistered';
      if (isMountedRef.current) {
        setDeniedEmail(unregisteredEmail);
        setDeniedUid(unregisteredUid);
        setDetectedRole(unregisteredRole);
        setAuthUser(user);
        setOwnerProfile({
          uid: user.uid,
          email: unregisteredEmail || undefined,
          role: unregisteredRole
        });
        setPortalMode(null);
        setAuthError(ACCESS_DENIED_MESSAGE);
        setStatus('unauthorized');
      }
      return false;
    } catch (err: any) {
      const errMsg = String(err?.message || err?.code || err || '').toLowerCase();
      console.warn('[OwnerAuth] Verification notice:', err?.message || String(err));

      const isNetworkOrOffline =
        errMsg.includes('offline') ||
        errMsg.includes('backend') ||
        errMsg.includes('unavailable') ||
        errMsg.includes('timeout') ||
        errMsg.includes('failed-precondition') ||
        errMsg.includes('deadline-exceeded') ||
        errMsg.includes('resource-exhausted');

      if (isNetworkOrOffline) {
        // DO NOT sign out or show 403 Access Denied on connection errors
        if (isMountedRef.current) {
          setStatus('unauthenticated');
          setAuthNotice('Cloud database connection timeout. Retrying in background...');
        }
        return false;
      }

      const fallbackEmail = (user?.email || '').toLowerCase().trim() || null;
      const fallbackUid = user?.uid || null;
      if (isMountedRef.current) {
        setDeniedEmail(fallbackEmail);
        setDeniedUid(fallbackUid);
        setDetectedRole('unregistered');
        setAuthUser(user);
        setOwnerProfile({
          uid: user.uid,
          email: fallbackEmail || undefined,
          role: 'unregistered'
        });
        setPortalMode(null);
        setAuthError(ACCESS_DENIED_MESSAGE);
        setStatus('unauthorized');
      }
      return false;
    }
  }, []);

  // Inactivity expiry: same teardown as a manual sign-out, plus a notice so
  // the login screen can explain why the user is there.
  const expireSession = useCallback(async (message: string = INACTIVITY_LOGOUT_MESSAGE) => {
    setAuthNotice(message);
    clearSessionCaches();
    try {
      if (auth) {
        await fbSignOut(auth);
      }
    } catch (err) {
      console.error('Sign out error during session expiry:', err);
    }
    if (isMountedRef.current) {
      setAuthUser(null);
      setOwnerProfile(null);
      setDeniedEmail(null);
      setDeniedUid(null);
      setDetectedRole(null);
      setAuthError(null);
      setStatus('unauthenticated');
    }
  }, []);

  // Firebase auth state observer -- this is what makes the gate apply on
  // every page load, not just at the moment of a fresh login, so an
  // existing browser session is always re-checked against the current
  // Firestore role.
  useEffect(() => {
    isMountedRef.current = true;

    if (!auth) {
      return;
    }

    // The first callback of a page load is a *restored* persisted session
    // (or none); later callbacks are fresh sign-ins. Only a restored session
    // can be stale, so a tab closed for >15 minutes still needs a re-login,
    // while a brand-new login is never rejected by an old timestamp.
    let isInitialCallback = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!isMountedRef.current) return;

      const isRestoredSession = isInitialCallback;
      isInitialCallback = false;

      if (user) {
        if (
          isRestoredSession &&
          typeof window !== 'undefined' &&
          isSessionStale(window.localStorage, Date.now())
        ) {
          await expireSession();
          return;
        }
        try {
          await verifyAndAuthorizeUser(user);
        } catch (err) {
          console.warn('[OwnerAuth] Session verification error:', err);
          setStatus('unauthenticated');
        }
      } else {
        setAuthUser(null);
        setOwnerProfile(null);
        setDeniedEmail(null);
        setDeniedUid(null);
        setDetectedRole(null);
        setStatus('unauthenticated');
      }
    });

    return () => {
      isMountedRef.current = false;
      unsubscribe();
    };
  }, [verifyAndAuthorizeUser, expireSession]);

  const signOut = useCallback(async () => {
    try {
      if (auth) {
        await fbSignOut(auth);
      }
    } catch (err) {
      console.error('Sign out error:', err);
    }
    clearSessionCaches();
    setAuthUser(null);
    setOwnerProfile(null);
    setDeniedEmail(null);
    setDeniedUid(null);
    setDetectedRole(null);
    setPortalMode(null);
    setStatus('unauthenticated');
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const refreshAuth = useCallback(async () => {
    const currentUser = auth?.currentUser;
    if (currentUser) {
      await verifyAndAuthorizeUser(currentUser);
    }
  }, [verifyAndAuthorizeUser]);

  const isOwnerAuthorized = status === 'authorized' && portalMode === 'executive';
  const isEmployeeAuthorized = status === 'authorized' && portalMode === 'employee';

  return (
    <OwnerAuthContext.Provider
      value={{
        status,
        portalMode,
        authUser,
        user: authUser,
        ownerProfile,
        deniedEmail,
        deniedUid,
        detectedRole,
        authError,
        authNotice,
        isOwnerAuthorized,
        isEmployeeAuthorized,
        signOut,
        expireSession,
        refreshAuth,
        setAuthError,
        setAuthorizedOwner,
        setAuthorizedEmployee,
        loginAsExecutive,
        forceShowLogin,
        verifyAndAuthorizeUser
      }}
    >
      {children}
    </OwnerAuthContext.Provider>
  );
}

export function useOwnerAuth(): OwnerAuthContextType {
  const context = useContext(OwnerAuthContext);
  if (!context) {
    throw new Error('useOwnerAuth must be used within an OwnerAuthProvider');
  }
  return context;
}
