'use client';

import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { 
  DepartmentDocument, 
  AppDocument, 
  ClientDocument, 
  EmployeeDocument, 
  ScopeDocument 
} from '@/src/config/schema';

export type CacheKey = 'departments' | 'employees' | 'clients' | 'scopes' | 'apps';

export interface DataCacheTimestamps {
  departments?: number;
  employees?: number;
  clients?: number;
  scopes?: number;
  apps?: number;
}

export interface DataCacheContextType {
  // In-memory data states
  departments: DepartmentDocument[] | null;
  employees: EmployeeDocument[] | null;
  clients: ClientDocument[] | null;
  scopes: ScopeDocument[] | null;
  apps: AppDocument[] | null;

  // Setters
  setCachedDepartments: React.Dispatch<React.SetStateAction<DepartmentDocument[] | null>>;
  setCachedEmployees: React.Dispatch<React.SetStateAction<EmployeeDocument[] | null>>;
  setCachedClients: React.Dispatch<React.SetStateAction<ClientDocument[] | null>>;
  setCachedScopes: React.Dispatch<React.SetStateAction<ScopeDocument[] | null>>;
  setCachedApps: React.Dispatch<React.SetStateAction<AppDocument[] | null>>;

  // Invalidation
  invalidateCache: (key?: CacheKey | 'all') => void;

  // Metadata & Freshness
  lastUpdated: DataCacheTimestamps;
  isCacheStale: (key: CacheKey, maxAgeMs?: number) => boolean;

  // Instant In-Memory Lookup Helpers
  getDepartmentById: (idOrCode: string) => DepartmentDocument | undefined;
  getEmployeeById: (idOrEmail: string) => EmployeeDocument | undefined;
  getClientById: (id: string) => ClientDocument | undefined;
  getScopeById: (idOrName: string) => ScopeDocument | undefined;
  getAppById: (idOrAppId: string) => AppDocument | undefined;
}

const DataCacheContext = createContext<DataCacheContextType | undefined>(undefined);

// Default cache staleness threshold: 5 minutes
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

export interface DataCacheProviderProps {
  children: React.ReactNode;
  initialDepartments?: DepartmentDocument[] | null;
  initialEmployees?: EmployeeDocument[] | null;
  initialClients?: ClientDocument[] | null;
  initialScopes?: ScopeDocument[] | null;
  initialApps?: AppDocument[] | null;
}

