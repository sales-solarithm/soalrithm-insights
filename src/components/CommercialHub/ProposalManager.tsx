'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, ProposalDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/firestoreSanitizer';
import {
  parseProposalsWorkbook,
  commitChunkedFirestoreWrites,
  BatchWriteOperation
} from '@/src/lib/excelParser';
import { normalizeCategoryKey, resolveCanonicalCategory } from '@/src/lib/taxonomyService';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import SearchableSelect from '@/src/components/SearchableSelect';
import {
  FileText,
  Plus,
  Search,
  Edit2,
  Trash2,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  Tag,
  Briefcase,
  X,
  ExternalLink,
  Filter
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { STANDARD_CATEGORIES } from './ClientPricingMatrix';

export const FALLBACK_INITIAL_PROPOSALS: ProposalDocument[] = [
  {
    id: 'prop_sol_apr_2026_t7k',
    proposalNumber: 'SOL-APR-2026',
    pricingCategory: 'T7k',
    clientName: 'Tata Power Solar EPC',
    status: 'approved',
    createdAt: '2026-04-10T10:00:00.000Z'
  },
  {
    id: 'prop_sol_jly_2026_t0',
    proposalNumber: 'SOL-JLY-2026-T0',
    pricingCategory: 'T0 Bhimani',
    clientName: 'Bhimani Renewables Pvt Ltd',
    status: 'approved',
    createdAt: '2026-07-01T10:00:00.000Z'
  },
  {
    id: 'prop_sol_jly_2026_t1',
    proposalNumber: 'SOL-JLY-2026-T1',
    pricingCategory: 'T1',
    clientName: 'Sunmart Green Energy',
    status: 'approved',
    createdAt: '2026-07-15T10:00:00.000Z'
  },
  {
    id: 'prop_sol_jly_2026_t2',
    proposalNumber: 'SOL-JLY-2026-T2',
    pricingCategory: 'T2',
    clientName: 'Vinayaka Solar Infra',
    status: 'approved',
    createdAt: '2026-07-20T10:00:00.000Z'
  },
  {
    id: 'prop_sol_aug_2026_t3',
    proposalNumber: 'SOL-AUG-2026-T3',
    pricingCategory: 'T3',
    clientName: 'Adani Solar EPC Partner',
    status: 'approved',
    createdAt: '2026-08-05T10:00:00.000Z'
  }
];

export function ProposalManager() {
  const [proposals, setProposals] = useState<ProposalDocument[]>([]);
  const [pricingCategories, setPricingCategories] = useState<string[]>(STANDARD_CATEGORIES);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProposal, setEditingProposal] = useState<ProposalDocument | null>(null);
  const [modalProposalNumber, setModalProposalNumber] = useState('');
  const [modalCategory, setModalCategory] = useState('T1');
  const [modalClientName, setModalClientName] = useState('');
  const [modalStatus, setModalStatus] = useState<'approved' | 'active' | 'pending' | 'draft'>('approved');
  const [isSaving, setIsSaving] = useState(false);

  // Delete State
  const [deletingProposal, setDeletingProposal] = useState<ProposalDocument | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // 1. Listen to proposals
  useEffect(() => {
    setIsLoading(true);
    const unsub = onSnapshot(collection(db, COLLECTIONS.PROPOSALS), (snap) => {
      if (!snap.empty) {
        const loaded: ProposalDocument[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            proposalNumber: data.proposalNumber || d.id,
            pricingCategory: data.pricingCategory || 'T1',
            clientName: data.clientName || '',
            clientId: data.clientId || '',
            status: data.status || 'approved',
            createdAt: data.createdAt,
            updatedAt: data.updatedAt
          };
        });
        setProposals(loaded);
      } else {
        setProposals(FALLBACK_INITIAL_PROPOSALS);
      }
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  // 2. Real-time onSnapshot listener to /pricingRules and /pricingCategories so dropdowns always mirror active Price Engine tiers
  useEffect(() => {
    const mergeCategories = (incoming: string[]) => {
      const deduped = new Map<string, string>();
      STANDARD_CATEGORIES.forEach((c) => deduped.set(normalizeCategoryKey(c), resolveCanonicalCategory(c, STANDARD_CATEGORIES)));
      incoming.forEach((c) => {
        const key = normalizeCategoryKey(c);
        if (key && !deduped.has(key)) {
          deduped.set(key, resolveCanonicalCategory(c, STANDARD_CATEGORIES));
        }
      });
      return Array.from(deduped.values());
    };

    let latestCats: string[] = [];
    let latestRuleCats: string[] = [];

    const unsubCats = onSnapshot(collection(db, COLLECTIONS.PRICING_CATEGORIES), (snap) => {
      latestCats = snap.docs
        .map((d) => String(d.data().name || d.id || '').trim())
        .filter(Boolean);
      setPricingCategories(mergeCategories([...latestCats, ...latestRuleCats]));
    });

    const unsubRules = onSnapshot(collection(db, COLLECTIONS.PRICING_RULES), (snap) => {
      latestRuleCats = snap.docs
        .map((d) => String(d.data().category || d.data().tier || '').trim())
        .filter(Boolean);
      setPricingCategories(mergeCategories([...latestCats, ...latestRuleCats]));
    });

    return () => {
      unsubCats();
      unsubRules();
    };
  }, []);

  // Filtered proposals
  const filteredProposals = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return proposals.filter((p) => {
      if (categoryFilter !== 'ALL' && p.pricingCategory.toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      const numMatch = (p.proposalNumber || '').toLowerCase().includes(q);
      const catMatch = (p.pricingCategory || '').toLowerCase().includes(q);
      const clientMatch = (p.clientName || '').toLowerCase().includes(q);
      return numMatch || catMatch || clientMatch;
    });
  }, [proposals, searchQuery, categoryFilter]);

  // Open Add Modal
  const handleOpenAdd = () => {
    setEditingProposal(null);
    setModalProposalNumber('');
    setModalCategory(pricingCategories[0] || 'T1');
    setModalClientName('');
    setModalStatus('approved');
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (p: ProposalDocument) => {
    setEditingProposal(p);
    setModalProposalNumber(p.proposalNumber);
    setModalCategory(p.pricingCategory);
    setModalClientName(p.clientName || '');
    setModalStatus((p.status as any) || 'approved');
    setIsModalOpen(true);
  };

  // Save Proposal
  const handleSaveProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = modalProposalNumber.trim().toUpperCase();
    if (!cleanNum) return;

    try {
      setIsSaving(true);
      const slugId = cleanNum.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const payload = sanitizeFirestorePayload({
        proposalNumber: cleanNum,
        pricingCategory: modalCategory,
        clientName: modalClientName.trim(),
        status: modalStatus,
        updatedAt: serverTimestamp(),
        ...(editingProposal ? {} : { createdAt: serverTimestamp() })
      });

      await setDoc(doc(db, COLLECTIONS.PROPOSALS, slugId), payload, { merge: true });

      setStatusNotice({
        text: `Proposal "${cleanNum}" linked to Tier ${modalCategory} saved! ✓`,
        type: 'success'
      });
      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Failed to save proposal:', err);
      setStatusNotice({ text: err?.message || 'Failed to save proposal.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Delete Proposal
  const handleConfirmDelete = async () => {
    if (!deletingProposal) return;
    try {
      setIsDeleting(true);
      await deleteDoc(doc(db, COLLECTIONS.PROPOSALS, deletingProposal.id));
      setStatusNotice({ text: `Proposal "${deletingProposal.proposalNumber}" deleted ✓`, type: 'info' });
      setDeletingProposal(null);
    } catch (err: any) {
      console.error('Failed to delete proposal:', err);
      setStatusNotice({ text: err?.message || 'Failed to delete proposal.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Export to Excel
  const handleExportExcel = () => {
    const data = proposals.map((p, idx) => ({
      'S.No': idx + 1,
      'Proposal Number': p.proposalNumber,
      'Pricing Category (Tier)': p.pricingCategory,
      'Client / Partner': p.clientName || 'General',
      'Status': p.status || 'approved'
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Proposals Directory');
    XLSX.writeFile(wb, 'Solarithm_Proposals_Directory.xlsx');
    setStatusNotice({ text: 'Exported Solarithm_Proposals_Directory.xlsx ✓', type: 'success' });
  };

  // Import from Excel
  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setStatusNotice(null);
      const parsed = await parseProposalsWorkbook(file, pricingCategories);

      if (parsed.rows.length === 0) {
        const sheetList = parsed.sheetNames.length > 0 ? parsed.sheetNames.join(', ') : 'none';
        const sampleHeaders = parsed.diagnostics[0]?.sampleHeaders?.[0]?.join(' | ') || 'no non-empty rows detected';
        setStatusNotice({
          text: `0 proposal rows matched across worksheet(s) [${sheetList}]. First detected header row: ${sampleHeaders}. Expected columns: Proposal Number, Pricing Category (Tier), Client / Partner, Status.`,
          type: 'error'
        });
        return;
      }

      const batchOps: BatchWriteOperation[] = [];
      const seenIds = new Set<string>();

      for (const row of parsed.rows) {
        const slugId = row.proposalNumber.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        if (!slugId || seenIds.has(slugId)) continue;
        seenIds.add(slugId);

        batchOps.push({
          ref: doc(db, COLLECTIONS.PROPOSALS, slugId),
          data: {
            proposalNumber: row.proposalNumber,
            pricingCategory: row.pricingCategory,
            clientName: row.clientName,
            status: row.status,
            updatedAt: serverTimestamp()
          }
        });
      }

      const committed = await commitChunkedFirestoreWrites(batchOps, 450);
      setStatusNotice({
        text: `Imported ${committed} proposal(s) from ${parsed.sheetNames.length} worksheet(s) ✓`,
        type: 'success'
      });
    } catch (err: any) {
      setStatusNotice({ text: `Failed to import spreadsheet: ${err?.message || 'Unknown error'}`, type: 'error' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls */}
      <div className="bg-white dark:bg-[#1E1E1E] p-5 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {/* Search */}
            <div className="relative w-64 md:w-80">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search proposal #, tier, or client..."
                className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:border-[#D4AF37]"
              />
            </div>

            {/* Category Filter */}
            <SearchableSelect
              className="w-48"
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={[
                { value: 'ALL', label: 'All Pricing Tiers' },
                ...pricingCategories.map((cat) => ({ value: cat, label: cat }))
              ]}
              searchPlaceholder="Filter tier..."
            />

            <span className="text-xs font-semibold text-gray-500">
              {filteredProposals.length} proposal{filteredProposals.length !== 1 ? 's' : ''}
            </span>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel</span>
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
              onChange={handleImportExcel}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add Proposal Link</span>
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

      {/* Proposals Directory Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-gray-100/60 dark:bg-[#222222] text-gray-600 dark:text-gray-400 uppercase text-[11px] border-b border-gray-200 dark:border-[#333333]">
                <th className="py-3 px-4 font-semibold w-12 text-center">#</th>
                <th className="py-3 px-4 font-semibold">Proposal Reference</th>
                <th className="py-3 px-4 font-semibold">Linked Pricing Category</th>
                <th className="py-3 px-4 font-semibold">Client / Account</th>
                <th className="py-3 px-4 font-semibold text-center">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#2C2C2C]">
              {filteredProposals.map((prop, idx) => (
                <tr
                  key={prop.id}
                  className="hover:bg-gray-50/80 dark:hover:bg-[#252525]/60 transition-colors"
                >
                  <td className="py-3 px-4 text-center font-mono text-gray-400 font-bold">
                    {idx + 1}
                  </td>
                  <td className="py-3 px-4 font-bold text-gray-900 dark:text-white">
                    <div className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span className="font-mono text-[#D4AF37]">{prop.proposalNumber}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                      Tier: {prop.pricingCategory}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-gray-700 dark:text-gray-300 font-medium">
                    {prop.clientName || 'General / Multi-Client'}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                      {prop.status || 'Approved'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-1">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(prop)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-[#D4AF37] hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                      title="Edit proposal"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingProposal(prop)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                      title="Delete proposal"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {filteredProposals.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-gray-500 dark:text-gray-400">
                    No proposals match the current filter or search criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Proposal Modal */}
      {isModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
        >
          <div className="relative w-full max-w-md bg-[#161616] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between p-5 border-b border-[#262626]">
              <div>
                <h3 className="text-base font-bold text-white tracking-wide">
                  {editingProposal ? `Edit Proposal: ${editingProposal.proposalNumber}` : 'Add Proposal Reference'}
                </h3>
                <p className="text-[11px] text-gray-400 mt-0.5">
                  Link commercial proposal number directly to an active Price Engine tier
                </p>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProposal}>
              <div className="p-5 space-y-4">
                {/* Proposal Number */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider mb-1.5">
                    Proposal Reference Number
                  </label>
                  <input
                    type="text"
                    value={modalProposalNumber}
                    onChange={(e) => setModalProposalNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. SOL-2026-T1, PROP-OCT-2026"
                    required
                    className="w-full bg-[#1F1F1F] border border-[#333333] rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-white placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                {/* Linked Pricing Tier */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider mb-1.5">
                    Linked Pricing Category (Tier)
                  </label>
                  <SearchableSelect
                    value={modalCategory}
                    onChange={setModalCategory}
                    options={pricingCategories.map((cat) => ({ value: cat, label: cat }))}
                    searchPlaceholder="Search pricing tier..."
                    triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-white"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">
                    Clients onboarded with this proposal number will automatically inherit this pricing tier.
                  </p>
                </div>

                {/* Client / Partner Name */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider mb-1.5">
                    Client / Account Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={modalClientName}
                    onChange={(e) => setModalClientName(e.target.value)}
                    placeholder="e.g. Vinayaka Solar Infra"
                    className="w-full bg-[#1F1F1F] border border-[#333333] rounded-xl px-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                {/* Status */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider mb-1.5">
                    Status
                  </label>
                  <SearchableSelect
                    value={modalStatus}
                    onChange={(val) => setModalStatus(val as any)}
                    options={[
                      { value: 'approved', label: 'Approved' },
                      { value: 'active', label: 'Active' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'draft', label: 'Draft' }
                    ]}
                    searchPlaceholder="Filter status..."
                    triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-white"
                  />
                </div>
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
                  disabled={!modalProposalNumber.trim() || isSaving}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50"
                >
                  {isSaving ? 'Saving...' : 'Save Proposal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deletingProposal)}
        onClose={() => setDeletingProposal(null)}
        onConfirm={handleConfirmDelete}
        title={`Delete Proposal: ${deletingProposal?.proposalNumber || ''}`}
        message={`Are you sure you want to permanently delete proposal "${deletingProposal?.proposalNumber || ''}"?`}
        confirmText="Delete Proposal"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}

export default ProposalManager;
