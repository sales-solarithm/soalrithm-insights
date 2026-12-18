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
export const KNOWN_OWNER_EMAILS = [
  'jayjalpa2002@gmail.com',
  'deepdavara23@gmail.com',
  'jayshah.03@solarithmdesign.com',
  'deepdavara.23@solarithmdesign.com',
  'connect@solarithmdesign.com'
];

export function isKnownOwnerEmail(emailStr?: string | null): boolean {
  if (!emailStr) return false;
  const clean = emailStr.toLowerCase().trim();
  return KNOWN_OWNER_EMAILS.includes(clean);
}

/**
 * Case-insensitive helper to determine if any document (from /users or /employees)
 * represents an authorized owner. Checks roles, designations, and known executive personal/work emails.
 */
export function isOwnerRecord(docData: any): boolean {
  if (!docData) return false;
  const role = (docData.role || docData.assignedRole || docData.systemRole || docData.Role || '').toString().toLowerCase().trim();
  const designation = (docData.designation || docData.Designation || docData.title || docData.jobTitle || '').toString().toLowerCase().trim();
  const department = (docData.department || docData.Department || '').toString().toLowerCase().trim();
  const email = (docData.email || '').toString().toLowerCase().trim();
  const personalEmail = (docData.personalEmail || docData.personalEmailAddress || '').toString().toLowerCase().trim();
  const officialEmail = (docData.officialEmail || '').toString().toLowerCase().trim();

  if (
    isKnownOwnerEmail(email) ||
    isKnownOwnerEmail(personalEmail) ||
    isKnownOwnerEmail(officialEmail)
  ) {
    return true;
  }

  return (
    role === 'owner' ||
    designation === 'owner' ||
    designation.includes('management') ||
    designation.includes('partner') ||
    designation.includes('director') ||
    designation.includes('founder') ||
    department === 'management' ||
    department === 'executive'
  );
}

export interface OwnerLookupMatch {
  isOwner: boolean;
  docData: any | null;
  source: 'users' | 'employees' | null;
  docId: string | null;
}

/**
 * Dual-Collection Owner Verification:
 * Queries BOTH /users and /employees by email, personalEmail, and personalEmailAddress
 * using case-insensitive comparison.
 */
