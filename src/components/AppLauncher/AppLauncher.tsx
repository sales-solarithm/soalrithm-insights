'use client';

import React, { useState, useMemo, useRef, useCallback } from 'react';
import {
  Compass,
  ExternalLink,
  Search,
  Sparkles,
  AppWindow,
  ShieldCheck,
  CheckCircle2,
  Lock,
  ArrowRight,
  Layers,
  Zap,
  Globe,
  Plus,
  X,
  RotateCcw,
  Maximize2,
  Minimize2,
  ChevronRight,
  Shield,
  LayoutGrid,
  Info
} from 'lucide-react';
import { useDataCache } from '@/src/components/DataCacheContext';
import { AppDocument } from '@/src/config/schema';

export interface BrowserTab {
  id: string;
  appId: string;
  title: string;
  url: string;
  category?: string;
  icon?: string;
  iframeKey: number;
}

interface AppLauncherProps {
  currentEmail?: string | null;
  currentRole?: string;
  currentDepartment?: string;
  currentEmployeeId?: string;
  onNavigateToRegistry?: () => void;
  portalMode?: 'executive' | 'employee';
}

export default function AppLauncher({
  currentEmail = '',
  currentRole = 'owner',
  currentDepartment = '',
  currentEmployeeId = '',
  onNavigateToRegistry,
  portalMode = 'executive'
}: AppLauncherProps) {
  const { cachedApps } = useDataCache();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [openTabs, setOpenTabs] = useState<BrowserTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [iframeLoading, setIframeLoading] = useState<Record<string, boolean>>({});

  const isOwner = currentRole.toLowerCase().trim() === 'owner' || portalMode === 'executive';

  // Format and normalize registered apps from cache
  const allApps: AppDocument[] = useMemo(() => {
    return (cachedApps || []).map((app: any) => ({
      id: app.id || app.appId,
      appName: app.appName || app.name || 'Solarithm Tool',
      appId: app.appId || app.id || 'tool',
      url: app.url || '#',
      description: app.description || 'Enterprise satellite application for Solarithm Universe.',
      status: app.status || (app.active !== false ? 'active' : 'inactive'),
      category: app.category || 'Engineering',
      allowedRoles: Array.isArray(app.allowedRoles) ? app.allowedRoles : ['owner', 'admin', 'designer', 'sales'],
      allowedEmployees: Array.isArray(app.allowedEmployees) ? app.allowedEmployees : [],
      createdAt: app.createdAt || new Date().toISOString()
    }));
  }, [cachedApps]);

  // Evaluate permission for an app based on role, department, and employee ID
  const isAppPermitted = useCallback((app: AppDocument): boolean => {
    if (isOwner) return true;
    if (app.status !== 'active') return false;

    const cleanEmail = (currentEmail || '').toLowerCase().trim();
    const cleanRole = (currentRole || '').toLowerCase().trim();
    const cleanDept = (currentDepartment || '').toLowerCase().trim();
    const cleanEmpId = (currentEmployeeId || '').toLowerCase().trim();

    // Check individual employee whitelist
    if (app.allowedEmployees && app.allowedEmployees.length > 0) {
      const matchEmp = app.allowedEmployees.some((entry: string) => {
        const c = entry.toLowerCase().trim();
        return c === cleanEmail || c === cleanEmpId;
      });
      if (matchEmp) return true;
    }

    // Check roles and departments
    if (app.allowedRoles && app.allowedRoles.length > 0) {
      const matchRole = app.allowedRoles.some((r: string) => {
        const c = r.toLowerCase().trim();
        return (
          c === 'all' ||
          c === 'employee' ||
          c === 'staff' ||
          c === cleanRole ||
          c === cleanDept ||
          (cleanDept && c.includes(cleanDept)) ||
          (cleanRole && c.includes(cleanRole))
        );
      });
      if (matchRole) return true;
    }

    // If no roles specified, accessible to staff by default
    if (!app.allowedRoles || app.allowedRoles.length === 0) {
      return true;
    }

    return false;
  }, [isOwner, currentEmail, currentRole, currentDepartment, currentEmployeeId]);

  // Filter apps list based on user access and search keywords
  const visibleApps = useMemo(() => {
    return allApps.filter((app) => {
      // In employee mode, completely hide apps the employee has no permission for
      if (!isOwner && !isAppPermitted(app)) {
        return false;
      }

      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        app.appName.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        (app.category && app.category.toLowerCase().includes(q));

      const matchesCat =
        selectedCategory === 'all' ||
        (app.category && app.category.toLowerCase() === selectedCategory.toLowerCase());

      return matchesSearch && matchesCat;
    });
  }, [allApps, isOwner, isAppPermitted, searchQuery, selectedCategory]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    visibleApps.forEach((a) => {
      if (a.category) set.add(a.category);
    });
    return ['all', ...Array.from(set)];
  }, [visibleApps]);

  // Open an application in a Chrome-style tab
  const handleOpenInTab = (app: AppDocument) => {
    if (!app.url || app.url === '#') return;

    // If tab is already open, simply switch to it
    const existingIndex = openTabs.findIndex((t) => t.appId === app.appId);
    if (existingIndex >= 0) {
      setActiveTabId(openTabs[existingIndex].id);
      return;
    }

    // Otherwise, create new tab
    const newTab: BrowserTab = {
      id: `tab-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      appId: app.appId,
      title: app.appName,
      url: app.url,
      category: app.category,
      iframeKey: 1
    };

    setOpenTabs((prev) => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setIframeLoading((prev) => ({ ...prev, [newTab.id]: true }));
  };

  // Close an active or background tab
  const handleCloseTab = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t.id !== tabId);
    setOpenTabs(remaining);

    if (activeTabId === tabId) {
      if (remaining.length > 0) {
        setActiveTabId(remaining[remaining.length - 1].id);
      } else {
        setActiveTabId(null); // Return to Catalog Grid
      }
    }
  };

  // Reload current iframe
  const handleReloadCurrentTab = () => {
    if (!activeTabId) return;
    setOpenTabs((prev) =>
      prev.map((t) => (t.id === activeTabId ? { ...t, iframeKey: t.iframeKey + 1 } : t))
    );
    setIframeLoading((prev) => ({ ...prev, [activeTabId]: true }));
  };

  // Pop out tab in dedicated external browser window
  const handlePopOutCurrentTab = (url?: string) => {
    const targetUrl = url || openTabs.find((t) => t.id === activeTabId)?.url;
    if (!targetUrl || targetUrl === '#') return;
    try {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    } catch {
      // fallback
    }
  };

  const activeTab = useMemo(() => {
    return openTabs.find((t) => t.id === activeTabId) || null;
  }, [openTabs, activeTabId]);

  return (
    <div
      className={`w-full flex flex-col transition-all duration-200 ${
        isFullscreen
          ? 'fixed inset-0 z-50 bg-white dark:bg-[#121212] p-2'
          : 'space-y-4'
      }`}
    >
      {/* 1. Chrome-Style Browser Tab Strip */}
      <div className="bg-gray-100 dark:bg-[#16181D] border border-gray-200 dark:border-[#262A33] rounded-t-2xl px-2 pt-2 flex items-center justify-between gap-2 overflow-x-auto select-none shadow-xs">
        {/* Left Tabs List */}
        <div className="flex items-center space-x-1.5 flex-1 min-w-0 overflow-x-auto scrollbar-none py-0.5">
          {/* App Catalog / Launchpad Tab */}
          <button
            onClick={() => setActiveTabId(null)}
            className={`flex items-center space-x-2 px-3.5 py-2 rounded-t-xl text-xs font-semibold transition-all shrink-0 cursor-pointer ${
              activeTabId === null
                ? 'bg-white dark:bg-[#1E232A] text-gray-900 dark:text-white shadow-sm border-t-2 border-[#D4AF37]'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200/60 dark:hover:bg-[#20252E]'
            }`}
          >
            <LayoutGrid className="w-4 h-4 text-[#D4AF37]" />
            <span>Launchpad Catalog</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-gray-200 dark:bg-[#2C323D] text-gray-700 dark:text-gray-300">
              {visibleApps.length}
            </span>
          </button>

          {/* Open App Tabs */}
          {openTabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => setActiveTabId(tab.id)}
                className={`group flex items-center space-x-2 px-3.5 py-2 rounded-t-xl text-xs font-medium transition-all shrink-0 cursor-pointer max-w-[200px] sm:max-w-[240px] border-t-2 ${
                  isActive
                    ? 'bg-white dark:bg-[#1E232A] text-gray-900 dark:text-white shadow-sm border-[#D4AF37]'
                    : 'bg-gray-200/40 dark:bg-[#181B22] text-gray-600 dark:text-gray-400 hover:bg-gray-200/80 dark:hover:bg-[#20252E] border-transparent'
                }`}
                title={tab.title}
              >
                <div className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 text-[#D4AF37]">
                  <Zap className="w-3.5 h-3.5" />
                </div>
                <span className="truncate flex-1 font-semibold">{tab.title}</span>
                <button
                  type="button"
                  onClick={(e) => handleCloseTab(e, tab.id)}
                  className="p-1 rounded-md text-gray-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                  title="Close Tab"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}

          {/* New Tab Button (+) */}
          <button
            onClick={() => setActiveTabId(null)}
            className="p-2 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#20252E] transition-colors shrink-0 cursor-pointer"
            title="Open App Catalog (New Tab)"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Right Tab Strip Controls (Active Tab Actions) */}
        {activeTab && (
          <div className="flex items-center space-x-1 shrink-0 pb-1.5 pr-1">
            <button
              onClick={handleReloadCurrentTab}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#252A35] transition-colors cursor-pointer"
              title="Reload Frame"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={() => handlePopOutCurrentTab()}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#252A35] transition-colors cursor-pointer"
              title="Open in Dedicated Window"
            >
              <ExternalLink className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#252A35] transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Browser'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        )}
      </div>

      {/* 2. TAB CONTENT VIEW */}
      {activeTabId === null ? (
        /* ================= LAUNCHPAD CATALOG VIEW ================= */
        <div className="space-y-5 animate-fade-in">
          {/* Streamlined Launchpad Control Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-[#1A1D24] border border-gray-200 dark:border-[#2A2F3A] rounded-xl px-3.5 py-2.5 shadow-sm transition-colors">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search satellite tools..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-1.5 bg-gray-50 dark:bg-[#121418] border border-gray-200 dark:border-[#333844] rounded-lg text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:border-[#D4AF37] transition-colors"
              />
            </div>

            <div className="flex items-center space-x-1.5 overflow-x-auto py-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap capitalize cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-[#D4AF37] text-black font-semibold shadow-xs'
                      : 'bg-gray-100 dark:bg-[#1F232B] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {cat === 'all' ? 'All Applications' : cat}
                </button>
              ))}

              {isOwner && onNavigateToRegistry && (
                <button
                  onClick={onNavigateToRegistry}
                  className="ml-2 flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-[#1F232B] hover:bg-gray-200 dark:hover:bg-[#282E39] text-gray-700 dark:text-gray-300 text-xs font-semibold border border-gray-200 dark:border-[#333844] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <AppWindow className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Registry</span>
                </button>
              )}
            </div>
          </div>

          {/* Apps Cards Grid */}
          {visibleApps.length === 0 ? (
            <div className="bg-white dark:bg-[#1A1D24] border border-gray-200 dark:border-[#2A2F3A] rounded-xl p-8 text-center shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/20 flex items-center justify-center mx-auto mb-2.5 text-[#D4AF37]">
                <Compass className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-1">
                No Satellite Applications Assigned
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 max-w-sm mx-auto mb-3.5">
                {searchQuery
                  ? 'No tools match your active filter keywords. Try searching for a different keyword.'
                  : 'No satellite tools have been assigned to your department yet. You can refresh the catalog or launch Solarithm Flow.'}
              </p>
              <div className="flex items-center justify-center gap-2">
                <button
                  onClick={() => setSearchQuery('')}
                  className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-[#252A35] hover:bg-gray-200 dark:hover:bg-[#2D3342] text-gray-800 dark:text-gray-200 text-xs font-semibold border border-gray-300 dark:border-[#333844] transition-colors cursor-pointer"
                >
                  Refresh Catalog
                </button>
                <button
                  onClick={() => {
                    handleOpenInTab({
                      id: 'flow-entry',
                      appId: 'flow-entry',
                      appName: 'Solarithm Flow',
                      url: 'https://ais-dev-oad4b6k6i3m7ztfudizu5q-812710750570.asia-southeast1.run.app',
                      description: 'Project Entry & Workflow Management',
                      status: 'active',
                      allowedRoles: ['all'],
                      allowedEmployees: [],
                      createdAt: new Date().toISOString()
                    });
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-xs transition-colors shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5 text-black" />
                  <span>Launch Solarithm Flow</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleApps.map((app) => (
                <div
                  key={app.id}
                  className="bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] hover:border-[#D4AF37]/50 rounded-2xl p-5 shadow-sm transition-all flex flex-col justify-between group"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center space-x-3">
                        <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-[#222226] border border-gray-200 dark:border-[#333338] flex items-center justify-center text-[#D4AF37] group-hover:border-[#D4AF37]/40 transition-colors">
                          <Zap className="w-5 h-5 text-[#D4AF37]" />
                        </div>
                        <div>
                          <h3 className="font-bold text-sm text-gray-900 dark:text-white group-hover:text-[#D4AF37] transition-colors">
                            {app.appName}
                          </h3>
                          <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">
                            {app.category}
                          </span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
                        Active
                      </span>
                    </div>

                    <p className="text-xs text-gray-600 dark:text-gray-400 line-clamp-3 mb-4 leading-relaxed">
                      {app.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-gray-100 dark:border-[#242428] flex items-center justify-between gap-2">
                    <button
                      onClick={() => handlePopOutCurrentTab(app.url)}
                      disabled={!app.url || app.url === '#'}
                      className="p-2 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#222222] transition-colors"
                      title="Open in New Window"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>

                    <button
                      onClick={() => handleOpenInTab(app)}
                      disabled={!app.url || app.url === '#'}
                      className={`inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        app.url && app.url !== '#'
                          ? 'bg-[#D4AF37] hover:bg-[#e5be3e] text-black shadow-sm'
                          : 'bg-gray-100 dark:bg-[#222222] text-gray-400 cursor-not-allowed'
                      }`}
                    >
                      <span>Open in In-App Tab</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* ================= EMBEDDED IFRAME BROWSER TAB VIEW ================= */
        <div className="flex-1 flex flex-col bg-white dark:bg-[#1A1D24] border border-gray-200 dark:border-[#262A33] rounded-b-2xl shadow-sm overflow-hidden min-h-[500px]">
          {/* Browser Address / Security Toolbar */}
          <div className="px-4 py-2.5 bg-gray-50 dark:bg-[#14171E] border-b border-gray-200 dark:border-[#262A33] flex items-center justify-between gap-3">
            <div className="flex items-center space-x-2 flex-1 min-w-0">
              <span className="p-1 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
              <div className="flex items-center space-x-2 bg-white dark:bg-[#1F232B] border border-gray-200 dark:border-[#2E3440] px-3 py-1 rounded-lg flex-1 min-w-0">
                <span className="text-[11px] font-semibold text-gray-800 dark:text-gray-200 shrink-0">
                  {activeTab.title}
                </span>
                <span className="text-gray-400 dark:text-gray-600">·</span>
                <span className="text-[11px] font-mono text-gray-500 dark:text-gray-400 truncate">
                  {activeTab.url}
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              <button
                onClick={() => handlePopOutCurrentTab()}
                className="flex items-center space-x-1.5 px-3 py-1 rounded-lg bg-gray-100 dark:bg-[#222630] hover:bg-gray-200 dark:hover:bg-[#2B303D] text-gray-700 dark:text-gray-300 text-xs font-medium transition-colors cursor-pointer"
                title="Pop out into a new window"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span className="hidden sm:inline">Pop Out</span>
              </button>
            </div>
          </div>

          {/* Iframe Container */}
          <div className="relative flex-1 w-full bg-white dark:bg-[#101216] min-h-[550px] h-[calc(100vh-220px)] overflow-hidden">
            {iframeLoading[activeTab.id] && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/80 dark:bg-[#121212]/80 backdrop-blur-xs">
                <span className="h-8 w-8 border-2 border-[#D4AF37]/30 border-t-[#D4AF37] rounded-full animate-spin mb-3" />
                <span className="text-xs text-gray-600 dark:text-gray-300 font-medium">
                  Connecting to {activeTab.title}...
                </span>
              </div>
            )}

            <iframe
              key={activeTab.iframeKey}
              src={activeTab.url}
              title={activeTab.title}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
              allow="camera; microphone; geolocation; clipboard-read; clipboard-write; fullscreen"
              className="w-full h-full border-0"
              onLoad={() => {
                setIframeLoading((prev) => ({ ...prev, [activeTab.id]: false }));
              }}
            />

            {/* Bottom Fallback Notice for Framing Restrictions */}
            <div className="absolute bottom-2 right-2 z-10 max-w-sm bg-white/95 dark:bg-[#1E232A]/95 border border-gray-200 dark:border-[#333842] shadow-lg rounded-xl p-2.5 text-[11px] text-gray-600 dark:text-gray-300 flex items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 truncate">
                <Info className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span className="truncate">Blank or blocked screen?</span>
              </div>
              <button
                onClick={() => handlePopOutCurrentTab()}
                className="font-bold text-[#D4AF37] hover:underline shrink-0 cursor-pointer"
              >
                Open in New Window
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
