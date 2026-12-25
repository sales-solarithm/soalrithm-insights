'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  arrayUnion,
  arrayRemove
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, AppDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/firestoreSanitizer';
import ConfirmModal from '@/src/components/ConfirmModal';
import { useDataCache } from '@/src/components/DataCacheContext';
import SearchableSelect from '@/src/components/SearchableSelect';
import { parseSafeDate } from '@/src/lib/projectUtils';
import * as XLSX from 'xlsx';
import {
  Layers,
  Cpu,
  Zap,
  Briefcase,
  Calculator,
  ShieldCheck,
  FileSpreadsheet,
  Globe,
  Wrench,
  Search,
  Plus,
  Edit2,
  Trash2,
  ExternalLink,
  Users,
  CheckCircle2,
  XCircle,
  Download,
  Upload,
  RefreshCw,
  Filter,
  Check,
  X,
  Shield,
  KeyRound,
  Lock,
  Unlock,
  AlertCircle,
  HelpCircle,
  Sparkles,
  ArrowRight,
  ChevronRight,
  FolderKanban
} from 'lucide-react';

// Preset icon registry for launcher visual styling
const ICON_PRESETS: Record<string, React.ElementType> = {
  Layers,
  Cpu,
  Zap,
  Briefcase,
  Calculator,
  ShieldCheck,
  FileSpreadsheet,
  Globe,
  Wrench,
  FolderKanban,
  KeyRound
};

const CATEGORY_PRESETS = [
  'Engineering',
  'Sales & Business Development',
  'Accounts & Finance',
  'Operations',
  'Executive & Admin',
  'General'
];

function toSafeIsoDate(val: any, fallbackToNow = false): string {
  try {
    const parsed = parseSafeDate(val);
    if (parsed && !isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
    if (typeof val === 'string' && val.trim()) {
      const d = new Date(val.trim());
      if (!isNaN(d.getTime())) return d.toISOString();
    }
  } catch {
    // Ignore parse failure
  }
  return fallbackToNow ? new Date().toISOString() : '';
}

function coerceStringArray(val: any, fallback: string[] = []): string[] {
  if (Array.isArray(val)) {
    const cleaned = val.map((item) => String(item ?? '').trim()).filter(Boolean);
    return Array.from(new Set(cleaned));
  }
  if (typeof val === 'string') {
    const cleaned = val
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...fallback];
  }
  return [...fallback];
}

function resolveAppIconComponent(iconName: any): React.ElementType {
  const key = String(iconName ?? 'Layers').trim();
  if (key && Object.prototype.hasOwnProperty.call(ICON_PRESETS, key)) {
    return ICON_PRESETS[key];
  }
  return Layers;
}

function normalizeAppDoc(raw: any, docId?: string): AppDocument {
  const source = raw && typeof raw === 'object' ? raw : {};
  const fallbackId = String(docId ?? source.id ?? source.appId ?? '').trim() || `app-${Date.now()}`;
  const resolvedAppId = String(source.appId ?? docId ?? source.id ?? fallbackId).trim() || fallbackId;
  const rawIcon = String(source.icon ?? 'Layers').trim();
  const safeIcon = Object.prototype.hasOwnProperty.call(ICON_PRESETS, rawIcon) ? rawIcon : 'Layers';
  const createdAt = toSafeIsoDate(source.createdAt, true);
  const updatedAt = source.updatedAt !== undefined && source.updatedAt !== null
    ? toSafeIsoDate(source.updatedAt, false)
    : '';

  return {
    ...source,
    id: String(docId ?? source.id ?? resolvedAppId).trim() || resolvedAppId,
    appName: String(source.appName ?? source.name ?? resolvedAppId).trim() || resolvedAppId,
    appId: resolvedAppId,
    url: String(source.url ?? '').trim(),
    description: String(source.description ?? ''),
    status: String(source.status ?? '').toLowerCase().trim() === 'inactive' ? 'inactive' : 'active',
    allowedRoles: coerceStringArray(source.allowedRoles, []),
    allowedEmployees: coerceStringArray(source.allowedEmployees, []),
    category: String(source.category ?? 'General').trim() || 'General',
    icon: safeIcon,
    createdAt,
    ...(updatedAt ? { updatedAt } : {})
  };
}

const CANONICAL_SEED_APPS: Omit<AppDocument, 'id' | 'createdAt'>[] = [
  {
    appName: 'Solarithm Designer Studio',
    appId: 'designer-studio',
    url: '/designer',
    description: 'CAD deliverable, string sizing, and solar engineering workstation',
    category: 'Engineering',
    icon: 'Cpu',
    status: 'active',
    allowedRoles: ['admin', 'manager', 'designer'],
    allowedEmployees: []
  },
  {
    appName: 'Commercial Hub & Price Engine',
    appId: 'commercial-hub',
    url: '/commercial-hub',
    description: '12-slab capacity billing matrices, scope manager, and partner incentives',
    category: 'Sales & Business Development',
    icon: 'Layers',
    status: 'active',
    allowedRoles: ['admin', 'owner', 'manager'],
    allowedEmployees: []
  },
  {
    appName: 'Salary Studio & HRMS',
    appId: 'salary-studio',
    url: '/salary-studio',
    description: 'Salary slip generation, payroll calculations, and attendance governance',
    category: 'Accounts & Finance',
    icon: 'Calculator',
    status: 'active',
    allowedRoles: ['admin', 'owner'],
    allowedEmployees: []
  },
  {
    appName: 'System Approvals Command',
    appId: 'system-approvals',
    url: '/approvals',
    description: 'Client KYC verification, scope change requests, and launcher credentials',
    category: 'Executive & Admin',
    icon: 'ShieldCheck',
    status: 'active',
    allowedRoles: ['admin', 'owner'],
    allowedEmployees: []
  },
  {
    appName: 'Site Operations & Field Survey',
    appId: 'site-operations',
    url: '/operations',
    description: 'Site feasibility assessments, shadow analysis, and installation checklists',
    category: 'Operations',
    icon: 'Wrench',
    status: 'active',
    allowedRoles: ['admin', 'manager'],
    allowedEmployees: []
  }
];

export interface AppRegistryTabProps {
  currentEmail?: string;
  currentRole?: string;
  users?: any[];
}

