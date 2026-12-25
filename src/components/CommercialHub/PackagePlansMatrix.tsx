'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  doc,
  setDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, PackagePlanDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload, isZeroOrPositive } from '@/src/lib/firestoreSanitizer';
import {
  parsePackagePlansWorkbook,
  commitChunkedFirestoreWrites,
  BatchWriteOperation
} from '@/src/lib/excelParser';
import {
  Package,
  Layers,
  Calendar,
  Save,
  Download,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  TrendingUp,
  Tag,
  Check,
  Zap,
  Filter
} from 'lucide-react';
import * as XLSX from 'xlsx';
import SearchableSelect from '@/src/components/SearchableSelect';

export function computeTotalAllowed(
  ppm: number,
  duration: number,
  bonus: number = 0
): number {
  return Number(ppm || 0) * Number(duration || 0) + Number(bonus || 0);
}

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
 * 18 Canonical standard package plans for Solarithm Universe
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
    totalAllowedProjects: 100,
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
    totalAllowedProjects: 310,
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
    totalAllowedProjects: 630,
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
    totalAllowedProjects: 200,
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
    totalAllowedProjects: 620,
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
    totalAllowedProjects: 1260,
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
    totalAllowedProjects: 300,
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
    totalAllowedProjects: 930,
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
    totalAllowedProjects: 1890,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },

  // ================= POST-DESIGN (100 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 100, 1),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 1,
    upfrontPrice: 50000,
    bonusProjects: 0,
    totalAllowedProjects: 100,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 100, 3),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 3,
    upfrontPrice: 140000,
    bonusProjects: 10,
    totalAllowedProjects: 310,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 100, 6),
    scope: 'Post-Design',
    projectsPerMonth: 100,
    durationMonths: 6,
    upfrontPrice: 270000,
    bonusProjects: 30,
    totalAllowedProjects: 630,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  // ================= POST-DESIGN (200 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 200, 1),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 1,
    upfrontPrice: 95000,
    bonusProjects: 0,
    totalAllowedProjects: 200,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 200, 3),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 3,
    upfrontPrice: 265000,
    bonusProjects: 20,
    totalAllowedProjects: 620,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 200, 6),
    scope: 'Post-Design',
    projectsPerMonth: 200,
    durationMonths: 6,
    upfrontPrice: 510000,
    bonusProjects: 60,
    totalAllowedProjects: 1260,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  // ================= POST-DESIGN (300 PPM) =================
  {
    id: generatePlanDocId('Post-Design', 300, 1),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 1,
    upfrontPrice: 135000,
    bonusProjects: 0,
    totalAllowedProjects: 300,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 300, 3),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 3,
    upfrontPrice: 380000,
    bonusProjects: 30,
    totalAllowedProjects: 930,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: generatePlanDocId('Post-Design', 300, 6),
    scope: 'Post-Design',
    projectsPerMonth: 300,
    durationMonths: 6,
    upfrontPrice: 720000,
    bonusProjects: 90,
    totalAllowedProjects: 1890,
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

