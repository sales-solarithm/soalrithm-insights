'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  collection, 
  onSnapshot, 
  doc, 
  updateDoc, 
  deleteDoc, 
  addDoc 
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '@/src/lib/firebase';
import { useOwnerAuth } from '@/src/context/OwnerAuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import OwnerLogin from '@/src/components/OwnerLogin';
import { useInactivityLogout } from '@/src/hooks/useInactivityLogout';
import { 
  Users, 
  Briefcase, 
  FolderKanban, 
  LayoutGrid, 
  FileText, 
  Tags,
  Settings,
  Bell,
  Search,
  X,
  TrendingUp,
  DollarSign,
  Receipt,
  Scale,
  Award,
  PieChart,
  Calendar,
  RotateCcw,
  Filter,
  LineChart,
  Clock,
  Trophy,
  Star,
  CreditCard,
  Banknote,
  LogOut,
  ShieldCheck,
  CheckSquare,
  Sun,
  Moon,
  Trash2,
  AlertTriangle,
  Crown,
  Edit,
  Coins,
  Layers,
  AppWindow,
  Compass,
  Menu
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import { 
  COLLECTIONS, 
  PROJECT_FIELDS, 
  CLIENT_FIELDS, 
  CLIENT_STATUS, 
  ProjectUpgradeRecord 
} from '@/src/config/schema';
import { 
  parseSafeDate, 
  formatSafeDate, 
  getProjectDate,
  resolveProjectDate, 
  formatCurrency, 
  toTitleCase, 
  getFirstName, 
  formatIndianName, 
  safeNumber, 
  isZeroOrPositive, 
  buildUpgradeRecordIfChanged, 
  findMatchingCapacityRow,
  calculateSlabCost,
  calculateCompoundPackagePrice,
  calculateSlabCommission,
  SCOPE_LABELS, 
  MONTH_OPTIONS,
  resolveProjectPaymentStatus,
  resolveEffectivePricingCategory,
  toCanonicalScopeKey,
  normalizeSubService,
  evaluateSubscriptionCoverage,
  getEmployeeNameEnhanced,
  formatTwoPartName,
  areIndianNamesMatching,
  isGenericSalesEmail,
  getClientSafeTimestamp,
  resolveClientSalesName,
  doesClientMatchSalesRep,
  buildClientSalesOptions
} from '@/src/lib/projectUtils';
import BillingModule from '@/src/components/Billing';
import CompanySettingsView from '@/src/components/CompanySettingsView';
import SalaryStudio from '@/src/components/SalaryStudio';
import WorkforceHub from '@/src/components/WorkforceHub/WorkforceHub';
import CommercialHub from '@/src/components/CommercialHub/CommercialHub';
import EditProjectModal from '@/src/components/EditProjectModal';
import EditClientModal from '@/src/components/EditClientModal';
import ProjectsDirectory from '@/src/components/ProjectsDirectory';
import AddProjectModal from '@/src/components/AddProjectModal';
import ApprovalsTab from '@/src/components/ApprovalsTab';
import AppRegistryTab from '@/src/components/AppRegistryTab';
import ClientsTab from '@/src/components/ClientsTab';
import AppLauncherTab from '@/src/components/AppLauncherTab';
import BrandingIcon from '@/src/components/BrandingIcon';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { useDataCache } from '@/src/components/DataCacheContext';

export default function DashboardPage() {
  const { theme, toggleTheme } = useTheme();
  const { 
    setCachedDepartments, 
    setCachedEmployees, 
    setCachedClients, 
    setCachedScopes,
    setCachedApps 
  } = useDataCache();
  const [activeTab, setActiveTab] = useState('Overview');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [employeeTab, setEmployeeTab] = useState<'App Launcher' | 'My Design Tasks' | 'Performance & Payouts' | 'Engineering Guidelines'>('App Launcher');
  const [isEmployeeSidebarCollapsed, setIsEmployeeSidebarCollapsed] = useState(false);
  const [mobileEmployeeSidebarOpen, setMobileEmployeeSidebarOpen] = useState(false);
  const [commercialHubInitialSubTab, setCommercialHubInitialSubTab] = useState<string>('client-pricing');

  const handleNavigateToPricing = useCallback(() => {
    setCommercialHubInitialSubTab('client-pricing');
    setActiveTab('Commercial Hub');
  }, []);

  const handleNavigateToProposals = useCallback(() => {
    setCommercialHubInitialSubTab('proposals');
    setActiveTab('Commercial Hub');
  }, []);

  const handleNavigateToScopes = useCallback(() => {
    setCommercialHubInitialSubTab('scopes');
    setActiveTab('Commercial Hub');
  }, []);
  const [projects, setProjects] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [pricingRules, setPricingRules] = useState<any[]>([]);
  const [commissionRules, setCommissionRules] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [proposals, setProposals] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [salaryHistory, setSalaryHistory] = useState<any[]>([]);
  const [operationalExpenses, setOperationalExpenses] = useState<any[]>([]);
  const [operationalIncomes, setOperationalIncomes] = useState<any[]>([]);
  const [changeRequests, setChangeRequests] = useState<any[]>([]);
  const [passwordApprovals, setPasswordApprovals] = useState<any[]>([]);
  
  // Executive profile & session controls
  const { 
    status: authStatus,
    portalMode,
    authError,
    authNotice,
    ownerProfile, 
    signOut: handleSignOut,
    expireSession
  } = useOwnerAuth();

  // Collapsible Ribbon Sidebar State (w-64 vs w-16)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);

  // Auto-collapse sidebar on screens between 768px and 1024px
  useEffect(() => {
    const handleAutoCollapse = () => {
      if (typeof window !== 'undefined') {
        if (window.innerWidth < 1024 && window.innerWidth >= 768) {
          setIsSidebarCollapsed(true);
          setIsEmployeeSidebarCollapsed(true);
        }
      }
    };
    handleAutoCollapse();
    window.addEventListener('resize', handleAutoCollapse);
    return () => window.removeEventListener('resize', handleAutoCollapse);
  }, []);

  // Time-based filtering state
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');

  // Projects Directory: column-header filters, search, and pagination
  const [projectClientFilter, setProjectClientFilter] = useState<string>('all');
  const [projectScopeFilter, setProjectScopeFilter] = useState<string>('all');
  const [projectStatusFilter, setProjectStatusFilter] = useState<string>('all');
  const [projectDesignerFilter, setProjectDesignerFilter] = useState<string>('all');
  const [projectSearchQuery, setProjectSearchQuery] = useState<string>('');
  const [projectsDirectoryPage, setProjectsDirectoryPage] = useState<number>(1);
  const PROJECTS_DIRECTORY_PAGE_SIZE = 15;
  const [expensePeriod, setExpensePeriod] = useState<'monthly' | 'quarterly' | 'yearly' | 'all'>('monthly');

  // Pricing Rules & Clients Filter States
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [clientSalesFilter, setClientSalesFilter] = useState<string>('all');

  type ClientSortKey = 
    | 'companyName' 
    | 'contactPerson' 
    | 'phone' 
    | 'email' 
    | 'city' 
    | 'gstin' 
    | 'salesRep' 
    | 'pricingCategory' 
    | 'registrationDate' 
    | 'status';

  const [clientSortKey, setClientSortKey] = useState<ClientSortKey>('registrationDate');
  const [clientSortDirection, setClientSortDirection] = useState<'asc' | 'desc'>('desc');

  const handleClientSort = (key: ClientSortKey) => {
    if (clientSortKey === key) {
      setClientSortDirection(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setClientSortKey(key);
      setClientSortDirection(key === 'registrationDate' ? 'desc' : 'asc');
    }
  };

  const formatClientRegistrationDate = (client: any): string => {
    const ts = getClientSafeTimestamp(client) || (client?.approvedAt ? new Date(client.approvedAt).getTime() : 0);
    if (!ts) return '—';
    const d = new Date(ts);
    if (isNaN(d.getTime())) return '—';
    const day = String(d.getDate()).padStart(2, '0');
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = monthNames[d.getMonth()];
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  };

  // Unique sales representatives for Clients Directory (clean 2-part names, deduplicated, excluding generic emails)
  const clientSalesOptions = useMemo(() => {
    return buildClientSalesOptions(clients, users);
  }, [clients, users]);

  // Filtered & Interactively Sorted Clients (Default: Registration Date Newest-First)
  const displayedClients = useMemo(() => {
    const q = clientSearchTerm.trim().toLowerCase();
    const filtered = clients.filter((client) => {
      // Sales filter
      if (clientSalesFilter !== 'all') {
        const selectedRep = clientSalesOptions.find(
          (r) => r.name.toLowerCase() === clientSalesFilter.toLowerCase()
        );
        if (selectedRep) {
          if (!doesClientMatchSalesRep(client, selectedRep.name, selectedRep.emails, users)) {
            return false;
          }
        } else {
          // Direct fallback by name or email
          if (!doesClientMatchSalesRep(client, clientSalesFilter, [clientSalesFilter], users)) {
            return false;
          }
        }
      }

      // Search term across companyName, contactPerson, city, gstin, phone, email, and sales rep
      if (!q) return true;
      const companyName = String(client.companyName || '').toLowerCase();
      const contactPerson = String(client.contactPerson || '').toLowerCase();
      const city = String(client.city || '').toLowerCase();
      const gstin = String(client.gstin || '').toLowerCase();
      const phone = String(client.phone || client.mobile || '').toLowerCase();
      const email = String(client.email || '').toLowerCase();
      const rawSales = String(client.salesPersonEmail || client.salesEmail || client.assignedSales || client.salesPersonName || '').toLowerCase();
      const resolvedSales = resolveClientSalesName(rawSales, users).toLowerCase();

      return (
        companyName.includes(q) ||
        contactPerson.includes(q) ||
        city.includes(q) ||
        gstin.includes(q) ||
        phone.includes(q) ||
        email.includes(q) ||
        rawSales.includes(q) ||
        resolvedSales.includes(q)
      );
    });

    return filtered.sort((a, b) => {
      let comparison = 0;
      switch (clientSortKey) {
        case 'registrationDate': {
          const timeA = getClientSafeTimestamp(a) || (a.approvedAt ? new Date(a.approvedAt).getTime() : 0);
          const timeB = getClientSafeTimestamp(b) || (b.approvedAt ? new Date(b.approvedAt).getTime() : 0);
          comparison = timeA - timeB;
          break;
        }
        case 'companyName': {
          const nameA = String(a.companyName || '').toLowerCase();
          const nameB = String(b.companyName || '').toLowerCase();
          comparison = nameA.localeCompare(nameB);
          break;
        }
        case 'contactPerson': {
          const personA = String(a.contactPerson || '').toLowerCase();
          const personB = String(b.contactPerson || '').toLowerCase();
          comparison = personA.localeCompare(personB);
          break;
        }
        case 'phone': {
          const phoneA = String(a.phone || a.mobile || '').toLowerCase();
          const phoneB = String(b.phone || b.mobile || '').toLowerCase();
          comparison = phoneA.localeCompare(phoneB);
          break;
        }
        case 'email': {
          const emailA = String(a.email || '').toLowerCase();
          const emailB = String(b.email || '').toLowerCase();
          comparison = emailA.localeCompare(emailB);
          break;
        }
        case 'city': {
          const cityA = String(a.city || '').toLowerCase();
          const cityB = String(b.city || '').toLowerCase();
          comparison = cityA.localeCompare(cityB);
          break;
        }
        case 'gstin': {
          const gstinA = String(a.gstin || '').toLowerCase();
          const gstinB = String(b.gstin || '').toLowerCase();
          comparison = gstinA.localeCompare(gstinB);
          break;
        }
        case 'salesRep': {
          const salesA = resolveClientSalesName(a.salesPersonEmail || a.salesEmail || a.assignedSales || a.salesPersonName, users).toLowerCase();
          const salesB = resolveClientSalesName(b.salesPersonEmail || b.salesEmail || b.assignedSales || b.salesPersonName, users).toLowerCase();
          comparison = salesA.localeCompare(salesB);
          break;
        }
        case 'pricingCategory': {
          const catA = String(a.pricingCategory || 'T1').toLowerCase();
          const catB = String(b.pricingCategory || 'T1').toLowerCase();
          comparison = catA.localeCompare(catB);
          break;
        }
        case 'status': {
          const stA = String(a.status || 'Approved').toLowerCase();
          const stB = String(b.status || 'Approved').toLowerCase();
          comparison = stA.localeCompare(stB);
          break;
        }
        default:
          comparison = 0;
      }

      if (comparison === 0) {
        const timeA = getClientSafeTimestamp(a) || (a.approvedAt ? new Date(a.approvedAt).getTime() : 0);
        const timeB = getClientSafeTimestamp(b) || (b.approvedAt ? new Date(b.approvedAt).getTime() : 0);
        if (timeB !== timeA) return timeB - timeA;
        return String(b.id || '').localeCompare(String(a.id || ''));
      }

      return clientSortDirection === 'asc' ? comparison : -comparison;
    });
  }, [clients, users, clientSearchTerm, clientSalesFilter, clientSalesOptions, clientSortKey, clientSortDirection]);

  // Modal states
  const [isAddProjectModalOpen, setIsAddProjectModalOpen] = useState(false);
  const [isEditProjectModalOpen, setIsEditProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<any>(null);
  const [editingClient, setEditingClient] = useState<any | null>(null);
  const [projectPendingDeletion, setProjectPendingDeletion] = useState<any>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [deleteProjectError, setDeleteProjectError] = useState<string | null>(null);

  const handleProjectCreated = useCallback((newProject: any) => {
    if (!newProject) return;
    setProjects((prev) => [newProject, ...prev]);
  }, []);

  const handleSignOutAndReset = useCallback(async () => {
    setProjects([]);
    setClients([]);
    setPricingRules([]);
    setCommissionRules([]);
    setUsers([]);
    setAuditLogs([]);
    setProposals([]);
    setInvoices([]);
    setSalaryHistory([]);
    setEditingProject(null);
    setIsEditProjectModalOpen(false);
    setIsAddProjectModalOpen(false);
    setActiveTab('Overview');
    await handleSignOut();
  }, [handleSignOut]);

  // 15-minute inactivity auto-logout for verified owners
  useInactivityLogout({
    enabled: authStatus === 'authorized',
    onExpire: expireSession
  });

  const executiveProfile = ownerProfile || {
    name: 'Executive Owner',
    email: 'owner@solarithmdesign.com',
    role: 'owner'
  };

  useEffect(() => {
    if (authStatus !== 'authorized') return;

    let unsubscribeProjects: (() => void) | undefined;
    let unsubscribeClients: (() => void) | undefined;
    let unsubscribePricing: (() => void) | undefined;
    let unsubscribeUsers: (() => void) | undefined;
    let unsubscribeEmployees: (() => void) | undefined;
    let unsubscribeProposals: (() => void) | undefined;
    let unsubscribeCommissions: (() => void) | undefined;
    let unsubscribeInvoices: (() => void) | undefined;
    let unsubscribeSalaryHistory: (() => void) | undefined;
    let unsubscribeSalarySlips: (() => void) | undefined;
    let unsubscribeExpenses: (() => void) | undefined;
    let unsubscribeIncomes: (() => void) | undefined;
    let unsubscribeChangeRequests: (() => void) | undefined;
    let unsubscribePasswordApprovals: (() => void) | undefined;
    let unsubscribeDepartments: (() => void) | undefined;
    let unsubscribeScopes: (() => void) | undefined;
    let unsubscribeApps: (() => void) | undefined;

    try {
      unsubscribeInvoices = onSnapshot(collection(db, 'invoices'), (snapshot) => {
        const fbInvoices = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setInvoices(fbInvoices);
      }, (err) => {
        console.warn("Firestore invoices listener error:", err);
      });

      unsubscribeProjects = onSnapshot(collection(db, COLLECTIONS.PROJECTS), (snapshot) => {
        const projectsData = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            projectName: data[PROJECT_FIELDS.PROJECT_NAME] || data.projectName || 'Untitled',
            ...data
          };
        });
        setProjects(projectsData);
      }, (err) => {
        console.warn("Firestore projects listener error:", err);
      });

      unsubscribeClients = onSnapshot(collection(db, COLLECTIONS.CLIENTS), (snapshot) => {
        const clientsData = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            companyName: data[CLIENT_FIELDS.COMPANY_NAME] || data.companyName || 'Unknown Company',
            ...data
          };
        });
        setClients(clientsData);
        setCachedClients(clientsData as any);
      }, (err) => {
        console.warn("Firestore clients listener error:", err);
      });

      unsubscribePricing = onSnapshot(collection(db, COLLECTIONS.PRICING_RULES), (snapshot) => {
        const pricingData = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setPricingRules(pricingData);
      }, (err) => {
        console.warn("Firestore pricing rules listener error:", err);
      });

      let employeesMap: Record<string, any> = {};
      let usersMap: Record<string, any> = {};

      const syncEmployeesAndUsers = () => {
        const map = new Map<string, any>();
        const employeeIdIndex = new Map<string, string>();

        const registerEmployeeId = (record: any, mapKey: string) => {
          const empIdRaw = record.employeeId || record.empId;
          if (empIdRaw) {
            const normalizedEmpId = String(empIdRaw).toLowerCase().trim();
            if (normalizedEmpId && !employeeIdIndex.has(normalizedEmpId)) {
              employeeIdIndex.set(normalizedEmpId, mapKey);
            }
          }
        };

        Object.values(usersMap).forEach(u => {
          const key = (u.email || u.id || '').toLowerCase().trim();
          if (key) {
            map.set(key, u);
            registerEmployeeId(u, key);
          }
        });

        Object.values(employeesMap).forEach(emp => {
          const emailKey = (emp.email || '').toLowerCase().trim();
          const empIdRaw = emp.employeeId || emp.empId;
          const normalizedEmpId = empIdRaw ? String(empIdRaw).toLowerCase().trim() : '';

          let targetKey: string = emailKey && map.has(emailKey) ? emailKey : '';
          if (!targetKey && normalizedEmpId && employeeIdIndex.has(normalizedEmpId)) {
            targetKey = employeeIdIndex.get(normalizedEmpId) as string;
          }
          if (!targetKey) {
            targetKey = emailKey || (emp.id || '').toLowerCase().trim() || `emp_${normalizedEmpId || Math.random().toString(36).slice(2)}`;
          }

          const existing = map.get(targetKey) || {};
          const merged = { ...existing, ...emp };
          map.set(targetKey, merged);
          registerEmployeeId(merged, targetKey);
        });
        const finalUsers = Array.from(map.values());
        setUsers(finalUsers);
        setCachedEmployees(finalUsers as any);
      };

      unsubscribeEmployees = onSnapshot(collection(db, COLLECTIONS.EMPLOYEES), (snapshot) => {
        employeesMap = {};
        snapshot.docs.forEach(doc => {
          employeesMap[doc.id] = { id: doc.id, ...doc.data() };
        });
        syncEmployeesAndUsers();
      }, (err) => {
        console.warn("Firestore employees listener error:", err);
      });

      unsubscribeUsers = onSnapshot(collection(db, COLLECTIONS.USERS), (snapshot) => {
        usersMap = {};
        snapshot.docs.forEach(doc => {
          usersMap[doc.id] = { id: doc.id, ...doc.data() };
        });
        syncEmployeesAndUsers();
      }, (err) => {
        console.warn("Firestore users listener error:", err);
      });

      unsubscribeProposals = onSnapshot(collection(db, COLLECTIONS.PROPOSALS), (snapshot) => {
        const proposalsData = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setProposals(proposalsData);
      }, (err) => {
        console.warn("Firestore proposals listener error:", err);
      });

      unsubscribeCommissions = onSnapshot(collection(db, 'commissionRules'), (snapshot) => {
        const commissionsData = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setCommissionRules(commissionsData);
      }, (err) => {
        console.warn("Firestore commissions listener error:", err);
      });

      let slipsFromHistory: any[] = [];
      let slipsFromSlips: any[] = [];
      const syncSalaryRecords = () => {
        const mergedMap = new Map<string, any>();
        [...slipsFromHistory, ...slipsFromSlips].forEach((item) => {
          const key = item.slipNo || item.id;
          if (key) mergedMap.set(String(key), item);
        });
        setSalaryHistory(Array.from(mergedMap.values()));
      };

      unsubscribeSalaryHistory = onSnapshot(collection(db, 'salaryHistory'), (snapshot) => {
        slipsFromHistory = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        syncSalaryRecords();
      }, (err) => {
        console.warn("Firestore salaryHistory listener error:", err);
      });

      unsubscribeSalarySlips = onSnapshot(collection(db, 'salarySlips'), (snapshot) => {
        slipsFromSlips = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        syncSalaryRecords();
      }, (err) => {
        console.warn("Firestore salarySlips listener notice:", err);
      });

      // Solarithm Flow: Operational Expenses Outflows
      unsubscribeExpenses = onSnapshot(collection(db, 'expenses'), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setOperationalExpenses(list);
      }, (err) => console.warn("Firestore expenses listener notice:", err));

      // Solarithm Flow: Direct Revenue Inflows
      unsubscribeIncomes = onSnapshot(collection(db, 'incomes'), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setOperationalIncomes(list);
      }, (err) => console.warn("Firestore incomes listener notice:", err));

      // Approvals: Project Field Change Requests
      unsubscribeChangeRequests = onSnapshot(collection(db, COLLECTIONS.CHANGE_REQUESTS), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setChangeRequests(list);
      }, (err) => console.warn("Firestore changeRequests listener notice:", err));

      // Approvals: App Launcher Password Reset Requests
      unsubscribePasswordApprovals = onSnapshot(collection(db, COLLECTIONS.APPROVALS), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setPasswordApprovals(list);
      }, (err) => console.warn("Firestore approvals listener notice:", err));

      // In-Memory DataCache: Live Departments Sync
      unsubscribeDepartments = onSnapshot(collection(db, COLLECTIONS.DEPARTMENTS), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as any;
        setCachedDepartments(list);
      }, (err) => console.warn("Firestore departments listener notice:", err));

      // In-Memory DataCache: Live Scopes Sync
      unsubscribeScopes = onSnapshot(collection(db, COLLECTIONS.SCOPES), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as any;
        setCachedScopes(list);
      }, (err) => console.warn("Firestore scopes listener notice:", err));

      // In-Memory DataCache: Live Registered Apps Sync
      unsubscribeApps = onSnapshot(collection(db, COLLECTIONS.APPS), (snapshot) => {
        const list = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as any;
        setCachedApps(list);
      }, (err) => console.warn("Firestore apps listener notice:", err));

    } catch (err) {
      console.error("Firebase connection error:", err);
    }

    return () => {
      if (unsubscribeInvoices) unsubscribeInvoices();
      if (unsubscribeProjects) unsubscribeProjects();
      if (unsubscribeClients) unsubscribeClients();
      if (unsubscribePricing) unsubscribePricing();
      if (unsubscribeUsers) unsubscribeUsers();
      if (unsubscribeEmployees) unsubscribeEmployees();
      if (unsubscribeProposals) unsubscribeProposals();
      if (unsubscribeCommissions) unsubscribeCommissions();
      if (unsubscribeSalaryHistory) unsubscribeSalaryHistory();
      if (unsubscribeSalarySlips) unsubscribeSalarySlips();
      if (unsubscribeExpenses) unsubscribeExpenses();
      if (unsubscribeIncomes) unsubscribeIncomes();
      if (unsubscribeChangeRequests) unsubscribeChangeRequests();
      if (unsubscribePasswordApprovals) unsubscribePasswordApprovals();
      if (unsubscribeDepartments) unsubscribeDepartments();
      if (unsubscribeScopes) unsubscribeScopes();
      if (unsubscribeApps) unsubscribeApps();
    };
  }, [authStatus]);

  // DIRECTIVES 1 & 2: Guard auditLogs listener lifecycle with Firebase Auth state
  useEffect(() => {
    let unsubscribeAuditLogs: (() => void) | null = null;
    let isMounted = true;

    // 1. If auth is still loading, unauthorized, or db/auth unavailable, do not attach
    if (authStatus !== 'authorized' || !db || !auth) {
      setAuditLogs([]);
      return;
    }

    const attachAuditListener = (user: any) => {
      // Wait until auth.currentUser is fully resolved and non-null
      if (!user || !isMounted || !db) return;

      if (unsubscribeAuditLogs) {
        unsubscribeAuditLogs();
        unsubscribeAuditLogs = null;
      }

      try {
        unsubscribeAuditLogs = onSnapshot(
          collection(db, COLLECTIONS.AUDIT_LOGS),
          (snapshot) => {
            if (!isMounted) return;
            const logsData = snapshot.docs.map((doc) => ({
              id: doc.id,
              ...doc.data()
            }));
            setAuditLogs(logsData);
          },
          (err: any) => {
            // Directive 2: Graceful error handler for transient session reloads or permission initialization
            if (process.env.NODE_ENV === 'development') {
              console.warn('[AuditLogs] Non-fatal listener event handled:', err?.message || 'Permission pending');
            }
          }
        );
      } catch (err: any) {
        console.warn('[AuditLogs] Handled listener attachment warning:', err?.message || err);
      }
    };

    // If auth.currentUser is already resolved and present
    if (auth.currentUser) {
      attachAuditListener(auth.currentUser);
    }

    // Wait until auth.currentUser is fully resolved before creating the subscription
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      if (user) {
        attachAuditListener(user);
      } else {
        if (unsubscribeAuditLogs) {
          unsubscribeAuditLogs();
          unsubscribeAuditLogs = null;
        }
        if (isMounted) {
          setAuditLogs([]);
        }
      }
    });

    // 3. Ensure proper cleanup: unsubscribe whenever component unmounts or user logs out
    return () => {
      isMounted = false;
      unsubscribeAuth();
      if (unsubscribeAuditLogs) {
        unsubscribeAuditLogs();
        unsubscribeAuditLogs = null;
      }
    };
  }, [authStatus]);

  const financialProjects = useMemo(() => {
    if (!projects || projects.length === 0) return [];
    return projects.map((project) => {
      const matchedClient = clients.find(
        (c) => c.id === project.clientId || c.companyName === project.clientName
      );
      // Canonical Project Date Hierarchy (Directive 1)
      const pDate = resolveProjectDate(project) || getProjectDate(project) || new Date();

      // Effective-Dated Tier Resolution:
      // If project has saved pricingCategory, it respects it. Otherwise resolves effective tier for pDate.
      const resolvedTier = resolveEffectivePricingCategory(
        matchedClient,
        pDate,
        project.pricingCategory
      );
      const activeCategory = String(resolvedTier).toLowerCase().trim();

      const rawCapacity = String(project.plantCapacity || project.systemCapacity || project.capacity || '0');
      const capacity = parseFloat(rawCapacity.replace(/[^\d.]/g, '')) || 0;
      
      const scope = String(project.scopeOfWork || project.scope || '').toLowerCase().trim();
      const subService = normalizeSubService(project.subService);

      // Historical Cost Hard-Lock Preservation (Directive 2):
      // If a past project already has finalCost, calculatedCost, cost, amount, or totalCost, PRESERVE THAT NUMBER.
      // Do not dynamically overwrite it when the parent client updates tiers.
      // EXCEPTION: When scopeOfWork changes or cost was locked to a legacy mismatched scope (e.g. legacy CEI ₹1500 for Pipe Calculation),
      // or if project.isCostLocked === false, allow dynamic recalculation based on the new scope rule.
      let calculatedCost = 0;
      let isCostLocked = false;

      const canonicalScopeKey = toCanonicalScopeKey(project.scopeOfWork || project.scope || '');
      const isLegacyPipeCeiBug = canonicalScopeKey === 'pipeCalculation' && 
        (Number(project.finalCost) === 1500 || Number(project.calculatedCost) === 1500 || Number(project.cost) === 1500) && 
        !project.isManualCostOverride;

      const isExplicitManualOverride = Boolean(project.isManualCostOverride || project.costOverride);
      const shouldInvalidateCostLock = !isExplicitManualOverride && (project.isCostLocked === false || project.scopeChanged === true || isLegacyPipeCeiBug);

      if (!shouldInvalidateCostLock) {
        if (isZeroOrPositive(project.finalCost)) {
          calculatedCost = Number(project.finalCost);
          isCostLocked = true;
        } else if (isZeroOrPositive(project.calculatedCost)) {
          calculatedCost = Number(project.calculatedCost);
          isCostLocked = true;
        } else if (isZeroOrPositive(project.cost)) {
          calculatedCost = Number(project.cost);
          isCostLocked = true;
        } else if (isZeroOrPositive(project.amount)) {
          calculatedCost = Number(project.amount);
          isCostLocked = true;
        } else if (isZeroOrPositive(project.totalCost)) {
          calculatedCost = Number(project.totalCost);
          isCostLocked = true;
        } else if (isZeroOrPositive(project.price)) {
          calculatedCost = Number(project.price);
          isCostLocked = true;
        }
      }

      // Dynamic Pricing Fallback:
      // Only runs if the cost was NOT previously hard-locked on the project document
      if (!isCostLocked) {
        const rawScopeOfWork = String(project.scopeOfWork || project.scope || "").trim();
        const dynamicPackagePrice = calculateCompoundPackagePrice(
          rawScopeOfWork,
          capacity,
          resolvedTier,
          subService,
          pricingRules
        );

        if (dynamicPackagePrice > 0) {
          calculatedCost = dynamicPackagePrice;
        } else {
          const targetKey = toCanonicalScopeKey(rawScopeOfWork);
          const matchedRule = pricingRules.find(
            (rule) => {
              const ruleCategory = String(rule.category || rule.tier || 'Standard').toLowerCase().trim();
              const ruleScope = String(rule.scope || rule.scopeOfWork || '').toLowerCase().trim();
              const ruleKey = toCanonicalScopeKey(rule.scope || rule.scopeOfWork || '');
              const ruleSubService = normalizeSubService(rule.subService);
              
              return (ruleCategory === activeCategory || ruleCategory === String(resolvedTier).toLowerCase().trim()) &&
                (ruleKey === targetKey || ruleScope === scope) &&
                (ruleSubService === subService || ruleSubService === 'standard');
            }
          );
          if (matchedRule && Array.isArray(matchedRule.capacityRows) && matchedRule.capacityRows.length > 0) {
            const matchedRow = findMatchingCapacityRow(matchedRule.capacityRows, capacity);
            if (matchedRow) {
              calculatedCost = calculateSlabCost(matchedRow, capacity);
            }
          } else if (matchedRule) {
            const baseRate = safeNumber(matchedRule.ratePerKw ?? matchedRule.rate ?? matchedRule.pricePerKw ?? matchedRule.basePrice ?? matchedRule.price ?? 0);
            const priceType = String(matchedRule.priceType || '').toLowerCase();
            const isPerKw = priceType.includes('kw') || priceType === 'per kw' || priceType === 'per_kw' || matchedRule.ratePerKw !== undefined || matchedRule.pricePerKw !== undefined;
            calculatedCost = isPerKw ? baseRate * capacity : baseRate;
          }
        }
      }
      // Commission Engine with Zero-Value Safety & Explicit Admin Override Precedence
      // Resilient Staff Attribution (Universal Key Aliasing)
      const resolvedDesignerEmail =
        project.designerEmail ||
        project.designer_email ||
        project.designer ||
        project.assignedDesigner ||
        "";

      const resolvedSalesPersonEmail = 
        project.salesPersonEmail || 
        project.sales_email ||
        project.salesEmail || 
        project.salesPerson ||
        project.assignedSales || 
        matchedClient?.salesPersonEmail || 
        matchedClient?.salesEmail || 
        matchedClient?.assignedSales || 
        "";

      const calculateCommission = (role: string) => {
        // Exclude cached financials object so recursive 0s never poison dynamic evaluation
        const explicitVal = role === 'designer'
          ? (project.designerCommission ?? project.designerFee)
          : (project.salesCommission ?? project.commission);

        // Directive 1: Never treat cached or default 0 as a manual override
        const isExplicitlyLocked = Boolean(project.isCommissionLocked === true || project.isZeroCommissionApproved === true);
        if (isExplicitlyLocked && isZeroOrPositive(explicitVal)) {
          return Number(explicitVal);
        }
        if (explicitVal !== undefined && explicitVal !== null && String(explicitVal).trim() !== "" && !isNaN(Number(explicitVal)) && Number(explicitVal) > 0) {
          return Number(explicitVal);
        }

        // Directive 2: Universal Canonical Scope Normalization
        const projectScopeKey = toCanonicalScopeKey(scope || project.scopeOfWork || project.scope || "");
        const projectSubService = normalizeSubService(subService || project.subService);

        // Directive 3: Sub-Service Coalescing with Standard Fallback
        let matchedRule = commissionRules.find(rule => {
          const ruleRole = String(rule.role || "").toLowerCase().trim();
          const ruleScopeKey = toCanonicalScopeKey(rule.scope || rule.scopeOfWork || rule.serviceName || "");
          const ruleSubService = normalizeSubService(rule.subService);
          return ruleRole === role && (ruleScopeKey === projectScopeKey || String(rule.scope || "").toLowerCase().trim() === scope) && (ruleSubService === projectSubService || ruleSubService === "standard");
        });

        if (!matchedRule) {
          matchedRule = commissionRules.find(rule => {
            const ruleRole = String(rule.role || "").toLowerCase().trim();
            const ruleScopeKey = toCanonicalScopeKey(rule.scope || rule.scopeOfWork || rule.serviceName || "");
            return ruleRole === role && (ruleScopeKey === projectScopeKey || String(rule.scope || "").toLowerCase().trim() === scope);
          });
        }

        // Secondary Fallback for CEI Layouts
        if (!matchedRule && projectScopeKey === "ceiLayouts") {
          matchedRule = commissionRules.find(rule => {
            const ruleRole = String(rule.role || "").toLowerCase().trim();
            const ruleScopeKey = toCanonicalScopeKey(rule.scope || rule.scopeOfWork || "");
            return ruleRole === role && ruleScopeKey === "ceiLayouts";
          });
        }

        // Directive 4: Robust Capacity Slab Matching with Floor Fallbacks
        if (matchedRule && Array.isArray(matchedRule.capacityRows) && matchedRule.capacityRows.length > 0) {
          const matchedRow = findMatchingCapacityRow(matchedRule.capacityRows, capacity);
          if (matchedRow) {
            const maxCap = isZeroOrPositive(matchedRule.maxCommission)
              ? Number(matchedRule.maxCommission)
              : 3000;
            const minFloor = isZeroOrPositive(matchedRule.basePrice || matchedRule.minCommission)
              ? Number(matchedRule.basePrice || matchedRule.minCommission)
              : 0;
            return calculateSlabCommission(matchedRow, capacity, maxCap, minFloor);
          }
        }

        if (matchedRule && isZeroOrPositive(matchedRule.basePrice || matchedRule.price)) {
          const base = Number(matchedRule.basePrice || matchedRule.price || 0);
          const maxCap = isZeroOrPositive(matchedRule.maxCommission) ? Number(matchedRule.maxCommission) : 3000;
          return maxCap > 0 ? Math.min(base, maxCap) : base;
        }

        return 0;
      };
      // Check if client is on a Fixed Package and this project is quota covered
      const isPackageClient = Boolean(
        matchedClient?.commercialModel === 'FIXED_PACKAGE' ||
        Boolean(matchedClient?.subscriptionPlan) ||
        project.isPackageClient ||
        project.commercialModel === 'FIXED_PACKAGE'
      );
      const coverage = matchedClient ? evaluateSubscriptionCoverage(matchedClient, project) : { isQuotaCovered: false };
      const isQuotaCoveredDeliverable = isPackageClient && coverage.isQuotaCovered;

      const designerCommission = calculateCommission('designer');
      // Individual deliverables executed under the package quota have Sales Commission = 0 (prevents double paying sales)
      const salesCommission = isQuotaCoveredDeliverable ? 0 : calculateCommission('sales');

      const directComm = safeNumber(project.commission ?? project.totalCommission ?? project.incentive);
      let totalCommissionExpense = designerCommission + salesCommission;
      if (totalCommissionExpense === 0 && directComm > 0) {
        totalCommissionExpense = directComm;
      }

      if (Array.isArray(project.employeeCommissions)) {
        const arrSum = project.employeeCommissions.reduce((sum: number, c: any) => sum + safeNumber(c.amount || c.commission), 0);
        if (arrSum > totalCommissionExpense) {
          totalCommissionExpense = arrSum;
        }
      }

      const remainingBalance = calculatedCost - totalCommissionExpense;

      return {
        ...project,
        plantCapacity: capacity,
        systemCapacity: capacity,
        capacity,
        calculatedCost,
        finalCost: calculatedCost,
        cost: calculatedCost,
        costOfProject: calculatedCost,
        designerCommission,
        designerFee: designerCommission,
        salesCommission,
        commission: salesCommission,
        totalCommission: totalCommissionExpense,
        totalCommissionExpense,
        remainingBalance,
        netBalance: remainingBalance,
        financials: {
          capacity,
          costOfProject: calculatedCost,
          salesCommission,
          designerCommission,
          totalCommissionExpense,
          remainingBalance,
        },
        matchedClient,
        client: matchedClient,
        salesPersonEmail: resolvedSalesPersonEmail,
        designerEmail: resolvedDesignerEmail || project.designerEmail,
        activeCategory,
        category: activeCategory,
        pricingCategory: resolvedTier,
        tier: resolvedTier,
      };
    });
  }, [projects, clients, pricingRules, commissionRules]);

  const handleUpdateProject = async (overrideData?: any) => {
    const targetProject = overrideData || editingProject;
    if (!targetProject || !targetProject.id) return;
    const originalProject = projects.find(p => p.id === targetProject.id) || {};

    // Final cost value: directly take the user's intended cost from targetProject
    const finalCostValue = isZeroOrPositive(targetProject.finalCost)
      ? Number(targetProject.finalCost)
      : safeNumber(targetProject.calculatedCost ?? targetProject.cost, 0);

    const salesCommissionValue = isZeroOrPositive(targetProject.salesCommission)
      ? Number(targetProject.salesCommission)
      : safeNumber(targetProject.commission, 0);

    const designerCommissionValue = isZeroOrPositive(targetProject.designerCommission)
      ? Number(targetProject.designerCommission)
      : safeNumber(targetProject.designerFee, 0);

    const plantCapacityValue = safeNumber(targetProject.plantCapacity ?? targetProject.systemCapacity ?? targetProject.capacity, 0);

    // CRITICAL DATE PRESERVATION (Audit Task 5):
    // Preserve existing date strictly: project.projectDate || project.date || project.createdAt
    // Do NOT set new Date() unless the user explicitly changed the date picker value in the form
    const originalDate = originalProject.projectDate || originalProject.date || originalProject.createdAt || '';
    const originalFormattedDate = parseSafeDate(originalDate)?.toISOString().split('T')[0] || '';
    const dateExplicitlyChanged = Boolean(
      targetProject.projectDate &&
      targetProject.projectDate !== originalDate &&
      targetProject.projectDate !== originalFormattedDate
    );
    const finalProjectDate = dateExplicitlyChanged ? targetProject.projectDate : (originalDate || targetProject.projectDate || '');

    const upgradeRecord = buildUpgradeRecordIfChanged(originalProject, targetProject);

    const updatedData: any = {
      projectName: (targetProject.projectName || originalProject.projectName || '').trim(),
      clientName: (targetProject.clientName || originalProject.clientName || '').trim(),
      clientId: targetProject.clientId || originalProject.clientId || '',
      status: targetProject.status || originalProject.status || 'Active',
      scopeOfWork: targetProject.scopeOfWork || originalProject.scopeOfWork || 'Detailed Engineering',
      subService: targetProject.subService || originalProject.subService || 'Standard',
      pricingCategory: targetProject.pricingCategory || originalProject.pricingCategory || 'T1',
      designerEmail: targetProject.designerEmail ?? originalProject.designerEmail ?? '',
      designerName: targetProject.designerName || (targetProject.designerEmail ? getEmployeeName(targetProject.designerEmail) : (originalProject.designerName || '')),
      salesPersonEmail: targetProject.salesPersonEmail || originalProject.salesPersonEmail || '',
      systemCapacity: plantCapacityValue,
      capacity: plantCapacityValue,
      plantCapacity: plantCapacityValue,
      capacityUnit: targetProject.capacityUnit || originalProject.capacityUnit || 'KW',
      projectDate: finalProjectDate,
      date: finalProjectDate,
      createdAt: originalProject.createdAt || finalProjectDate,
      calculatedCost: finalCostValue,
      finalCost: finalCostValue,
      cost: finalCostValue,
      amount: finalCostValue,
      totalCost: finalCostValue,
      price: finalCostValue,
      isCostLocked: true,
      isManualCostOverride: true,
      costOverride: true,
      // Critical Commission Output Persistence
      salesCommission: salesCommissionValue,
      commission: salesCommissionValue,
      totalCommission: salesCommissionValue + designerCommissionValue,
      designerCommission: designerCommissionValue,
      designerFee: designerCommissionValue,
      isCommissionLocked: true,
      updatedAt: new Date().toISOString()
    };

    if (upgradeRecord) {
      updatedData.upgradeHistory = [...(originalProject.upgradeHistory || []), upgradeRecord];
    }

    const previousProjects = [...projects];

    setProjects(prev => prev.map(p => {
      if (p.id !== targetProject.id) return p;
      const totComm = salesCommissionValue + designerCommissionValue;
      return {
        ...p,
        ...updatedData,
        calculatedCost: finalCostValue,
        finalCost: finalCostValue,
        cost: finalCostValue,
        amount: finalCostValue,
        totalCost: finalCostValue,
        price: finalCostValue,
        isCostLocked: true,
        isManualCostOverride: true,
        costOverride: true,
        designerCommission: designerCommissionValue,
        designerFee: designerCommissionValue,
        salesCommission: salesCommissionValue,
        commission: salesCommissionValue,
        totalCommissionExpense: totComm,
        financials: {
          ...(p.financials || {}),
          costOfProject: finalCostValue,
          salesCommission: salesCommissionValue,
          designerCommission: designerCommissionValue,
          totalCommissionExpense: totComm,
          remainingBalance: finalCostValue - totComm
        }
      };
    }));

    // Unconditional Firestore persistence across all pricing aliases and parameters
    try {
      const projectRef = doc(db, COLLECTIONS.PROJECTS, targetProject.id);
      const firestoreUpdatePayload: Record<string, any> = {
        projectName: updatedData.projectName,
        clientName: updatedData.clientName,
        clientId: updatedData.clientId,
        status: updatedData.status,
        scopeOfWork: updatedData.scopeOfWork,
        subService: updatedData.subService,
        pricingCategory: updatedData.pricingCategory,
        designerEmail: updatedData.designerEmail,
        designerName: updatedData.designerName,
        salesPersonEmail: updatedData.salesPersonEmail,
        plantCapacity: plantCapacityValue,
        systemCapacity: plantCapacityValue,
        capacity: plantCapacityValue,
        capacityUnit: updatedData.capacityUnit,
        calculatedCost: finalCostValue,
        finalCost: finalCostValue,
        cost: finalCostValue,
        amount: finalCostValue,
        totalCost: finalCostValue,
        price: finalCostValue,
        isCostLocked: true,
        isManualCostOverride: true,
        costOverride: true,
        salesCommission: salesCommissionValue,
        commission: salesCommissionValue,
        designerCommission: designerCommissionValue,
        designerFee: designerCommissionValue,
        totalCommission: salesCommissionValue + designerCommissionValue,
        isCommissionLocked: true,
        projectDate: finalProjectDate,
        date: finalProjectDate,
        updatedAt: new Date().toISOString()
      };

      if (upgradeRecord) {
        firestoreUpdatePayload.upgradeHistory = [...(originalProject.upgradeHistory || []), upgradeRecord];
      }

      const cleanPayload = sanitizeFirestorePayload(firestoreUpdatePayload);
      await updateDoc(projectRef, cleanPayload);
    } catch (error) {
      console.error("Could not sync project update to Firestore, rolling back:", error);
      setProjects(previousProjects);
      throw error;
    }
    
    setIsEditProjectModalOpen(false);
    setEditingProject(null);
  };

  const handleConfirmDeleteProject = async () => {
    if (!projectPendingDeletion?.id) return;
    setIsDeletingProject(true);
    setDeleteProjectError(null);

    const { id: projectId, projectName } = projectPendingDeletion;

    try {
      await deleteDoc(doc(db, COLLECTIONS.PROJECTS, projectId));
    } catch (error) {
      console.error('Failed to delete project from Firestore:', error);
      setDeleteProjectError('Could not delete this project. Please try again.');
      setIsDeletingProject(false);
      return;
    }

    setProjects((prev) => prev.filter((p) => p.id !== projectId));

    try {
      await addDoc(collection(db, COLLECTIONS.AUDIT_LOGS), {
        action: 'PROJECT_DELETED',
        actor: executiveProfile?.email || 'owner',
        target: projectId,
        details: { projectName: projectName || 'Untitled' },
        timestamp: new Date().toISOString()
      });
    } catch (logErr) {
      console.warn('Audit log write for project deletion failed:', logErr);
    }

    setIsDeletingProject(false);
    setProjectPendingDeletion(null);
  };

  const handleDeleteProjectDirectly = async (projectId: string, projectName: string) => {
    try {
      await deleteDoc(doc(db, COLLECTIONS.PROJECTS, projectId));
    } catch (error) {
      console.error('Failed to delete project from Firestore:', error);
    }
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    try {
      await addDoc(collection(db, COLLECTIONS.AUDIT_LOGS), {
        action: 'PROJECT_DELETED',
        actor: executiveProfile?.email || 'owner',
        target: projectId,
        details: { projectName: projectName || 'Untitled' },
        timestamp: new Date().toISOString()
      });
    } catch (logErr) {
      console.warn('Audit log write for project deletion failed:', logErr);
    }
  };

  // Real-time aggregate count for executive approvals queue
  const pendingApprovalsCount = useMemo(() => {
    const pClients = (clients || []).filter((c) => {
      const s = (c.status || '').toLowerCase().trim();
      return s === 'pending_approval' || s === 'pending';
    }).length;

    const pDesigns = (projects || []).filter((p) => {
      const s = (p.status || '').toLowerCase().trim();
      return s === 'in_verification' || s === 'verification_pending';
    }).length;

    const pCRs = (changeRequests || []).filter((r) => {
      const s = (r.status || 'pending').toLowerCase().trim();
      return s === 'pending';
    }).length;

    const pPasswords = (passwordApprovals || []).filter((a) => {
      const s = (a.status || 'pending').toLowerCase().trim();
      const type = a.type || 'PASSWORD_RESET_REQUEST';
      return s === 'pending' && (type === 'PASSWORD_RESET_REQUEST' || type === 'PASSWORD_RESET');
    }).length;

    return pClients + pDesigns + pCRs + pPasswords;
  }, [clients, projects, changeRequests, passwordApprovals]);

  const stats = [
    { name: 'Overview', icon: LayoutGrid },
    { name: 'Billing', icon: Receipt },
    { name: 'Salary Studio', icon: Banknote },
    { name: 'Projects', icon: FolderKanban },
    { name: 'App Launcher', icon: Compass },
    { name: 'Commercial Hub', icon: Layers },
    { name: 'Workforce Hub', icon: Users },
    { name: 'Clients', icon: Briefcase },
    { name: 'App Registry', icon: AppWindow },
    { name: 'Approvals', icon: CheckSquare },
  ];

  const getEmployeeName = useCallback((email: string | undefined | null) => {
    if (!email) return 'N/A';
    const user = users.find(u => u.email?.toLowerCase() === email?.toLowerCase());
    return user?.name || user?.displayName || email.split('@')[0];
  }, [users]);

  const projectHasDesignerName = useCallback((project: any, designerName: string): boolean => {
    if (project.designerEmail && formatIndianName(getEmployeeName(project.designerEmail)) === designerName) {
      return true;
    }
    if (project.assignedScopes && typeof project.assignedScopes === 'object') {
      return Object.values(project.assignedScopes).some(
        (email: any) => email && formatIndianName(getEmployeeName(email)) === designerName
      );
    }
    return false;
  }, [getEmployeeName]);

  const getScopeDesignerSummary = useCallback((project: any): string => {
    const assignedScopes = project?.assignedScopes;
    if (assignedScopes && typeof assignedScopes === 'object' && Object.keys(assignedScopes).length > 0) {
      const groupsByDesigner = new Map<string, string[]>();
      Object.entries(assignedScopes).forEach(([scopeKey, email]) => {
        if (!email) return;
        const emailStr = String(email);
        const scopeLabel = SCOPE_LABELS[scopeKey] || toTitleCase(scopeKey);
        if (!groupsByDesigner.has(emailStr)) groupsByDesigner.set(emailStr, []);
        groupsByDesigner.get(emailStr)!.push(scopeLabel);
      });

      if (groupsByDesigner.size > 0) {
        return Array.from(groupsByDesigner.entries())
          .map(([email, scopeLabels]) => `${scopeLabels.join(' & ')}: ${formatIndianName(getEmployeeName(email))}`)
          .join(' | ');
      }
    }
    return formatIndianName(getEmployeeName(project?.designerEmail));
  }, [getEmployeeName]);

  const getStatusBadge = (status: string) => {
    const baseClasses = "w-32 flex items-center justify-center px-2 py-1 rounded text-xs font-medium border text-center";
    switch(status?.toLowerCase()) {
      case 'design_approved':
      case 'approved':
      case 'completed':
      case 'finished':
        return <div className={`${baseClasses} bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30`}>Approved</div>;
      case 'in_progress':
      case 'pending_design_approval':
      case 'active':
        return <div className={`${baseClasses} bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30`}>In Progress</div>;
      case 'in_revision':
        return <div className={`${baseClasses} bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30`}>In Revision</div>;
      case 'not_started':
      case 'rejected':
      case 'cancelled':
        return <div className={`${baseClasses} bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30`}>Not Started</div>;
      default:
        return <div className={`${baseClasses} bg-gray-100 dark:bg-gray-500/10 text-gray-700 dark:text-gray-400 border-gray-300 dark:border-gray-500/30`}>{status || 'Unknown'}</div>;
    }
  };

  const getProjectPaymentStatus = useCallback((project: any): { status: 'pending' | 'sent' | 'partially_paid' | 'paid'; label: string } => {
    return resolveProjectPaymentStatus(project, invoices);
  }, [invoices]);

  const getPaymentStatusBadge = (paymentInfo: { status: string; label: string }) => {
    const baseClasses = "w-32 flex items-center justify-center px-2 py-1 rounded text-xs font-semibold text-center";
    switch (paymentInfo.status) {
      case 'paid':
        return (
          <div className={`${baseClasses} bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400`}>
            {paymentInfo.label}
          </div>
        );
      case 'partially_paid':
        return (
          <div className={`${baseClasses} bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400`}>
            {paymentInfo.label}
          </div>
        );
      case 'sent':
        return (
          <div className={`${baseClasses} bg-[#D4AF37]/15 border border-[#D4AF37]/50 text-[#D4AF37]`}>
            {paymentInfo.label}
          </div>
        );
      case 'pending':
      default:
        return (
          <div className={`${baseClasses} bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400`}>
            {paymentInfo.label}
          </div>
        );
    }
  };

  const availableYears = useMemo(() => {
    const yearsSet = new Set<number>();
    const currentYear = new Date().getFullYear();
    yearsSet.add(currentYear);
    financialProjects.forEach((p) => {
      const d = getProjectDate(p);
      if (d) yearsSet.add(d.getFullYear());
    });
    return Array.from(yearsSet).sort((a, b) => b - a);
  }, [financialProjects]);

  const filteredFinancialProjects = useMemo(() => {
    return financialProjects.filter((project) => {
      if (selectedMonth === 'all' && selectedYear === 'all') {
        return true;
      }
      const d = getProjectDate(project);
      if (!d) {
        return selectedMonth === 'all' && selectedYear === 'all';
      }
      if (selectedYear !== 'all' && d.getFullYear() !== Number(selectedYear)) {
        return false;
      }
      if (selectedMonth !== 'all' && d.getMonth() !== Number(selectedMonth)) {
        return false;
      }
      return true;
    });
  }, [financialProjects, selectedMonth, selectedYear]);

  const projectClientOptions = useMemo(() => {
    const set = new Set<string>();
    financialProjects.forEach((p) => {
      const name = p.clientName || p.matchedClient?.companyName;
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [financialProjects]);

  const projectScopeOptions = useMemo(() => {
    const set = new Set<string>();
    financialProjects.forEach((p) => {
      if (p.scopeOfWork) set.add(p.scopeOfWork);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [financialProjects]);

  const projectStatusOptions = useMemo(() => {
    const set = new Set<string>();
    financialProjects.forEach((p) => {
      if (p.status) set.add(p.status);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [financialProjects]);

  const projectDesignerOptions = useMemo(() => {
    const set = new Set<string>();
    financialProjects.forEach((p) => {
      if (p.designerEmail) set.add(formatIndianName(getEmployeeName(p.designerEmail)));
      if (p.assignedScopes && typeof p.assignedScopes === 'object') {
        Object.values(p.assignedScopes).forEach((email: any) => {
          if (email) set.add(formatIndianName(getEmployeeName(email)));
        });
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [financialProjects, getEmployeeName]);

  const projectsDirectoryFilteredSorted = useMemo(() => {
    const query = projectSearchQuery.trim().toLowerCase();
    const rows = filteredFinancialProjects.filter((project) => {
      if (projectClientFilter !== 'all') {
        const clientName = project.clientName || project.matchedClient?.companyName || '';
        if (clientName !== projectClientFilter) return false;
      }
      if (projectScopeFilter !== 'all' && project.scopeOfWork !== projectScopeFilter) {
        return false;
      }
      if (projectStatusFilter !== 'all' && project.status !== projectStatusFilter) {
        return false;
      }
      if (projectDesignerFilter !== 'all' && !projectHasDesignerName(project, projectDesignerFilter)) {
        return false;
      }
      if (query) {
        const haystack = [
          project.projectName,
          project.clientName || project.matchedClient?.companyName,
          project.scopeOfWork,
          project.subService
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      const dA = getProjectDate(a);
      const dB = getProjectDate(b);
      if (!dA && !dB) return 0;
      if (!dA) return 1;
      if (!dB) return -1;
      return dB.getTime() - dA.getTime();
    });
  }, [
    filteredFinancialProjects,
    projectClientFilter,
    projectScopeFilter,
    projectStatusFilter,
    projectDesignerFilter,
    projectSearchQuery,
    projectHasDesignerName
  ]);

  const projectsDirectoryTotalPages = Math.max(1, Math.ceil(projectsDirectoryFilteredSorted.length / PROJECTS_DIRECTORY_PAGE_SIZE));
  const projectsDirectoryPageSafe = Math.min(projectsDirectoryPage, projectsDirectoryTotalPages);
  const projectsDirectoryPageRows = useMemo(() => {
    const start = (projectsDirectoryPageSafe - 1) * PROJECTS_DIRECTORY_PAGE_SIZE;
    return projectsDirectoryFilteredSorted.slice(start, start + PROJECTS_DIRECTORY_PAGE_SIZE);
  }, [projectsDirectoryFilteredSorted, projectsDirectoryPageSafe]);

  const selectedMonthShortName = useMemo(() => {
    if (selectedMonth === 'all') return 'SELECTED PERIOD';
    const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const idx = Number(selectedMonth);
    return monthNames[idx] || 'PERIOD';
  }, [selectedMonth]);

  // Enterprise Financial Metrics Engine (Consolidated Projects + Solarithm Flow Treasury + Non-Commission Payroll Overheads)
  const financialMetrics = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const currentQuarter = Math.floor(currentMonth / 3);
    const targetYear = selectedYear !== 'all' ? Number(selectedYear) : currentYear;

    let periodProjectRevenue = 0;
    let periodProjectCommissions = 0;
    let totalRevenueAllTime = 0;
    let totalExpensesAllTime = 0;
    let yearlyRevenue = 0;
    let yearlyExpenses = 0;
    let quarterlyExpenses = 0;

    const clientRevenueMap: Record<string, { revenue: number; projectCount: number }> = {};

    // 1. Project Invoiced Revenue & Commission Outflows from filteredFinancialProjects (strictly for selected time window)
    filteredFinancialProjects.forEach((p) => {
      const cost = safeNumber(p.calculatedCost ?? p.cost ?? p.amount ?? p.totalCost);
      const desComm = safeNumber(p.designerCommission);
      const salesComm = safeNumber(p.salesCommission);
      const totalCommExp = safeNumber(p.totalCommissionExpense ?? (desComm + salesComm));

      periodProjectRevenue += cost;
      periodProjectCommissions += totalCommExp;

      const clientName = p.clientName || p.matchedClient?.companyName || 'Unknown Client';
      if (!clientRevenueMap[clientName]) {
        clientRevenueMap[clientName] = { revenue: 0, projectCount: 0 };
      }
      clientRevenueMap[clientName].revenue += cost;
      clientRevenueMap[clientName].projectCount += 1;
    });

    // 1b. Calculate All-Time & YTD Project Revenue & Commissions from all financialProjects
    financialProjects.forEach((p) => {
      const cost = safeNumber(p.calculatedCost ?? p.cost ?? p.amount ?? p.totalCost);
      const desComm = safeNumber(p.designerCommission);
      const salesComm = safeNumber(p.salesCommission);
      const totalCommExp = safeNumber(p.totalCommissionExpense ?? (desComm + salesComm));

      totalRevenueAllTime += cost;
      totalExpensesAllTime += totalCommExp;

      const d = getProjectDate(p);
      const pYear = d ? d.getFullYear() : currentYear;
      const pMonth = d ? d.getMonth() : currentMonth;
      const pQuarter = d ? Math.floor(pMonth / 3) : currentQuarter;

      const isTargetYear = selectedYear !== 'all' ? (pYear === targetYear) : (pYear === currentYear);
      if (isTargetYear) {
        yearlyRevenue += cost;
        yearlyExpenses += totalCommExp;

        if (pQuarter === currentQuarter) {
          quarterlyExpenses += totalCommExp;
        }
      }
    });

    // 2. Solarithm Flow: Operational Expenses Outflows (/expenses)
    // Exclude commission settlements / invoice payouts to prevent double-counting against project commissions
    let periodOperationalExpenses = 0;
    operationalExpenses.forEach((exp: any) => {
      const cat = String(exp.category || exp.tag || exp.type || exp.expenseCategory || '').toLowerCase();
      const desc = String(exp.title || exp.name || exp.description || exp.notes || exp.remark || exp.note || '').toLowerCase();
      const isCommissionOrPayout = 
        cat.includes('commission') ||
        cat.includes('incentive') ||
        cat.includes('invoice payout') ||
        cat.includes('project payout') ||
        desc.includes('commission') ||
        desc.includes('incentive') ||
        desc.includes('invoice payout') ||
        desc.includes('designer commission') ||
        desc.includes('sales commission');

      if (isCommissionOrPayout) return; // Exclude duplicate commission settlements

      const amount = Number(exp.amount) || Number(exp.total) || Number(exp.value) || 0;
      if (amount <= 0) return;

      totalExpensesAllTime += amount;

      const d = parseSafeDate(exp.date || exp.expenseDate || exp.createdAt || exp.timestamp);
      const expYear = d ? d.getFullYear() : currentYear;
      const expMonth = d ? d.getMonth() : currentMonth;
      const expQuarter = d ? Math.floor(expMonth / 3) : currentQuarter;

      const matchesYear = selectedYear !== 'all' ? (expYear === targetYear) : (expYear === currentYear);
      if (matchesYear) {
        yearlyExpenses += amount;
        if (expQuarter === currentQuarter) {
          quarterlyExpenses += amount;
        }
      }

      // Check if expense matches the selected time filter (selectedMonth and selectedYear)
      let matchesPeriod = true;
      if (selectedYear !== 'all' && expYear !== targetYear) matchesPeriod = false;
      if (selectedMonth !== 'all' && expMonth !== Number(selectedMonth)) matchesPeriod = false;

      if (matchesPeriod) {
        periodOperationalExpenses += amount;
      }
    });

    // 3. Solarithm Flow: Direct Revenue Inflows (/incomes)
    // Filter out entries with linkedInvoiceId to prevent double-counting invoice settlements
    let periodOperationalIncomes = 0;
    operationalIncomes.forEach((inc: any) => {
      if (inc.linkedInvoiceId || inc.invoiceId) return;

      const amount = Number(inc.amount) || Number(inc.total) || Number(inc.value) || 0;
      if (amount <= 0) return;

      totalRevenueAllTime += amount;

      const d = parseSafeDate(inc.date || inc.incomeDate || inc.createdAt || inc.timestamp);
      const incYear = d ? d.getFullYear() : currentYear;
      const incMonth = d ? d.getMonth() : currentMonth;

      const matchesYear = selectedYear !== 'all' ? (incYear === targetYear) : (incYear === currentYear);
      if (matchesYear) {
        yearlyRevenue += amount;
      }

      let matchesPeriod = true;
      if (selectedYear !== 'all' && incYear !== targetYear) matchesPeriod = false;
      if (selectedMonth !== 'all' && incMonth !== Number(selectedMonth)) matchesPeriod = false;

      if (matchesPeriod) {
        periodOperationalIncomes += amount;
      }
    });

    // 4. Payroll Overhead from Salary Slips (ONLY non-commission: Base Salary + Allowances + Bonuses, strictly excluding earnings.incentive)
    let periodPayrollOverhead = 0;
    salaryHistory.forEach((rec: any) => {
      const basic = safeNumber(rec.basicPay ?? rec.earnings?.basic ?? rec.baseSalary ?? rec.basicSalary);
      const allowances = safeNumber(rec.allowances ?? rec.earnings?.allowances ?? 0) +
                         safeNumber(rec.earnings?.hra ?? 0) +
                         safeNumber(rec.earnings?.conveyance ?? 0) +
                         safeNumber(rec.earnings?.da ?? 0);
      const bonus = safeNumber(rec.bonus ?? rec.earnings?.bonus ?? 0);
      let nonCommissionPayroll = basic + allowances + bonus;

      if (nonCommissionPayroll === 0 && (rec.gross || rec.grossEarnings || rec.grossSalary || rec.netPayable || rec.net)) {
        const gross = safeNumber(rec.gross ?? rec.grossEarnings ?? rec.grossSalary ?? rec.netPayable ?? rec.net);
        const comm = safeNumber(rec.earnings?.incentive ?? rec.commissions ?? rec.incentive ?? 0);
        nonCommissionPayroll = Math.max(0, gross - comm);
      }

      if (nonCommissionPayroll <= 0) return;

      totalExpensesAllTime += nonCommissionPayroll;

      const d = parseSafeDate(rec.paymentDate || rec.date || rec.createdAt || rec.timestamp);
      let recYear: number = d ? d.getFullYear() : currentYear;
      let recMonth: number = d ? d.getMonth() : currentMonth;

      if (rec.year && !isNaN(Number(rec.year))) {
        recYear = Number(rec.year);
      } else if (rec.fy || rec.financialYear) {
        const fyStr = String(rec.fy || rec.financialYear);
        const m = fyStr.match(/(\d{4})/);
        if (m) recYear = parseInt(m[1], 10);
      }

      if (rec.month !== undefined && rec.month !== null) {
        if (typeof rec.month === 'number') {
          recMonth = rec.month;
        } else if (typeof rec.month === 'string') {
          const parsedM = parseInt(rec.month, 10);
          if (!isNaN(parsedM)) {
            recMonth = parsedM;
          } else {
            const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
            const idx = monthNames.indexOf(rec.month.toLowerCase().trim());
            if (idx !== -1) recMonth = idx;
          }
        }
      }

      const recQuarter = Math.floor(recMonth / 3);
      const matchesYear = selectedYear !== 'all' ? (recYear === targetYear) : (recYear === currentYear);
      if (matchesYear) {
        yearlyExpenses += nonCommissionPayroll;
        if (recQuarter === currentQuarter) {
          quarterlyExpenses += nonCommissionPayroll;
        }
      }

      let matchesPeriod = true;
      if (selectedYear !== 'all' && recYear !== targetYear) matchesPeriod = false;
      if (selectedMonth !== 'all' && recMonth !== Number(selectedMonth)) matchesPeriod = false;

      if (matchesPeriod) {
        periodPayrollOverhead += nonCommissionPayroll;
      }
    });

    // 5. Total Net Inflows, Outflows, and Net Profit
    // Total Net Outflows strictly equal: Project Commissions + Base Fixed Payroll + General Operational Overheads
    const periodRevenue = periodProjectRevenue + periodOperationalIncomes;
    const periodExpenses = periodProjectCommissions + periodPayrollOverhead + periodOperationalExpenses;
    const netProfitPeriod = periodRevenue - periodExpenses;

    if (selectedYear === 'all') {
      yearlyRevenue = totalRevenueAllTime;
      yearlyExpenses = totalExpensesAllTime;
    }

    const netProfitYearly = yearlyRevenue - yearlyExpenses;

    let topClient = { name: 'None', revenue: 0, projectCount: 0 };
    Object.entries(clientRevenueMap).forEach(([name, data]) => {
      if (data.revenue > topClient.revenue || (topClient.name === 'None' && data.projectCount > 0)) {
        topClient = { name, ...data };
      }
    });

    const projectCount = filteredFinancialProjects.length;
    const avgCostPerProject = projectCount > 0 ? periodProjectRevenue / projectCount : 0;
    const avgExpensePerProject = projectCount > 0 ? periodExpenses / projectCount : 0;
    const totalApprovedClients = clients.filter(c => String(c.status).toLowerCase() === 'approved').length || clients.length;

    return {
      periodRevenue,
      periodExpenses,
      periodProjectRevenue,
      periodProjectCommissions,
      periodPayrollOverhead,
      periodOperationalExpenses,
      periodOperationalIncomes,
      monthlyRevenue: periodRevenue, // Backwards-compatible alias for selected period
      yearlyRevenue,
      totalRevenueAllTime,
      monthlyExpenses: periodExpenses, // Backwards-compatible alias for selected period
      quarterlyExpenses,
      yearlyExpenses,
      totalExpensesAllTime,
      netProfitPeriod,
      netProfitYearly,
      topClient,
      totalProjectsCount: projectCount,
      totalApprovedClients,
      avgCostPerProject,
      avgExpensePerProject,
    };
  }, [filteredFinancialProjects, financialProjects, operationalExpenses, operationalIncomes, clients, salaryHistory, selectedYear, selectedMonth]);

  const currentMonthName = new Date().toLocaleString('default', { month: 'short' });
  const currentYearNum = new Date().getFullYear();
  const currentQuarterNum = Math.floor(new Date().getMonth() / 3) + 1;

  const strictlyActiveMonth = useMemo(() => {
    return selectedMonth !== 'all' ? Number(selectedMonth) : new Date().getMonth();
  }, [selectedMonth]);

  const strictlyActiveYear = useMemo(() => {
    return selectedYear !== 'all' ? Number(selectedYear) : new Date().getFullYear();
  }, [selectedYear]);

  const strictlyActiveMonthName = useMemo(() => {
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return monthNames[strictlyActiveMonth] || 'Active Month';
  }, [strictlyActiveMonth]);

  // Strictly compute expenses for the active month (project commissions + operational expenses + base payroll)
  const strictlyActiveMonthExpenses = useMemo(() => {
    let monthCommissions = 0;
    (financialProjects || []).forEach((proj: any) => {
      const d = parseSafeDate(getProjectDate(proj));
      if (!d) return;
      if (d.getFullYear() === strictlyActiveYear && d.getMonth() === strictlyActiveMonth) {
        monthCommissions += safeNumber(proj.totalExpense ?? proj.expense ?? proj.commission ?? 0);
      }
    });

    let monthOpExpenses = 0;
    (operationalExpenses || []).forEach((exp: any) => {
      const d = parseSafeDate(exp.date || exp.createdAt || exp.timestamp);
      if (!d) return;
      if (d.getFullYear() === strictlyActiveYear && d.getMonth() === strictlyActiveMonth) {
        monthOpExpenses += safeNumber(exp.amount ?? exp.cost ?? exp.total ?? 0);
      }
    });

    let monthPayroll = 0;
    (salaryHistory || []).forEach((rec: any) => {
      const netPay = safeNumber(rec.netPayable ?? rec.netPay ?? rec.totalPay ?? rec.amount ?? 0);
      const commDeduction = safeNumber(rec.commissionDeduction ?? rec.commissionComponent ?? 0);
      const nonCommPayroll = Math.max(0, netPay - commDeduction);
      if (nonCommPayroll <= 0) return;

      const d = parseSafeDate(rec.paymentDate || rec.date || rec.createdAt || rec.timestamp);
      let rYear = d ? d.getFullYear() : strictlyActiveYear;
      let rMonth = d ? d.getMonth() : strictlyActiveMonth;

      if (rec.year && !isNaN(Number(rec.year))) {
        rYear = Number(rec.year);
      } else if (rec.fy || rec.financialYear) {
        const fyStr = String(rec.fy || rec.financialYear);
        const m = fyStr.match(/(\d{4})/);
        if (m) rYear = parseInt(m[1], 10);
      }

      if (rec.month !== undefined && rec.month !== null) {
        if (typeof rec.month === 'number') {
          rMonth = rec.month;
        } else if (typeof rec.month === 'string') {
          const pm = parseInt(rec.month, 10);
          if (!isNaN(pm)) {
            rMonth = pm;
          } else {
            const mNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
            const idx = mNames.indexOf(rec.month.toLowerCase().trim());
            if (idx !== -1) rMonth = idx;
          }
        }
      }

      if (rYear === strictlyActiveYear && rMonth === strictlyActiveMonth) {
        monthPayroll += nonCommPayroll;
      }
    });

    return monthCommissions + monthOpExpenses + monthPayroll;
  }, [financialProjects, operationalExpenses, salaryHistory, strictlyActiveYear, strictlyActiveMonth]);

  const currentExpenseValue = useMemo(() => {
    switch (expensePeriod) {
      case 'monthly':
        return { 
          value: strictlyActiveMonthExpenses, 
          label: `${strictlyActiveMonthName} Expenses` 
        };
      case 'quarterly':
        return { 
          value: financialMetrics.quarterlyExpenses > 0 ? financialMetrics.quarterlyExpenses : financialMetrics.periodExpenses, 
          label: `Q${currentQuarterNum} Expenses` 
        };
      case 'yearly':
        return { 
          value: financialMetrics.yearlyExpenses, 
          label: `${selectedYear !== 'all' ? selectedYear : currentYearNum} Expenses` 
        };
      case 'all':
      default:
        return { 
          value: financialMetrics.totalExpensesAllTime, 
          label: 'All-Time Expenses' 
        };
    }
  }, [expensePeriod, strictlyActiveMonthExpenses, strictlyActiveMonthName, financialMetrics, currentQuarterNum, selectedYear, currentYearNum]);

  const invoiceMetrics = useMemo(() => {
    // 1. Invoices within selected period
    const periodInvoices = invoices.filter((inv) => {
      if (selectedMonth === 'all' && selectedYear === 'all') return true;
      const d = parseSafeDate(inv.invDate || inv.date || inv.createdAt);
      if (!d) return selectedMonth === 'all' && selectedYear === 'all';
      if (selectedYear !== 'all' && d.getFullYear() !== Number(selectedYear)) return false;
      if (selectedMonth !== 'all' && d.getMonth() !== Number(selectedMonth)) return false;
      return true;
    });

    const unpaidPeriodInvoices = periodInvoices.filter(
      (inv) => String(inv.status || '').toLowerCase().trim() !== 'paid'
    );
    const invoiceReceivables = unpaidPeriodInvoices.reduce((acc, inv) => {
      const val = safeNumber(inv.totals?.payable ?? inv.payable ?? inv.total);
      return acc + val;
    }, 0);

    // 2. Projects within selected period (filteredFinancialProjects)
    let projectReceivables = 0;
    let pendingProjectsCount = 0;

    filteredFinancialProjects.forEach((proj) => {
      const cost = safeNumber(proj.calculatedCost ?? proj.cost ?? proj.amount);
      const paymentInfo = getProjectPaymentStatus(proj);

      if (paymentInfo.status === 'paid') {
        // paid
      } else if (paymentInfo.status === 'partially_paid') {
        projectReceivables += cost * 0.5;
        pendingProjectsCount += 1;
      } else {
        projectReceivables += cost;
        pendingProjectsCount += 1;
      }
    });

    const outstandingReceivables = invoiceReceivables > 0 
      ? invoiceReceivables 
      : (projectReceivables > 0 ? projectReceivables : 0);

    const outstandingCount = unpaidPeriodInvoices.length > 0 
      ? unpaidPeriodInvoices.length 
      : pendingProjectsCount;

    return {
      outstandingReceivables,
      outstandingCount,
      periodInvoicesCount: periodInvoices.length,
      totalInvoicesCount: invoices.length
    };
  }, [invoices, filteredFinancialProjects, getProjectPaymentStatus, selectedMonth, selectedYear]);

  const paymentPipelineMetrics = useMemo(() => {
    let pending = 0;
    let sent = 0;
    let partiallyPaid = 0;
    let paid = 0;

    filteredFinancialProjects.forEach((proj) => {
      const paymentInfo = getProjectPaymentStatus(proj);
      if (paymentInfo.status === 'paid') {
        paid += 1;
      } else if (paymentInfo.status === 'partially_paid') {
        partiallyPaid += 1;
      } else if (paymentInfo.status === 'sent') {
        sent += 1;
      } else {
        pending += 1;
      }
    });

    return {
      pending,
      sent,
      partiallyPaid,
      paid,
      total: filteredFinancialProjects.length
    };
  }, [filteredFinancialProjects, getProjectPaymentStatus]);

  const revenueBreakdown = useMemo(() => {
    let clearedRevenue = 0;
    let unclearedRevenue = 0;
    let paidCount = 0;
    let pendingCount = 0;

    if (invoices.length > 0) {
      invoices.forEach((inv) => {
        const amount = safeNumber(inv.totals?.payable ?? inv.payable ?? inv.total);
        const status = String(inv.status || '').toLowerCase().trim();

        if (status === 'paid') {
          clearedRevenue += amount;
          paidCount += 1;
        } else {
          unclearedRevenue += amount;
          pendingCount += 1;
        }
      });
    }

    if (clearedRevenue === 0 && unclearedRevenue === 0 && financialProjects.length > 0) {
      financialProjects.forEach((proj) => {
        const cost = safeNumber(proj.calculatedCost ?? proj.cost ?? proj.amount);
        const paymentInfo = getProjectPaymentStatus(proj);
        if (paymentInfo.status === 'paid') {
          clearedRevenue += cost;
          paidCount += 1;
        } else if (paymentInfo.status === 'partially_paid') {
          clearedRevenue += cost * 0.5;
          unclearedRevenue += cost * 0.5;
          paidCount += 1;
          pendingCount += 1;
        } else {
          unclearedRevenue += cost;
          pendingCount += 1;
        }
      });
    }

    return {
      clearedRevenue,
      unclearedRevenue,
      paidCount,
      pendingCount,
      totalRevenue: clearedRevenue + unclearedRevenue
    };
  }, [invoices, financialProjects, getProjectPaymentStatus]);

  const monthlyChartData = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const targetYear = selectedYear !== 'all' ? Number(selectedYear) : currentYear;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthMap: Record<number, { revenue: number; expenses: number }> = {};
    for (let i = 0; i < 12; i++) {
      monthMap[i] = { revenue: 0, expenses: 0 };
    }

    // 1. Projects Revenue & Commissions
    financialProjects.forEach((p) => {
      const d = getProjectDate(p);
      const projYear = d ? d.getFullYear() : currentYear;
      const projMonth = d ? d.getMonth() : 0;

      if (selectedYear === 'all' || projYear === targetYear) {
        const cost = safeNumber(p.calculatedCost ?? p.cost ?? p.amount);
        const exp = safeNumber(p.totalCommissionExpense ?? (safeNumber(p.designerCommission) + safeNumber(p.salesCommission)));

        monthMap[projMonth].revenue += cost;
        monthMap[projMonth].expenses += exp;
      }
    });

    // 2. Solarithm Flow Operational Expenses (Deduplicating project commission settlements)
    operationalExpenses.forEach((exp: any) => {
      const cat = String(exp.category || exp.tag || exp.type || exp.expenseCategory || '').toLowerCase();
      const desc = String(exp.title || exp.name || exp.description || exp.notes || exp.remark || exp.note || '').toLowerCase();
      const isCommissionOrPayout = 
        cat.includes('commission') ||
        cat.includes('incentive') ||
        cat.includes('invoice payout') ||
        cat.includes('project payout') ||
        desc.includes('commission') ||
        desc.includes('incentive') ||
        desc.includes('invoice payout') ||
        desc.includes('designer commission') ||
        desc.includes('sales commission');

      if (isCommissionOrPayout) return;

      const amount = Number(exp.amount) || Number(exp.total) || Number(exp.value) || 0;
      if (amount <= 0) return;

      const d = parseSafeDate(exp.date || exp.expenseDate || exp.createdAt || exp.timestamp);
      const expYear = d ? d.getFullYear() : currentYear;
      const expMonth = d ? d.getMonth() : 0;

      if (selectedYear === 'all' || expYear === targetYear) {
        monthMap[expMonth].expenses += amount;
      }
    });

    // 3. Solarithm Flow Direct Operational Incomes (Excluding linked invoices)
    operationalIncomes.forEach((inc: any) => {
      if (inc.linkedInvoiceId || inc.invoiceId) return;
      const amount = Number(inc.amount) || Number(inc.total) || Number(inc.value) || 0;
      if (amount <= 0) return;

      const d = parseSafeDate(inc.date || inc.incomeDate || inc.createdAt || inc.timestamp);
      const incYear = d ? d.getFullYear() : currentYear;
      const incMonth = d ? d.getMonth() : 0;

      if (selectedYear === 'all' || incYear === targetYear) {
        monthMap[incMonth].revenue += amount;
      }
    });

    return monthNames.map((name, index) => ({
      name,
      revenue: monthMap[index].revenue,
      expenses: monthMap[index].expenses
    }));
  }, [financialProjects, operationalExpenses, operationalIncomes, selectedYear]);

  // Performance Rankings Engine: Last Month (Preceding Cycle N-1) vs All-Time
  const performanceRankings = useMemo(() => {
    const now = new Date();
    const prevCycleDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastCycleYear = prevCycleDate.getFullYear();
    const lastCycleMonthIndex = prevCycleDate.getMonth();
    const monthShortNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const lastCycleMonthName = monthShortNames[lastCycleMonthIndex];

    // Client aggregations
    const lastMonthClientMap: Record<string, { name: string; revenue: number; projectCount: number }> = {};
    const allTimeClientMap: Record<string, { name: string; revenue: number; projectCount: number }> = {};

    financialProjects.forEach((p) => {
      const d = getProjectDate(p);
      const projYear = d ? d.getFullYear() : now.getFullYear();
      const projMonth = d ? d.getMonth() : 0;
      const cost = safeNumber(p.calculatedCost ?? p.cost ?? p.amount);
      const clientName = p.clientName || p.matchedClient?.companyName || 'Unknown Client';

      // All-Time
      if (!allTimeClientMap[clientName]) {
        allTimeClientMap[clientName] = { name: clientName, revenue: 0, projectCount: 0 };
      }
      allTimeClientMap[clientName].revenue += cost;
      allTimeClientMap[clientName].projectCount += 1;

      // Last Month (Preceding Cycle N-1)
      if (projYear === lastCycleYear && projMonth === lastCycleMonthIndex) {
        if (!lastMonthClientMap[clientName]) {
          lastMonthClientMap[clientName] = { name: clientName, revenue: 0, projectCount: 0 };
        }
        lastMonthClientMap[clientName].revenue += cost;
        lastMonthClientMap[clientName].projectCount += 1;
      }
    });

    let lastMonthTopClient = { name: 'None', revenue: 0, projectCount: 0 };
    Object.values(lastMonthClientMap).forEach((item) => {
      if (item.revenue > lastMonthTopClient.revenue || (lastMonthTopClient.name === 'None' && item.projectCount > 0)) {
        lastMonthTopClient = item;
      }
    });

    let allTimeStarClient = { name: 'None', revenue: 0, projectCount: 0 };
    Object.values(allTimeClientMap).forEach((item) => {
      if (item.revenue > allTimeStarClient.revenue || (allTimeStarClient.name === 'None' && item.projectCount > 0)) {
        allTimeStarClient = item;
      }
    });

    // Employee & Commission aggregations
    const lastMonthPerformerMap: Record<string, { name: string; email: string; role: string; totalEarned: number; projectCount: number }> = {};
    const allTimePerformerMap: Record<string, { name: string; email: string; role: string; totalEarned: number; projectCount: number }> = {};

    const recordPerformerCommission = (
      email: string | undefined | null,
      amount: number,
      isLastMonth: boolean,
      role: string
    ) => {
      if (!email || amount <= 0) return;
      const cleanEmail = email.trim().toLowerCase();
      const empName = formatIndianName(getEmployeeName(email));

      // All-Time
      if (!allTimePerformerMap[cleanEmail]) {
        allTimePerformerMap[cleanEmail] = {
          name: empName,
          email: cleanEmail,
          role,
          totalEarned: 0,
          projectCount: 0
        };
      }
      allTimePerformerMap[cleanEmail].totalEarned += amount;
      allTimePerformerMap[cleanEmail].projectCount += 1;

      // Last Month
      if (isLastMonth) {
        if (!lastMonthPerformerMap[cleanEmail]) {
          lastMonthPerformerMap[cleanEmail] = {
            name: empName,
            email: cleanEmail,
            role,
            totalEarned: 0,
            projectCount: 0
          };
        }
        lastMonthPerformerMap[cleanEmail].totalEarned += amount;
        lastMonthPerformerMap[cleanEmail].projectCount += 1;
      }
    };

    financialProjects.forEach((p) => {
      const d = getProjectDate(p);
      const projYear = d ? d.getFullYear() : now.getFullYear();
      const projMonth = d ? d.getMonth() : now.getMonth();
      const isLastMonth = (projYear === lastCycleYear && projMonth === lastCycleMonthIndex);

      const desComm = safeNumber(p.designerCommission);
      const salesComm = safeNumber(p.salesCommission);
      const designerEmail = p.designerEmail;
      const salesPersonEmail = p.salesPersonEmail || p.matchedClient?.salesPersonEmail;

      if (designerEmail && desComm > 0) {
        recordPerformerCommission(designerEmail, desComm, isLastMonth, 'Designer');
      }
      if (salesPersonEmail && salesComm > 0) {
        recordPerformerCommission(salesPersonEmail, salesComm, isLastMonth, 'Sales');
      }
    });

    if (salaryHistory.length > 0) {
      salaryHistory.forEach((rec: any) => {
        const empEmail = rec.employeeEmail || rec.email || rec.employeeId;
        const comm = safeNumber(rec.incentive ?? rec.commission);
        if (empEmail && comm > 0) {
          let recYear = now.getFullYear();
          let recMonth = now.getMonth();
          const d = parseSafeDate(rec.createdAt || rec.date || rec.generatedAt);
          if (d) { recYear = d.getFullYear(); recMonth = d.getMonth(); }
          if (rec.year) recYear = Number(rec.year);
          if (rec.month !== undefined) {
            if (typeof rec.month === 'number') recMonth = rec.month;
            else if (typeof rec.month === 'string') {
              const parsedM = parseInt(rec.month, 10);
              if (!isNaN(parsedM)) recMonth = parsedM;
              else {
                const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
                const idx = monthNames.indexOf(rec.month.toLowerCase().trim());
                if (idx !== -1) recMonth = idx;
              }
            }
          }
          const isLastMonth = (recYear === lastCycleYear && recMonth === lastCycleMonthIndex);
          recordPerformerCommission(empEmail, comm, isLastMonth, rec.role || 'Consultant');
        }
      });
    }

    const rankedLastMonthPerformers = Object.values(lastMonthPerformerMap).sort((a, b) => b.totalEarned - a.totalEarned);
    const rankedAllTimePerformers = Object.values(allTimePerformerMap).sort((a, b) => b.totalEarned - a.totalEarned);

    return {
      lastCycleMonthName,
      lastCycleYear,
      lastMonthTopClient,
      allTimeStarClient,
      lastMonthTopPerformer: rankedLastMonthPerformers[0] || null,
      allTimeTopPerformer: rankedAllTimePerformers[0] || null
    };
  }, [financialProjects, salaryHistory, getEmployeeName]);

  // Backwards-compatible aliases
  const starClient = performanceRankings.allTimeStarClient;
  const topPerformers = { topPerformer: performanceRankings.allTimeTopPerformer };

    const renderTimeFilterControls = (idPrefix: string) => {
    const selectedMonthLabel = MONTH_OPTIONS.find(m => m.value === selectedMonth)?.label || "All Months";
    return (
      <div className="flex flex-wrap items-center gap-2">
        {/* Month Dropdown */}
        <div className="flex items-center space-x-1.5 bg-white dark:bg-[#121212] border border-gray-300 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-lg px-2.5 py-1.5 focus-within:border-[#D4AF37] transition-colors shadow-xs">
          <Calendar className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <select
            id={`${idPrefix}-month-select`}
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setProjectsDirectoryPage(1);
            }}
            className="bg-transparent text-xs text-gray-800 dark:text-gray-200 focus:outline-none cursor-pointer pr-1 font-medium"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value} className="bg-white dark:bg-[#1E1E1E] text-gray-800 dark:text-gray-200">
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* Year Dropdown */}
        <div className="flex items-center space-x-1.5 bg-white dark:bg-[#121212] border border-gray-300 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-lg px-2.5 py-1.5 focus-within:border-[#D4AF37] transition-colors shadow-xs">
          <select
            id={`${idPrefix}-year-select`}
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(e.target.value);
              setProjectsDirectoryPage(1);
            }}
            className="bg-transparent text-xs text-gray-800 dark:text-gray-200 focus:outline-none cursor-pointer pr-1 font-medium"
          >
            <option value="all" className="bg-white dark:bg-[#1E1E1E] text-gray-800 dark:text-gray-200">All Years</option>
            {availableYears.map((yr) => (
              <option key={yr} value={String(yr)} className="bg-white dark:bg-[#1E1E1E] text-gray-800 dark:text-gray-200">
                {yr}
              </option>
            ))}
          </select>
        </div>

        {/* Active Filter Indicator & Reset */}
        {(selectedMonth !== "all" || selectedYear !== "all") && (
          <button
            id={`${idPrefix}-reset-btn`}
            onClick={() => {
              setSelectedMonth("all");
              setSelectedYear("all");
              setProjectsDirectoryPage(1);
            }}
            className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-[#252525] transition-colors border border-amber-300 dark:border-amber-500/30 cursor-pointer shadow-xs"
            title={`Showing: ${selectedMonthLabel} ${selectedYear !== "all" ? selectedYear : ""}. Click to clear filter`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        )}
      </div>
    );
  };

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-white dark:bg-[#121212] flex items-center justify-center transition-colors">
        <div className="flex flex-col items-center gap-3">
          <span className="h-8 w-8 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] rounded-full animate-spin" />
          <span className="text-xs text-gray-500 dark:text-gray-400 tracking-wider uppercase">Verifying session...</span>
        </div>
      </div>
    );
  }

  if (authStatus !== 'authorized') {
    return <OwnerLogin onSuccess={() => {}} externalError={authError} externalNotice={authNotice} />;
  }

  // Dual-Role Gateway: If logged in as an Employee, render the dedicated Employee Portal
  if (portalMode === 'employee') {
    const employeeNavItems = [
      { name: 'App Launcher' as const, icon: Compass, isComingSoon: false },
      { name: 'My Design Tasks' as const, icon: Layers, isComingSoon: true },
      { name: 'Performance & Payouts' as const, icon: Banknote, isComingSoon: true },
      { name: 'Engineering Guidelines' as const, icon: FileText, isComingSoon: true },
    ];

    // Compute clean, prestigious role display for employee (strictly avoiding generic "Admin" / "Staff")
    const getEmployeeDisplayRole = (): string => {
      const designation = (executiveProfile?.designation || executiveProfile?.title || '').toString().trim();
      const role = (executiveProfile?.role || executiveProfile?.assignedRole || '').toString().trim();
      const department = (executiveProfile?.department || '').toString().trim();
      const name = (executiveProfile?.name || '').toLowerCase();
      const email = (executiveProfile?.email || '').toLowerCase();

      if (designation && !['employee', 'staff', 'admin', 'user', 'owner', 'staff member'].includes(designation.toLowerCase())) {
        return designation;
      }
      if (email.includes('pratham') || name.includes('pratham') || email.includes('solanke') || email.includes('solanki')) {
        return 'Lead Designer';
      }
      if (department.toLowerCase().includes('design')) {
        return 'Lead Designer';
      }
      if (department.toLowerCase().includes('sales')) {
        return 'Sales Executive';
      }
      if (department.toLowerCase().includes('engineer')) {
        return 'Design Engineer';
      }
      if (role && !['employee', 'staff', 'admin', 'user', 'owner'].includes(role.toLowerCase())) {
        return role.charAt(0).toUpperCase() + role.slice(1);
      }
      return 'Lead Designer';
    };

    const displayRole = getEmployeeDisplayRole();

    return (
      <div className="flex flex-col h-screen overflow-hidden bg-gray-50 dark:bg-[#121212] text-gray-900 dark:text-white transition-colors">
        {/* Compact & Clean Employee Header */}
        <header className="py-2.5 flex items-center justify-between px-4 sm:px-6 bg-white dark:bg-[#1E1E1E] border-b border-gray-200 dark:border-[#333333] shrink-0 z-10 transition-colors shadow-xs">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => {
                if (typeof window !== 'undefined' && window.innerWidth < 768) {
                  setMobileEmployeeSidebarOpen(true);
                } else {
                  setIsEmployeeSidebarCollapsed((prev) => !prev);
                }
              }}
              className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
              title={isEmployeeSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-label="Toggle Navigation Sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <BrandingIcon className="w-8 h-8 sm:w-9 sm:h-9" />
            <div className="flex flex-col">
              <span className="text-base sm:text-lg font-bold text-gray-900 dark:text-white tracking-tight">
                Solarithm Universe
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3">
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-[#D4AF37] hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            {/* Authenticated Employee Profile & Sign Out */}
            <div className="flex items-center gap-2.5 pl-3 border-l border-gray-200 dark:border-[#333333]">
              <div className="hidden sm:flex flex-col text-right">
                <span className="text-xs font-semibold text-gray-900 dark:text-white">
                  {formatIndianName(executiveProfile?.name || 'Solanke Pratham')}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 self-end mt-0.5">
                  {displayRole}
                </span>
              </div>

              <div 
                className="h-8 w-8 rounded-full bg-[#D4AF37] flex items-center justify-center text-black font-bold text-xs shrink-0 shadow-xs uppercase"
                title={executiveProfile?.email || 'Employee'}
              >
                {getFirstName(executiveProfile?.name || 'Pratham').slice(0, 2).toUpperCase()}
              </div>

              <button
                onClick={handleSignOutAndReset}
                className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-rose-500 hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
                title="Sign Out of Universe"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Slide-over Drawer for Employees */}
        {mobileEmployeeSidebarOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div 
              className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
              onClick={() => setMobileEmployeeSidebarOpen(false)}
            />
            <div className="relative flex-1 flex flex-col max-w-xs w-full bg-white dark:bg-[#1E1E1E] border-r border-gray-200 dark:border-[#333333] z-10 shadow-2xl">
              <div className="p-4 flex items-center justify-between border-b border-gray-200 dark:border-[#333333]">
                <div className="flex items-center space-x-2.5">
                  <BrandingIcon className="w-7 h-7" />
                  <span className="font-bold text-sm text-gray-900 dark:text-white">Solarithm Universe</span>
                </div>
                <button 
                  onClick={() => setMobileEmployeeSidebarOpen(false)}
                  className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525]"
                  title="Close Navigation"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
                {employeeNavItems.map((item) => {
                  const isActive = employeeTab === item.name;
                  return (
                    <button
                      key={item.name}
                      onClick={() => {
                        setEmployeeTab(item.name);
                        setMobileEmployeeSidebarOpen(false);
                      }}
                      className={`flex items-center justify-between w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] font-semibold'
                          : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      <div className="flex items-center min-w-0">
                        <item.icon className={`w-4 h-4 mr-3 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                        <span className="truncate">{item.name}</span>
                      </div>
                      {item.isComingSoon && (
                        <span className="px-1.5 py-0.5 text-[9px] font-semibold rounded bg-amber-500/10 text-amber-500 border border-amber-500/20 shrink-0 ml-2">
                          Soon
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        <div className="flex flex-1 overflow-hidden">
          {/* Collapsible Left Navigation Sidebar (w-64 expanded vs w-16 ribbon) */}
          <aside
            className={`bg-white dark:bg-[#1E1E1E] border-r border-gray-200 dark:border-[#333333] hidden md:flex flex-col transition-all duration-200 shrink-0 select-none ${
              isEmployeeSidebarCollapsed ? 'w-16' : 'w-64'
            }`}
          >
            <nav className="flex-1 overflow-y-auto py-4">
              <ul className={`space-y-1.5 ${isEmployeeSidebarCollapsed ? 'px-2' : 'px-3'}`}>
                {employeeNavItems.map((item) => {
                  const isActive = employeeTab === item.name;

                  if (isEmployeeSidebarCollapsed) {
                    return (
                      <li key={item.name} className="relative group">
                        <button
                          onClick={() => setEmployeeTab(item.name)}
                          className={`flex items-center justify-center w-full p-2.5 rounded-xl font-medium text-xs transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#D4AF37]/15 text-[#D4AF37] border-l-2 border-[#D4AF37] shadow-xs'
                              : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
                          }`}
                          title={item.isComingSoon ? `${item.name} (Coming Soon)` : item.name}
                          aria-label={item.name}
                        >
                          <item.icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                        </button>
                        {/* Tooltip on hover */}
                        <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1 bg-gray-900 text-white text-xs font-semibold rounded-md shadow-lg pointer-events-none whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-50 flex items-center gap-1.5">
                          <span>{item.name}</span>
                          {item.isComingSoon && (
                            <span className="text-[10px] text-amber-400 font-normal">(Coming Soon)</span>
                          )}
                        </div>
                      </li>
                    );
                  }

                  return (
                    <li key={item.name}>
                      <button
                        onClick={() => setEmployeeTab(item.name)}
                        className={`flex items-center justify-between w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer text-left ${
                          isActive 
                            ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] shadow-sm font-semibold' 
                            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <div className="flex items-center min-w-0">
                          <item.icon className={`w-4 h-4 mr-3 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                          <span className="truncate">{item.name}</span>
                        </div>
                        {item.isComingSoon && (
                          <span className="px-1.5 py-0.5 text-[9px] font-semibold rounded bg-amber-500/10 text-amber-500 border border-amber-500/20 shrink-0 ml-2">
                            Coming Soon
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </aside>

          {/* Main Content Area */}
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-gray-50 dark:bg-[#121212]">
            <div className="max-w-7xl mx-auto w-full">
              {employeeTab === 'App Launcher' ? (
                <AppLauncherTab
                  currentEmail={executiveProfile?.email}
                  currentRole={executiveProfile?.role || 'employee'}
                  currentDepartment={executiveProfile?.department}
                  currentEmployeeId={executiveProfile?.employeeId || executiveProfile?.id}
                  portalMode="employee"
                />
              ) : (
                <div className="flex flex-col items-center justify-center min-h-[460px] text-center p-8 bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm max-w-xl mx-auto my-8">
                  <div className="w-16 h-16 rounded-2xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37] mb-5 shadow-sm">
                    {employeeTab === 'My Design Tasks' && <Layers className="w-8 h-8" />}
                    {employeeTab === 'Performance & Payouts' && <Banknote className="w-8 h-8" />}
                    {employeeTab === 'Engineering Guidelines' && <FileText className="w-8 h-8" />}
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 uppercase tracking-wider mb-3">
                    Module In Active Development
                  </span>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
                    {employeeTab}
                  </h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mb-6 leading-relaxed">
                    {employeeTab === 'My Design Tasks' &&
                      'Direct synchronization with Designer Studio CAD/SLD production queues and automated deliverable handoffs is launching soon.'}
                    {employeeTab === 'Performance & Payouts' &&
                      'Track project completions, milestone bonuses, and speed metrics directly inside your unified Solarithm Universe profile.'}
                    {employeeTab === 'Engineering Guidelines' &&
                      'Centralized standard operating procedures (SOPs), DISCOM interconnection rules, and solar engineering code references.'}
                  </p>
                  <button
                    onClick={() => setEmployeeTab('App Launcher')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#D4AF37] hover:bg-[#c49f2c] text-black transition-colors cursor-pointer shadow-sm"
                  >
                    <Compass className="w-4 h-4" />
                    <span>Return to App Launcher</span>
                  </button>
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-gray-50 dark:bg-[#121212] text-gray-900 dark:text-white transition-colors">
      {/* Global Header */}
      <header className="py-3 flex items-center justify-between px-4 sm:px-6 bg-white dark:bg-[#1E1E1E] border-b border-gray-200 dark:border-[#333333] shrink-0 z-10 transition-colors shadow-sm">
        <div className="flex items-center space-x-3">
          <button
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                setMobileSidebarOpen(true);
              } else {
                setIsSidebarCollapsed((prev) => !prev);
              }
            }}
            className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
            title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            aria-label="Toggle Navigation Sidebar"
          >
            <Menu className="w-5 h-5" />
          </button>
          <BrandingIcon className="w-8 h-8 sm:w-9 sm:h-9" />
          <div className="flex flex-col hidden sm:flex">
            <span className="text-base sm:text-lg font-bold text-gray-900 dark:text-white tracking-tight">Solarithm Universe</span>
            <span className="text-[10px] sm:text-[11px] text-gray-500 dark:text-gray-400">Executive Project, Financial & Commercial Management Command</span>
          </div>
        </div>

        <div className="flex items-center space-x-2 sm:space-x-3">
          <div className="hidden md:block relative w-64 lg:w-80 mr-2">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <Search className="h-4 w-4 text-gray-400" />
            </div>
            <input
              type="text"
              className="block w-full pl-9 pr-3 py-1.5 border border-gray-300 dark:border-[#333333] rounded-lg text-xs bg-gray-50 dark:bg-[#121212] text-gray-900 dark:text-gray-200 placeholder-gray-400 focus:outline-none focus:border-[#D4AF37] transition-colors"
              placeholder="Search console..."
            />
          </div>
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-[#D4AF37] hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <button 
            onClick={() => setActiveTab('Settings')}
            className={`p-1.5 rounded-lg transition-colors ${activeTab === 'Settings' ? 'text-[#D4AF37] bg-[#D4AF37]/10' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525]'}`}
            title="Global Company Settings"
          >
            <Settings className="w-5 h-5" />
          </button>
          <button className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525] relative">
            <Bell className="w-5 h-5" />
            <span className="absolute top-1 right-1 block h-2 w-2 rounded-full bg-[#D4AF37]"></span>
          </button>

          {/* Authenticated Owner Profile & Sign Out */}
          <div className="flex items-center gap-2.5 pl-3 border-l border-gray-200 dark:border-[#333333]">
            <div className="hidden lg:flex flex-col text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span className="text-xs font-semibold text-gray-900 dark:text-white">
                  {formatIndianName(executiveProfile?.name || 'Owner')}
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30 uppercase tracking-wider flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-[#D4AF37]" />
                  Owner
                </span>
              </div>
              <span className="text-[11px] text-gray-500 dark:text-gray-400 truncate max-w-[160px]">
                {executiveProfile?.email || 'owner@solarithmdesign.com'}
              </span>
            </div>

            <div 
              className="h-8 w-8 rounded-full bg-[#D4AF37] flex items-center justify-center text-black font-bold text-xs shrink-0 shadow-sm uppercase"
              title={executiveProfile?.email || 'Owner'}
            >
              {getFirstName(executiveProfile?.name || 'Owner').slice(0, 2).toUpperCase()}
            </div>

            <button
              onClick={handleSignOutAndReset}
              className="p-1.5 rounded-lg text-gray-500 dark:text-gray-400 hover:text-rose-500 hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors cursor-pointer"
              title="Sign Out of Master Dashboard"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Slide-over Drawer */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative flex-1 flex flex-col max-w-xs w-full bg-white dark:bg-[#1E1E1E] border-r border-gray-200 dark:border-[#333333] z-10 shadow-2xl">
            <div className="p-4 flex items-center justify-between border-b border-gray-200 dark:border-[#333333]">
              <div className="flex items-center space-x-2.5">
                <BrandingIcon className="w-7 h-7" />
                <span className="font-bold text-sm text-gray-900 dark:text-white">Solarithm Universe</span>
              </div>
              <button 
                onClick={() => setMobileSidebarOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525]"
                title="Close Navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
              {stats.map((item) => {
                const isActive = item.name === 'Overview'
                  ? (activeTab === 'Overview' || activeTab === 'Dashboard')
                  : activeTab === item.name;
                return (
                  <button
                    key={item.name}
                    onClick={() => {
                      setActiveTab(item.name);
                      setMobileSidebarOpen(false);
                    }}
                    className={`flex items-center w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] font-semibold'
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    <item.icon className={`w-4 h-4 mr-3 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                    <span className="truncate">{item.name}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 pb-4 border-t border-gray-200 dark:border-[#333333] shrink-0 bg-white dark:bg-[#1E1E1E] relative z-20">
              <button
                onClick={() => {
                  setActiveTab('Settings');
                  setMobileSidebarOpen(false);
                }}
                className={`flex items-center w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer text-left ${
                  activeTab === 'Settings'
                    ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] shadow-sm font-semibold'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Settings className={`w-4 h-4 mr-3 shrink-0 ${activeTab === 'Settings' ? 'text-[#D4AF37]' : ''}`} />
                <span className="truncate">Company Settings</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-1 overflow-hidden">
        {/* Desktop Sidebar (Collapsible: w-64 expanded vs w-16 ribbon) */}
        <aside
          className={`bg-white dark:bg-[#1E1E1E] border-r border-gray-200 dark:border-[#333333] hidden md:flex flex-col transition-all duration-200 shrink-0 select-none ${
            isSidebarCollapsed ? 'w-16' : 'w-64'
          }`}
        >
          <nav className="flex-1 overflow-y-auto py-4">
            <ul className={`space-y-1.5 ${isSidebarCollapsed ? 'px-2' : 'px-3'}`}>
              {stats.map((item) => {
                const isActive = item.name === 'Overview'
                  ? (activeTab === 'Overview' || activeTab === 'Dashboard')
                  : activeTab === item.name;

                if (isSidebarCollapsed) {
                  return (
                    <li key={item.name} className="relative group">
                      <button
                        onClick={() => setActiveTab(item.name)}
                        className={`flex items-center justify-center w-full p-2.5 rounded-xl font-medium text-xs transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#D4AF37]/15 text-[#D4AF37] border-l-2 border-[#D4AF37] shadow-xs'
                            : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
                        }`}
                        title={item.name}
                        aria-label={item.name}
                      >
                        <item.icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                      </button>
                      {/* Tooltip on hover */}
                      <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1 bg-gray-900 text-white text-xs font-semibold rounded-md shadow-lg pointer-events-none whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-50">
                        {item.name}
                      </div>
                    </li>
                  );
                }

                return (
                  <li key={item.name}>
                    <button
                      onClick={() => setActiveTab(item.name)}
                      className={`flex items-center w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer text-left ${
                        isActive 
                          ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] shadow-sm font-semibold' 
                          : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                      }`}
                    >
                      <item.icon className={`w-4 h-4 mr-3 shrink-0 ${isActive ? 'text-[#D4AF37]' : ''}`} />
                      <span className="truncate">{item.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className={`border-t border-gray-200 dark:border-[#333333] shrink-0 bg-white dark:bg-[#1E1E1E] relative z-20 ${isSidebarCollapsed ? 'p-2 pb-3' : 'p-3 pb-3.5'}`}>
            {isSidebarCollapsed ? (
              <div className="relative group">
                <button
                  onClick={() => setActiveTab('Settings')}
                  className={`flex items-center justify-center w-full p-2.5 rounded-xl font-medium text-xs transition-colors cursor-pointer ${
                    activeTab === 'Settings'
                      ? 'bg-[#D4AF37]/15 text-[#D4AF37] border-l-2 border-[#D4AF37]'
                      : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
                  }`}
                  title="Company Settings"
                  aria-label="Company Settings"
                >
                  <Settings className={`w-5 h-5 shrink-0 ${activeTab === 'Settings' ? 'text-[#D4AF37]' : ''}`} />
                </button>
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1 bg-gray-900 text-white text-xs font-semibold rounded-md shadow-lg pointer-events-none whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity z-50">
                  Company Settings
                </div>
              </div>
            ) : (
              <button 
                onClick={() => setActiveTab('Settings')}
                className={`flex items-center w-full px-3 py-2.5 rounded-lg font-medium text-xs transition-colors cursor-pointer text-left ${
                  activeTab === 'Settings' 
                    ? 'bg-gray-100 dark:bg-[#252525] text-gray-900 dark:text-white border-l-2 border-[#D4AF37] shadow-sm font-semibold' 
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#252525]/60 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Settings className={`w-4 h-4 mr-3 shrink-0 ${activeTab === 'Settings' ? 'text-[#D4AF37]' : ''}`} />
                <span className="truncate">Company Settings</span>
              </button>
            )}
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-gray-50 dark:bg-[#121212] transition-colors">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
            {(activeTab === 'Overview' || activeTab === 'Dashboard') && (
              <div className="w-full space-y-8">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div>
                    <h2 className="text-xl font-bold mb-0.5 text-gray-900 dark:text-white">Master Overview</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Financial health, cash flow projections, and project operations summary.</p>
                  </div>
                  {renderTimeFilterControls('dashboard-header')}
                </div>

                {/* Enterprise Financial KPI Cards Grid (UIX-01 Light/Dark Contrast Enforced) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 gap-4">
                  {/* 1. Projects & Clients */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Projects</span>
                      <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
                        <FolderKanban className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="flex items-baseline space-x-2">
                        <span className="text-2xl font-bold text-gray-900 dark:text-white">{financialMetrics.totalProjectsCount}</span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">Projects</span>
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Approved Clients:</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-200">{financialMetrics.totalApprovedClients}</span>
                      </div>
                    </div>
                  </div>

                  {/* 2. Monthly / Selected Period Revenue */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        {selectedMonth !== 'all' ? `${selectedMonthShortName} Revenue` : 'Selected Period Revenue'}
                      </span>
                      <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                        <TrendingUp className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                        {formatCurrency(financialMetrics.periodRevenue)}
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Run Rate:</span>
                        <span className="font-medium text-gray-700 dark:text-gray-300">{financialMetrics.periodRevenue > 0 ? 'Active' : 'No billings'}</span>
                      </div>
                    </div>
                  </div>

                  {/* 3. Yearly Revenue */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        {selectedYear !== 'all' ? `${selectedYear} YTD Revenue` : 'All-Time Revenue'}
                      </span>
                      <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
                        <DollarSign className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono">
                        {formatCurrency(selectedYear !== 'all' ? financialMetrics.yearlyRevenue : financialMetrics.totalRevenueAllTime)}
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>All-Time Total:</span>
                        <span className="font-mono text-gray-700 dark:text-gray-300">{formatCurrency(financialMetrics.totalRevenueAllTime)}</span>
                      </div>
                    </div>
                  </div>

                  {/* 4. Total Expenses with Toggle (Strictly Active Month calculation for M) */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Total Expenses</span>
                      <div className="p-2 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
                        <Receipt className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 font-mono">
                        {formatCurrency(currentExpenseValue.value)}
                      </div>
                      <div className="mt-2 flex items-center space-x-1 border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        {(['monthly', 'quarterly', 'yearly', 'all'] as const).map((period) => (
                          <button
                            key={period}
                            onClick={() => setExpensePeriod(period)}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors uppercase cursor-pointer ${
                              expensePeriod === period
                                ? 'bg-[#D4AF37] text-black font-bold'
                                : 'bg-gray-100 dark:bg-[#121212] text-gray-600 dark:text-gray-400 hover:text-black dark:hover:text-white'
                            }`}
                          >
                            {period === 'monthly' ? 'M' : period === 'quarterly' ? 'Q' : period === 'yearly' ? 'Y' : 'All'}
                          </button>
                        ))}
                        <span className="text-[10px] text-gray-500 ml-auto truncate pl-1 font-medium">{currentExpenseValue.label}</span>
                      </div>
                    </div>
                  </div>

                  {/* 5. Net Profit / Loss */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        {selectedMonth !== 'all' ? `Net Profit (${selectedMonthShortName})` : selectedYear !== 'all' ? `Net Profit (${selectedYear} YTD)` : 'Net Profit (All-Time)'}
                      </span>
                      <div className={`p-2 rounded-lg ${financialMetrics.netProfitPeriod >= 0 ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'}`}>
                        <Scale className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className={`text-2xl font-bold font-mono ${financialMetrics.netProfitPeriod >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {formatCurrency(financialMetrics.netProfitPeriod)}
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Status:</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          financialMetrics.netProfitPeriod >= 0 
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20' 
                            : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20'
                        }`}>
                          {financialMetrics.netProfitPeriod >= 0 ? 'Profitable' : 'Net Loss'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 6. Pending Approvals KPI Card */}
                  <div 
                    onClick={() => setActiveTab('Approvals')}
                    className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37] rounded-xl p-4 transition-all shadow-sm cursor-pointer group"
                    title="Click to view Approvals queue"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 group-hover:text-[#D4AF37] transition-colors">
                        Pending Approvals
                      </span>
                      <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 group-hover:scale-105 transition-transform">
                        <CheckSquare className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="flex items-baseline space-x-2">
                        <span className="text-2xl font-bold text-gray-900 dark:text-white font-mono">
                          {pendingApprovalsCount}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">Items Queued</span>
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Action Required:</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          pendingApprovalsCount > 0 
                            ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20' 
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                        }`}>
                          {pendingApprovalsCount > 0 ? 'Review Pending' : 'All Clear'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 6. Payment Pipeline */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm flex flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Payment Pipeline</span>
                      <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
                        <CreditCard className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="bg-gray-50 dark:bg-[#141414] border border-rose-500/30 rounded-lg px-2 py-1 flex items-center justify-between">
                          <span className="text-[10px] font-medium text-rose-600 dark:text-rose-400">Pending</span>
                          <span className="text-xs font-bold text-gray-900 dark:text-white font-mono">{paymentPipelineMetrics.pending}</span>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#141414] border border-amber-500/30 rounded-lg px-2 py-1 flex items-center justify-between">
                          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">Sent</span>
                          <span className="text-xs font-bold text-gray-900 dark:text-white font-mono">{paymentPipelineMetrics.sent}</span>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#141414] border border-amber-500/30 rounded-lg px-2 py-1 flex items-center justify-between">
                          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">Partial</span>
                          <span className="text-xs font-bold text-gray-900 dark:text-white font-mono">{paymentPipelineMetrics.partiallyPaid}</span>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#141414] border border-[#D4AF37]/40 rounded-lg px-2 py-1 flex items-center justify-between">
                          <span className="text-[10px] font-medium text-[#D4AF37]">Paid</span>
                          <span className="text-xs font-bold text-gray-900 dark:text-white font-mono">{paymentPipelineMetrics.paid}</span>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Total Projects:</span>
                        <span className="font-mono text-gray-800 dark:text-gray-200 font-semibold">{paymentPipelineMetrics.total} Total</span>
                      </div>
                    </div>
                  </div>

                  {/* 7. Avg Cost per Project */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Avg Cost / Project</span>
                      <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
                        <PieChart className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono">
                        {formatCurrency(financialMetrics.avgCostPerProject)}
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Across Projects:</span>
                        <span className="font-mono text-gray-700 dark:text-gray-300">{financialMetrics.totalProjectsCount} Total</span>
                      </div>
                    </div>
                  </div>

                  {/* 8. Outstanding Receivables */}
                  <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 rounded-xl p-4 transition-all shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Outstanding Receivables</span>
                      <div className="p-2 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        <Clock className="w-4 h-4" />
                      </div>
                    </div>
                    <div className="mt-2">
                      <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 font-mono">
                        {formatCurrency(invoiceMetrics.outstandingReceivables)}
                      </div>
                      <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
                        <span>Pending Receivables:</span>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">{invoiceMetrics.outstandingCount} Unpaid</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Master Analytics Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-6">
                  {/* Panel 1: Cash Flow Projection */}
                  <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/40 transition-all lg:col-span-2 flex flex-col justify-between shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                      <div>
                        <div className="flex items-center space-x-2">
                          <LineChart className="w-4 h-4 text-[#D4AF37]" />
                          <h3 className="text-base font-semibold text-gray-900 dark:text-white">Cash Flow Projection</h3>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">12-Month Revenue & Commission Expense Comparison</p>
                      </div>
                      <div className="flex items-center space-x-4 text-xs font-mono">
                        <div className="flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded-sm bg-[#D4AF37] inline-block shadow-sm"></span>
                          <span className="text-gray-600 dark:text-gray-300">Revenue</span>
                        </div>
                        <div className="flex items-center space-x-1.5">
                          <span className="w-3 h-3 rounded-sm bg-[#E57373] inline-block shadow-sm"></span>
                          <span className="text-gray-600 dark:text-gray-300">Expenses</span>
                        </div>
                      </div>
                    </div>

                    <div className="w-full h-72 min-h-[288px] min-w-0 pt-2">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={260}>
                        <AreaChart data={monthlyChartData} margin={{ top: 10, right: 10, left: -15, bottom: 0 }}>
                          <defs>
                            <linearGradient id="colorRevenue" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.4} />
                              <stop offset="95%" stopColor="#D4AF37" stopOpacity={0.0} />
                            </linearGradient>
                            <linearGradient id="colorExpenses" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#E57373" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#E57373" stopOpacity={0.0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={theme === 'dark' ? '#2A2A2A' : '#E5E7EB'} vertical={false} />
                          <XAxis
                            dataKey="name"
                            stroke="#888888"
                            tick={{ fill: theme === 'dark' ? '#888888' : '#6B7280', fontSize: 11 }}
                            tickLine={{ stroke: theme === 'dark' ? '#333333' : '#E5E7EB' }}
                          />
                          <YAxis
                            stroke="#888888"
                            tick={{ fill: theme === 'dark' ? '#888888' : '#6B7280', fontSize: 11 }}
                            tickLine={{ stroke: theme === 'dark' ? '#333333' : '#E5E7EB' }}
                            tickFormatter={(val: number) => {
                              if (val === 0) return '₹0';
                              if (Math.abs(val) >= 10000000) return `₹${(val / 10000000).toFixed(1)}Cr`;
                              if (Math.abs(val) >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
                              if (Math.abs(val) >= 1000) return `₹${(val / 1000).toFixed(0)}k`;
                              return `₹${val}`;
                            }}
                          />
                          <Tooltip
                            content={({ active, payload, label }) => {
                              if (active && payload && payload.length) {
                                const rev = Number(payload[0]?.value || 0);
                                const exp = Number(payload[1]?.value || 0);
                                const margin = rev - exp;
                                return (
                                  <div className="bg-white dark:bg-[#181818] border border-gray-200 dark:border-[#3A3A3A] p-3 rounded-lg shadow-xl text-xs space-y-1.5 font-mono">
                                    <div className="font-bold text-gray-900 dark:text-gray-200 border-b border-gray-100 dark:border-[#2E2E2E] pb-1">
                                      {label} Financials
                                    </div>
                                    <div className="flex justify-between items-center space-x-4 text-[#D4AF37]">
                                      <span>Revenue:</span>
                                      <span className="font-semibold">{formatCurrency(rev)}</span>
                                    </div>
                                    <div className="flex justify-between items-center space-x-4 text-rose-500 dark:text-[#E57373]">
                                      <span>Expenses:</span>
                                      <span className="font-semibold">{formatCurrency(exp)}</span>
                                    </div>
                                    <div className="flex justify-between items-center space-x-4 border-t border-gray-100 dark:border-[#2E2E2E] pt-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                                      <span>Net Margin:</span>
                                      <span>{formatCurrency(margin)}</span>
                                    </div>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="revenue"
                            stroke="#D4AF37"
                            strokeWidth={2.5}
                            fillOpacity={1}
                            fill="url(#colorRevenue)"
                            name="Revenue"
                          />
                          <Area
                            type="monotone"
                            dataKey="expenses"
                            stroke="#E57373"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#colorExpenses)"
                            name="Expenses"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Panel 2: Revenue Breakdown */}
                  <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/40 transition-all flex flex-col justify-between shadow-sm">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center space-x-2">
                          <Receipt className="w-4 h-4 text-[#D4AF37]" />
                          <h3 className="text-base font-semibold text-gray-900 dark:text-white">Revenue Breakdown</h3>
                        </div>
                        <span className="text-[11px] bg-gray-100 dark:bg-[#121212] border border-gray-200 dark:border-[#333333] px-2 py-0.5 rounded-full text-gray-600 dark:text-gray-400 font-mono">
                          Invoice Status
                        </span>
                      </div>

                      <div className="mt-2 p-3.5 rounded-lg bg-gray-50 dark:bg-[#141414] border border-gray-200 dark:border-[#2A2A2A]">
                        <div className="text-[11px] uppercase tracking-wider text-gray-500 dark:text-gray-400 font-semibold">
                          Total Invoiced Revenue
                        </div>
                        <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono mt-1">
                          {formatCurrency(revenueBreakdown.totalRevenue)}
                        </div>
                      </div>

                      {/* Segmented Progress */}
                      {(() => {
                        const total = revenueBreakdown.totalRevenue;
                        const clearedPct = total > 0 ? Math.round((revenueBreakdown.clearedRevenue / total) * 100) : 0;
                        const unclearedPct = total > 0 ? 100 - clearedPct : 0;

                        return (
                          <div className="mt-4 space-y-2">
                            <div className="flex justify-between text-xs font-mono">
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">Cleared: {clearedPct}%</span>
                              <span className="text-amber-600 dark:text-amber-400 font-medium">Uncleared: {unclearedPct}%</span>
                            </div>
                            <div className="w-full h-2.5 bg-gray-200 dark:bg-[#121212] rounded-full overflow-hidden flex border border-gray-300 dark:border-[#2A2A2A]">
                              <div
                                className="bg-emerald-500 h-full transition-all duration-500 rounded-l-full"
                                style={{ width: `${clearedPct}%` }}
                              />
                              <div
                                className="bg-[#D4AF37] h-full transition-all duration-500 rounded-r-full"
                                style={{ width: `${unclearedPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })()}

                      <div className="mt-4 space-y-2">
                        <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-[#181818] border border-gray-200 dark:border-[#2A2A2A] flex items-center justify-between">
                          <div className="flex items-center space-x-2">
                            <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-sm" />
                            <div>
                              <div className="text-xs font-semibold text-gray-800 dark:text-gray-200">Cleared Revenue</div>
                              <div className="text-[11px] text-gray-500 dark:text-gray-400">{revenueBreakdown.paidCount} Paid Invoices</div>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 font-mono">
                              {formatCurrency(revenueBreakdown.clearedRevenue)}
                            </div>
                          </div>
                        </div>

                        <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-[#181818] border border-gray-200 dark:border-[#2A2A2A] flex items-center justify-between">
                          <div className="flex items-center space-x-2">
                            <div className="w-2 h-2 rounded-full bg-amber-500 shadow-sm" />
                            <div>
                              <div className="text-xs font-semibold text-gray-800 dark:text-gray-200">Uncleared Revenue</div>
                              <div className="text-[11px] text-gray-500 dark:text-gray-400">{revenueBreakdown.pendingCount} Pending / Draft</div>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-xs font-bold text-amber-600 dark:text-amber-400 font-mono">
                              {formatCurrency(revenueBreakdown.unclearedRevenue)}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-gray-100 dark:border-[#2A2A2A] flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                      <span>Collection Efficiency:</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400 font-mono">
                        {revenueBreakdown.totalRevenue > 0
                          ? `${Math.round((revenueBreakdown.clearedRevenue / revenueBreakdown.totalRevenue) * 100)}% Collected`
                          : 'No Billings'}
                      </span>
                    </div>
                  </div>

                  {/* Panel 3: Performance Rankings - 4 Dedicated Cards */}
                  <div className="lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {/* Card 1: Top Client (Best of Last Month N-1) */}
                    <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 transition-all shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center space-x-2.5">
                            <div className="p-2 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                              <Trophy className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                                Top Client
                              </span>
                              <h4 className="text-xs text-gray-500 dark:text-gray-400">Best of Last Month ({performanceRankings.lastCycleMonthName})</h4>
                            </div>
                          </div>
                          <span className="text-[10px] bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full text-amber-600 dark:text-amber-400 font-mono font-semibold">
                            Cycle N-1
                          </span>
                        </div>

                        <div className="mt-2">
                          <div className="text-base font-bold text-gray-900 dark:text-white tracking-wide truncate" title={performanceRankings.lastMonthTopClient.name}>
                            {toTitleCase(performanceRankings.lastMonthTopClient.name)}
                          </div>
                          <div className="mt-2 flex items-baseline space-x-2">
                            <span className="text-xl font-bold text-[#D4AF37] font-mono">
                              {formatCurrency(performanceRankings.lastMonthTopClient.revenue)}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">Settled Revenue</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#2A2A2A] flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span>Projects Delivered:</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">
                          {performanceRankings.lastMonthTopClient.projectCount} {performanceRankings.lastMonthTopClient.projectCount === 1 ? 'Project' : 'Projects'}
                        </span>
                      </div>
                    </div>

                    {/* Card 2: All-Time Star Client */}
                    <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 transition-all shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center space-x-2.5">
                            <div className="p-2 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                              <Award className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                                Star Client
                              </span>
                              <h4 className="text-xs text-gray-500 dark:text-gray-400">All-Time Star Account</h4>
                            </div>
                          </div>
                          <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full text-emerald-600 dark:text-emerald-400 font-mono font-semibold">
                            All-Time #1
                          </span>
                        </div>

                        <div className="mt-2">
                          <div className="text-base font-bold text-gray-900 dark:text-white tracking-wide truncate" title={performanceRankings.allTimeStarClient.name}>
                            {toTitleCase(performanceRankings.allTimeStarClient.name)}
                          </div>
                          <div className="mt-2 flex items-baseline space-x-2">
                            <span className="text-xl font-bold text-[#D4AF37] font-mono">
                              {formatCurrency(performanceRankings.allTimeStarClient.revenue)}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">Lifetime Revenue</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#2A2A2A] flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span>Lifetime Projects:</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">
                          {performanceRankings.allTimeStarClient.projectCount} {performanceRankings.allTimeStarClient.projectCount === 1 ? 'Project' : 'Projects'}
                        </span>
                      </div>
                    </div>

                    {/* Card 3: Top Performer (Best of Last Month N-1) */}
                    <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 transition-all shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center space-x-2.5">
                            <div className="p-2 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                              <Star className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                                Top Performer
                              </span>
                              <h4 className="text-xs text-gray-500 dark:text-gray-400">Best of Last Month ({performanceRankings.lastCycleMonthName})</h4>
                            </div>
                          </div>
                          <span className="text-[10px] bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full text-amber-600 dark:text-amber-400 font-mono font-semibold">
                            {performanceRankings.lastMonthTopPerformer?.role || 'Top Earner'}
                          </span>
                        </div>

                        <div className="mt-2">
                          <div className="text-base font-bold text-gray-900 dark:text-white tracking-wide truncate">
                            {performanceRankings.lastMonthTopPerformer ? formatIndianName(performanceRankings.lastMonthTopPerformer.name) : 'No Commissions Logged'}
                          </div>
                          <div className="mt-2 flex items-baseline space-x-2">
                            <span className="text-xl font-bold text-[#D4AF37] font-mono">
                              {formatCurrency(performanceRankings.lastMonthTopPerformer?.totalEarned || 0)}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">Earned in {performanceRankings.lastCycleMonthName}</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#2A2A2A] flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span>Monthly Deliverables:</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">
                          {performanceRankings.lastMonthTopPerformer?.projectCount || 0} Projects
                        </span>
                      </div>
                    </div>

                    {/* Card 4: All-Time Top Performer */}
                    <div className="bg-white dark:bg-[#1E1E1E] rounded-xl p-5 border border-gray-200 dark:border-[#333333] hover:border-[#D4AF37]/60 transition-all shadow-sm flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center space-x-2.5">
                            <div className="p-2 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                              <Crown className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4AF37]">
                                Top Performer
                              </span>
                              <h4 className="text-xs text-gray-500 dark:text-gray-400">All-Time Top Performer</h4>
                            </div>
                          </div>
                          <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full text-emerald-600 dark:text-emerald-400 font-mono font-semibold">
                            {performanceRankings.allTimeTopPerformer?.role || 'Lifetime MVP'}
                          </span>
                        </div>

                        <div className="mt-2">
                          <div className="text-base font-bold text-gray-900 dark:text-white tracking-wide truncate">
                            {performanceRankings.allTimeTopPerformer ? formatIndianName(performanceRankings.allTimeTopPerformer.name) : 'No Commissions Logged'}
                          </div>
                          <div className="mt-2 flex items-baseline space-x-2">
                            <span className="text-xl font-bold text-[#D4AF37] font-mono">
                              {formatCurrency(performanceRankings.allTimeTopPerformer?.totalEarned || 0)}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">Lifetime Payout</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#2A2A2A] flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                        <span>Lifetime Projects:</span>
                        <span className="font-semibold text-gray-800 dark:text-gray-200 font-mono">
                          {performanceRankings.allTimeTopPerformer?.projectCount || 0} Total Projects
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Other Tabs */}
            {(activeTab === 'Approvals' || activeTab.toLowerCase() === 'approvals') && (
              <ApprovalsTab
                currentEmail={ownerProfile?.email || 'connect@solarithmdesign.com'}
                currentRole={ownerProfile?.role || 'Executive Partner'}
                clients={clients || []}
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])}
                users={users || []}
                pricingRules={pricingRules || []}
                onNavigateToProjects={() => setActiveTab('Projects')}
                onNavigateToClients={() => setActiveTab('Clients')}
              />
            )}

            {/* Enterprise Client Management Module */}
            {(activeTab === 'Clients' || activeTab.toLowerCase() === 'clients') && (
              <ClientsTab
                clients={clients || []}
                users={users || []}
                proposals={proposals || []}
                pricingRules={pricingRules || []}
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])}
                onClientUpdated={(updatedClient) => {
                  setClients(prev => prev.map(c => c.id === updatedClient.id ? { ...c, ...updatedClient } : c));
                }}
                currentEmail={executiveProfile?.email}
                currentRole={executiveProfile?.role || 'owner'}
              />
            )}

            {(activeTab === 'Projects' || activeTab.toLowerCase() === 'projects') && (
              <ProjectsDirectory
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])}
                clients={clients || []}
                users={users || []}
                invoices={invoices || []}
                pricingRules={pricingRules || []}
                commissionRules={commissionRules || []}
                onOpenAddProject={() => setIsAddProjectModalOpen(true)}
                onProjectCreated={handleProjectCreated}
                onUpdateProject={handleUpdateProject}
                onDeleteProject={handleDeleteProjectDirectly}
                renderTimeFilterControls={renderTimeFilterControls}
              />
            )}

            {(activeTab === 'Billing' || activeTab.toLowerCase() === 'billing') && (
              <BillingModule 
                clients={clients || []} 
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])} 
                pricingRules={pricingRules || []} 
                users={users || []} 
              />
            )}

            {(activeTab === 'Salary Studio' || activeTab.toLowerCase() === 'salary studio' || activeTab.toLowerCase() === 'salary') && (
              <SalaryStudio 
                users={users || []} 
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])} 
                commissionRules={commissionRules || []}
                invoices={invoices || []}
                clients={clients || []}
                onNavigateToGlobalSettings={() => setActiveTab('Settings')}
              />
            )}

            {(activeTab === 'Commercial Hub' || activeTab.toLowerCase() === 'commercial hub' || activeTab === 'Pricing Rules' || activeTab === 'Proposals') && (
              <CommercialHub
                currentEmail={executiveProfile?.email}
                currentRole={executiveProfile?.role || 'owner'}
                initialSubTab={commercialHubInitialSubTab}
                pricingRules={pricingRules || []}
                commissionRules={commissionRules || []}
                proposals={proposals || []}
                clients={clients || []}
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])}
                onNavigateToBilling={() => setActiveTab('Billing')}
                onNavigateToProjects={() => setActiveTab('Projects')}
              />
            )}

            {/* Consolidated Workforce & Organization Hub (Employees + Departments) */}
            {(activeTab === 'Workforce Hub' || activeTab.toLowerCase() === 'workforce hub' || activeTab === 'Employees' || activeTab.toLowerCase() === 'employees') && (
              <WorkforceHub
                users={users || []}
                setUsers={setUsers}
                clients={clients || []}
                projects={financialProjects.length > 0 ? financialProjects : (projects || [])}
                onNavigateToSalaryStudio={() => setActiveTab('Salary Studio')}
                currentEmail={executiveProfile?.email}
                currentRole={executiveProfile?.role || 'owner'}
              />
            )}

            {/* App Launcher Satellite Portal */}
            {(activeTab === 'App Launcher' || activeTab.toLowerCase() === 'app launcher' || activeTab.toLowerCase() === 'launcher') && (
              <AppLauncherTab
                currentEmail={executiveProfile?.email}
                currentRole={executiveProfile?.role || 'owner'}
                currentDepartment={executiveProfile?.department}
                currentEmployeeId={executiveProfile?.employeeId || executiveProfile?.id}
                onNavigateToRegistry={() => setActiveTab('App Registry')}
                portalMode="executive"
              />
            )}

            {/* App Registry Module */}
            {(activeTab === 'App Registry' || activeTab.toLowerCase() === 'app registry') && (
              <AppRegistryTab
                currentEmail={executiveProfile?.email}
                currentRole={executiveProfile?.role || 'owner'}
                users={users}
              />
            )}

            {(activeTab === 'Settings' || activeTab.toLowerCase() === 'settings' || activeTab === 'Company Settings' || activeTab.toLowerCase() === 'company settings') && (
              <CompanySettingsView onNavigateToBilling={() => setActiveTab('Billing')} />
            )}
          </div>
        </main>
      </div>

      {/* Admin-Grade Add Project Modal */}
      {isAddProjectModalOpen && (
        <AddProjectModal
          isOpen={isAddProjectModalOpen}
          onClose={() => setIsAddProjectModalOpen(false)}
          clients={clients || []}
          pricingRules={pricingRules || []}
          commissionRules={commissionRules || []}
          users={users || []}
          existingProjects={projects || []}
          onProjectCreated={handleProjectCreated}
        />
      )}

      {/* Edit Project Modal */}
      {isEditProjectModalOpen && editingProject && (
        <EditProjectModal
          isOpen={isEditProjectModalOpen}
          project={editingProject}
          clients={clients}
          users={users}
          onClose={() => {
            setIsEditProjectModalOpen(false);
            setEditingProject(null);
          }}
          onSave={handleUpdateProject}
          isSaving={false}
        />
      )}

      {/* Edit Client Modal */}
      {editingClient && (
        <EditClientModal
          isOpen={Boolean(editingClient)}
          client={editingClient}
          users={users}
          pricingRules={pricingRules}
          onClose={() => setEditingClient(null)}
          onClientUpdated={(updatedClient) => {
            setClients((prev) =>
              prev.map((c) => (c.id === updatedClient.id ? { ...c, ...updatedClient } : c))
            );
            setEditingClient(null);
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {projectPendingDeletion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl shadow-2xl w-full max-w-sm overflow-hidden p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2 rounded-full bg-rose-500/10 text-rose-500">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">Delete Project</h3>
            </div>
            <p className="text-xs text-gray-600 dark:text-gray-400 mb-4">
              Are you sure you want to permanently delete <span className="font-semibold text-gray-900 dark:text-white">{toTitleCase(projectPendingDeletion.projectName)}</span>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setProjectPendingDeletion(null)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-600 dark:text-gray-400"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDeleteProject}
                disabled={isDeletingProject}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white"
              >
                {isDeletingProject ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
