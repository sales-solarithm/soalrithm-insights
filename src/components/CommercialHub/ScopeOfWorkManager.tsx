'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, ScopeDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/firestoreSanitizer';
import { normalizeScopeForComparison, toCanonicalScopeDisplay } from '@/src/lib/projectUtils';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import {
  Layers,
  Plus,
  Search,
  Edit2,
  Trash2,
  Sparkles,
  Tag,
  CheckCircle2,
  AlertCircle,
  X,
  Check,
  FolderKanban
} from 'lucide-react';
import { FALLBACK_SCOPES } from './ClientPricingMatrix';

export const SOLARITHM_PRESET_SCOPES: ScopeDocument[] = [
  {
    id: 'pre_design',
    name: 'PRE-DESIGN',
    hasSubServices: true,
    subServices: ['Standard', 'Complex', 'Express Tier']
  },
  {
    id: 'post_design',
    name: 'POST-DESIGN',
    hasSubServices: true,
    subServices: ['Standard Civil', 'Detailed Electrical', 'Turnkey Package']
  },
  {
    id: 'ceig',
    name: 'CEIG',
    hasSubServices: true,
    subServices: ['State CEIG Approval', 'Central CEA Inspection']
  },
  {
    id: 'pvsyst',
    name: 'PVSYST',
    hasSubServices: true,
    subServices: ['Yield Simulation', 'Bifacial Shading Study', 'PAN File Optimization']
  },
  {
    id: 'sld',
    name: 'SLD',
    hasSubServices: true,
    subServices: ['Single Line Diagram', 'Protection Scheme', 'Relay Coordination']
  },
  {
    id: 'structure_analysis',
    name: 'STRUCTURE ANALYSIS',
    hasSubServices: true,
    subServices: ['STAAD Pro Wind Analysis', 'Purlin Optimization', 'Foundation Design']
  },
  {
    id: 'civil_bop',
    name: 'CIVIL / BOP',
    hasSubServices: false,
    subServices: []
  },
  {
    id: 'ifp',
    name: 'IFP',
    hasSubServices: false,
    subServices: []
  },
  {
    id: 'detailed_engineering',
    name: 'DETAILED ENGINEERING',
    hasSubServices: true,
    subServices: ['Full EPC Package', 'Balance of System']
  }
];

export interface ReconciledScopeItem extends ScopeDocument {
  activeRulesCount: number;
}