export function PackagePlansMatrix() {
  const [plans, setPlans] = useState<PackagePlanDocument[]>(CANONICAL_DEFAULT_PACKAGE_PLANS);
  const [scopeFilter, setScopeFilter] = useState<'ALL' | 'Pre-Design' | 'Post-Design'>('ALL');
  const [durationFilter, setDurationFilter] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'active' | 'inactive'>('ALL');

  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Listen to Firestore packagePlans
  useEffect(() => {
    const unsub = onSnapshot(collection(db, COLLECTIONS.PACKAGE_PLANS), (snap) => {
      if (!snap.empty) {
        const loaded: PackagePlanDocument[] = snap.docs.map((d) => {
          const data = d.data();
          const ppm = Number(data.projectsPerMonth) || 100;
          const dur = Number(data.durationMonths) || 1;
          const bonus = Number(data.bonusProjects) || 0;
          return {
            id: d.id,
            scope: data.scope || 'Pre-Design',
            projectsPerMonth: ppm,
            durationMonths: dur,
            upfrontPrice: Number(data.upfrontPrice) || 0,
            bonusProjects: bonus,
            totalAllowedProjects: Number(data.totalAllowedProjects) || computeTotalAllowed(ppm, dur, bonus),
            status: data.status === 'inactive' ? 'inactive' : 'active',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt
          };
        });
        setPlans(loaded);
      }
    });
    return () => unsub();
  }, []);

  // Filtered view
  const filteredPlans = useMemo(() => {
    return plans.filter((p) => {
      if (scopeFilter !== 'ALL' && p.scope.toLowerCase() !== scopeFilter.toLowerCase()) return false;
      if (durationFilter !== 'ALL' && p.durationMonths !== durationFilter) return false;
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      return true;
    });
  }, [plans, scopeFilter, durationFilter, statusFilter]);

  // Inline edit handlers
  const handleUpdateField = (id: string, field: keyof PackagePlanDocument, value: any) => {
    setPlans((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const updated = { ...p, [field]: value };
        if (field === 'bonusProjects' || field === 'projectsPerMonth' || field === 'durationMonths') {
          updated.totalAllowedProjects = computeTotalAllowed(
            updated.projectsPerMonth,
            updated.durationMonths,
            updated.bonusProjects
          );
        }
        return updated;
      })
    );
  };

  // Toggle status
  const handleToggleStatus = async (plan: PackagePlanDocument) => {
    const nextStatus = plan.status === 'active' ? 'inactive' : 'active';
    handleUpdateField(plan.id, 'status', nextStatus);
    try {
      await setDoc(
        doc(db, COLLECTIONS.PACKAGE_PLANS, plan.id),
        sanitizeFirestorePayload({ status: nextStatus, updatedAt: serverTimestamp() }),
        { merge: true }
      );
      setStatusNotice({ text: `Plan ${plan.id} set to ${nextStatus} ✓`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to toggle status:', err);
    }
  };

  // Save single plan to Firestore
  const handleSavePlan = async (plan: PackagePlanDocument) => {
    try {
      setSavingPlanId(plan.id);
      setStatusNotice(null);

      const payload = sanitizeFirestorePayload({
        scope: plan.scope,
        projectsPerMonth: Number(plan.projectsPerMonth) || 100,
        durationMonths: Number(plan.durationMonths) || 1,
        upfrontPrice: isZeroOrPositive(plan.upfrontPrice) ? Number(plan.upfrontPrice) : 0,
        bonusProjects: Number(plan.bonusProjects) || 0,
        totalAllowedProjects: computeTotalAllowed(plan.projectsPerMonth, plan.durationMonths, plan.bonusProjects),
        status: plan.status,
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, COLLECTIONS.PACKAGE_PLANS, plan.id), payload, { merge: true });

      setStatusNotice({ text: `Package plan "${plan.scope} ${plan.projectsPerMonth} PPM (${plan.durationMonths}M)" saved! ✓`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to save plan:', err);
      setStatusNotice({ text: err?.message || 'Failed to save package plan.', type: 'error' });
    } finally {
      setSavingPlanId(null);
    }
  };

  // Seed 18 canonical standard plans
  const handleSeedCanonicalPlans = async () => {
    try {
      setIsBulkSaving(true);
      setStatusNotice(null);
      const batch = writeBatch(db);

      for (const p of CANONICAL_DEFAULT_PACKAGE_PLANS) {
        const ref = doc(db, COLLECTIONS.PACKAGE_PLANS, p.id);
        const payload = sanitizeFirestorePayload({
          scope: p.scope,
          projectsPerMonth: p.projectsPerMonth,
          durationMonths: p.durationMonths,
          upfrontPrice: p.upfrontPrice,
          bonusProjects: p.bonusProjects,
          totalAllowedProjects: p.totalAllowedProjects,
          status: 'active',
          updatedAt: serverTimestamp()
        });
        batch.set(ref, payload, { merge: true });
      }

      await batch.commit();
      setPlans(CANONICAL_DEFAULT_PACKAGE_PLANS);
      setStatusNotice({ text: 'All 18 canonical Solarithm package plans seeded to Firestore ✓', type: 'success' });
    } catch (err: any) {
      console.error('Failed to seed plans:', err);
      setStatusNotice({ text: err?.message || 'Failed to seed package plans.', type: 'error' });
    } finally {
      setIsBulkSaving(false);
    }
  };

  // Export to Excel
  const handleExportExcel = () => {
    const data = plans.map((p, idx) => ({
      'S.No': idx + 1,
      'Plan ID': p.id,
      'Scope': p.scope,
      'Monthly Quota (PPM)': p.projectsPerMonth,
      'Duration (Months)': p.durationMonths,
      'Upfront Price (INR)': p.upfrontPrice,
      'Bonus Projects': p.bonusProjects,
      'Total Allowed Projects': p.totalAllowedProjects,
      'Effective Rate / Project (INR)': Math.round(p.upfrontPrice / (p.totalAllowedProjects || 1)),
      'Status': p.status
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Package Plans');
    XLSX.writeFile(wb, 'Solarithm_Package_Plans_Matrix.xlsx');
    setStatusNotice({ text: 'Exported Solarithm_Package_Plans_Matrix.xlsx ✓', type: 'success' });
  };

  // Import from Excel with parseAndCommitPackagePlans
  const parseAndCommitPackagePlans = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsBulkSaving(true);
      setStatusNotice(null);

      const parsed = await parsePackagePlansWorkbook(file);
      if (parsed.rows.length === 0) {
        const sheetList = parsed.sheetNames.length > 0 ? parsed.sheetNames.join(', ') : 'none';
        const sampleHeaders = parsed.diagnostics[0]?.sampleHeaders?.[0]?.join(' | ') || 'no non-empty rows detected';
        setStatusNotice({
          text: `0 package plan rows matched across worksheet(s) [${sheetList}]. First detected header row: ${sampleHeaders}. Expected columns: Scope, Monthly Quota (PPM), Duration (Months), Upfront Price (INR).`,
          type: 'error'
        });
        return;
      }

      const batchOps: BatchWriteOperation[] = [];
      const importedMap = new Map<string, PackagePlanDocument>();

      for (const row of parsed.rows) {
        const docId = row.id || generatePlanDocId(row.scope, row.projectsPerMonth, row.durationMonths);
        const totalAllowed = computeTotalAllowed(row.projectsPerMonth, row.durationMonths, row.bonusProjects);

        const planDoc: PackagePlanDocument = {
          id: docId,
          scope: row.scope,
          projectsPerMonth: row.projectsPerMonth,
          durationMonths: row.durationMonths,
          upfrontPrice: row.upfrontPrice,
          bonusProjects: row.bonusProjects,
          totalAllowedProjects: totalAllowed,
          status: row.status,
          createdAt: new Date().toISOString()
        };

        importedMap.set(docId, planDoc);
        batchOps.push({
          ref: doc(db, COLLECTIONS.PACKAGE_PLANS, docId),
          data: { ...planDoc, updatedAt: serverTimestamp() }
        });
      }

      await commitChunkedFirestoreWrites(batchOps, 450);

      setPlans((prev) => {
        const merged = new Map<string, PackagePlanDocument>();
        prev.forEach((p) => merged.set(p.id, p));
        importedMap.forEach((p, id) => merged.set(id, p));
        return Array.from(merged.values());
      });
      setStatusNotice({
        text: `Successfully imported & synced ${importedMap.size} package plan(s) from ${parsed.sheetNames.length} worksheet(s) ✓`,
        type: 'success'
      });
    } catch (err: any) {
      setStatusNotice({ text: `Failed to commit package plans: ${err?.message || 'Unknown error'}`, type: 'error' });
    } finally {
      setIsBulkSaving(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filter & Bulk Actions Bar */}
      <div className="bg-white dark:bg-[#1E1E1E] p-5 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {/* Scope Filter */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Filter Scope
              </label>
              <div className="inline-flex rounded-xl bg-gray-100 dark:bg-[#121212] p-1 border border-gray-200 dark:border-[#333333]">
                {(['ALL', 'Pre-Design', 'Post-Design'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setScopeFilter(sc)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all ${
                      scopeFilter === sc
                        ? 'bg-[#D4AF37] text-black shadow-sm'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    {sc === 'ALL' ? 'All Scopes' : sc}
                  </button>
                ))}
              </div>
            </div>

            {/* Duration Filter */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Filter Duration
              </label>
              <div className="inline-flex rounded-xl bg-gray-100 dark:bg-[#121212] p-1 border border-gray-200 dark:border-[#333333]">
                {(['ALL', 1, 3, 6] as const).map((dur) => (
                  <button
                    key={dur}
                    type="button"
                    onClick={() => setDurationFilter(dur)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                      durationFilter === dur
                        ? 'bg-[#D4AF37] text-black shadow-sm'
                        : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    {dur === 'ALL' ? 'All Months' : `${dur}M`}
                  </button>
                ))}
              </div>
            </div>

            {/* Status Filter */}
            <div>
              <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1">
                Status
              </label>
              <SearchableSelect
                compact
                className="w-40"
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as any)}
                options={[
                  { value: 'ALL', label: 'All Status' },
                  { value: 'active', label: 'Active Only' },
                  { value: 'inactive', label: 'Inactive Only' }
                ]}
                searchPlaceholder="Filter status..."
              />
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Plans</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Excel</span>
            </button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={parseAndCommitPackagePlans}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            <button
              type="button"
              onClick={handleSeedCanonicalPlans}
              disabled={isBulkSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isBulkSaving ? 'Seeding...' : 'Seed 18 Canonical Plans'}</span>
            </button>
          </div>
        </div>

        {/* Status Notice */}
        {statusNotice && (
          <div
            className={`mt-4 p-3 rounded-xl text-xs flex items-center justify-between ${
              statusNotice.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                : statusNotice.type === 'error'
                ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
            }`}
          >
            <div className="flex items-center gap-2">
              {statusNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusNotice.text}</span>
            </div>
            <button
              onClick={() => setStatusNotice(null)}
              className="text-xs opacity-60 hover:opacity-100 font-bold"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Package Plans Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] overflow-hidden shadow-sm">
        <div className="p-4 border-b border-gray-200 dark:border-[#333333] flex items-center justify-between bg-gray-50/50 dark:bg-[#161616]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Package className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Retainer Package Plans ({filteredPlans.length} configured)
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                100, 200, and 300 projects/month monthly quotas across 1, 3, and 6 month commitment terms
              </p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-gray-100/60 dark:bg-[#222222] text-gray-600 dark:text-gray-400 uppercase text-[11px] border-b border-gray-200 dark:border-[#333333]">
                <th className="py-3 px-4 font-semibold">Scope</th>
                <th className="py-3 px-4 font-semibold text-center">Monthly Quota</th>
                <th className="py-3 px-4 font-semibold text-center">Duration</th>
                <th className="py-3 px-4 font-semibold text-right">Upfront Price (₹)</th>
                <th className="py-3 px-4 font-semibold text-center">Bonus Projects</th>
                <th className="py-3 px-4 font-semibold text-center">Total Quota</th>
                <th className="py-3 px-4 font-semibold text-right">Effective Rate</th>
                <th className="py-3 px-4 font-semibold text-center">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#2C2C2C]">
              {filteredPlans.map((plan) => {
                const totalQuota = computeTotalAllowed(plan.projectsPerMonth, plan.durationMonths, plan.bonusProjects);
                const effectivePerProject = Math.round(plan.upfrontPrice / (totalQuota || 1));
                const isSavingThis = savingPlanId === plan.id;

                return (
                  <tr
                    key={plan.id}
                    className="hover:bg-gray-50/80 dark:hover:bg-[#252525]/60 transition-colors"
                  >
                    {/* Scope */}
                    <td className="py-3 px-4 font-bold text-gray-900 dark:text-white">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${plan.scope === 'Pre-Design' ? 'bg-amber-400' : 'bg-orange-500'}`} />
                        <span>{plan.scope}</span>
                      </div>
                    </td>

                    {/* Monthly Quota */}
                    <td className="py-3 px-4 text-center font-bold text-[#D4AF37]">
                      {plan.projectsPerMonth} PPM
                    </td>

                    {/* Duration */}
                    <td className="py-3 px-4 text-center font-medium text-gray-700 dark:text-gray-300">
                      {plan.durationMonths} Month{plan.durationMonths > 1 ? 's' : ''}
                    </td>

                    {/* Upfront Price */}
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span className="text-gray-400 font-mono">₹</span>
                        <input
                          type="number"
                          min="0"
                          step="1000"
                          value={plan.upfrontPrice}
                          onChange={(e) => handleUpdateField(plan.id, 'upfrontPrice', parseFloat(e.target.value) || 0)}
                          className="w-28 text-right bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                    </td>

                    {/* Bonus Projects */}
                    <td className="py-3 px-4 text-center">
                      <input
                        type="number"
                        min="0"
                        value={plan.bonusProjects}
                        onChange={(e) => handleUpdateField(plan.id, 'bonusProjects', parseInt(e.target.value, 10) || 0)}
                        className="w-16 text-center bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2 py-1 text-xs font-mono font-semibold text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                      />
                    </td>

                    {/* Total Allowed */}
                    <td className="py-3 px-4 text-center font-mono font-bold text-gray-900 dark:text-white">
                      {totalQuota}
                      {plan.bonusProjects > 0 && (
                        <span className="text-[10px] text-emerald-500 font-normal ml-1">
                          (+{plan.bonusProjects})
                        </span>
                      )}
                    </td>

                    {/* Effective Rate */}
                    <td className="py-3 px-4 text-right font-mono font-semibold text-gray-600 dark:text-gray-300">
                      ₹ {effectivePerProject.toLocaleString('en-IN')} / proj
                    </td>

                    {/* Status Toggle */}
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(plan)}
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase transition-all ${
                          plan.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : 'bg-gray-500/10 text-gray-500 border border-gray-500/20'
                        }`}
                      >
                        {plan.status === 'active' ? 'Active' : 'Inactive'}
                      </button>
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleSavePlan(plan)}
                        disabled={isSavingThis}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-sm disabled:opacity-50 transition-colors"
                      >
                        <Save className="w-3 h-3" />
                        <span>{isSavingThis ? 'Saving...' : 'Save'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default PackagePlansMatrix;
