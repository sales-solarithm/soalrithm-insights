'use client';

import React, { useState, useMemo } from 'react';
import { PackagePlanDocument } from '../config/schema';
import {
  Layers,
  Calendar,
  CheckCircle2,
  Sparkles,
  Zap,
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  Tag
} from 'lucide-react';

/**
 * Computes the total allowed projects under a package plan,
 * compounding the monthly quota across duration and adding bonus deliverables.
 */
export function computeTotalAllowed(
  ppm: number,
  duration: number,
  bonus: number = 0
): number {
  const safePpm = Number(ppm) || 0;
  const safeDur = Number(duration) || 0;
  const safeBonus = Number(bonus) || 0;
  return safePpm * safeDur + safeBonus;
}

/**
 * Generates a deterministic document ID for a canonical package plan.
 */
export function generatePlanDocId(
  scope: string,
  ppm: number,
  duration: number
): string {
  const cleanScope = (scope || 'plan')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `pkg_${cleanScope}_${ppm}ppm_${duration}m`;
}

/**
 * The 18 canonical standard package combinations for Solarithm Universe:
 * - 2 Scopes: Pre-Design & Post-Design
 * - 3 Quotas: 100, 200, 300 PPM
 * - 3 Durations: 1 Month, 3 Months, 6 Months
 */
export const CANONICAL_DEFAULT_PACKAGE_PLANS: PackagePlanDocument[] = [
  // ================= PRE-DESIGN (100 PPM) =================
  {
    id: generatePlanDocId('Pre-Design', 100, 1),
    scope: 'Pre-Design',
    projectsPerMonth: 100,
    durationMonths: 1,
    upfrontPrice: 25000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(100, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 100, 3),
    scope: 'Pre-Design',
    projectsPerMonth: 100,
    durationMonths: 3,
    upfrontPrice: 70000,
    bonusProjects: 10,
    totalAllowedProjects: computeTotalAllowed(100, 3, 10),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 100, 6),
    scope: 'Pre-Design',
    projectsPerMonth: 100,
    durationMonths: 6,
    upfrontPrice: 135000,
    bonusProjects: 30,
    totalAllowedProjects: computeTotalAllowed(100, 6, 30),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= PRE-DESIGN (200 PPM) =================
  {
    id: generatePlanDocId('Pre-Design', 200, 1),
    scope: 'Pre-Design',
    projectsPerMonth: 200,
    durationMonths: 1,
    upfrontPrice: 45000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(200, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 200, 3),
    scope: 'Pre-Design',
    projectsPerMonth: 200,
    durationMonths: 3,
    upfrontPrice: 125000,
    bonusProjects: 20,
    totalAllowedProjects: computeTotalAllowed(200, 3, 20),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 200, 6),
    scope: 'Pre-Design',
    projectsPerMonth: 200,
    durationMonths: 6,
    upfrontPrice: 240000,
    bonusProjects: 60,
    totalAllowedProjects: computeTotalAllowed(200, 6, 60),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= PRE-DESIGN (300 PPM) =================
  {
    id: generatePlanDocId('Pre-Design', 300, 1),
    scope: 'Pre-Design',
    projectsPerMonth: 300,
    durationMonths: 1,
    upfrontPrice: 65000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(300, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 300, 3),
    scope: 'Pre-Design',
    projectsPerMonth: 300,
    durationMonths: 3,
    upfrontPrice: 180000,
    bonusProjects: 30,
    totalAllowedProjects: computeTotalAllowed(300, 3, 30),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Pre-Design', 300, 6),
    scope: 'Pre-Design',
    projectsPerMonth: 300,
    durationMonths: 6,
    upfrontPrice: 345000,
    bonusProjects: 90,
    totalAllowedProjects: computeTotalAllowed(300, 6, 90),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= POST-DESIGN (100 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 100, 1),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 1,
    upfrontPrice: 40000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(100, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 100, 3),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 3,
    upfrontPrice: 112000,
    bonusProjects: 10,
    totalAllowedProjects: computeTotalAllowed(100, 3, 10),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 100, 6),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 6,
    upfrontPrice: 215000,
    bonusProjects: 30,
    totalAllowedProjects: computeTotalAllowed(100, 6, 30),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= POST-DESIGN (200 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 200, 1),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 1,
    upfrontPrice: 75000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(200, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 200, 3),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 3,
    upfrontPrice: 210000,
    bonusProjects: 20,
    totalAllowedProjects: computeTotalAllowed(200, 3, 20),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 200, 6),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 6,
    upfrontPrice: 400000,
    bonusProjects: 60,
    totalAllowedProjects: computeTotalAllowed(200, 6, 60),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= POST-DESIGN (300 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 300, 1),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 1,
    upfrontPrice: 105000,
    bonusProjects: 0,
    totalAllowedProjects: computeTotalAllowed(300, 1, 0),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 300, 3),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 3,
    upfrontPrice: 295000,
    bonusProjects: 30,
    totalAllowedProjects: computeTotalAllowed(300, 3, 30),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 300, 6),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 6,
    upfrontPrice: 560000,
    bonusProjects: 90,
    totalAllowedProjects: computeTotalAllowed(300, 6, 90),
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