export function ScopeOfWorkManager() {
  const [scopes, setScopes] = useState<ScopeDocument[]>([]);
  const [pricingRules, setPricingRules] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Edit/Create Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingScope, setEditingScope] = useState<ScopeDocument | null>(null);
  const [modalName, setModalName] = useState('');
  const [modalHasSubServices, setModalHasSubServices] = useState(false);
  const [modalSubServices, setModalSubServices] = useState<string[]>([]);
  const [newSubServiceTag, setNewSubServiceTag] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Delete Modal State
  const [deletingScope, setDeletingScope] = useState<ScopeDocument | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Listen to /scopes
  useEffect(() => {
    setIsLoading(true);
    const unsub = onSnapshot(collection(db, COLLECTIONS.SCOPES), (snap) => {
      if (!snap.empty) {
        const loaded: ScopeDocument[] = snap.docs.map((d) => {
          const data = d.data();
          const canonicalName = toCanonicalScopeDisplay(String(data.name || d.id));
          return {
            id: d.id,
            name: canonicalName,
            hasSubServices: Boolean(data.hasSubServices),
            subServices: Array.isArray(data.subServices) ? data.subServices : [],
            createdAt: data.createdAt,
            updatedAt: data.updatedAt
          };
        });
        setScopes(loaded);
      } else {
        // Fallback default scopes if empty
        setScopes(SOLARITHM_PRESET_SCOPES);
      }
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  // Listen to /pricingRules for active rule count & sub-service reconciliation
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COLLECTIONS.PRICING_RULES),
      (snap) => {
        setPricingRules(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('[ScopeOfWorkManager] Pricing rules listener error:', err);
      }
    );
    return () => unsub();
  }, []);

  // Reconcile, deduplicate, and count active rules per canonical scope
  const reconciledScopes = useMemo<ReconciledScopeItem[]>(() => {
    const map = new Map<string, {
      id: string;
      name: string;
      subMap: Map<string, string>;
      activeRulesCount: number;
      createdAt?: any;
      updatedAt?: any;
    }>();

    scopes.forEach((s) => {
      const canonicalName = toCanonicalScopeDisplay(s.name);
      const compKey = normalizeScopeForComparison(canonicalName);
      if (!compKey) return;

      let entry = map.get(compKey);
      if (!entry) {
        entry = {
          id: s.id,
          name: canonicalName,
          subMap: new Map<string, string>(),
          activeRulesCount: 0,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt
        };
        map.set(compKey, entry);
      }

      (s.subServices || []).forEach((sub) => {
        const clean = String(sub || '').trim();
        if (!clean || clean.toLowerCase() === 'standard / none') return;
        const label = clean.toLowerCase() === 'standard' ? 'STANDARD' : clean;
        const subKey = label.toLowerCase();
        if (!entry!.subMap.has(subKey)) entry!.subMap.set(subKey, label);
      });
    });

    pricingRules.forEach((rule) => {
      const rawScope = String(rule.scope || rule.scopeOfWork || '').trim();
      if (!rawScope) return;
      const canonicalName = toCanonicalScopeDisplay(rawScope);
      const compKey = normalizeScopeForComparison(canonicalName);
      if (!compKey) return;

      let entry = map.get(compKey);
      if (!entry) {
        entry = {
          id: compKey.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          name: canonicalName,
          subMap: new Map<string, string>(),
          activeRulesCount: 0
        };
        map.set(compKey, entry);
      }

      entry.activeRulesCount += 1;
      const rawSub = String(rule.subService || '').trim();
      const isStandard = !rawSub || rawSub.toLowerCase() === 'standard' || rawSub.toLowerCase() === 'standard / none';
      const label = isStandard ? 'STANDARD' : rawSub;
      const subKey = label.toLowerCase();
      if (!entry.subMap.has(subKey)) entry.subMap.set(subKey, label);
    });

    return Array.from(map.values())
      .map((entry) => {
        const subs = Array.from(entry.subMap.values()).sort((a, b) => {
          if (a.toUpperCase() === 'STANDARD') return -1;
          if (b.toUpperCase() === 'STANDARD') return 1;
          return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        });
        return {
          id: entry.id,
          name: entry.name,
          subServices: subs,
          hasSubServices: subs.length > 1,
          activeRulesCount: entry.activeRulesCount,
          createdAt: entry.createdAt,
          updatedAt: entry.updatedAt
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  }, [scopes, pricingRules]);

  // Filtered scopes
  const filteredScopes = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return reconciledScopes;
    return reconciledScopes.filter((s) => {
      const matchName = s.name.toLowerCase().includes(q);
      const matchSubs = s.subServices.some((sub) => sub.toLowerCase().includes(q));
      return matchName || matchSubs;
    });
  }, [reconciledScopes, searchQuery]);

  // Open Add Modal
  const handleOpenAdd = () => {
    setEditingScope(null);
    setModalName('');
    setModalHasSubServices(false);
    setModalSubServices([]);
    setNewSubServiceTag('');
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (scope: ScopeDocument) => {
    setEditingScope(scope);
    setModalName(scope.name);
    setModalHasSubServices(scope.hasSubServices);
    setModalSubServices([...scope.subServices]);
    setNewSubServiceTag('');
    setIsModalOpen(true);
  };

  // Add sub-service tag
  const handleAddSubServiceTag = () => {
    const trimmed = newSubServiceTag.trim();
    if (!trimmed) return;
    if (!modalSubServices.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setModalSubServices((prev) => [...prev, trimmed]);
    }
    setNewSubServiceTag('');
  };

  // Remove sub-service tag
  const handleRemoveSubServiceTag = (tagToRemove: string) => {
    setModalSubServices((prev) => prev.filter((t) => t !== tagToRemove));
  };

  // Save Scope
  const handleSaveScope = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = toCanonicalScopeDisplay(modalName);
    if (!cleanName) return;

    const dedupSubsMap = new Map<string, string>();
    if (modalHasSubServices) {
      modalSubServices.forEach((sub) => {
        const clean = String(sub || '').trim();
        if (!clean) return;
        const label = clean.toLowerCase() === 'standard' ? 'STANDARD' : clean;
        const key = label.toLowerCase();
        if (!dedupSubsMap.has(key)) dedupSubsMap.set(key, label);
      });
    }
    const cleanSubs = Array.from(dedupSubsMap.values());

    try {
      setIsSaving(true);
      const scopeId = editingScope?.id || cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const payload = sanitizeFirestorePayload({
        name: cleanName,
        hasSubServices: cleanSubs.length > 1,
        subServices: cleanSubs,
        updatedAt: serverTimestamp(),
        ...(editingScope ? {} : { createdAt: serverTimestamp() })
      });

      await setDoc(doc(db, COLLECTIONS.SCOPES, scopeId), payload, { merge: true });

      setStatusNotice({
        text: `Scope "${cleanName}" saved successfully! ✓`,
        type: 'success'
      });
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save scope:', err);
      setStatusNotice({ text: err?.message || 'Failed to save scope.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Delete Scope
  const handleConfirmDelete = async () => {
    if (!deletingScope) return;
    try {
      setIsDeleting(true);
      await deleteDoc(doc(db, COLLECTIONS.SCOPES, deletingScope.id));
      setStatusNotice({ text: `Scope "${deletingScope.name}" deleted ✓`, type: 'info' });
      setDeletingScope(null);
    } catch (err: any) {
      console.error('Failed to delete scope:', err);
      setStatusNotice({ text: err?.message || 'Failed to delete scope.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Seed Presets
  const handleSeedPresets = async () => {
    try {
      setIsSaving(true);
      const batch = writeBatch(db);

      for (const p of SOLARITHM_PRESET_SCOPES) {
        const ref = doc(db, COLLECTIONS.SCOPES, p.id);
        const payload = sanitizeFirestorePayload({
          name: p.name,
          hasSubServices: p.hasSubServices,
          subServices: p.subServices,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        batch.set(ref, payload, { merge: true });
      }

      await batch.commit();
      setScopes(SOLARITHM_PRESET_SCOPES);
      setStatusNotice({ text: `Seeded ${SOLARITHM_PRESET_SCOPES.length} standard Solarithm engineering scopes ✓`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to seed scopes:', err);
      setStatusNotice({ text: err?.message || 'Failed to seed scopes.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls & Header */}
      <div className="bg-white dark:bg-[#1E1E1E] p-5 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="relative w-64 md:w-80">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search scopes or sub-services..."
                className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <span className="text-xs font-semibold text-gray-500">
              {filteredScopes.length} scope{filteredScopes.length !== 1 ? 's' : ''} active
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSeedPresets}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Seed Solarithm Presets</span>
            </button>

            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add Scope of Work</span>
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

      {/* Scopes Grid List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredScopes.map((scope) => (
          <div
            key={scope.id}
            className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] p-5 shadow-sm hover:border-[#D4AF37]/40 transition-all flex flex-col justify-between"
          >
            <div>
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
                    <Layers className="w-4 h-4" />
                  </div>
                  <h4 className="text-sm font-bold text-gray-900 dark:text-white tracking-wide">
                    {scope.name}
                  </h4>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(scope)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-[#D4AF37] hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                    title="Edit scope"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingScope(scope)}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                    title="Delete scope"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Sub-services Tag Cloud */}
              <div className="mt-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">
                  Sub-Services ({scope.subServices.length})
                </div>
                {scope.subServices.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {scope.subServices.map((sub) => (
                      <span
                        key={sub}
                        className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-[#333333]"
                      >
                        {sub}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 italic">
                    Single turnkey deliverable (no sub-tiers)
                  </p>
                )}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#2C2C2C] flex items-center justify-between gap-2 text-[11px] text-gray-400">
              <span className="truncate">Doc Key: <code className="text-[#D4AF37]">{scope.id}</code></span>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                    scope.activeRulesCount > 0
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                      : 'bg-gray-100 dark:bg-[#252525] text-gray-500 dark:text-gray-400 border-gray-200 dark:border-[#333333]'
                  }`}
                >
                  Active Rules: {scope.activeRulesCount}
                </span>
                <span>{scope.hasSubServices ? 'Tiered' : 'Standard'}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Scope Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="relative w-full max-w-lg bg-[#161616] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="flex items-start justify-between p-5 border-b border-[#262626]">
              <div>
                <h3 className="text-base font-bold text-white tracking-wide">
                  {editingScope ? `Edit Scope: ${editingScope.name}` : 'Add Engineering Scope of Work'}
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Configure engineering scope taxonomy and deliverable sub-tiers
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveScope}>
              <div className="p-5 space-y-4">
                {/* Scope Name */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider mb-1.5">
                    Scope Name
                  </label>
                  <input
                    type="text"
                    value={modalName}
                    onChange={(e) => setModalName(e.target.value.toUpperCase())}
                    placeholder="e.g. PRE DESIGN, CEIG, PVSYST, DETAILED ENGINEERING"
                    required
                    className="w-full bg-[#1F1F1F] border border-[#333333] rounded-xl px-3.5 py-2.5 text-xs font-bold text-white placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                {/* Has Sub-services toggle */}
                <div className="flex items-center gap-3 pt-1">
                  <input
                    type="checkbox"
                    id="hasSubServicesCheckbox"
                    checked={modalHasSubServices}
                    onChange={(e) => setModalHasSubServices(e.target.checked)}
                    className="w-4 h-4 rounded text-[#D4AF37] focus:ring-[#D4AF37] bg-[#1F1F1F] border-gray-600"
                  />
                  <label htmlFor="hasSubServicesCheckbox" className="text-xs font-semibold text-gray-300 cursor-pointer">
                    This scope contains multiple sub-service tiers (e.g. Standard, Complex, Express)
                  </label>
                </div>

                {/* Sub-services Tag Cloud Editor */}
                {modalHasSubServices && (
                  <div className="space-y-2 pt-2 border-t border-[#262626]">
                    <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                      Sub-Service Tiers ({modalSubServices.length})
                    </label>

                    {/* Tag Cloud */}
                    <div className="flex flex-wrap gap-1.5 min-h-[40px] p-2.5 bg-[#1F1F1F] border border-[#333333] rounded-xl">
                      {modalSubServices.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#2A2A2A] text-gray-200 border border-[#404040]"
                        >
                          <span>{tag}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSubServiceTag(tag)}
                            className="text-gray-400 hover:text-red-400"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                      {modalSubServices.length === 0 && (
                        <span className="text-xs text-gray-500 italic p-1">
                          No sub-services added yet. Add below.
                        </span>
                      )}
                    </div>

                    {/* Add Tag Input */}
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={newSubServiceTag}
                        onChange={(e) => setNewSubServiceTag(e.target.value)}
                        placeholder="New tier name (e.g. Complex 200kV)..."
                        className="flex-1 bg-[#1F1F1F] border border-[#333333] rounded-xl px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSubServiceTag();
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddSubServiceTag}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#D4AF37] text-black hover:bg-[#E5C158] transition-colors"
                      >
                        Add Tag
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex items-center justify-end space-x-3 p-4 bg-[#121212] border-t border-[#262626]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!modalName.trim() || isSaving}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : 'Save Scope'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deletingScope)}
        onClose={() => setDeletingScope(null)}
        onConfirm={handleConfirmDelete}
        title={`Delete Scope: ${deletingScope?.name || ''}`}
        message={`Are you sure you want to permanently delete the scope "${deletingScope?.name || ''}"? This will remove its taxonomy reference across the Commercial Hub.`}
        confirmText="Delete Scope"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}

export default ScopeOfWorkManager;