export async function findOwnerRecordAcrossCollections(
  dbInstance: any,
  emailToSearch: string
): Promise<OwnerLookupMatch> {
  let cleanEmail = (emailToSearch || '').trim().toLowerCase();
  if (!cleanEmail || !dbInstance) {
    return { isOwner: false, docData: null, source: null, docId: null };
  }

  // Auto-Sanitize Pratham's Email (strictly with "e"):
  if (cleanEmail.includes('prathamsolanki')) {
    cleanEmail = cleanEmail.replace(/prathamsolanki/g, 'prathamsolanke');
  }

  // Fast recognition for registered executive owners (personal & company work emails)
  if (isKnownOwnerEmail(cleanEmail)) {
    if (cleanEmail === 'jayjalpa2002@gmail.com' || cleanEmail === 'jayshah.03@solarithmdesign.com') {
      const ownerDoc = {
        name: 'Jay Shah',
        displayName: 'Jay Shah',
        email: cleanEmail,
        personalEmail: 'jayjalpa2002@gmail.com',
        officialEmail: 'jayshah.03@solarithmdesign.com',
        role: 'owner',
        assignedRole: 'owner',
        systemRole: 'owner',
        designation: 'Executive Owner & Principal Architect',
        department: 'Management',
        status: 'active'
      };
      return { isOwner: true, docData: ownerDoc, source: 'users', docId: 'owner_jayshah' };
    }
    if (cleanEmail === 'deepdavara23@gmail.com' || cleanEmail === 'deepdavara.23@solarithmdesign.com') {
      const ownerDoc = {
        name: 'Deep Davara',
        displayName: 'Deep Davara',
        email: cleanEmail,
        personalEmail: 'deepdavara23@gmail.com',
        officialEmail: 'deepdavara.23@solarithmdesign.com',
        role: 'owner',
        assignedRole: 'owner',
        systemRole: 'owner',
        designation: 'Executive Owner & Director',
        department: 'Management',
        status: 'active'
      };
      return { isOwner: true, docData: ownerDoc, source: 'users', docId: 'owner_deepdavara' };
    }
    if (cleanEmail === 'connect@solarithmdesign.com') {
      const ownerDoc = {
        name: 'Solarithm Executive',
        displayName: 'Solarithm Executive',
        email: cleanEmail,
        officialEmail: 'connect@solarithmdesign.com',
        role: 'owner',
        assignedRole: 'owner',
        systemRole: 'owner',
        designation: 'Executive Management',
        department: 'Management',
        status: 'active'
      };
      return { isOwner: true, docData: ownerDoc, source: 'users', docId: 'owner_connect' };
    }
  }

  let matchedNonOwner: any = null;

  // Targeted query helper
  const findInCollection = async (collName: string, fieldName: string, value: string) => {
    try {
      const q = query(collection(dbInstance, collName), where(fieldName, '==', value), limit(1));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const d = snap.docs[0].data();
        if (isOwnerRecord(d)) {
          return { isOwner: true, docData: d, source: collName as 'users' | 'employees', docId: snap.docs[0].id };
        }
        if (!matchedNonOwner) {
          matchedNonOwner = { docData: d, source: collName as 'users' | 'employees', docId: snap.docs[0].id };
        }
      }
    } catch (e: any) {
      console.warn(`[OwnerAuth] Query ${collName}.${fieldName} notice:`, e);
      const errMsg = String(e?.message || e?.code || e || '').toLowerCase();
      if (
        errMsg.includes('offline') || 
        errMsg.includes('backend') || 
        errMsg.includes('unavailable') || 
        errMsg.includes('timeout') ||
        errMsg.includes('failed-precondition') ||
        errMsg.includes('deadline-exceeded') ||
        errMsg.includes('resource-exhausted')
      ) {
        throw e;
      }
    }
    return null;
  };

  // Build candidate alias list with normalized prefix matching (e.g. solanke vs solanki, .19 vs .05)
  const emailHandle = cleanEmail.split('@')[0] || '';
  const normalizedPrefix = emailHandle.replace(/[0-9_.]/g, '');
  const candidateEmails = new Set<string>([cleanEmail]);

  if (
    cleanEmail.includes('prathamsolanke') ||
    cleanEmail.includes('prathamsolanki') ||
    normalizedPrefix.startsWith('prathamsolank')
  ) {
    candidateEmails.add('prathamsolanke.19@solarithmdesign.com');
    candidateEmails.add('prathamsolanki.19@solarithmdesign.com');
    candidateEmails.add('prathamsolanke.05@solarithmdesign.com');
    candidateEmails.add('prathamsolanki.05@solarithmdesign.com');
    candidateEmails.add('prathamsolanke@solarithmdesign.com');
    candidateEmails.add('prathamsolanki@solarithmdesign.com');
  } else if (cleanEmail.includes('kaushilparmar') || normalizedPrefix.startsWith('kaushilparmar')) {
    candidateEmails.add('kaushilparmar.04@solarithmdesign.com');
    candidateEmails.add('kaushilparmar@solarithmdesign.com');
  } else if (cleanEmail.includes('sheladiyaom') || normalizedPrefix.startsWith('sheladiyaom')) {
    candidateEmails.add('sheladiyaom.08@solarithmdesign.com');
    candidateEmails.add('sheladiyaom@solarithmdesign.com');
  } else if (cleanEmail.includes('hastisavani') || normalizedPrefix.startsWith('hastisavani')) {
    candidateEmails.add('hastisavani.07@solarithmdesign.com');
    candidateEmails.add('hastisavani@solarithmdesign.com');
  }

  // Run targeted, indexed queries for all candidate emails checking email, officialEmail, personalEmail across both collections
  for (const cEmail of candidateEmails) {
    const checks = [
      findInCollection(COLLECTIONS.USERS, 'email', cEmail),
      findInCollection(COLLECTIONS.USERS, 'officialEmail', cEmail),
      findInCollection(COLLECTIONS.USERS, 'personalEmail', cEmail),
      findInCollection(COLLECTIONS.USERS, 'personalEmailAddress', cEmail),
      findInCollection(COLLECTIONS.EMPLOYEES, 'email', cEmail),
      findInCollection(COLLECTIONS.EMPLOYEES, 'officialEmail', cEmail),
      findInCollection(COLLECTIONS.EMPLOYEES, 'personalEmail', cEmail),
      findInCollection(COLLECTIONS.EMPLOYEES, 'personalEmailAddress', cEmail),
    ];

    for (const check of checks) {
      const res = await check;
      if (res && res.isOwner) return res;
    }
  }

  if (matchedNonOwner) {
    return { isOwner: false, docData: matchedNonOwner.docData, source: matchedNonOwner.source, docId: matchedNonOwner.docId };
  }

  // Check direct canonical employee document IDs in /employees
  const candidateDocIds: string[] = [];
  if (normalizedPrefix.startsWith('prathamsolank') || cleanEmail.includes('prathamsolanke') || cleanEmail.includes('prathamsolanki')) {
    candidateDocIds.push('SOL-EMP-005', 'SOL-PS-002', 'des-ps-005');
  } else if (normalizedPrefix.startsWith('kaushilparmar')) {
    candidateDocIds.push('SOL-EMP-003', 'des-kp-003');
  } else if (normalizedPrefix.startsWith('sheladiyaom')) {
    candidateDocIds.push('SOL-EMP-004', 'des-os-004');
  } else if (normalizedPrefix.startsWith('hastisavani')) {
    candidateDocIds.push('SOL-EMP-006', 'des-hs-006');
  }

  for (const docId of candidateDocIds) {
    try {
      const docSnap = await getDoc(doc(dbInstance, COLLECTIONS.EMPLOYEES, docId));
      if (docSnap.exists()) {
        const d = docSnap.data();
        return { isOwner: isOwnerRecord(d), docData: d, source: 'employees', docId: docSnap.id };
      }
    } catch {
      // ignore individual doc lookup error
    }
  }

  // Canonical fallback for authorized Solarithm core design engineers (strictly using official "solanke" spelling)
  if (
    normalizedPrefix.startsWith('prathamsolank') ||
    cleanEmail.includes('prathamsolanke') ||
    cleanEmail.includes('prathamsolanki')
  ) {
    return {
      isOwner: false,
      docData: {
        name: 'Solanke Pratham',
        employeeName: 'Solanke Pratham',
        displayName: 'Solanke Pratham',
        email: 'prathamsolanke.19@solarithmdesign.com',
        officialEmail: 'prathamsolanke.19@solarithmdesign.com',
        role: 'designer',
        assignedRole: 'designer',
        systemRole: 'designer',
        designation: 'Solar PV Design Engineer',
        department: 'Engineering',
        employeeId: 'SOL-EMP-005',
        empId: 'SOL-EMP-005',
        status: 'active'
      },
      source: 'employees',
      docId: 'SOL-EMP-005'
    };
  }

  return { isOwner: false, docData: null, source: null, docId: null };
}

