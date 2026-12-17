'use client';

import React, { useState, useEffect } from 'react';
import { 
  Calculator, 
  Users, 
  Package, 
  Layers, 
  Briefcase,
  Coins,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import ClientPricingMatrix from './ClientPricingMatrix';
import CommissionMatrix from './CommissionMatrix';
import PackagePlansMatrix from './PackagePlansMatrix';
import ScopeOfWorkManager from './ScopeOfWorkManager';
import ProposalManager from './ProposalManager';

export type CommercialSubTab = 
  | 'pricing' 
  | 'commissions' 
  | 'packages' 
  | 'scopes' 
  | 'proposals';

export interface CommercialHubProps {
  initialSubTab?: string;
  currentEmail?: string;
  currentRole?: string;
  pricingRules?: any[];
  commissionRules?: any[];
  proposals?: any[];
  clients?: any[];
  projects?: any[];
  onNavigateToProjects?: () => void;
  onNavigateToBilling?: () => void;
}

export function CommercialHub({
  initialSubTab = 'client-pricing',
  currentEmail,
  currentRole = 'owner',
  pricingRules = [],
  commissionRules = [],
  proposals = [],
  clients = [],
  projects = [],
  onNavigateToProjects,
  onNavigateToBilling
}: CommercialHubProps) {
  const normalizeSubTab = (tabStr?: string): CommercialSubTab => {
    const s = String(tabStr || '').toLowerCase().trim();
    if (s === 'client-pricing' || s === 'pricing' || s === 'price-engine' || s === 'rates') return 'pricing';
    if (s === 'commissions' || s === 'commission' || s === 'incentives') return 'commissions';
    if (s === 'packages' || s === 'package-plans' || s === 'retainers') return 'packages';
    if (s === 'scopes' || s === 'scope' || s === 'scope-of-work') return 'scopes';
    if (s === 'proposals' || s === 'proposal') return 'proposals';
    return 'pricing';
  };

  const [activeSubTab, setActiveSubTab] = useState<CommercialSubTab>(() => normalizeSubTab(initialSubTab));

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(normalizeSubTab(initialSubTab));
    }
  }, [initialSubTab]);

  const subTabs = [
    {
      id: 'pricing' as const,
      label: 'Client Pricing Matrix',
      icon: Calculator,
      description: '12-Slab deliverable billing rates across pricing categories (T1-T7k)'
    },
    {
      id: 'commissions' as const,
      label: 'Employee Commission Matrix',
      icon: Users,
      description: 'Designer & Sales capacity-based project incentives and payout caps'
    },
    {
      id: 'packages' as const,
      label: 'Package Plans & Retainers',
      icon: Package,
      description: '100-300 PPM monthly quota retainer plans for 1, 3, and 6 months'
    },
    {
      id: 'scopes' as const,
      label: 'Scope of Work Catalog',
      icon: Layers,
      description: 'Taxonomy manager for engineering deliverable scopes and sub-tiers'
    },
    {
      id: 'proposals' as const,
      label: 'Proposals Directory',
      icon: Briefcase,
      description: 'Commercial proposal references linked to Price Engine tiers'
    }
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Executive Module Header */}
      <div className="bg-white dark:bg-[#1E1E1E] p-6 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center space-x-3.5">
            <div className="h-12 w-12 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center shrink-0 shadow-sm text-[#D4AF37]">
              <Coins className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-gray-900 dark:text-white">
                  Commercial Hub
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                  Solarithm Universe
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-2xl">
                Unified pricing matrix, employee commission tiers, retainer packages, engineering scopes, and proposal links
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onNavigateToBilling && (
              <button
                type="button"
                onClick={onNavigateToBilling}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
              >
                <span>Billing Invoices</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Sub-Tab Switcher */}
        <div className="mt-6 border-t border-gray-100 dark:border-[#2C2C2C] pt-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {subTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#D4AF37] text-black shadow-md shadow-[#D4AF37]/20 font-black'
                      : 'bg-gray-50 dark:bg-[#121212] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#222222] border border-gray-200/80 dark:border-[#333333]/80'
                  }`}
                  title={tab.description}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-black' : 'text-[#D4AF37]'}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Sub-Tab Module Workspace (with state preservation) */}
      <div className="transition-all duration-200">
        <div className={activeSubTab === 'pricing' ? 'block' : 'hidden'}>
          <ClientPricingMatrix />
        </div>
        <div className={activeSubTab === 'commissions' ? 'block' : 'hidden'}>
          <CommissionMatrix />
        </div>
        <div className={activeSubTab === 'packages' ? 'block' : 'hidden'}>
          <PackagePlansMatrix />
        </div>
        <div className={activeSubTab === 'scopes' ? 'block' : 'hidden'}>
          <ScopeOfWorkManager />
        </div>
        <div className={activeSubTab === 'proposals' ? 'block' : 'hidden'}>
          <ProposalManager />
        </div>
      </div>
    </div>
  );
}

export default CommercialHub;