export interface PackagePlansMatrixProps {
  plans?: PackagePlanDocument[];
  selectedPlanId?: string;
  onSelectPlan?: (plan: PackagePlanDocument) => void;
  showSelectorOnly?: boolean;
  className?: string;
}

export default function PackagePlansMatrix({
  plans = CANONICAL_DEFAULT_PACKAGE_PLANS,
  selectedPlanId,
  onSelectPlan,
  showSelectorOnly = false,
  className = ''
}: PackagePlansMatrixProps) {
  const [selectedScope, setSelectedScope] = useState<'All' | 'Pre-Design' | 'Post-Design'>('Pre-Design');
  const [selectedDuration, setSelectedDuration] = useState<'All' | 1 | 3 | 6>('All');
  const [selectedPpm, setSelectedPpm] = useState<'All' | 100 | 200 | 300>('All');

  // Filter plans based on selected tabs
  const filteredPlans = useMemo(() => {
    return plans.filter((plan) => {
      const matchScope = selectedScope === 'All' || plan.scope === selectedScope;
      const matchDuration = selectedDuration === 'All' || plan.durationMonths === selectedDuration;
      const matchPpm = selectedPpm === 'All' || plan.projectsPerMonth === selectedPpm;
      return matchScope && matchDuration && matchPpm;
    });
  }, [plans, selectedScope, selectedDuration, selectedPpm]);

  const fmtINR = (val: number) => {
    return '₹' + Number(val || 0).toLocaleString('en-IN');
  };

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Top Filter and Controls Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl bg-[#181818] border border-[#2B2B2B]">
        {/* Scope Tabs */}
        <div className="flex items-center space-x-1.5 p-1 bg-[#121212] rounded-lg border border-[#2B2B2B]">
          {(['Pre-Design', 'Post-Design', 'All'] as const).map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setSelectedScope(sc)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                selectedScope === sc
                  ? 'bg-[#D4AF37] text-black shadow-sm font-bold'
                  : 'text-gray-400 hover:text-white hover:bg-[#222222]'
              }`}
            >
              {sc}
            </button>
          ))}
        </div>

        {/* Duration & Quota Filters */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {/* Duration Filter */}
          <div className="flex items-center space-x-1 bg-[#121212] px-2 py-1 rounded-lg border border-[#2B2B2B]">
            <span className="text-gray-500 text-[11px] mr-1">Duration:</span>
            {(['All', 1, 3, 6] as const).map((dur) => (
              <button
                key={String(dur)}
                type="button"
                onClick={() => setSelectedDuration(dur)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  selectedDuration === dur
                    ? 'bg-[#2A2A2A] text-[#D4AF37] font-semibold border border-[#D4AF37]/30'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {dur === 'All' ? 'All' : `${dur}M`}
              </button>
            ))}
          </div>

          {/* Quota Filter */}
          <div className="flex items-center space-x-1 bg-[#121212] px-2 py-1 rounded-lg border border-[#2B2B2B]">
            <span className="text-gray-500 text-[11px] mr-1">Quota:</span>
            {(['All', 100, 200, 300] as const).map((ppm) => (
              <button
                key={String(ppm)}
                type="button"
                onClick={() => setSelectedPpm(ppm)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  selectedPpm === ppm
                    ? 'bg-[#2A2A2A] text-[#D4AF37] font-semibold border border-[#D4AF37]/30'
                    : 'text-gray-400 hover:text-gray-200'
                }`}
              >
                {ppm === 'All' ? 'All' : `${ppm}/Mo`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Plans Matrix Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredPlans.map((plan) => {
          const isSelected = selectedPlanId === plan.id;
          const effectivePerProject = Math.round(plan.upfrontPrice / plan.totalAllowedProjects);

          return (
            <div
              key={plan.id}
              className={`relative flex flex-col justify-between p-5 rounded-xl border transition-all duration-200 ${
                isSelected
                  ? 'bg-[#1C1A14] border-[#D4AF37] shadow-lg shadow-[#D4AF37]/10 ring-1 ring-[#D4AF37]/50'
                  : 'bg-[#161616] border-[#2B2B2B] hover:border-[#404040] hover:bg-[#1A1A1A]'
              }`}
            >
              {/* Header Badges */}
              <div>
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#262626]">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase bg-[#262626] text-gray-300 border border-[#333333]">
                    {plan.scope}
                  </span>
                  <div className="flex items-center space-x-1.5 text-xs font-mono text-[#D4AF37]">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>
                      {plan.durationMonths} {plan.durationMonths === 1 ? 'Month' : 'Months'}
                    </span>
                  </div>
                </div>

                {/* Plan Title & Retainer Price */}
                <div className="mt-4">
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-extrabold text-white tracking-tight font-mono">
                      {fmtINR(plan.upfrontPrice)}
                    </span>
                    <span className="text-[11px] text-gray-400">upfront retainer</span>
                  </div>

                  <div className="text-xs font-semibold text-gray-300 mt-1">
                    {plan.projectsPerMonth} Projects / Month
                  </div>
                </div>

                {/* Quota Breakdown Table */}
                <div className="mt-4 space-y-2 py-3 border-y border-[#262626] text-xs">
                  <div className="flex justify-between items-center text-gray-400">
                    <span>Base Deliverables:</span>
                    <span className="font-mono text-gray-200">
                      {plan.projectsPerMonth * plan.durationMonths} projects
                    </span>
                  </div>

                  {plan.bonusProjects > 0 ? (
                    <div className="flex justify-between items-center text-[#D4AF37]">
                      <span className="flex items-center space-x-1">
                        <Sparkles className="w-3 h-3" />
                        <span>Duration Bonus:</span>
                      </span>
                      <span className="font-mono font-bold">
                        +{plan.bonusProjects} Free Projects
                      </span>
                    </div>
                  ) : (
                    <div className="flex justify-between items-center text-gray-500">
                      <span>Duration Bonus:</span>
                      <span className="font-mono text-gray-500">Standard Quota</span>
                    </div>
                  )}

                  <div className="flex justify-between items-center pt-1 font-semibold text-white">
                    <span>Total Allowed Quota:</span>
                    <span className="font-mono text-sm text-[#D4AF37]">
                      {plan.totalAllowedProjects} Projects
                    </span>
                  </div>
                </div>

                {/* Effective Unit Rate Metric */}
                <div className="mt-3 flex items-center justify-between text-[11px] text-gray-400">
                  <span>Effective Price / Project:</span>
                  <span className="font-mono font-medium text-gray-200">
                    ~{fmtINR(effectivePerProject)}
                  </span>
                </div>
              </div>

              {/* Action Button */}
              {onSelectPlan && (
                <div className="mt-5 pt-3">
                  <button
                    type="button"
                    onClick={() => onSelectPlan(plan)}
                    className={`w-full flex items-center justify-center space-x-2 py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                      isSelected
                        ? 'bg-[#D4AF37] text-black shadow-md shadow-[#D4AF37]/20'
                        : 'bg-[#242424] hover:bg-[#D4AF37] text-gray-200 hover:text-black border border-[#333333]'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-black" />
                        <span>Active Selected Plan</span>
                      </>
                    ) : (
                      <>
                        <span>Select Plan</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {filteredPlans.length === 0 && (
        <div className="text-center py-12 bg-[#161616] rounded-xl border border-dashed border-[#2B2B2B]">
          <Layers className="w-8 h-8 text-gray-500 mx-auto mb-2" />
          <p className="text-sm text-gray-400 font-medium">No package plans match the selected filters.</p>
          <button
            type="button"
            onClick={() => {
              setSelectedScope('All');
              setSelectedDuration('All');
              setSelectedPpm('All');
            }}
            className="mt-3 text-xs text-[#D4AF37] hover:underline"
          >
            Reset All Filters
          </button>
        </div>
      )}
    </div>
  );
}