export function DataCacheProvider({
  children,
  initialDepartments = null,
  initialEmployees = null,
  initialClients = null,
  initialScopes = null,
  initialApps = null
}: DataCacheProviderProps) {
  const [departments, setDepartmentsState] = useState<DepartmentDocument[] | null>(initialDepartments);
  const [employees, setEmployeesState] = useState<EmployeeDocument[] | null>(initialEmployees);
  const [clients, setClientsState] = useState<ClientDocument[] | null>(initialClients);
  const [scopes, setScopesState] = useState<ScopeDocument[] | null>(initialScopes);
  const [apps, setAppsState] = useState<AppDocument[] | null>(initialApps);

  const [lastUpdated, setLastUpdated] = useState<DataCacheTimestamps>(() => ({
    departments: initialDepartments ? Date.now() : undefined,
    employees: initialEmployees ? Date.now() : undefined,
    clients: initialClients ? Date.now() : undefined,
    scopes: initialScopes ? Date.now() : undefined,
    apps: initialApps ? Date.now() : undefined
  }));

  // Wrapped setters that automatically update timestamp markers
  const setCachedDepartments: React.Dispatch<React.SetStateAction<DepartmentDocument[] | null>> = useCallback((action) => {
    setDepartmentsState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next !== null) {
        setLastUpdated((ts) => ({ ...ts, departments: Date.now() }));
      }
      return next;
    });
  }, []);

  const setCachedEmployees: React.Dispatch<React.SetStateAction<EmployeeDocument[] | null>> = useCallback((action) => {
    setEmployeesState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next !== null) {
        setLastUpdated((ts) => ({ ...ts, employees: Date.now() }));
      }
      return next;
    });
  }, []);

  const setCachedClients: React.Dispatch<React.SetStateAction<ClientDocument[] | null>> = useCallback((action) => {
    setClientsState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next !== null) {
        setLastUpdated((ts) => ({ ...ts, clients: Date.now() }));
      }
      return next;
    });
  }, []);

  const setCachedScopes: React.Dispatch<React.SetStateAction<ScopeDocument[] | null>> = useCallback((action) => {
    setScopesState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next !== null) {
        setLastUpdated((ts) => ({ ...ts, scopes: Date.now() }));
      }
      return next;
    });
  }, []);

  const setCachedApps: React.Dispatch<React.SetStateAction<AppDocument[] | null>> = useCallback((action) => {
    setAppsState((prev) => {
      const next = typeof action === 'function' ? action(prev) : action;
      if (next !== null) {
        setLastUpdated((ts) => ({ ...ts, apps: Date.now() }));
      }
      return next;
    });
  }, []);

  // Invalidate specific cache item or everything
  const invalidateCache = useCallback((key?: CacheKey | 'all') => {
    if (!key || key === 'all') {
      setDepartmentsState(null);
      setEmployeesState(null);
      setClientsState(null);
      setScopesState(null);
      setAppsState(null);
      setLastUpdated({});
      return;
    }

    switch (key) {
      case 'departments':
        setDepartmentsState(null);
        setLastUpdated((ts) => {
          const clone = { ...ts };
          delete clone.departments;
          return clone;
        });
        break;
      case 'employees':
        setEmployeesState(null);
        setLastUpdated((ts) => {
          const clone = { ...ts };
          delete clone.employees;
          return clone;
        });
        break;
      case 'clients':
        setClientsState(null);
        setLastUpdated((ts) => {
          const clone = { ...ts };
          delete clone.clients;
          return clone;
        });
        break;
      case 'scopes':
        setScopesState(null);
        setLastUpdated((ts) => {
          const clone = { ...ts };
          delete clone.scopes;
          return clone;
        });
        break;
      case 'apps':
        setAppsState(null);
        setLastUpdated((ts) => {
          const clone = { ...ts };
          delete clone.apps;
          return clone;
        });
        break;
    }
  }, []);

  // Staleness check
  const isCacheStale = useCallback((key: CacheKey, maxAgeMs = DEFAULT_CACHE_TTL_MS): boolean => {
    const timestamp = lastUpdated[key];
    if (!timestamp) return true;
    return Date.now() - timestamp > maxAgeMs;
  }, [lastUpdated]);

  // Fast In-Memory Lookups
  const getDepartmentById = useCallback((idOrCode: string): DepartmentDocument | undefined => {
    if (!departments || !idOrCode) return undefined;
    const search = idOrCode.toLowerCase().trim();
    return departments.find((d) => 
      (d.id && d.id.toLowerCase() === search) || 
      (d.code && d.code.toLowerCase() === search) ||
      (d.name && d.name.toLowerCase() === search)
    );
  }, [departments]);

  const getEmployeeById = useCallback((idOrEmail: string): EmployeeDocument | undefined => {
    if (!employees || !idOrEmail) return undefined;
    const search = idOrEmail.toLowerCase().trim();
    return employees.find((e) => 
      (e.id && e.id.toLowerCase() === search) ||
      (e.email && e.email.toLowerCase() === search) ||
      (e.employeeId && e.employeeId.toLowerCase() === search) ||
      (e.empId && e.empId.toLowerCase() === search)
    );
  }, [employees]);

  const getClientById = useCallback((id: string): ClientDocument | undefined => {
    if (!clients || !id) return undefined;
    const search = id.toLowerCase().trim();
    return clients.find((c) => 
      (c.id && c.id.toLowerCase() === search) ||
      (c.companyName && c.companyName.toLowerCase() === search)
    );
  }, [clients]);

  const getScopeById = useCallback((idOrName: string): ScopeDocument | undefined => {
    if (!scopes || !idOrName) return undefined;
    const search = idOrName.toLowerCase().trim();
    return scopes.find((s) => 
      (s.id && s.id.toLowerCase() === search) ||
      (s.name && s.name.toLowerCase() === search)
    );
  }, [scopes]);

  const getAppById = useCallback((idOrAppId: string): AppDocument | undefined => {
    if (!apps || !idOrAppId) return undefined;
    const search = idOrAppId.toLowerCase().trim();
    return apps.find((a) => 
      (a.id && a.id.toLowerCase() === search) ||
      (a.appId && a.appId.toLowerCase() === search) ||
      (a.appName && a.appName.toLowerCase() === search)
    );
  }, [apps]);

  const value = useMemo<DataCacheContextType>(() => ({
    departments,
    employees,
    clients,
    scopes,
    apps,
    setCachedDepartments,
    setCachedEmployees,
    setCachedClients,
    setCachedScopes,
    setCachedApps,
    invalidateCache,
    lastUpdated,
    isCacheStale,
    getDepartmentById,
    getEmployeeById,
    getClientById,
    getScopeById,
    getAppById
  }), [
    departments,
    employees,
    clients,
    scopes,
    apps,
    setCachedDepartments,
    setCachedEmployees,
    setCachedClients,
    setCachedScopes,
    setCachedApps,
    invalidateCache,
    lastUpdated,
    isCacheStale,
    getDepartmentById,
    getEmployeeById,
    getClientById,
    getScopeById,
    getAppById
  ]);

  return (
    <DataCacheContext.Provider value={value}>
      {children}
    </DataCacheContext.Provider>
  );
}

export function useDataCache(): DataCacheContextType {
  const context = useContext(DataCacheContext);
  if (!context) {
    throw new Error('useDataCache must be used within a DataCacheProvider');
  }
  return context;
}