export default function AppRegistryTab({
  currentEmail = '',
  currentRole = 'admin',
  users: externalUsers = []
}: AppRegistryTabProps) {
  const { 
    apps: cachedApps, 
    setCachedApps, 
    employees: cachedEmployees,
    departments: cachedDepartments 
  } = useDataCache();

  // Primary state (normalized safely from cachedApps or localStorage)
  const [apps, setApps] = useState<AppDocument[]>(() => {
    if (Array.isArray(cachedApps) && cachedApps.length > 0) {
      return cachedApps.filter(Boolean).map((item) => normalizeAppDoc(item));
    }
    try {
      const local = localStorage.getItem('solarithm_registered_apps');
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed)) {
          return parsed.filter(Boolean).map((item) => normalizeAppDoc(item));
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Internal merged employee list if external not passed
  const [internalEmployees, setInternalEmployees] = useState<any[]>([]);
  const employeesList = useMemo(() => {
    const rawList =
      Array.isArray(externalUsers) && externalUsers.length > 0
        ? externalUsers
        : Array.isArray(cachedEmployees) && cachedEmployees.length > 0
          ? cachedEmployees
          : internalEmployees;
    return Array.isArray(rawList) ? rawList.filter((emp) => emp && typeof emp === 'object') : [];
  }, [externalUsers, cachedEmployees, internalEmployees]);

  // Derived departments list (strict deduplicated string[])
  const departmentsList = useMemo<string[]>(() => {
    if (Array.isArray(cachedDepartments) && cachedDepartments.length > 0) {
      const normalized = Array.from(
        new Set(
          cachedDepartments
            .map((d: any) => String(typeof d === 'string' ? d : (d?.name ?? '')).trim())
            .filter(Boolean)
        )
      );
      if (normalized.length > 0) return normalized;
    }
    const fromEmps = Array.from(
      new Set(
        employeesList
          .map((e: any) => String(e?.department ?? '').trim())
          .filter(Boolean)
      )
    );
    return fromEmps.length > 0 ? fromEmps : [
      'Solar Design & Engineering',
      'Sales & Business Development',
      'Site & Operations',
      'Accounts & Finance',
      'Management & Executive',
      'Human Resources & Admin'
    ];
  }, [cachedDepartments, employeesList]);

  // Modals state
  const [isAppModalOpen, setIsAppModalOpen] = useState<boolean>(false);
  const [editingApp, setEditingApp] = useState<AppDocument | null>(null);
  const [isAppIdManuallyEdited, setIsAppIdManuallyEdited] = useState<boolean>(false);

  // App form state
  const [formAppName, setFormAppName] = useState<string>('');
  const [formAppId, setFormAppId] = useState<string>('');
  const [formUrl, setFormUrl] = useState<string>('');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Engineering');
  const [formIcon, setFormIcon] = useState<string>('Layers');
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formAllowedRoles, setFormAllowedRoles] = useState<string[]>(['admin']);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Delete modal state
  const [appToDelete, setAppToDelete] = useState<AppDocument | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState<boolean>(false);

  // Manage Access Modal State
  const [activeAccessApp, setActiveAccessApp] = useState<AppDocument | null>(null);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState<boolean>(false);
  const [accessDeptFilter, setAccessDeptFilter] = useState<string>('all');
  const [accessSearch, setAccessSearch] = useState<string>('');
  const [selectedAllowedEmployees, setSelectedAllowedEmployees] = useState<string[]>([]);
  const [isSavingAccess, setIsSavingAccess] = useState<boolean>(false);

  // Bulk Assign Access Modal State
  const [isAssignModalOpen, setIsAssignModalOpen] = useState<boolean>(false);
  const [assignTargetAppIds, setAssignTargetAppIds] = useState<string[]>([]);
  const [assignDeptFilter, setAssignDeptFilter] = useState<string>('all');
  const [assignSearch, setAssignSearch] = useState<string>('');
  const [assignSelectedEmployees, setAssignSelectedEmployees] = useState<string[]>([]);
  const [assignActionType, setAssignActionType] = useState<'grant' | 'revoke'>('grant');
  const [isExecutingAssign, setIsExecutingAssign] = useState<boolean>(false);

  // File import ref
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-dismiss notifications
  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  // 1. Live Firestore Listener for registered apps with LocalStorage fallback
  useEffect(() => {
    setLoading(true);
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = onSnapshot(collection(db, COLLECTIONS.APPS), (snapshot) => {
        const loadedApps: AppDocument[] = snapshot.docs.map((docSnap) =>
          normalizeAppDoc(docSnap.data(), docSnap.id)
        );

        setApps(loadedApps);
        setCachedApps(loadedApps);
        try {
          localStorage.setItem('solarithm_registered_apps', JSON.stringify(loadedApps));
        } catch {
          // Ignore localStorage errors
        }
        setLoading(false);
      }, (error) => {
        console.warn('Firestore apps listener warning:', error);
        // Fallback to localStorage
        try {
          const local = localStorage.getItem('solarithm_registered_apps');
          if (local) {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              const normalized = parsed.filter(Boolean).map((item) => normalizeAppDoc(item));
              setApps(normalized);
              setCachedApps(normalized);
            }
          }
        } catch {
          // ignore
        }
        setLoading(false);
      });
    } catch (err) {
      console.error('Failed to attach apps listener:', err);
      setLoading(false);
    }

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [setCachedApps]);

  // 2. Fetch/listen to employees & users if not passed in props
  useEffect(() => {
    if (externalUsers && externalUsers.length > 0) return;
    if (cachedEmployees && cachedEmployees.length > 0) return;

    let unsubEmps: (() => void) | undefined;
    let unsubUsers: (() => void) | undefined;
    let empsMap: Record<string, any> = {};
    let usersMap: Record<string, any> = {};

    const syncEmps = () => {
      const mergedMap = new Map<string, any>();
      Object.values(usersMap).forEach((u: any) => {
        const key = String(u?.email || u?.id || '').toLowerCase().trim();
        if (key) mergedMap.set(key, u);
      });
      Object.values(empsMap).forEach((emp: any) => {
        const emailKey = String(emp?.email || '').toLowerCase().trim();
        const idKey = String(emp?.id || '').toLowerCase().trim();
        const targetKey = emailKey && mergedMap.has(emailKey) ? emailKey : (idKey || emailKey);
        const existing = mergedMap.get(targetKey) || {};
        mergedMap.set(targetKey, { ...existing, ...emp });
      });
      setInternalEmployees(Array.from(mergedMap.values()));
    };

    try {
      unsubUsers = onSnapshot(collection(db, COLLECTIONS.USERS), (snap) => {
        usersMap = {};
        snap.docs.forEach(d => { usersMap[d.id] = { id: d.id, ...d.data() }; });
        syncEmps();
      }, (err) => console.warn('Users listener notice:', err));

      unsubEmps = onSnapshot(collection(db, COLLECTIONS.EMPLOYEES), (snap) => {
        empsMap = {};
        snap.docs.forEach(d => { empsMap[d.id] = { id: d.id, ...d.data() }; });
        syncEmps();
      }, (err) => console.warn('Employees listener notice:', err));
    } catch (e) {
      console.warn('Employees sync notice:', e);
    }

    return () => {
      if (unsubUsers) unsubUsers();
      if (unsubEmps) unsubEmps();
    };
  }, [externalUsers, cachedEmployees]);

  // Helper: Slugify app name
  const slugify = (text: string) => {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  };

  // Open Create App Modal
  const handleOpenCreateApp = () => {
    setEditingApp(null);
    setFormAppName('');
    setFormAppId('');
    setFormUrl('');
    setFormDescription('');
    setFormCategory('Engineering');
    setFormIcon('Layers');
    setFormStatus('active');
    setFormAllowedRoles(['admin']);
    setIsAppIdManuallyEdited(false);
    setIsAppModalOpen(true);
  };

  // Open Edit App Modal
  const handleOpenEditApp = (app: AppDocument) => {
    const normalized = normalizeAppDoc(app);
    setEditingApp(normalized);
    setFormAppName(normalized.appName);
    setFormAppId(normalized.appId || normalized.id);
    setFormUrl(normalized.url);
    setFormDescription(normalized.description || '');
    setFormCategory(normalized.category || 'General');
    setFormIcon(normalized.icon || 'Layers');
    setFormStatus(normalized.status);
    setFormAllowedRoles(normalized.allowedRoles.length > 0 ? normalized.allowedRoles : ['admin']);
    setIsAppIdManuallyEdited(true);
    setIsAppModalOpen(true);
  };

  // Handle name change with auto-slugging
  const handleNameChange = (name: string) => {
    setFormAppName(name);
    if (!isAppIdManuallyEdited) {
      setFormAppId(slugify(name));
    }
  };

  // Save / Update App in Firestore
  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formAppName.trim();
    const cleanId = (formAppId.trim() || slugify(cleanName)).toLowerCase();
    const cleanUrl = formUrl.trim();

    if (!cleanName || !cleanId || !cleanUrl) {
      setNotification({ message: 'App Name, App ID slug, and Target URL are required', type: 'error' });
      return;
    }

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const payload: Partial<AppDocument> = {
        appName: cleanName,
        appId: cleanId,
        url: cleanUrl,
        description: formDescription.trim(),
        category: formCategory,
        icon: formIcon,
        status: formStatus,
        allowedRoles: formAllowedRoles,
        allowedEmployees: editingApp?.allowedEmployees || [],
        updatedAt: nowIso
      };

      if (!editingApp) {
        payload.createdAt = nowIso;
      }

      const docRef = doc(db, COLLECTIONS.APPS, cleanId);
      await setDoc(docRef, sanitizeFirestorePayload({
        ...payload,
        updatedTimestamp: serverTimestamp()
      }), { merge: true });

      // Update local state immediately for instant feedback
      setApps(prev => {
        const exists = prev.some(a => (a.appId || a.id) === cleanId);
        if (exists) {
          return prev.map(a => (a.appId || a.id) === cleanId ? { ...a, ...payload } as AppDocument : a);
        }
        return [...prev, { ...payload, id: cleanId, createdAt: nowIso } as AppDocument];
      });

      setNotification({
        message: editingApp ? `Updated "${cleanName}" successfully` : `Registered "${cleanName}" successfully`,
        type: 'success'
      });
      setIsAppModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save app to Firestore:', err);
      setNotification({ message: err?.message || 'Failed to save application', type: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Trigger Delete App Confirmation
  const handleDeleteClick = (app: AppDocument) => {
    setAppToDelete(app);
    setIsDeleteModalOpen(true);
  };

  // Confirm Delete App
  const handleConfirmDelete = async () => {
    if (!appToDelete) return;
    try {
      const targetId = appToDelete.appId || appToDelete.id;
      await deleteDoc(doc(db, COLLECTIONS.APPS, targetId));
      setApps(prev => prev.filter(a => (a.appId || a.id) !== targetId));
      setNotification({ message: `Deleted launcher "${appToDelete.appName}"`, type: 'info' });
      setIsDeleteModalOpen(false);
      setAppToDelete(null);
    } catch (err: any) {
      console.error('Delete app error:', err);
      setNotification({ message: 'Failed to delete launcher', type: 'error' });
    }
  };

  // Toggle App Status Quick Action
  const handleToggleAppStatus = async (app: AppDocument) => {
    const nextStatus = app.status === 'active' ? 'inactive' : 'active';
    const targetId = app.appId || app.id;
    try {
      await setDoc(doc(db, COLLECTIONS.APPS, targetId), sanitizeFirestorePayload({
        status: nextStatus,
        updatedAt: new Date().toISOString(),
        updatedTimestamp: serverTimestamp()
      }), { merge: true });

      setApps(prev => prev.map(a => (a.appId || a.id) === targetId ? { ...a, status: nextStatus } : a));
      setNotification({
        message: `Launcher "${app.appName}" set to ${nextStatus.toUpperCase()}`,
        type: 'info'
      });
    } catch (err) {
      console.error('Toggle status error:', err);
      setNotification({ message: 'Failed to update launcher status', type: 'error' });
    }
  };

  // Open "Manage App Access" Modal
  const handleOpenAccessModal = (app: AppDocument) => {
    const normalized = normalizeAppDoc(app);
    setActiveAccessApp(normalized);
    setSelectedAllowedEmployees(coerceStringArray(normalized.allowedEmployees, []));
    setAccessDeptFilter('all');
    setAccessSearch('');
    setIsAccessModalOpen(true);
  };

  // Toggle single employee access in Manage Access Modal
  const handleToggleEmployeeAccess = (empIdentifier: string) => {
    setSelectedAllowedEmployees(prev => {
      const exists = prev.includes(empIdentifier);
      if (exists) {
        return prev.filter(id => id !== empIdentifier);
      }
      return [...prev, empIdentifier];
    });
  };

  // Filtered employees for Manage Access Modal
  const filteredAccessEmployees = useMemo(() => {
    const q = String(accessSearch ?? '').toLowerCase().trim();
    const deptFilterLower = String(accessDeptFilter ?? 'all').toLowerCase().trim();
    return employeesList.filter(emp => {
      // Dept filter
      if (deptFilterLower !== 'all') {
        const empDept = String(emp?.department ?? '').toLowerCase().trim();
        if (empDept !== deptFilterLower) return false;
      }
      // Search filter
      if (!q) return true;
      const name = String(emp?.name ?? emp?.displayName ?? '').toLowerCase();
      const email = String(emp?.email ?? '').toLowerCase();
      const empId = String(emp?.employeeId ?? emp?.empId ?? '').toLowerCase();
      return name.includes(q) || email.includes(q) || empId.includes(q);
    });
  }, [employeesList, accessDeptFilter, accessSearch]);

  // Bulk select/deselect within filtered access list
  const handleSelectAllFilteredAccess = () => {
    const idsToAdd = filteredAccessEmployees
      .map(e => String(e?.employeeId || e?.empId || e?.email || e?.id || '').trim())
      .filter(Boolean);
    setSelectedAllowedEmployees(prev => Array.from(new Set([...prev, ...idsToAdd])));
  };

  const handleDeselectAllFilteredAccess = () => {
    const idsToRemove = new Set(
      filteredAccessEmployees
        .map(e => String(e?.employeeId || e?.empId || e?.email || e?.id || '').trim())
        .filter(Boolean)
    );
    setSelectedAllowedEmployees(prev => prev.filter(id => !idsToRemove.has(id)));
  };

  // Save Employee Access Changes
  const handleSaveAccessChanges = async () => {
    if (!activeAccessApp) return;
    setIsSavingAccess(true);
    try {
      const targetId = activeAccessApp.appId || activeAccessApp.id;
      const cleanAllowed = Array.from(new Set(selectedAllowedEmployees.filter(Boolean)));

      await setDoc(doc(db, COLLECTIONS.APPS, targetId), sanitizeFirestorePayload({
        allowedEmployees: cleanAllowed,
        updatedAt: new Date().toISOString(),
        updatedTimestamp: serverTimestamp()
      }), { merge: true });

      setApps(prev => prev.map(a => (a.appId || a.id) === targetId ? { ...a, allowedEmployees: cleanAllowed } : a));
      setNotification({
        message: `Updated access for "${activeAccessApp.appName}" (${cleanAllowed.length} personnel granted)`,
        type: 'success'
      });
      setIsAccessModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save access:', err);
      setNotification({ message: err?.message || 'Failed to update access permissions', type: 'error' });
    } finally {
      setIsSavingAccess(false);
    }
  };

  // Open "Assign Access" Matrix Modal (Multi-app / Multi-employee bulk)
  const handleOpenAssignModal = () => {
    setAssignTargetAppIds(apps.map(a => a.appId || a.id));
    setAssignSelectedEmployees([]);
    setAssignDeptFilter('all');
    setAssignSearch('');
    setAssignActionType('grant');
    setIsAssignModalOpen(true);
  };

  // Execute Bulk Batch Assignment
  const handleExecuteBulkAssign = async () => {
    if (assignTargetAppIds.length === 0 || assignSelectedEmployees.length === 0) {
      setNotification({ message: 'Select at least one app and one employee', type: 'error' });
      return;
    }

    setIsExecutingAssign(true);
    try {
      const batch = writeBatch(db);
      const isGrant = assignActionType === 'grant';

      // 1. Update each target App document
      assignTargetAppIds.forEach(targetAppId => {
        const appRef = doc(db, COLLECTIONS.APPS, targetAppId);
        if (isGrant) {
          batch.set(appRef, sanitizeFirestorePayload({
            allowedEmployees: arrayUnion(...assignSelectedEmployees),
            updatedAt: new Date().toISOString(),
            updatedTimestamp: serverTimestamp()
          }), { merge: true });
        } else {
          batch.set(appRef, sanitizeFirestorePayload({
            allowedEmployees: arrayRemove(...assignSelectedEmployees),
            updatedAt: new Date().toISOString(),
            updatedTimestamp: serverTimestamp()
          }), { merge: true });
        }
      });

      // 2. Commit batch write
      await batch.commit();

      // Update local state
      setApps(prev => prev.map(app => {
        const currentId = app.appId || app.id;
        if (!assignTargetAppIds.includes(currentId)) return app;
        const currentAllowed = new Set(app.allowedEmployees || []);
        if (isGrant) {
          assignSelectedEmployees.forEach(id => currentAllowed.add(id));
        } else {
          assignSelectedEmployees.forEach(id => currentAllowed.delete(id));
        }
        return {
          ...app,
          allowedEmployees: Array.from(currentAllowed)
        };
      }));

      setNotification({
        message: `Bulk ${isGrant ? 'granted' : 'revoked'} access for ${assignSelectedEmployees.length} personnel across ${assignTargetAppIds.length} apps`,
        type: 'success'
      });
      setIsAssignModalOpen(false);
    } catch (err: any) {
      console.error('Bulk assign error:', err);
      setNotification({ message: err?.message || 'Failed to execute bulk access updates', type: 'error' });
    } finally {
      setIsExecutingAssign(false);
    }
  };

  // Export Registered Apps to Excel / CSV
  const handleExportAppsExcel = () => {
    try {
      const exportRows = apps.map((app, idx) => {
        const roles = coerceStringArray(app.allowedRoles, []);
        const empIds = coerceStringArray(app.allowedEmployees, []);
        return {
          '#': idx + 1,
          'App Name': String(app.appName ?? ''),
          'App ID': String(app.appId || app.id || ''),
          'Launch URL': String(app.url ?? ''),
          'Category': String(app.category || 'General'),
          'Status': String(app.status || 'active').toUpperCase(),
          'Description': String(app.description || ''),
          'Allowed Roles': roles.join(', '),
          'Personnel Authorized Count': empIds.length,
          'Authorized Employee IDs': empIds.join(', '),
          'Created At': toSafeIsoDate(app.createdAt, false)
        };
      });

      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'AppRegistry');
      XLSX.writeFile(wb, `Solarithm_Universe_App_Registry_${new Date().toISOString().split('T')[0]}.xlsx`);

      setNotification({ message: 'Exported App Registry to Excel ✓', type: 'success' });
    } catch (err) {
      console.error('Export error:', err);
      setNotification({ message: 'Failed to export App Registry', type: 'error' });
    }
  };

  // Export Registered Apps to JSON
  const handleExportAppsJSON = () => {
    try {
      const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(apps, null, 2));
      const downloadAnchor = document.createElement('a');
      downloadAnchor.setAttribute('href', dataStr);
      downloadAnchor.setAttribute('download', `Solarithm_Universe_App_Registry_${new Date().toISOString().split('T')[0]}.json`);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      setNotification({ message: 'Exported App Registry JSON ✓', type: 'success' });
    } catch (err) {
      console.error('Export JSON error:', err);
      setNotification({ message: 'Failed to export JSON', type: 'error' });
    }
  };

  // Import Apps from File (JSON or XLSX)
  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setLoading(true);
      const fileName = file.name.toLowerCase();

      if (fileName.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) {
          throw new Error('JSON file must contain an array of app objects');
        }

        const batch = writeBatch(db);
        parsed.forEach((item: any) => {
          const normalized = normalizeAppDoc(item);
          const appId = slugify(normalized.appId || normalized.appName || 'unnamed-app');
          const docRef = doc(db, COLLECTIONS.APPS, appId);
          batch.set(docRef, sanitizeFirestorePayload({
            appName: normalized.appName || appId,
            appId,
            url: normalized.url || '/',
            description: normalized.description || '',
            category: normalized.category || 'General',
            icon: normalized.icon || 'Layers',
            status: normalized.status,
            allowedRoles: normalized.allowedRoles.length > 0 ? normalized.allowedRoles : ['admin'],
            allowedEmployees: normalized.allowedEmployees,
            createdAt: toSafeIsoDate(item?.createdAt, true),
            updatedAt: new Date().toISOString(),
            updatedTimestamp: serverTimestamp()
          }), { merge: true });
        });

        await batch.commit();
        setNotification({ message: `Successfully imported ${parsed.length} apps from JSON ✓`, type: 'success' });
      } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls') || fileName.endsWith('.csv')) {
        const data = await file.arrayBuffer();
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[firstSheetName];
        const rawJson: any[] = XLSX.utils.sheet_to_json(sheet);

        if (rawJson.length === 0) {
          throw new Error('Spreadsheet has no rows');
        }

        const batch = writeBatch(db);
        rawJson.forEach((row: any) => {
          const appName = String(row['App Name'] || row.appName || row['Name'] || '').trim();
          if (!appName) return;
          const appId = slugify(String(row['App ID'] || row.appId || appName));
          const docRef = doc(db, COLLECTIONS.APPS, appId);

          const allowedEmployees = coerceStringArray(
            row['Authorized Employee IDs'] ?? row.allowedEmployees,
            []
          );
          const rawIcon = String(row['Icon'] || row.icon || 'Layers').trim();
          const safeIcon = Object.prototype.hasOwnProperty.call(ICON_PRESETS, rawIcon) ? rawIcon : 'Layers';

          batch.set(docRef, sanitizeFirestorePayload({
            appName,
            appId,
            url: String(row['Launch URL'] || row.url || '/').trim() || '/',
            description: String(row['Description'] || row.description || ''),
            category: String(row['Category'] || row.category || 'General').trim() || 'General',
            icon: safeIcon,
            status: String(row['Status'] || row.status || 'active').toLowerCase().trim() === 'inactive' ? 'inactive' : 'active',
            allowedRoles: ['admin'],
            allowedEmployees,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedTimestamp: serverTimestamp()
          }), { merge: true });
        });

        await batch.commit();
        setNotification({ message: `Successfully imported ${rawJson.length} apps from spreadsheet ✓`, type: 'success' });
      } else {
        throw new Error('Unsupported format. Please upload .xlsx, .csv, or .json');
      }
    } catch (err: any) {
      console.error('Import error:', err);
      setNotification({ message: err?.message || 'Failed to import apps file', type: 'error' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      setLoading(false);
    }
  };

  // Seed Canonical Standard Solarithm Launchers
  const handleSeedCanonicalApps = async () => {
    try {
      setLoading(true);
      const batch = writeBatch(db);
      const nowIso = new Date().toISOString();

      CANONICAL_SEED_APPS.forEach(app => {
        const docRef = doc(db, COLLECTIONS.APPS, app.appId);
        batch.set(docRef, sanitizeFirestorePayload({
          ...app,
          createdAt: nowIso,
          updatedAt: nowIso,
          updatedTimestamp: serverTimestamp()
        }), { merge: true });
      });

      await batch.commit();
      setNotification({ message: 'Seeded standard Solarithm Universe launchers ✓', type: 'success' });
    } catch (err: any) {
      console.error('Seed error:', err);
      setNotification({ message: err?.message || 'Failed to seed launchers', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  // Filtered Apps list
  const filteredApps = useMemo(() => {
    const q = String(searchTerm ?? '').toLowerCase().trim();
    const catFilterLower = String(categoryFilter ?? 'all').toLowerCase().trim();
    return apps.filter(app => {
      // Status filter
      if (statusFilter !== 'all' && app.status !== statusFilter) return false;
      // Category filter
      if (catFilterLower !== 'all' && String(app.category || 'General').toLowerCase().trim() !== catFilterLower) return false;
      // Search term
      if (!q) return true;
      const name = String(app.appName || '').toLowerCase();
      const id = String(app.appId || app.id || '').toLowerCase();
      const url = String(app.url || '').toLowerCase();
      const desc = String(app.description || '').toLowerCase();
      const cat = String(app.category || '').toLowerCase();
      return name.includes(q) || id.includes(q) || url.includes(q) || desc.includes(q) || cat.includes(q);
    });
  }, [apps, searchTerm, statusFilter, categoryFilter]);

  // Derived Summary Metrics
  const metrics = useMemo(() => {
    const total = apps.length;
    const active = apps.filter(a => a.status === 'active').length;
    const inactive = total - active;
    const allAssignedIds = new Set<string>();
    apps.forEach(a => {
      coerceStringArray(a?.allowedEmployees, []).forEach(id => allAssignedIds.add(id));
    });
    return {
      total,
      active,
      inactive,
      uniqueAuthorizedPersonnel: allAssignedIds.size
    };
  }, [apps]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Toast Notification Banner */}
      {notification && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 flex items-center space-x-3 px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md text-xs font-medium animate-in slide-in-from-bottom-3 duration-200 ${
            notification.type === 'success'
              ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500/30'
              : notification.type === 'error'
              ? 'bg-red-950/90 text-red-300 border-red-500/30'
              : 'bg-[#1e1e1e]/90 text-gray-200 border-[#D4AF37]/30'
          }`}
        >
          {notification.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
          {notification.type === 'error' && <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />}
          {notification.type === 'info' && <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />}
          <span>{notification.message}</span>
          <button
            onClick={() => setNotification(null)}
            className="text-gray-400 hover:text-white p-0.5 ml-2"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Header & Quick Action Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 rounded-2xl bg-white dark:bg-gradient-to-r dark:from-[#18181b] dark:via-[#161616] dark:to-[#121212] border border-gray-200 dark:border-[#27272a] shadow-xl">
        <div className="flex items-start space-x-4">
          <div className="p-3 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20 shadow-inner">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2.5">
              <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">App Registry & Satellite Launchers</h1>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 font-semibold">
                OWNER COMMAND
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-2xl leading-relaxed">
              Register, govern, and control role-based and individual employee access across Solarithm Universe tools and satellite applications.
            </p>
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          <button
            onClick={handleOpenAssignModal}
            className="flex items-center space-x-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338] transition-all hover:border-[#D4AF37]/40 shadow-sm"
          >
            <Users className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Bulk Assign Access</span>
          </button>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportFile}
            accept=".xlsx,.xls,.csv,.json"
            className="hidden"
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            title="Import launchers from JSON or Excel"
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338] transition-colors"
          >
            <Upload className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
            <span>Import</span>
          </button>

          <div className="relative group">
            <button
              onClick={handleExportAppsExcel}
              title="Export to Excel"
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338] transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
              <span>Export</span>
            </button>
          </div>

          <button
            onClick={handleOpenCreateApp}
            className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20"
          >
            <Plus className="w-4 h-4" />
            <span>Register App</span>
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] shadow-sm">
          <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs mb-1.5">
            <span className="font-medium">Total Registered</span>
            <Layers className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-gray-900 dark:text-white">{metrics.total}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Satellite tool endpoints</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] shadow-sm">
          <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs mb-1.5">
            <span className="font-medium">Active Launchers</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-600 dark:text-emerald-400">{metrics.active}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Accessible by staff</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] shadow-sm">
          <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs mb-1.5">
            <span className="font-medium">Inactive / Drafts</span>
            <XCircle className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-zinc-600 dark:text-zinc-400">{metrics.inactive}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Locked or offline</div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] shadow-sm">
          <div className="flex items-center justify-between text-gray-500 dark:text-gray-400 text-xs mb-1.5">
            <span className="font-medium">Authorized Staff</span>
            <Shield className="w-3.5 h-3.5 text-[#D4AF37]" />
          </div>
          <div className="text-2xl font-bold font-mono text-[#D4AF37]">{metrics.uniqueAuthorizedPersonnel}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">Distinct users with access</div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a]">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by app name, slug, URL, or category..."
            className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg pl-10 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center space-x-2">
          {/* Status Filter */}
          <SearchableSelect
            compact
            className="w-36"
            value={statusFilter}
            onChange={(val) => setStatusFilter(val as any)}
            options={[
              { value: 'all', label: 'All Statuses' },
              { value: 'active', label: 'Active Only' },
              { value: 'inactive', label: 'Inactive Only' }
            ]}
            placeholder="All Statuses"
            searchPlaceholder="Search status..."
          />

          {/* Category Filter */}
          <SearchableSelect
            compact
            className="w-44"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[
              { value: 'all', label: 'All Categories' },
              ...CATEGORY_PRESETS.map((cat) => ({ value: cat, label: cat }))
            ]}
            placeholder="All Categories"
            searchPlaceholder="Search category..."
          />
        </div>
      </div>

      {/* App Grid View */}
      {loading ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a]">
          <RefreshCw className="w-6 h-6 text-[#D4AF37] animate-spin mx-auto mb-3" />
          <p className="text-xs text-gray-500 dark:text-gray-400">Synchronizing registered applications...</p>
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-[#222225] border border-gray-200 dark:border-[#333338] text-gray-400 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">No Registered Applications Found</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-md mx-auto">
              {searchTerm || statusFilter !== 'all' || categoryFilter !== 'all'
                ? 'No launchers matched your search or category filters. Try clearing your search.'
                : 'Your App Registry is currently empty. Register your first satellite application or initialize standard Solarithm launchers.'}
            </p>
          </div>

          {!searchTerm && statusFilter === 'all' && categoryFilter === 'all' && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={handleSeedCanonicalApps}
                className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-semibold text-[#D4AF37] bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 border border-[#D4AF37]/30 transition-all"
              >
                <Sparkles className="w-4 h-4" />
                <span>Initialize Standard Launchers</span>
              </button>
              <button
                onClick={handleOpenCreateApp}
                className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>Register Custom App</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredApps.map((app) => {
            const IconComponent = resolveAppIconComponent(app.icon);
            const allowedRoles = coerceStringArray(app.allowedRoles, ['admin']);
            const allowedEmployees = coerceStringArray(app.allowedEmployees, []);
            const allowedCount = allowedEmployees.length;
            const isActive = app.status === 'active';

            return (
              <div
                key={app.appId || app.id}
                className="flex flex-col justify-between p-5 rounded-2xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] hover:border-[#D4AF37]/40 transition-all shadow-sm hover:shadow-xl group"
              >
                <div>
                  {/* Top Header Card */}
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center space-x-3">
                      <div className="p-2.5 rounded-xl bg-gray-100 dark:bg-[#222226] border border-gray-200 dark:border-[#33333a] text-[#D4AF37] group-hover:scale-105 transition-transform">
                        <IconComponent className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-gray-900 dark:text-white tracking-wide group-hover:text-[#D4AF37] transition-colors">
                          {app.appName}
                        </h3>
                        <div className="flex items-center space-x-2 mt-0.5">
                          <span className="text-[10px] font-mono px-2 py-0.2 rounded bg-gray-100 dark:bg-[#202024] text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-[#2c2c32]">
                            {app.appId || app.id}
                          </span>
                          <span className="text-[10px] text-gray-500">• {app.category || 'General'}</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleToggleAppStatus(app)}
                      title={`Click to ${isActive ? 'deactivate' : 'activate'} launcher`}
                      className={`text-[10px] font-semibold px-2.5 py-1 rounded-full border transition-all ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                          : 'bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 border-gray-300 dark:border-zinc-700 hover:bg-gray-200 dark:hover:bg-zinc-700'
                      }`}
                    >
                      {isActive ? 'ACTIVE' : 'INACTIVE'}
                    </button>
                  </div>

                  {/* Description */}
                  <p className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2 leading-relaxed mb-3">
                    {app.description || 'No description provided for this satellite application.'}
                  </p>

                  {/* URL Row */}
                  <div className="flex items-center space-x-2 p-2 rounded-lg bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2a2a2f] mb-3 text-xs">
                    <Globe className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500 shrink-0" />
                    <span className="font-mono text-[11px] text-gray-700 dark:text-gray-300 truncate select-all">{app.url}</span>
                    <a
                      href={app.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-auto text-gray-400 hover:text-[#D4AF37] p-1"
                      title="Open application URL in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>

                  {/* Permissions & Personnel Badge */}
                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400 pt-1 pb-3 border-t border-gray-100 dark:border-[#222226]">
                    <div className="flex items-center space-x-1.5">
                      <Shield className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                      <span>Roles:</span>
                      <span className="text-gray-700 dark:text-gray-300 font-mono">
                        {(allowedRoles.length > 0 ? allowedRoles : ['admin']).join(', ')}
                      </span>
                    </div>

                    <div className="flex items-center space-x-1 font-semibold text-[#D4AF37]">
                      <Users className="w-3.5 h-3.5" />
                      <span>{allowedCount} personnel</span>
                    </div>
                  </div>
                </div>

                {/* Footer Action Buttons */}
                <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-[#242429] mt-2 gap-2">
                  <button
                    onClick={() => handleOpenAccessModal(app)}
                    className="flex-1 flex items-center justify-center space-x-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-[#222226] hover:bg-gray-200 dark:hover:bg-[#2c2c31] border border-gray-200 dark:border-[#33333a] hover:border-[#D4AF37]/30 transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Manage Access</span>
                  </button>

                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => handleOpenEditApp(app)}
                      title="Edit application configuration"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#26262b] transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteClick(app)}
                      title="Delete application"
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL 1: REGISTER / EDIT APPLICATION */}
      {isAppModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="relative w-full max-w-lg bg-white dark:bg-[#161616] text-gray-900 dark:text-gray-100 rounded-2xl border border-gray-200 dark:border-[#2c2c30] shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-[#262629]">
              <div className="flex items-center space-x-3">
                <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    {editingApp ? 'Edit Satellite Application' : 'Register New Satellite App'}
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                    Define metadata, launcher URL, and initial role policies
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAppModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-[#262629]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveApp}>
              <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
                {/* App Name */}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    Application Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formAppName}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Solarithm Designer Studio"
                    className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg px-3.5 py-2.5 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
                  />
                </div>

                {/* App ID Slug */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                      App ID Slug *
                    </label>
                    <span className="text-[10px] text-gray-500 font-mono">Unique key used in Firestore</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={formAppId}
                      onChange={(e) => {
                        setFormAppId(e.target.value);
                        setIsAppIdManuallyEdited(true);
                      }}
                      placeholder="e.g. designer-studio"
                      className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg px-3.5 py-2.5 text-xs text-gray-900 dark:text-white font-mono placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
                    />
                  </div>
                </div>

                {/* Launch URL */}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    Launch URL *
                  </label>
                  <input
                    type="text"
                    required
                    value={formUrl}
                    onChange={(e) => setFormUrl(e.target.value)}
                    placeholder="e.g. /designer or https://apps.solarithm.com/survey"
                    className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg px-3.5 py-2.5 text-xs text-gray-900 dark:text-white font-mono placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
                  />
                </div>

                {/* Category & Status Grid */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                      Category
                    </label>
                    <SearchableSelect
                      value={formCategory}
                      onChange={setFormCategory}
                      options={CATEGORY_PRESETS.map((cat) => ({ value: cat, label: cat }))}
                      placeholder="Select category..."
                      searchPlaceholder="Search category..."
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                      Launcher Status
                    </label>
                    <SearchableSelect
                      value={formStatus}
                      onChange={(val) => setFormStatus(val as any)}
                      options={[
                        { value: 'active', label: 'Active (Available)' },
                        { value: 'inactive', label: 'Inactive (Disabled)' }
                      ]}
                      placeholder="Select status..."
                      searchPlaceholder="Search status..."
                    />
                  </div>
                </div>

                {/* Icon Preset Picker */}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                    Launcher Icon Emblem
                  </label>
                  <div className="grid grid-cols-6 gap-2">
                    {Object.keys(ICON_PRESETS).map((key) => {
                      const IconItem = ICON_PRESETS[key];
                      const isSelected = formIcon === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setFormIcon(key)}
                          className={`p-2.5 rounded-xl border flex flex-col items-center justify-center transition-all ${
                            isSelected
                              ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37]'
                              : 'bg-gray-50 dark:bg-[#1c1c1f] border-gray-200 dark:border-[#2e2e33] text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:border-gray-400 dark:hover:border-gray-600'
                          }`}
                        >
                          <IconItem className="w-4 h-4" />
                          <span className="text-[9px] mt-1 font-mono truncate max-w-full">{key}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Brief description of application workflow..."
                    className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg px-3.5 py-2.5 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
                  />
                </div>

                {/* Allowed Roles Multi-Select */}
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                    Default Allowed Roles
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {['admin', 'owner', 'manager', 'designer', 'sales', 'operations'].map(role => {
                      const isChecked = formAllowedRoles.includes(role);
                      return (
                        <button
                          key={role}
                          type="button"
                          onClick={() => {
                            if (isChecked) {
                              setFormAllowedRoles(prev => prev.filter(r => r !== role));
                            } else {
                              setFormAllowedRoles(prev => [...prev, role]);
                            }
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium border transition-colors ${
                            isChecked
                              ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#D4AF37]'
                              : 'bg-gray-50 dark:bg-[#1c1c1f] border-gray-200 dark:border-[#2e2e33] text-gray-600 dark:text-gray-400 hover:border-gray-400 dark:hover:border-gray-600'
                          }`}
                        >
                          {isChecked ? '✓ ' : '+ '}{role}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-3 p-4 bg-gray-50 dark:bg-[#121212] border-t border-gray-200 dark:border-[#262629]">
                <button
                  type="button"
                  onClick={() => setIsAppModalOpen(false)}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !formAppName.trim() || !formUrl.trim()}
                  className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20 disabled:opacity-40"
                >
                  {isSubmitting && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingApp ? 'Save Changes' : 'Register Launcher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: MANAGE INDIVIDUAL APP ACCESS */}
      {isAccessModalOpen && activeAccessApp && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="relative w-full max-w-2xl bg-white dark:bg-[#161616] text-gray-900 dark:text-gray-100 rounded-2xl border border-gray-200 dark:border-[#2c2c30] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            {/* Header */}
            <div className="p-5 border-b border-gray-200 dark:border-[#262629]">
              <div className="flex items-start justify-between">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">
                      Manage App Access: {activeAccessApp.appName}
                    </h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Toggle individual employee launch authorization ({selectedAllowedEmployees.length} personnel granted)
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAccessModalOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-[#262629]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Filter Controls Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-3 border-t border-gray-100 dark:border-[#222226]">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                  <input
                    type="text"
                    value={accessSearch}
                    onChange={(e) => setAccessSearch(e.target.value)}
                    placeholder="Search personnel by name or ID..."
                    className="w-full bg-gray-50 dark:bg-[#1c1c1f] border border-gray-200 dark:border-[#2e2e33] rounded-lg pl-9 pr-3 py-1.5 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div className="flex items-center space-x-2">
                  <SearchableSelect
                    compact
                    className="flex-1"
                    value={accessDeptFilter}
                    onChange={setAccessDeptFilter}
                    options={[
                      { value: 'all', label: `All Departments (${employeesList.length})` },
                      ...departmentsList.map((dept) => ({ value: dept, label: dept }))
                    ]}
                    placeholder="All Departments"
                    searchPlaceholder="Search department..."
                  />

                  <button
                    type="button"
                    onClick={handleSelectAllFilteredAccess}
                    className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 whitespace-nowrap"
                  >
                    Grant All
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAllFilteredAccess}
                    className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700 border border-gray-300 dark:border-zinc-700 whitespace-nowrap"
                  >
                    Revoke All
                  </button>
                </div>
              </div>
            </div>

            {/* Employee Access List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2 divide-y divide-gray-100 dark:divide-[#202025]">
              {filteredAccessEmployees.length === 0 ? (
                <div className="p-8 text-center text-gray-500 text-xs">
                  No personnel found matching the filter criteria.
                </div>
              ) : (
                filteredAccessEmployees.map((emp, empIdx) => {
                  const empIdentifier = String(emp?.employeeId || emp?.empId || emp?.email || emp?.id || `emp-${empIdx}`).trim();
                  const isGranted = selectedAllowedEmployees.includes(empIdentifier);
                  const empName = String(emp?.name || emp?.displayName || 'Unnamed Employee').trim() || 'Unnamed Employee';
                  const empDept = String(emp?.department || 'General').trim() || 'General';
                  const empDesignation = String(emp?.designation || emp?.role || 'Staff').trim() || 'Staff';
                  const empInitial = empName.charAt(0).toUpperCase() || '?';

                  return (
                    <div
                      key={String(emp?.id || empIdentifier || empIdx)}
                      className="flex items-center justify-between pt-2.5 pb-1 px-2 hover:bg-gray-50 dark:hover:bg-[#1c1c20] rounded-xl transition-colors"
                    >
                      <div className="flex items-center space-x-3">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs ${
                          isGranted ? 'bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/40' : 'bg-gray-100 dark:bg-[#222226] text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-[#333338]'
                        }`}>
                          {empInitial}
                        </div>
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="text-xs font-semibold text-gray-900 dark:text-white">{empName}</span>
                            {empIdentifier && (
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-100 dark:bg-[#202024] text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-[#2b2b30]">
                                {empIdentifier}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-gray-500 dark:text-gray-400">
                            {empDept} • <span className="text-gray-400 dark:text-gray-500">{empDesignation}</span>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleEmployeeAccess(empIdentifier)}
                        className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                          isGranted
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                            : 'bg-gray-100 dark:bg-[#202025] text-gray-500 dark:text-gray-400 border-gray-200 dark:border-[#2e2e35] hover:text-gray-900 dark:hover:text-white hover:border-gray-400 dark:hover:border-gray-500'
                        }`}
                      >
                        {isGranted ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Granted</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>No Access</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-[#121212] border-t border-gray-200 dark:border-[#262629]">
              <span className="text-xs text-gray-600 dark:text-gray-400">
                <span className="font-bold text-[#D4AF37]">{selectedAllowedEmployees.length}</span> personnel authorized for this tool
              </span>

              <div className="flex items-center space-x-2.5">
                <button
                  type="button"
                  onClick={() => setIsAccessModalOpen(false)}
                  disabled={isSavingAccess}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAccessChanges}
                  disabled={isSavingAccess}
                  className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20 disabled:opacity-50"
                >
                  {isSavingAccess && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Access Permissions</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: BULK ASSIGN ACCESS ACROSS APPS & PERSONNEL */}
      {isAssignModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="relative w-full max-w-2xl bg-white dark:bg-[#161616] text-gray-900 dark:text-gray-100 rounded-2xl border border-gray-200 dark:border-[#2c2c30] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-gray-200 dark:border-[#262629]">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="p-2.5 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
                    <Users className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900 dark:text-white">Bulk Assign Application Access</h3>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                      Commit batch permissions across multiple satellite apps and personnel
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setIsAssignModalOpen(false)}
                  className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-[#262629]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Step 1: Select Target Apps */}
              <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#222226]">
                <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-2">
                  1. Target Satellite Apps ({assignTargetAppIds.length} Selected)
                </label>
                <div className="flex flex-wrap gap-2 max-h-24 overflow-y-auto p-1">
                  {apps.map(a => {
                    const id = a.appId || a.id;
                    const isSelected = assignTargetAppIds.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          if (isSelected) {
                            setAssignTargetAppIds(prev => prev.filter(x => x !== id));
                          } else {
                            setAssignTargetAppIds(prev => [...prev, id]);
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                          isSelected
                            ? 'bg-[#D4AF37]/20 border-[#D4AF37] text-[#D4AF37]'
                            : 'bg-gray-50 dark:bg-[#1c1c1f] border-gray-200 dark:border-[#2e2e33] text-gray-600 dark:text-gray-400 hover:border-gray-400 dark:hover:border-gray-500'
                        }`}
                      >
                        {isSelected ? '✓ ' : '+ '}{a.appName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Action Type & Dept Filter */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4 pt-3 border-t border-gray-100 dark:border-[#222226]">
                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1">
                    Action Type
                  </label>
                  <SearchableSelect
                    compact
                    value={assignActionType}
                    onChange={(val) => setAssignActionType(val as any)}
                    options={[
                      { value: 'grant', label: 'Grant Access (Add Permissions)' },
                      { value: 'revoke', label: 'Revoke Access (Remove Permissions)' }
                    ]}
                    placeholder="Select action..."
                    searchPlaceholder="Search action..."
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1">
                    Department Filter
                  </label>
                  <SearchableSelect
                    compact
                    value={assignDeptFilter}
                    onChange={setAssignDeptFilter}
                    options={[
                      { value: 'all', label: 'All Departments' },
                      ...departmentsList.map((dept) => ({ value: dept, label: dept }))
                    ]}
                    placeholder="All Departments"
                    searchPlaceholder="Search department..."
                  />
                </div>
              </div>
            </div>

            {/* Step 3: Personnel Checkbox Selection */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-100 dark:border-[#222226]">
                <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Select Personnel ({assignSelectedEmployees.length} Selected)
                </span>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => {
                      const deptFilterLower = String(assignDeptFilter ?? 'all').toLowerCase().trim();
                      const allIds = employeesList
                        .filter(e => deptFilterLower === 'all' || String(e?.department ?? '').toLowerCase().trim() === deptFilterLower)
                        .map(e => String(e?.employeeId || e?.empId || e?.email || e?.id || '').trim())
                        .filter(Boolean);
                      setAssignSelectedEmployees(allIds);
                    }}
                    className="text-[11px] text-[#D4AF37] hover:underline"
                  >
                    Select All Filtered
                  </button>
                  <span className="text-gray-400 dark:text-gray-600">•</span>
                  <button
                    type="button"
                    onClick={() => setAssignSelectedEmployees([])}
                    className="text-[11px] text-gray-500 dark:text-gray-400 hover:underline"
                  >
                    Clear Selection
                  </button>
                </div>
              </div>

              {employeesList
                .filter(e => {
                  const deptFilterLower = String(assignDeptFilter ?? 'all').toLowerCase().trim();
                  return deptFilterLower === 'all' || String(e?.department ?? '').toLowerCase().trim() === deptFilterLower;
                })
                .map((emp, empIdx) => {
                  const empId = String(emp?.employeeId || emp?.empId || emp?.email || emp?.id || `emp-${empIdx}`).trim();
                  const isChecked = assignSelectedEmployees.includes(empId);
                  const empDisplayName = String(emp?.name || emp?.displayName || 'Staff Member').trim() || 'Staff Member';
                  const empDept = String(emp?.department || 'General').trim() || 'General';

                  return (
                    <label
                      key={String(emp?.id || empId || empIdx)}
                      className="flex items-center space-x-3 p-2 rounded-xl hover:bg-gray-50 dark:hover:bg-[#1c1c20] cursor-pointer transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAssignSelectedEmployees(prev => [...prev, empId]);
                          } else {
                            setAssignSelectedEmployees(prev => prev.filter(x => x !== empId));
                          }
                        }}
                        className="rounded border-gray-300 dark:border-[#333338] bg-gray-50 dark:bg-[#1c1c1f] text-[#D4AF37] focus:ring-[#D4AF37]/30"
                      />
                      <div className="flex-1 text-xs">
                        <span className="font-semibold text-gray-900 dark:text-white">{empDisplayName}</span>
                        <span className="text-gray-500 font-mono ml-2">({empId})</span>
                        <div className="text-[11px] text-gray-500 dark:text-gray-400">{empDept}</div>
                      </div>
                    </label>
                  );
                })}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end space-x-3 p-4 bg-gray-50 dark:bg-[#121212] border-t border-gray-200 dark:border-[#262629]">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                disabled={isExecutingAssign}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#222225] hover:bg-gray-200 dark:hover:bg-[#2c2c30] border border-gray-300 dark:border-[#333338]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkAssign}
                disabled={isExecutingAssign || assignTargetAppIds.length === 0 || assignSelectedEmployees.length === 0}
                className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20 disabled:opacity-40"
              >
                {isExecutingAssign && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  Commit Bulk {assignActionType === 'grant' ? 'Grant' : 'Revocation'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: DELETE CONFIRMATION */}
      {isDeleteModalOpen && appToDelete && (
        <ConfirmModal
          isOpen={isDeleteModalOpen}
          onClose={() => {
            setIsDeleteModalOpen(false);
            setAppToDelete(null);
          }}
          onConfirm={handleConfirmDelete}
          title="Delete Satellite Launcher?"
          message={
            <div>
              <p>
                Are you sure you want to remove <strong className="text-white">"{appToDelete.appName}"</strong> from the Solarithm Universe App Registry?
              </p>
              <p className="mt-2 text-gray-400 text-[11px]">
                Personnel authorized for this application will no longer be able to launch it from the satellite bar.
              </p>
            </div>
          }
          confirmText="Delete Launcher"
          variant="danger"
        />
      )}
    </div>
  );
}
