'use client';

import React, { useState, useEffect } from 'react';
import { 
  FileSpreadsheet, 
  X, 
  CheckCircle2, 
  AlertCircle, 
  TrendingUp, 
  Plus, 
  Layers, 
  ArrowRight, 
  Loader2, 
  ShieldCheck, 
  Tag,
  AlertTriangle
} from 'lucide-react';
import { ImportInspectionReport } from '@/src/config/schema';

export interface ImportInspectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  report: ImportInspectionReport | null;
  onConfirmCommit: () => Promise<void> | void;
  isCommitting: boolean;
}

export default function ImportInspectionModal({
  isOpen,
  onClose,
  report,
  onConfirmCommit,
  isCommitting
}: ImportInspectionModalProps) {
  const [activeTab, setActiveTab] = useState<'changes' | 'new' | 'taxonomy'>('changes');

  useEffect(() => {
    if (!report) return;
    if (report.modifiedSlabs.length > 0) {
      setActiveTab('changes');
    } else if (report.newSlabs.length > 0) {
      setActiveTab('new');
    } else if (report.newCategories.length + report.newScopes.length > 0) {
      setActiveTab('taxonomy');
    } else {
      setActiveTab('changes');
    }
  }, [report]);

  if (!isOpen || !report) return null;

  const isCommission = report.mode === 'commission';
  const totalModifications = report.newSlabs.length + report.modifiedSlabs.length;
  const hasChanges =
    totalModifications > 0 ||
    report.newCategories.length > 0 ||
    report.newScopes.length > 0;
  const isZeroParsed = report.totalRowsParsed === 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md overflow-y-auto animate-in fade-in duration-150">
      <div 
        className="relative w-full max-w-4xl bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl overflow-hidden my-8 max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-gray-50 via-white to-gray-50 dark:from-[#222222] dark:via-[#1E1E1E] dark:to-[#222222] border-b border-gray-200 dark:border-[#333333] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 shadow-sm">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                  Import Inspection & Diff Report
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                  {isCommission ? 'Commission Audit' : 'Pre-Commit Audit'}
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Review parsed capacity slabs and taxonomy additions before committing to Firestore.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isCommitting}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-6 space-y-6 overflow-y-auto flex-1">
          {/* Executive KPI Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  New Slabs
                </span>
                <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                +{report.newSlabs.length}
              </div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400">
                To be added
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Rate Changes
                </span>
                <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="text-xl font-black text-amber-600 dark:text-amber-400">
                {report.modifiedSlabs.length}
              </div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400">
                Prices to update
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-gray-100 dark:bg-[#202020] border border-gray-200 dark:border-[#333333] space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600 dark:text-gray-400">
                  Unchanged Slabs
                </span>
                <CheckCircle2 className="w-4 h-4 text-gray-400" />
              </div>
              <div className="text-xl font-black text-gray-700 dark:text-gray-300">
                {report.identicalCount}
              </div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400">
                Identical (skipped)
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                  Taxonomy
                </span>
                <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="text-xl font-black text-indigo-600 dark:text-indigo-400">
                +{report.newCategories.length + report.newScopes.length}
              </div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400">
                {report.newCategories.length} tier{report.newCategories.length !== 1 ? 's' : ''}, {report.newScopes.length} scope{report.newScopes.length !== 1 ? 's' : ''}
              </div>
            </div>
          </div>

          {/* Diagnostic Error Banner when 0 rows parsed */}
          {isZeroParsed && (
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 space-y-3 text-xs text-red-700 dark:text-red-300">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 text-red-500 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">
                    0 slab rows could be matched in this workbook
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Expected columns like <span className="font-mono font-semibold">Scope</span>, <span className="font-mono font-semibold">Category / Tier</span>, <span className="font-mono font-semibold">Capacity Range</span>, and <span className="font-mono font-semibold">Price / Rate</span> (or Tier / Capacity matrix columns).
                  </p>
                </div>
              </div>

              {report.sheetNames && report.sheetNames.length > 0 && (
                <div className="bg-black/5 dark:bg-black/30 rounded-lg p-3 space-y-2 border border-red-500/20">
                  <div className="text-[11px] font-bold uppercase tracking-wider">
                    Detected Sheets ({report.sheetNames.length}): {report.sheetNames.join(', ')}
                  </div>
                  {report.diagnostics && report.diagnostics.length > 0 ? (
                    <div className="space-y-2">
                      {report.diagnostics.map((d) => (
                        <div key={d.sheetName} className="text-[11px] space-y-1">
                          <div className="font-semibold">
                            Sheet &quot;{d.sheetName}&quot; (Detected header row: {d.detectedHeaderRow ?? 'None'})
                          </div>
                          {d.sampleHeaders.slice(0, 3).map((rowCells, rIdx) => (
                            <div key={rIdx} className="font-mono text-[10px] opacity-85 truncate">
                              Row {rIdx + 1}: {rowCells.join(' | ') || '(empty)'}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[11px] opacity-80">All worksheets in this file appear empty.</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Zero Writes Notice ONLY when rows > 0 and everything is identical */}
          {!isZeroParsed && !hasChanges && (
            <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center gap-3 text-xs text-blue-700 dark:text-blue-300">
              <ShieldCheck className="w-5 h-5 shrink-0 text-blue-500" />
              <div>
                <p className="font-bold">All {report.totalRowsParsed} parsed slab rows already exist identically in Firestore.</p>
                <p className="text-[11px] opacity-80 mt-0.5">
                  No rate differences or missing scopes were detected. Confirming will skip redundant writes and protect database quotas.
                </p>
              </div>
            </div>
          )}

          {/* Data Integrity Warnings Banner (Overlapping Slabs & Capacity Gaps) */}
          {!isZeroParsed && report.integrityWarnings && report.integrityWarnings.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 shrink-0 text-amber-500 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">
                    Data Integrity Warnings ({report.integrityWarnings.length})
                  </p>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Review overlapping capacity intervals or missing slab brackets detected across merged rules before committing.
                  </p>
                </div>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 pl-7 pr-1">
                {report.integrityWarnings.map((w, idx) => (
                  <div
                    key={`${w.type}-${w.ruleLabel}-${idx}`}
                    className="flex items-start gap-2 text-[11px] bg-white/60 dark:bg-black/25 px-2.5 py-1.5 rounded-lg border border-amber-500/20"
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider shrink-0 mt-0.5 ${
                        w.type === 'overlap'
                          ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                          : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {w.type === 'overlap' ? 'Overlap' : 'Gap'}
                    </span>
                    <div className="min-w-0">
                      <span className="font-bold text-gray-900 dark:text-white">{w.ruleLabel}: </span>
                      <span className="opacity-90">{w.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sub-Tab Navigation */}
          <div className="flex items-center gap-2 border-b border-gray-200 dark:border-[#333333] pb-2">
            <button
              type="button"
              onClick={() => setActiveTab('changes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'changes'
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <span>Rate Changes ({report.modifiedSlabs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'new'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <span>New Slabs ({report.newSlabs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('taxonomy')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'taxonomy'
                  ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <span>New Tiers & Scopes ({report.newCategories.length + report.newScopes.length})</span>
            </button>
          </div>

          {/* TAB 1: Rate Changes Table */}
          {activeTab === 'changes' && (
            <div className="space-y-3">
              {report.modifiedSlabs.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#141414] rounded-xl border border-gray-200 dark:border-neutral-800">
                  <CheckCircle2 className="w-6 h-6 mx-auto mb-2 text-emerald-500 opacity-60" />
                  No existing slab prices were changed in this spreadsheet.
                </div>
              ) : (
                <div className="border border-gray-200 dark:border-[#333333] rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead>
                      <tr className="bg-gray-100/70 dark:bg-[#202020] text-gray-600 dark:text-gray-400 text-[11px] uppercase border-b border-gray-200 dark:border-[#333333]">
                        <th className="py-2.5 px-3 font-semibold">{isCommission ? 'Role' : 'Tier'}</th>
                        <th className="py-2.5 px-3 font-semibold">Scope of Work</th>
                        <th className="py-2.5 px-3 font-semibold">Sub-Service</th>
                        <th className="py-2.5 px-3 font-semibold">Capacity Range</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Current Price</th>
                        <th className="py-2.5 px-3 font-semibold text-center w-8">→</th>
                        <th className="py-2.5 px-3 font-semibold text-left">New Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#2C2C2C]">
                      {report.modifiedSlabs.map((item, idx) => (
                        <tr key={idx} className="hover:bg-amber-500/5 transition-colors">
                          <td className="py-2 px-3 font-bold text-[#D4AF37]">
                            {isCommission ? (item.role || 'Designer') : item.category}
                          </td>
                          <td className="py-2 px-3 font-medium text-gray-900 dark:text-white">
                            {item.scope}
                          </td>
                          <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                            {item.subService || 'Standard'}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold">
                            {item.capacityRange}
                          </td>
                          <td className="py-2 px-3 text-right line-through text-gray-400 font-mono">
                            ₹{item.oldPrice?.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-center text-amber-500 font-bold">
                            <ArrowRight className="w-3.5 h-3.5 mx-auto" />
                          </td>
                          <td className="py-2 px-3 font-bold font-mono text-emerald-600 dark:text-emerald-400">
                            ₹{item.newPrice.toLocaleString('en-IN')} ({item.priceType})
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: New Slabs Table */}
          {activeTab === 'new' && (
            <div className="space-y-3">
              {report.newSlabs.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#141414] rounded-xl border border-gray-200 dark:border-neutral-800">
                  <CheckCircle2 className="w-6 h-6 mx-auto mb-2 text-emerald-500 opacity-60" />
                  No brand-new slab rows to add; all ranges already exist.
                </div>
              ) : (
                <div className="border border-gray-200 dark:border-[#333333] rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead>
                      <tr className="bg-gray-100/70 dark:bg-[#202020] text-gray-600 dark:text-gray-400 text-[11px] uppercase border-b border-gray-200 dark:border-[#333333]">
                        <th className="py-2.5 px-3 font-semibold">{isCommission ? 'Role' : 'Tier'}</th>
                        <th className="py-2.5 px-3 font-semibold">Scope of Work</th>
                        <th className="py-2.5 px-3 font-semibold">Sub-Service</th>
                        <th className="py-2.5 px-3 font-semibold">Capacity Range</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Price</th>
                        <th className="py-2.5 px-3 font-semibold">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#2C2C2C]">
                      {report.newSlabs.map((item, idx) => (
                        <tr key={idx} className="hover:bg-emerald-500/5 transition-colors">
                          <td className="py-2 px-3 font-bold text-[#D4AF37]">
                            {isCommission ? (item.role || 'Designer') : item.category}
                          </td>
                          <td className="py-2 px-3 font-medium text-gray-900 dark:text-white">
                            {item.scope}
                          </td>
                          <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                            {item.subService || 'Standard'}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold">
                            {item.capacityRange}
                          </td>
                          <td className="py-2 px-3 text-right font-bold font-mono text-emerald-600 dark:text-emerald-400">
                            ₹{item.newPrice.toLocaleString('en-IN')}
                          </td>
                          <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                            {item.priceType}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Taxonomy Additions */}
          {activeTab === 'taxonomy' && (
            <div className="space-y-5">
              {!isCommission && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Tag className="w-4 h-4 text-[#D4AF37]" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                      New Pricing Categories to Register in `/pricingCategories` ({report.newCategories.length})
                    </h4>
                  </div>
                  {report.newCategories.length === 0 ? (
                    <p className="text-xs text-gray-500 italic pl-6">All categories in this sheet are already registered.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2 pl-6">
                      {report.newCategories.map((cat) => (
                        <span
                          key={cat}
                          className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 flex items-center gap-1.5"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{cat}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-500" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                    New Scopes of Work to Register in `/scopes` ({report.newScopes.length})
                  </h4>
                </div>
                {report.newScopes.length === 0 ? (
                  <p className="text-xs text-gray-500 italic pl-6">All scopes in this sheet are already present in Scope Catalog.</p>
                ) : (
                  <div className="space-y-2 pl-6">
                    {report.newScopes.map((sc) => (
                      <div
                        key={sc.name}
                        className="p-3 rounded-xl bg-gray-50 dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <div className="font-bold text-gray-900 dark:text-white">
                            {sc.name}
                          </div>
                          <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                            Sub-services detected: {sc.subServices.join(', ') || 'Standard'}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 shrink-0">
                          Auto-Register
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-gray-50/80 dark:bg-[#171717] border-t border-gray-200 dark:border-[#333333] flex items-center justify-between shrink-0">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {report.totalRowsParsed} rows parsed • {report.identicalCount} skipped • {totalModifications} updates
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isCommitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-gray-300 dark:border-neutral-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel Import
            </button>
            <button
              type="button"
              disabled={isCommitting || !hasChanges || isZeroParsed}
              onClick={onConfirmCommit}
              className="px-5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {isCommitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Committing Changes...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-black" />
                  <span>Confirm & Commit Import</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