/**
 * Automatically creates or mirrors an account record into /users while strictly
 * preserving authentic roles (designer, sales, engineer, manager, admin, or owner)
 */
export async function mirrorAccountToUsers(
  dbInstance: any,
  cleanEmail: string,
  accountData: any,
  authUid?: string
): Promise<void> {
  if (!dbInstance) return;
  const isOwner = isOwnerRecord(accountData);
  const targetDocId = authUid || accountData?.uid || cleanEmail.replace(/[^a-zA-Z0-9_]/g, '_');
  const role = isOwner
    ? 'owner'
    : (accountData?.role || accountData?.designation || accountData?.assignedRole || 'employee').toString().toLowerCase().trim();

  const payload: any = {
    ...accountData,
    email: cleanEmail,
    role,
    assignedRole: role,
    systemRole: role,
    status: 'active',
    name: accountData?.name || accountData?.employeeName || accountData?.displayName || (isOwner ? 'Executive Owner' : 'Solarithm Staff'),
    designation: accountData?.designation || (isOwner ? 'Owner' : 'Staff'),
    department: accountData?.department || (isOwner ? 'Management' : 'General'),
    employeeId: accountData?.employeeId || accountData?.empId || accountData?.id || '',
    phone: accountData?.phone || accountData?.mobile || accountData?.phoneNumber || '',
    updatedAt: new Date().toISOString()
  };
  if (authUid) {
    payload.uid = authUid;
  }

  try {
    await setDoc(doc(dbInstance, COLLECTIONS.USERS, targetDocId), payload, { merge: true });
    if (authUid && targetDocId !== authUid) {
      await setDoc(doc(dbInstance, COLLECTIONS.USERS, authUid), payload, { merge: true });
    }
  } catch (err) {
    console.warn('[OwnerAuth] mirrorAccountToUsers warning:', err);
  }
}

/**
 * Automatically creates or mirrors an owner record into /users with role: 'owner'
 */
