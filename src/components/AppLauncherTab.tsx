'use client';

import React, { useState, useMemo } from 'react';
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
  Globe
} from 'lucide-react';
import { useDataCache } from '@/src/components/DataCacheContext';
import { AppDocument } from '@/src/config/schema';

interface AppLauncherTabProps {
  currentEmail?: string | null;
  currentRole?: string;
  onNavigateToRegistry?: () => void;
}

export default function AppLauncherTab({
  currentEmail,
  currentRole = 'owner',
  onNavigateToRegistry
}: AppLauncherTabProps) {
  const { cachedApps } = useDataCache();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  // Filter apps
  const apps = useMemo(() => {
    return (cachedApps || []).map((app: any) => ({
      id: app.id || app.appId,
      appName: app.appName || app.name || 'Solarithm Tool',
      appId: app.appId || app.id || 'tool',
      url: app.url || '#',
      description: app.description || 'Enterprise satellite application for Solarithm Universe.',
      status: app.status || (app.active !== false ? 'active' : 'inactive'),
      category: app.category || 'Engineering',
      allowedRoles: app.allowedRoles || ['owner', 'admin', 'designer', 'sales'],
      allowedEmployees: app.allowedEmployees || []
    }));
  }, [cachedApps]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    apps.forEach((a) => {
      if (a.category) set.add(a.category);
    });
    return ['all', ...Array.from(set)];
  }, [apps]);

  const filteredApps = useMemo(() => {
    return apps.filter((app) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        app.appName.toLowerCase().includes(q) ||
        app.description.toLowerCase().includes(q) ||
        app.category.toLowerCase().includes(q);

      const matchesCat = selectedCategory === 'all' || app.category.toLowerCase() === selectedCategory.toLowerCase();

      return matchesSearch && matchesCat;
    });
  }, [apps, searchQuery, selectedCategory]);

  const handleLaunch = (url: string) => {
    if (!url || url === '#') return;
    try {
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch {
      // fallback
    }
  };

  return (
    <div className="space-y-6 w-full animate-fade-in">
      {/* Top Hero Banner */}
      <div className="bg-white dark:bg-gradient-to-r dark:from-[#18181b] dark:via-[#161616] dark:to-[#121212] border border-gray-200 dark:border-[#27272a] rounded-2xl p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors">
        <div>
          <div className="flex items-center space-x-2 mb-1.5">
            <span className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Compass className="w-5 h-5" />
            </span>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
              App Launcher
            </h1>
          </div>
          <p className="text-xs md:text-sm text-gray-600 dark:text-gray-400 max-w-2xl">
            Single-sign-on launchpad and centralized gateway for Solarithm satellite tools, design engines, and specialized solar calculators.
          </p>
        </div>

        {onNavigateToRegistry && (
          <button
            onClick={onNavigateToRegistry}
            className="flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-[#242424] hover:bg-gray-200 dark:hover:bg-[#2c2c2c] text-gray-800 dark:text-gray-200 text-xs font-semibold border border-gray-300 dark:border-[#383838] transition-colors whitespace-nowrap self-start md:self-auto"
          >
            <AppWindow className="w-4 h-4 text-[#D4AF37]" />
            <span>Manage Registry</span>
          </button>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] rounded-xl p-3 shadow-sm transition-colors">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Search satellite tools by name, category, or capability..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-gray-50 dark:bg-[#1f1f23] border border-gray-200 dark:border-[#333338] rounded-lg text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] transition-colors"
          />
        </div>

        {/* Categories */}
        <div className="flex items-center space-x-1.5 overflow-x-auto py-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap capitalize ${
                selectedCategory === cat
                  ? 'bg-[#D4AF37] text-black font-semibold shadow-sm'
                  : 'bg-gray-100 dark:bg-[#1f1f23] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {cat === 'all' ? 'All Applications' : cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grid of Launcher Cards */}
      {filteredApps.length === 0 ? (
        <div className="bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#27272a] rounded-2xl p-12 text-center shadow-sm">
          <div className="w-12 h-12 rounded-2xl bg-[#D4AF37]/10 border border-[#D4AF37]/20 flex items-center justify-center mx-auto mb-3 text-[#D4AF37]">
            <Compass className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1">
            No Satellite Applications Found
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto mb-4">
            {searchQuery
              ? 'No tools match your active filter keywords. Try searching for a different service name.'
              : 'Register your first internal design engine, proposal generator, or solar CAD extension to populate the executive launchpad.'}
          </p>
          {onNavigateToRegistry && (
            <button
              onClick={onNavigateToRegistry}
              className="px-4 py-2 rounded-xl bg-[#D4AF37] text-black font-bold text-xs hover:bg-[#e5be3e] transition-colors inline-flex items-center space-x-1.5"
            >
              <AppWindow className="w-4 h-4 text-black" />
              <span>Register Satellite App</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredApps.map((app) => (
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

              <div className="pt-3 border-t border-gray-100 dark:border-[#242428] flex items-center justify-between">
                <div className="flex items-center space-x-1.5 text-[10px] text-gray-500 font-mono">
                  <ShieldCheck className="w-3.5 h-3.5 text-gray-400" />
                  <span>Authorized</span>
                </div>

                <button
                  onClick={() => handleLaunch(app.url)}
                  disabled={!app.url || app.url === '#'}
                  className={`inline-flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    app.url && app.url !== '#'
                      ? 'bg-[#D4AF37] hover:bg-[#e5be3e] text-black shadow-sm'
                      : 'bg-gray-100 dark:bg-[#222222] text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <span>Launch Tool</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