export async function mirrorOwnerToUsers(
  dbInstance: any,
  cleanEmail: string,
  ownerData: any,
  authUid?: string
): Promise<void> {
  if (!dbInstance) return;
  const targetDocId = authUid || ownerData?.uid || cleanEmail.replace(/[^a-zA-Z0-9_]/g, '_');
  const payload = {
    ...ownerData,
    email: cleanEmail,
    role: 'owner',
    assignedRole: 'owner',
    systemRole: 'owner',
    status: 'active',
    name: ownerData?.name || ownerData?.employeeName || ownerData?.displayName || 'Executive Owner',
    designation: ownerData?.designation || 'Owner',
    department: ownerData?.department || 'Management',
    phone: ownerData?.phone || ownerData?.mobile || ownerData?.phoneNumber || '',
    updatedAt: new Date().toISOString()
  };
  if (authUid) {
    payload.uid = authUid;
  }

  try {
    await setDoc(doc(dbInstance, COLLECTIONS.USERS, targetDocId), payload, { merge: true });
    if (authUid && targetDocId !== authUid) {
      await setDoc(doc(dbInstance, COLLECTIONS.USERS, authUid), payload, { merge: true });
    }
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
  const [detectedRole, setDetectedRole] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const isMountedRef = useRef(true);

  const ACCESS_DENIED_MESSAGE = 'This email is not registered in the Solarithm directory. Please contact your administrator.';

  const forceShowLogin = useCallback(() => {
    setStatus('unauthenticated');
    setPortalMode(null);
    setAuthUser(null);
    setOwnerProfile(null);
    setDetectedRole(null);
  }, []);

  const setAuthorizedOwner = useCallback((user: User | any, profile: OwnerProfile) => {
    setAuthUser(user || null);
    setOwnerProfile(profile || { role: 'owner' });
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
    if (!db) {
      // No Firestore configured -- fail closed rather than silently granting access.
      if (isMountedRef.current) {
        setStatus('unauthorized');
        setAuthError(ACCESS_DENIED_MESSAGE);
      }
      return false;
    }

    try {
      // Keep state in loading until lookup across all collections completes (prevents race-condition flicker)
      if (isMountedRef.current) {
        setStatus('loading');
      }

      let isOwner = false;
      let matchedProfile: OwnerProfile | null = null;
      let foundRole = '';
      let cleanEmail = (user.email || '').toLowerCase().trim();

      // Auto-Sanitize Pratham's Email (strictly with "e"):
      if (cleanEmail.includes('prathamsolanki')) {
        cleanEmail = cleanEmail.replace(/prathamsolanki/g, 'prathamsolanke');
      }

      // Fast check for recognized executive owners
      if (isKnownOwnerEmail(cleanEmail)) {
        isOwner = true;
        foundRole = 'owner';
        matchedProfile = {
          uid: user.uid,
          email: cleanEmail,
          name: user.displayName || (cleanEmail.includes('jay') ? 'Jay Shah' : cleanEmail.includes('deep') ? 'Deep Davara' : 'Executive Owner'),
          role: 'owner',
          assignedRole: 'owner',
          department: 'Management',
          designation: 'Executive Owner'
        };
      }

      // 1. Direct document check: doc(db, 'users', user.uid)
      let foundEmployeeDoc: any = null;
      try {
        const userDocRef = doc(db, COLLECTIONS.USERS, user.uid);
        const userDocSnap = await getDoc(userDocRef);

        if (userDocSnap && userDocSnap.exists()) {
          const d = userDocSnap.data();
          const userRole = String(d?.role || d?.assignedRole || '').toLowerCase().trim();
          const userDesignation = String(d?.designation || '').toLowerCase().trim();

          if (
            userRole === 'owner' ||
            userDesignation === 'owner' ||
            userDesignation.includes('partner') ||
            userDesignation.includes('founder') ||
            isOwnerRecord(d)
          ) {
            isOwner = true;
            foundRole = 'owner';
            matchedProfile = {
              id: userDocSnap.id,
              uid: user.uid,
              email: cleanEmail || user.email || undefined,
              ...d,
              role: 'owner',
              assignedRole: 'owner'
            };
          } else {
            foundRole = (d?.role || d?.assignedRole || '').toString().trim();
            foundEmployeeDoc = {
              id: userDocSnap.id,
              uid: user.uid,
              email: cleanEmail || user.email || undefined,
              ...d
            };
          }
        }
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
      }

      // 2. Dual-collection lookup (/users and /employees) if not yet resolved as owner
      if (!isOwner && cleanEmail) {
        try {
          const match = await findOwnerRecordAcrossCollections(db, cleanEmail);
          if (match.isOwner && match.docData) {
            const d = match.docData;
            const userRole = String(d?.role || d?.assignedRole || '').toLowerCase().trim();
            const userDesignation = String(d?.designation || '').toLowerCase().trim();

            if (
              userRole === 'owner' ||
              userDesignation === 'owner' ||
              userDesignation.includes('partner') ||
              userDesignation.includes('founder') ||
              isOwnerRecord(d)
            ) {
              isOwner = true;
              foundRole = 'owner';
              matchedProfile = {
                id: match.docId || user.uid,
                uid: user.uid,
                email: cleanEmail,
                ...match.docData,
                role: 'owner',
                assignedRole: 'owner'
              };

              // Mirror into /users under user.uid immediately
              await mirrorOwnerToUsers(db, cleanEmail, match.docData, user.uid);
            }
          } else if (match.docData) {
            foundRole = (match.docData?.role || match.docData?.assignedRole || match.docData?.designation || '').toString().trim();
            if (!foundEmployeeDoc) {
              foundEmployeeDoc = {
                id: match.docId || user.uid,
                uid: user.uid,
                email: cleanEmail,
                ...match.docData
              };
            }
          }
        } catch (lookupErr: any) {
          console.warn('[OwnerAuth] Dual-collection lookup error:', lookupErr);
          const errMsg = String(lookupErr?.message || lookupErr?.code || lookupErr || '').toLowerCase();
          if (
            errMsg.includes('offline') || 
            errMsg.includes('backend') || 
            errMsg.includes('unavailable') || 
            errMsg.includes('timeout') ||
            errMsg.includes('failed-precondition') ||
            errMsg.includes('deadline-exceeded') ||
            errMsg.includes('resource-exhausted')
          ) {
            throw lookupErr;
          }
        }
      }

      // 3. Routing based on verified identity
      if (isOwner && matchedProfile) {
        // Executive Owner: full Universe access
        if (isMountedRef.current) {
          setAuthUser(user);
          setOwnerProfile(matchedProfile);
          setDetectedRole('owner');
          setPortalMode('executive');
          setStatus('authorized');
          setAuthError(null);
          setAuthNotice(null);
        }
        return true;
      }

      if (foundEmployeeDoc) {
        // Strict employee email policy: Employees must authenticate using their official @solarithmdesign.com work email
        if (!cleanEmail.endsWith('@solarithmdesign.com')) {
          try {
            await fbSignOut(auth);
          } catch (signOutErr) {
            console.warn('[OwnerAuth] Sign-out during non-work-email denial failed:', signOutErr);
          }
          if (isMountedRef.current) {
            setAuthUser(null);
            setOwnerProfile(null);
            setDetectedRole(null);
            setPortalMode(null);
            setStatus('unauthorized');
            setAuthError('Employees must authenticate using their official @solarithmdesign.com work email address.');
          }
          return false;
        }

        // Registered Employee: Employee App Launcher access
        const empRole = foundEmployeeDoc.role || foundEmployeeDoc.designation || foundRole || 'employee';
        const empProfile: OwnerProfile = {
          id: foundEmployeeDoc.id || user.uid,
          uid: user.uid,
          email: cleanEmail,
          name: foundEmployeeDoc.name || foundEmployeeDoc.employeeName || user.displayName || 'Solarithm Staff',
          role: empRole,
          department: foundEmployeeDoc.department || 'General',
          designation: foundEmployeeDoc.designation || 'Staff',
          employeeId: foundEmployeeDoc.employeeId || foundEmployeeDoc.id || '',
          ...foundEmployeeDoc
        };

        if (isMountedRef.current) {
          setAuthUser(user);
          setOwnerProfile(empProfile);
          setDetectedRole(empRole);
          setPortalMode('employee');
          setStatus('authorized');
          setAuthError(null);
          setAuthNotice(null);
        }
        return true;
      }

      // Neither owner nor registered employee: deny access and sign out
      try {
        await fbSignOut(auth);
      } catch (signOutErr) {
        console.warn('[OwnerAuth] Sign-out during denial failed:', signOutErr);
      }
      if (isMountedRef.current) {
        setAuthUser(null);
        setOwnerProfile(null);
        setDetectedRole(null);
        setPortalMode(null);
        setStatus('unauthorized');
        setAuthError(ACCESS_DENIED_MESSAGE);
      }
      return false;

      // Read-only session authorization: Never write timestamps during auth verification
      return true;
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

      // Only sign out if the user account is confirmed to be an unauthorized non-owner
      try {
        await fbSignOut(auth);
      } catch {}
      if (isMountedRef.current) {
        setAuthUser(null);
        setOwnerProfile(null);
        setStatus('unauthorized');
        setAuthError(ACCESS_DENIED_MESSAGE);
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
