'use client';

import React, { useState, useMemo, useCallback } from 'react';
import {
  Users,
  User,
  Building2,
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Plus,
  Download,
  Edit,
  Trash2,
  History,
  Clock,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Layers,
  Briefcase,
  Calendar,
  RefreshCw,
  SlidersHorizontal,
  ShieldAlert,
  FileSpreadsheet,
  X,
  Loader2,
  CheckSquare,
  Square
} from 'lucide-react';
import { doc, updateDoc, deleteDoc, writeBatch, collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, CLIENT_STATUS } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { logAuditEvent } from '@/src/lib/masterHub';
import { 
  buildClientSalesOptions, 
  resolveClientSalesName, 
  getClientSafeTimestamp,
  formatIndianName 
} from '@/src/lib/projectUtils';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';
import ClientModal from './ClientModal';
import { ConfirmModal } from './ConfirmModal';
import SearchableSelect from './SearchableSelect';
import * as XLSX from 'xlsx';

interface ClientsTabProps {
  clients?: any[];
  users?: any[];
  proposals?: any[];
  pricingRules?: any[];
  projects?: any[];
  onClientUpdated?: (client: any) => void;
  currentEmail?: string;
  currentRole?: string;
  quickJumpSearch?: { query: string; nonce: number } | null;
}

type SortField = 'companyName' | 'contactPerson' | 'city' | 'sales' | 'pricingCategory' | 'status' | 'createdAt';
type SortOrder = 'asc' | 'desc';

export default function ClientsTab({
  clients: externalClients,
  users: externalUsers,
  proposals = [],
  pricingRules = [],
  projects = [],
  onClientUpdated,
  currentEmail = 'owner@solarithmdesign.com',
  currentRole = 'admin',
  quickJumpSearch
}: ClientsTabProps) {
  const [internalClients, setInternalClients] = useState<any[]>([]);
  const [internalUsers, setInternalUsers] = useState<any[]>([]);

  React.useEffect(() => {
    if (!externalClients || externalClients.length === 0) {
      const unsub = onSnapshot(collection(db, COLLECTIONS.CLIENTS), (snap) => {
        setInternalClients(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      });
      return () => unsub();
    }
  }, [externalClients]);

  React.useEffect(() => {
    if (!externalUsers || externalUsers.length === 0) {
      const unsub = onSnapshot(collection(db, COLLECTIONS.USERS), (snap) => {
        setInternalUsers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      });
      return () => unsub();
    }
  }, [externalUsers]);

  const clients = externalClients && externalClients.length > 0 ? externalClients : internalClients;
  const users = externalUsers && externalUsers.length > 0 ? externalUsers : internalUsers;

  // Modal states
  const [isClientModalOpen, setIsClientModalOpen] = useState(false);
  const [selectedClientForEdit, setSelectedClientForEdit] = useState<any | null>(null);

  // Effective-Dated Tier History Modal
  const [isTierHistoryModalOpen, setIsTierHistoryModalOpen] = useState(false);
  const [clientForTierHistory, setClientForTierHistory] = useState<any | null>(null);
  const [newTierTransition, setNewTierTransition] = useState({
    tier: 'T1',
    effectiveFrom: new Date().toISOString().split('T')[0],
    effectiveTo: '',
    reason: 'Executive Rate Adjustment'
  });
  const [savingTierHistory, setSavingTierHistory] = useState(false);

  // Bulk operation modals
  const [isBulkCategoryModalOpen, setIsBulkCategoryModalOpen] = useState(false);
  const [bulkSourceTier, setBulkSourceTier] = useState<string>('T1');
  const [bulkTargetTier, setBulkTargetTier] = useState<string>('T2');
  const [bulkTierReason, setBulkTierReason] = useState<string>('Annual Pricing Adjustment');

  const [isBulkSalesModalOpen, setIsBulkSalesModalOpen] = useState(false);
  const [bulkTargetSalesRep, setBulkTargetSalesRep] = useState<string>('');

  const [isSyncOrphansModalOpen, setIsSyncOrphansModalOpen] = useState(false);
  const [orphanAdoptOwner, setOrphanAdoptOwner] = useState<string>(currentEmail);

  // Delete modal
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<any | null>(null);

  // Selection state
  const [selectedClientIds, setSelectedClientIds] = useState<Set<string>>(new Set());

  // Filter toolbar states
  const [searchQuery, setSearchQuery] = useState('');
  const [salesFilter, setSalesFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [commercialModelFilter, setCommercialModelFilter] = useState('ALL');

  React.useEffect(() => {
    if (quickJumpSearch?.nonce) {
      setSearchQuery(quickJumpSearch.query);
      setSalesFilter('ALL');
      setCategoryFilter('ALL');
      setStatusFilter('ALL');
      setCityFilter('ALL');
      setCommercialModelFilter('ALL');
    }
  }, [quickJumpSearch?.nonce, quickJumpSearch?.query]);

  // Sorting state (default newest clients first)
  const [sortField, setSortField] = useState<SortField>('createdAt');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  // Sales reps
  const salesOptions = useMemo(() => {
    return buildClientSalesOptions(clients, users);
  }, [clients, users]);

  const { canonicalCategories } = useDynamicTaxonomy(pricingRules);

  // Pricing tiers list linked strictly to Price Engine taxonomy (no duplicates)
  const availableTiers = useMemo(() => {
    const map = new Map<string, string>();
    const registerTier = (raw?: string | null) => {
      if (!raw || typeof raw !== 'string' || !raw.trim()) return;
      const key = normalizeCategoryKey(raw);
      if (!key) return;
      const canonical = resolveCanonicalCategory(raw, canonicalCategories);
      if (!map.has(key)) {
        map.set(key, canonical);
      }
    };

    canonicalCategories.forEach(registerTier);
    pricingRules.forEach((r) => registerTier(r?.category || r?.pricingCategory || r?.tier));
    clients.forEach((c) => {
      if (c?.pricingCategory) registerTier(c.pricingCategory);
    });

    if (map.size === 0) {
      return ['T1', 'T2', 'T3', 'T4'];
    }

    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories, pricingRules, clients]);

  // Unique cities list
  const uniqueCities = useMemo(() => {
    const set = new Set<string>();
    clients.forEach((c) => {
      if (c.city && typeof c.city === 'string' && c.city.trim() !== '' && c.city.trim() !== 'N/A') {
        set.add(c.city.trim());
      }
    });
    return Array.from(set).sort();
  }, [clients]);

  // Detect orphan clients (sales rep unassigned or not matching registered team)
  const orphanClients = useMemo(() => {
    const validEmails = new Set<string>();
    salesOptions.forEach((o) => {
      o.emails.forEach((e) => validEmails.add(e.toLowerCase().trim()));
    });
    return clients.filter((c) => {
      const email = (c.salesPersonEmail || c.salesEmail || c.assignedSales || '').toLowerCase().trim();
      const name = (c.salesPersonName || '').trim();
      if (!email && !name) return true;
      if (email && !validEmails.has(email)) return true;
      return false;
    });
  }, [clients, salesOptions]);

  // Toggle sorting
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  // Filtered and sorted clients
  const filteredClients = useMemo(() => {
    let result = [...clients];

    // Search query across company name, contact person, city, GSTIN, proposal number
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter((c) => {
        const company = String(c.companyName || c.name || '').toLowerCase();
        const contact = String(c.contactPerson || '').toLowerCase();
        const city = String(c.city || '').toLowerCase();
        const gstin = String(c.gstin || '').toLowerCase();
        const proposal = String(c.proposalNumber || '').toLowerCase();
        const email = String(c.email || '').toLowerCase();
        const phone = String(c.phone || c.mobile || '').toLowerCase();
        return (
          company.includes(q) ||
          contact.includes(q) ||
          city.includes(q) ||
          gstin.includes(q) ||
          proposal.includes(q) ||
          email.includes(q) ||
          phone.includes(q)
        );
      });
    }

    // Sales Rep Filter
    if (salesFilter !== 'ALL') {
      if (salesFilter === '__UNASSIGNED__') {
        result = result.filter((c) => {
          const raw = resolveClientSalesName(c.salesPersonEmail || c.salesEmail || c.salesPersonName, users);
          return raw === '—' || !raw;
        });
      } else {
        result = result.filter((c) => {
          const raw = resolveClientSalesName(c.salesPersonEmail || c.salesEmail || c.salesPersonName, users);
          return raw.toLowerCase() === salesFilter.toLowerCase();
        });
      }
    }

    // Category Filter (normalized so T0 BHIMANI / T0 Bhimani unify cleanly)
    if (categoryFilter !== 'ALL') {
      const targetKey = normalizeCategoryKey(categoryFilter);
      result = result.filter(
        (c) => normalizeCategoryKey(c.pricingCategory || 'T1') === targetKey
      );
    }

    // Status Filter
    if (statusFilter !== 'ALL') {
      result = result.filter((c) => (c.status || 'approved') === statusFilter);
    }

    // City Filter
    if (cityFilter !== 'ALL') {
      result = result.filter((c) => c.city === cityFilter);
    }

    // Commercial Model Filter
    if (commercialModelFilter !== 'ALL') {
      result = result.filter((c) => (c.commercialModel || 'PER_KW') === commercialModelFilter);
    }

    // Sorting
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case 'companyName': {
          const nameA = String(a.companyName || a.name || '').toLowerCase();
          const nameB = String(b.companyName || b.name || '').toLowerCase();
          comparison = nameA.localeCompare(nameB);
          break;
        }
        case 'contactPerson': {
          const cpA = String(a.contactPerson || '').toLowerCase();
          const cpB = String(b.contactPerson || '').toLowerCase();
          comparison = cpA.localeCompare(cpB);
          break;
        }
        case 'city': {
          const cityA = String(a.city || '').toLowerCase();
          const cityB = String(b.city || '').toLowerCase();
          comparison = cityA.localeCompare(cityB);
          break;
        }
        case 'sales': {
          const sA = resolveClientSalesName(a.salesPersonEmail || a.salesPersonName, users).toLowerCase();
          const sB = resolveClientSalesName(b.salesPersonEmail || b.salesPersonName, users).toLowerCase();
          comparison = sA.localeCompare(sB);
          break;
        }
        case 'pricingCategory': {
          const catA = String(a.pricingCategory || 'T1');
          const catB = String(b.pricingCategory || 'T1');
          comparison = catA.localeCompare(catB);
          break;
        }
        case 'status': {
          const stA = String(a.status || 'approved');
          const stB = String(b.status || 'approved');
          comparison = stA.localeCompare(stB);
          break;
        }
        case 'createdAt':
        default: {
          const timeA = getClientSafeTimestamp(a);
          const timeB = getClientSafeTimestamp(b);
          comparison = timeA - timeB;
          break;
        }
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [
    clients,
    searchQuery,
    salesFilter,
    categoryFilter,
    statusFilter,
    cityFilter,
    commercialModelFilter,
    sortField,
    sortOrder,
    users
  ]);

  // Bulk selection toggles
  const handleToggleSelectAll = () => {
    if (selectedClientIds.size === filteredClients.length) {
      setSelectedClientIds(new Set());
    } else {
      setSelectedClientIds(new Set(filteredClients.map((c) => c.id)));
    }
  };

  const handleToggleSelectClient = (id: string) => {
    setSelectedClientIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Export filtered clients to Excel
  const handleExportToExcel = () => {
    if (filteredClients.length === 0) return;

    const dataRows = filteredClients.map((c) => {
      const salesName = resolveClientSalesName(c.salesPersonEmail || c.salesPersonName, users);
      return {
        'Client ID': c.id,
        'Company Name': c.companyName || c.name || 'N/A',
        'Contact Person': c.contactPerson || 'N/A',
        'Email': c.email || 'N/A',
        'Phone': c.phone || c.mobile || 'N/A',
        'City': c.city || 'N/A',
        'GSTIN': c.gstin || 'N/A',
        'Sales Executive': salesName,
        'Pricing Tier': c.pricingCategory || 'T1',
        'Commercial Model': c.commercialModel || 'PER_KW',
        'Proposal Ref': c.proposalNumber || 'Direct',
        'Status': c.status || 'approved',
        'Created Date': c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-IN') : 'N/A'
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Enterprise Clients');
    XLSX.writeFile(workbook, `Solarithm_Clients_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Bulk Category Migration
  const handleExecuteBulkCategoryChange = async () => {
    try {
      const sourceKey = normalizeCategoryKey(bulkSourceTier);
      const targets = filteredClients.filter(
        (c) =>
          (selectedClientIds.size === 0 || selectedClientIds.has(c.id)) &&
          normalizeCategoryKey(c.pricingCategory || 'T1') === sourceKey
      );
      if (targets.length === 0) {
        alert(`No clients currently matched source tier ${bulkSourceTier}.`);
        return;
      }

      const batch = writeBatch(db);
      const today = new Date().toISOString().split('T')[0];

      targets.forEach((c) => {
        const clientRef = doc(db, COLLECTIONS.CLIENTS, c.id);
        const existingHistory = Array.isArray(c.pricingCategoryHistory) ? [...c.pricingCategoryHistory] : [];
        
        // Close prior period
        const updatedHistory = existingHistory.map((h: any) => {
          if (!h.effectiveTo) return { ...h, effectiveTo: today };
          return h;
        });

        // Add new period
        updatedHistory.push({
          tier: bulkTargetTier,
          effectiveFrom: today,
          effectiveTo: null,
          reason: bulkTierReason || 'Bulk Category Migration',
          updatedBy: currentEmail
        });

        batch.update(clientRef, {
          pricingCategory: bulkTargetTier,
          pricingCategoryHistory: updatedHistory,
          updatedAt: new Date().toISOString()
        });

        if (onClientUpdated) {
          onClientUpdated({
            ...c,
            pricingCategory: bulkTargetTier,
            pricingCategoryHistory: updatedHistory
          });
        }
      });

      await batch.commit();

      await logAuditEvent({
        action: 'BULK_CLIENT_CATEGORY_MIGRATED',
        actor: currentEmail,
        details: {
          sourceTier: bulkSourceTier,
          targetTier: bulkTargetTier,
          affectedCount: targets.length,
          reason: bulkTierReason
        }
      });

      setIsBulkCategoryModalOpen(false);
      setSelectedClientIds(new Set());
    } catch (err) {
      console.error('Error executing bulk category change:', err);
      alert('Failed to execute bulk category migration.');
    }
  };

  // Bulk Sales Rep Reassignment
  const handleExecuteBulkSalesChange = async () => {
    if (!bulkTargetSalesRep) return;
    try {
      const targetIds = selectedClientIds.size > 0 
        ? Array.from(selectedClientIds) 
        : filteredClients.map((c) => c.id);

      if (targetIds.length === 0) return;

      const foundRep = salesOptions.find((o) => o.name === bulkTargetSalesRep || o.emails.includes(bulkTargetSalesRep));
      const repName = foundRep ? foundRep.name : bulkTargetSalesRep;
      const repEmail = foundRep ? (foundRep.emails[0] || bulkTargetSalesRep) : bulkTargetSalesRep;

      const batch = writeBatch(db);
      targetIds.forEach((id) => {
        const clientRef = doc(db, COLLECTIONS.CLIENTS, id);
        batch.update(clientRef, {
          salesPersonName: repName,
          salesPersonEmail: repEmail,
          updatedAt: new Date().toISOString()
        });

        const original = clients.find((c) => c.id === id);
        if (original && onClientUpdated) {
          onClientUpdated({
            ...original,
            salesPersonName: repName,
            salesPersonEmail: repEmail
          });
        }
      });

      await batch.commit();

      await logAuditEvent({
        action: 'BULK_SALES_REP_REASSIGNED',
        actor: currentEmail,
        details: {
          targetRepName: repName,
          targetRepEmail: repEmail,
          affectedCount: targetIds.length
        }
      });

      setIsBulkSalesModalOpen(false);
      setSelectedClientIds(new Set());
    } catch (err) {
      console.error('Error bulk reassigning sales rep:', err);
      alert('Failed to reassign sales representatives.');
    }
  };

  // Sweep and adopt orphan clients
  const handleSweepOrphanedClients = async () => {
    if (orphanClients.length === 0) {
      alert('No orphaned client accounts detected! All clients have valid sales attributions.');
      return;
    }

    try {
      const batch = writeBatch(db);
      const foundOwner = salesOptions.find((o) => o.emails.includes(orphanAdoptOwner) || o.name === orphanAdoptOwner);
      const ownerName = foundOwner ? foundOwner.name : 'Executive Owner';

      orphanClients.forEach((c) => {
        const clientRef = doc(db, COLLECTIONS.CLIENTS, c.id);
        batch.update(clientRef, {
          salesPersonName: ownerName,
          salesPersonEmail: orphanAdoptOwner,
          updatedAt: new Date().toISOString()
        });

        if (onClientUpdated) {
          onClientUpdated({
            ...c,
            salesPersonName: ownerName,
            salesPersonEmail: orphanAdoptOwner
          });
        }
      });

      await batch.commit();

      await logAuditEvent({
        action: 'ORPHAN_CLIENTS_SWEEP_ADOPTED',
        actor: currentEmail,
        details: {
          assignedOwner: orphanAdoptOwner,
          adoptedCount: orphanClients.length
        }
      });

      setIsSyncOrphansModalOpen(false);
    } catch (err) {
      console.error('Error sweeping orphan clients:', err);
      alert('Failed to adopt orphan clients.');
    }
  };

  // Delete Client Confirmation
  const handleConfirmDelete = async () => {
    if (!clientToDelete) return;
    try {
      const docRef = doc(db, COLLECTIONS.CLIENTS, clientToDelete.id);
      await deleteDoc(docRef);

      await logAuditEvent({
        action: 'CLIENT_DELETED',
        target: clientToDelete.id,
        actor: currentEmail,
        details: { companyName: clientToDelete.companyName || clientToDelete.name }
      });

      setIsDeleteModalOpen(false);
      setClientToDelete(null);
    } catch (err) {
      console.error('Error deleting client:', err);
      alert('Failed to delete client record.');
    }
  };

  // Add Effective-Dated Tier Transition
  const handleAddTierTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientForTierHistory) return;

    try {
      setSavingTierHistory(true);
      const existingHistory = Array.isArray(clientForTierHistory.pricingCategoryHistory)
        ? [...clientForTierHistory.pricingCategoryHistory]
        : [];

      // Close previous active period
      const closedHistory = existingHistory.map((item: any) => {
        if (!item.effectiveTo && (!newTierTransition.effectiveFrom || item.effectiveFrom <= newTierTransition.effectiveFrom)) {
          return { ...item, effectiveTo: newTierTransition.effectiveFrom };
        }
        return item;
      });

      // Add new period
      const newEntry = {
        tier: newTierTransition.tier,
        effectiveFrom: newTierTransition.effectiveFrom,
        effectiveTo: newTierTransition.effectiveTo || null,
        reason: newTierTransition.reason || 'Manual Tier Update',
        updatedBy: currentEmail
      };

      const updatedHistory = [...closedHistory, newEntry];

      const clientRef = doc(db, COLLECTIONS.CLIENTS, clientForTierHistory.id);
      await updateDoc(clientRef, {
        pricingCategory: newTierTransition.tier,
        pricingCategoryHistory: updatedHistory,
        updatedAt: new Date().toISOString()
      });

      const updatedClient = {
        ...clientForTierHistory,
        pricingCategory: newTierTransition.tier,
        pricingCategoryHistory: updatedHistory
      };

      setClientForTierHistory(updatedClient);
      if (onClientUpdated) onClientUpdated(updatedClient);

      await logAuditEvent({
        action: 'CLIENT_TIER_HISTORY_TRANSITIONED',
        target: clientForTierHistory.id,
        actor: currentEmail,
        details: newEntry
      });

      // Reset transition form
      setNewTierTransition({
        tier: 'T1',
        effectiveFrom: new Date().toISOString().split('T')[0],
        effectiveTo: '',
        reason: 'Executive Rate Adjustment'
      });
    } catch (err) {
      console.error('Error scheduling tier transition:', err);
      alert('Failed to save tier transition.');
    } finally {
      setSavingTierHistory(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner / Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-2xl bg-white dark:bg-gradient-to-r dark:from-[#181818] dark:to-[#121212] border border-gray-200 dark:border-[#262626] shadow-xl">
        <div className="flex items-center space-x-3.5">
          <div className="p-3 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37]">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white tracking-wide">Enterprise Client Management</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-[#242424] text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-[#333333] font-mono">
                {filteredClients.length} of {clients.length} Clients
              </span>
              {orphanClients.length > 0 && (
                <button
                  onClick={() => setIsSyncOrphansModalOpen(true)}
                  className="flex items-center gap-1.5 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/20 transition-colors"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>{orphanClients.length} Orphans</span>
                </button>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Enterprise accounts directory, dynamic sales attribution, effective tier history, and dual commercial model engine
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Bulk Category Change */}
          <button
            onClick={() => setIsBulkCategoryModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-[#202020] hover:bg-gray-200 dark:hover:bg-[#282828] border border-gray-300 dark:border-[#333333] transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Bulk Category</span>
          </button>

          {/* Bulk Sales Rep */}
          <button
            onClick={() => setIsBulkSalesModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-[#202020] hover:bg-gray-200 dark:hover:bg-[#282828] border border-gray-300 dark:border-[#333333] transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
            <span>Reassign Rep</span>
          </button>

          {/* Sync Orphans */}
          <button
            onClick={() => setIsSyncOrphansModalOpen(true)}
            className="flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-200 bg-gray-100 dark:bg-[#202020] hover:bg-gray-200 dark:hover:bg-[#282828] border border-gray-300 dark:border-[#333333] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
            <span>Sync Orphans</span>
          </button>

          {/* Export to Excel */}
          <button
            onClick={handleExportToExcel}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>

          {/* Add Client CTA */}
          <button
            onClick={() => {
              setSelectedClientForEdit(null);
              setIsClientModalOpen(true);
            }}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20"
          >
            <Plus className="w-4 h-4" />
            <span>Add Client</span>
          </button>
        </div>
      </div>

      {/* Multi-Field Filter Toolbar */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#242424] space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Real-time search */}
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, contact, city, GSTIN, proposal..."
              className="w-full bg-gray-50 dark:bg-[#1F1F1F] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-8 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Sales Rep Filter */}
          <div>
            <SearchableSelect
              value={salesFilter}
              onChange={setSalesFilter}
              options={[
                { value: 'ALL', label: 'Sales: All Executives' },
                { value: '__UNASSIGNED__', label: 'Sales: Unassigned / Orphan' },
                ...salesOptions.map((s) => ({
                  value: s.name,
                  label: `${s.name} (${s.clientCount})`
                }))
              ]}
              searchPlaceholder="Filter sales executive..."
            />
          </div>

          {/* Pricing Category Filter */}
          <div>
            <SearchableSelect
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={[
                { value: 'ALL', label: 'Tier: All Categories' },
                ...availableTiers.map((t) => ({ value: t, label: t }))
              ]}
              searchPlaceholder="Filter pricing tier..."
            />
          </div>

          {/* Status Filter */}
          <div>
            <SearchableSelect
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'ALL', label: 'Status: All' },
                { value: 'approved', label: 'Approved' },
                { value: 'pending_approval', label: 'Pending Approval' },
                { value: 'rejected', label: 'Rejected' }
              ]}
              searchPlaceholder="Filter status..."
            />
          </div>

          {/* Commercial Model Filter */}
          <div>
            <SearchableSelect
              value={commercialModelFilter}
              onChange={setCommercialModelFilter}
              options={[
                { value: 'ALL', label: 'Model: All Models' },
                { value: 'PER_KW', label: 'Per kW Slabs' },
                { value: 'FIXED_PACKAGE', label: 'Fixed Package Retainer' }
              ]}
              searchPlaceholder="Filter commercial model..."
            />
          </div>
        </div>

        {/* Selected rows batch banner */}
        {selectedClientIds.size > 0 && (
          <div className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-xs">
            <span className="font-semibold text-[#D4AF37]">
              {selectedClientIds.size} client{selectedClientIds.size > 1 ? 's' : ''} selected
            </span>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setIsBulkSalesModalOpen(true)}
                className="px-2.5 py-1 rounded bg-gray-100 dark:bg-[#242424] hover:bg-gray-200 dark:hover:bg-[#303030] text-gray-700 dark:text-gray-200 text-[11px] font-medium"
              >
                Reassign Selected
              </button>
              <button
                onClick={() => setSelectedClientIds(new Set())}
                className="px-2.5 py-1 rounded bg-gray-100 dark:bg-[#242424] hover:bg-gray-200 dark:hover:bg-[#303030] text-gray-500 dark:text-gray-400 text-[11px]"
              >
                Clear Selection
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Clients Table */}
      <div className="bg-white dark:bg-[#141414] border border-gray-200 dark:border-[#242424] rounded-2xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-gray-50 dark:bg-[#1C1C1C] border-b border-gray-200 dark:border-[#2A2A2A] text-gray-600 dark:text-gray-400 select-none">
                <th className="py-3 px-3 w-10 text-center">
                  <button onClick={handleToggleSelectAll} className="text-gray-400 hover:text-gray-700 dark:hover:text-white">
                    {selectedClientIds.size === filteredClients.length && filteredClients.length > 0 ? (
                      <CheckSquare className="w-4 h-4 text-[#D4AF37]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th
                  onClick={() => handleSort('companyName')}
                  className="py-3 px-4 font-semibold hover:text-white cursor-pointer transition-colors"
                >
                  <div className="flex items-center space-x-1.5">
                    <span>Company / Contact</span>
                    {sortField === 'companyName' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ArrowDown className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-600" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 font-semibold">Contact Info</th>
                <th
                  onClick={() => handleSort('city')}
                  className="py-3 px-4 font-semibold hover:text-white cursor-pointer transition-colors"
                >
                  <div className="flex items-center space-x-1.5">
                    <span>City</span>
                    {sortField === 'city' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ArrowDown className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-600" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 font-semibold">Proposal Ref & Date</th>
                <th
                  onClick={() => handleSort('sales')}
                  className="py-3 px-4 font-semibold hover:text-white cursor-pointer transition-colors"
                >
                  <div className="flex items-center space-x-1.5">
                    <span>Sales Executive</span>
                    {sortField === 'sales' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ArrowDown className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-600" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('pricingCategory')}
                  className="py-3 px-4 font-semibold hover:text-white cursor-pointer transition-colors"
                >
                  <div className="flex items-center space-x-1.5">
                    <span>Pricing / Model</span>
                    {sortField === 'pricingCategory' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ArrowDown className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-600" />
                    )}
                  </div>
                </th>
                <th
                  onClick={() => handleSort('status')}
                  className="py-3 px-4 font-semibold hover:text-white cursor-pointer transition-colors"
                >
                  <div className="flex items-center space-x-1.5">
                    <span>Status</span>
                    {sortField === 'status' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ArrowDown className="w-3.5 h-3.5 text-[#D4AF37]" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-gray-600" />
                    )}
                  </div>
                </th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#202020]">
              {filteredClients.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-gray-500">
                    <Building2 className="w-10 h-10 mx-auto mb-2 text-gray-400 dark:text-gray-600" />
                    <p className="text-sm font-medium">No enterprise clients found matching current filters.</p>
                  </td>
                </tr>
              ) : (
                filteredClients.map((client) => {
                  const isSelected = selectedClientIds.has(client.id);
                  const salesName = resolveClientSalesName(client.salesPersonEmail || client.salesPersonName, users);
                  const isOrphan = salesName === '—';
                  const isRetainer = client.commercialModel === 'FIXED_PACKAGE';

                  return (
                    <tr
                      key={client.id}
                      className={`hover:bg-gray-50 dark:hover:bg-[#1A1A1A] transition-colors ${
                        isSelected ? 'bg-[#D4AF37]/5' : ''
                      }`}
                    >
                      {/* Select Checkbox */}
                      <td className="py-3.5 px-3 text-center">
                        <button
                          onClick={() => handleToggleSelectClient(client.id)}
                          className="text-gray-400 hover:text-gray-700 dark:hover:text-white"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#D4AF37]" />
                          ) : (
                            <Square className="w-4 h-4 text-gray-400 dark:text-gray-600" />
                          )}
                        </button>
                      </td>

                      {/* Company / Contact */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-gray-900 dark:text-white text-xs tracking-wide">
                          {client.companyName || client.name || 'Unnamed Company'}
                        </div>
                        <div className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5 mt-0.5">
                          {client.contactPerson && <span>{client.contactPerson}</span>}
                          {client.gstin && (
                            <span className="font-mono text-[10px] text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-[#222222] px-1.5 py-0.2 rounded border border-gray-200 dark:border-[#333333]">
                              {client.gstin}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Contact Info */}
                      <td className="py-3.5 px-4 text-gray-600 dark:text-gray-300">
                        {client.email && (
                          <div className="text-[11px] text-gray-700 dark:text-gray-300 truncate max-w-[180px]">
                            {client.email}
                          </div>
                        )}
                        {client.phone && (
                          <div className="text-[10px] text-gray-500 dark:text-gray-400 font-mono mt-0.5">
                            {client.phone}
                          </div>
                        )}
                        {!client.email && !client.phone && <span className="text-gray-400 dark:text-gray-600">—</span>}
                      </td>

                      {/* City */}
                      <td className="py-3.5 px-4 text-gray-700 dark:text-gray-300 font-medium">
                        {client.city || '—'}
                      </td>

                      {/* Proposal Ref & Date */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-xs text-[#D4AF37]">
                          {client.proposalNumber || 'Direct Onboarding'}
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                          {client.createdAt
                            ? new Date(client.createdAt).toLocaleDateString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric'
                              })
                            : '—'}
                        </div>
                      </td>

                      {/* Sales Representative */}
                      <td className="py-3.5 px-4">
                        {isOrphan ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-500 dark:text-amber-400 border border-amber-500/20">
                            <AlertCircle className="w-3 h-3" />
                            Unassigned
                          </span>
                        ) : (
                          <div className="font-semibold text-gray-800 dark:text-gray-200">{salesName}</div>
                        )}
                      </td>

                      {/* Pricing Tier / Model */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md font-mono font-bold text-xs bg-gray-100 dark:bg-[#242424] text-[#D4AF37] border border-gray-200 dark:border-[#3A3A3A]">
                            {client.pricingCategory || 'T1'}
                          </span>
                          {isRetainer ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/30">
                              Retainer
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-gray-100 dark:bg-[#222222] text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-[#333333]">
                              Per kW
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        {client.status === 'approved' || !client.status ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-500/10 text-green-600 dark:text-green-400 border border-green-500/20">
                            <CheckCircle2 className="w-3 h-3" />
                            Approved
                          </span>
                        ) : client.status === 'pending_approval' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                            <Clock className="w-3 h-3" />
                            Pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
                            <AlertCircle className="w-3 h-3" />
                            Rejected
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end space-x-2">
                          {/* Inspect Tier History */}
                          <button
                            onClick={() => {
                              setClientForTierHistory(client);
                              setIsTierHistoryModalOpen(true);
                            }}
                            title="Inspect Tier History & Schedule Transition"
                            className="p-1.5 rounded-lg text-gray-400 hover:text-[#D4AF37] hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                          >
                            <History className="w-4 h-4" />
                          </button>

                          {/* Edit Client */}
                          <button
                            onClick={() => {
                              setSelectedClientForEdit(client);
                              setIsClientModalOpen(true);
                            }}
                            title="Edit Client"
                            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                          >
                            <Edit className="w-4 h-4" />
                          </button>

                          {/* Delete Client */}
                          <button
                            onClick={() => {
                              setClientToDelete(client);
                              setIsDeleteModalOpen(true);
                            }}
                            title="Delete Client"
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL 1: Registration & Edit Client Modal */}
      <ClientModal
        isOpen={isClientModalOpen}
        onClose={() => {
          setIsClientModalOpen(false);
          setSelectedClientForEdit(null);
        }}
        onClientSaved={(saved) => {
          if (onClientUpdated) onClientUpdated(saved);
        }}
        client={selectedClientForEdit}
        users={users}
        proposals={proposals}
        pricingRules={pricingRules}
        currentEmail={currentEmail}
      />

      {/* MODAL 2: Effective-Dated Tier History & Scheduling Timeline */}
      {isTierHistoryModalOpen && clientForTierHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md overflow-y-auto">
          <div className="relative w-full max-w-2xl bg-[#141414] border border-[#2A2A2A] rounded-2xl shadow-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-5 border-b border-[#222222] bg-[#181818]">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37]">
                  <History className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white tracking-wide">
                    Pricing Category History: {clientForTierHistory.companyName || clientForTierHistory.name}
                  </h3>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Effective-dated commercial transition audit trail
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsTierHistoryModalOpen(false);
                  setClientForTierHistory(null);
                }}
                className="p-1.5 text-gray-400 hover:text-white rounded-lg hover:bg-[#252525]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Historical Timeline */}
              <div>
                <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">
                  Historical Timeline
                </h4>
                <div className="space-y-3">
                  {Array.isArray(clientForTierHistory.pricingCategoryHistory) && clientForTierHistory.pricingCategoryHistory.length > 0 ? (
                    clientForTierHistory.pricingCategoryHistory.map((h: any, idx: number) => {
                      const isCurrent = !h.effectiveTo;
                      return (
                        <div
                          key={idx}
                          className={`p-3.5 rounded-xl border flex items-center justify-between ${
                            isCurrent
                              ? 'bg-[#D4AF37]/10 border-[#D4AF37]/40 text-white'
                              : 'bg-[#1C1C1C] border-[#2A2A2A] text-gray-300'
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center space-x-2">
                              <span className="font-mono font-bold text-sm text-[#D4AF37]">
                                {h.tier} Tier
                              </span>
                              {isCurrent && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#D4AF37] text-black">
                                  Current Active
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-gray-400">
                              {h.reason || 'Rate Schedule Transition'}
                            </div>
                          </div>
                          <div className="text-right text-xs">
                            <div className="font-mono text-gray-200">
                              {h.effectiveFrom} {h.effectiveTo ? `→ ${h.effectiveTo}` : '→ Present'}
                            </div>
                            {h.updatedBy && (
                              <div className="text-[10px] text-gray-500 mt-0.5">by {h.updatedBy}</div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-4 bg-[#1C1C1C] rounded-xl border border-[#2A2A2A] text-center text-xs text-gray-400">
                      No past transitions recorded. Current tier is <span className="font-bold text-[#D4AF37]">{clientForTierHistory.pricingCategory || 'T1'}</span>.
                    </div>
                  )}
                </div>
              </div>

              {/* Schedule New Transition Form */}
              <form onSubmit={handleAddTierTransition} className="p-4 bg-[#181818] rounded-xl border border-[#2E2E2E] space-y-4">
                <h4 className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-4 h-4" />
                  Schedule / Apply New Tier Transition
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-300 mb-1">Target Tier</label>
                    <SearchableSelect
                      value={newTierTransition.tier}
                      onChange={(val) => setNewTierTransition((prev) => ({ ...prev, tier: val }))}
                      options={availableTiers.map((t) => ({ value: t, label: t }))}
                      searchPlaceholder="Search pricing tier..."
                      triggerClassName="!bg-[#202020] !border-[#3A3A3A] !text-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-300 mb-1">Effective From</label>
                    <input
                      type="date"
                      required
                      value={newTierTransition.effectiveFrom}
                      onChange={(e) => setNewTierTransition(prev => ({ ...prev, effectiveFrom: e.target.value }))}
                      className="w-full bg-[#202020] border border-[#3A3A3A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-gray-300 mb-1">Reason / Note</label>
                    <input
                      type="text"
                      value={newTierTransition.reason}
                      onChange={(e) => setNewTierTransition(prev => ({ ...prev, reason: e.target.value }))}
                      placeholder="e.g. Volume Contract Renewal"
                      className="w-full bg-[#202020] border border-[#3A3A3A] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={savingTierHistory}
                    className="flex items-center space-x-2 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50"
                  >
                    {savingTierHistory && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Apply Transition</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Bulk Change Category */}
      {isBulkCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#161616] border border-[#2E2E2E] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#242424]">
              <div className="flex items-center space-x-2.5">
                <SlidersHorizontal className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="text-base font-bold text-white">Bulk Change Pricing Category</h3>
              </div>
              <button
                onClick={() => setIsBulkCategoryModalOpen(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-400">
              Migrate clients en masse from one pricing slab tier to another. All migrated clients will have an effective-dated entry added to their pricing category history.
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">Source Category Tier</label>
                <SearchableSelect
                  value={bulkSourceTier}
                  onChange={setBulkSourceTier}
                  options={availableTiers.map((t) => ({ value: t, label: t }))}
                  searchPlaceholder="Search source tier..."
                  triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-white"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">Target Category Tier</label>
                <SearchableSelect
                  value={bulkTargetTier}
                  onChange={setBulkTargetTier}
                  options={availableTiers.map((t) => ({ value: t, label: t }))}
                  searchPlaceholder="Search target tier..."
                  triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">Reason for Migration</label>
                <input
                  type="text"
                  value={bulkTierReason}
                  onChange={(e) => setBulkTierReason(e.target.value)}
                  placeholder="e.g. Standard 2026 Tier Revision"
                  className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#242424]">
              <button
                type="button"
                onClick={() => setIsBulkCategoryModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecuteBulkCategoryChange}
                className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20"
              >
                Execute Migration
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: Bulk Reassign Sales Rep */}
      {isBulkSalesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#161616] border border-[#2E2E2E] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#242424]">
              <div className="flex items-center space-x-2.5">
                <Users className="w-5 h-5 text-cyan-400" />
                <h3 className="text-base font-bold text-white">Reassign Sales Representative</h3>
              </div>
              <button
                onClick={() => setIsBulkSalesModalOpen(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-400">
              Reassign{' '}
              <span className="font-bold text-white">
                {selectedClientIds.size > 0 ? `${selectedClientIds.size} selected clients` : `all ${filteredClients.length} filtered clients`}
              </span>{' '}
              to a designated sales executive or executive owner.
            </p>

            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">Target Sales Executive</label>
              <SearchableSelect
                value={bulkTargetSalesRep}
                onChange={setBulkTargetSalesRep}
                options={salesOptions.map((opt) => ({
                  value: opt.name,
                  label: `${opt.name} (${opt.emails[0] || 'No Email'})`
                }))}
                placeholder="— Select Sales Executive —"
                searchPlaceholder="Search sales executive..."
                triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-white"
              />
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#242424]">
              <button
                type="button"
                onClick={() => setIsBulkSalesModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!bulkTargetSalesRep}
                onClick={handleExecuteBulkSalesChange}
                className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50"
              >
                Confirm Reassignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Sync Orphans */}
      {isSyncOrphansModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#161616] border border-[#2E2E2E] rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#242424]">
              <div className="flex items-center space-x-2.5">
                <RefreshCw className="w-5 h-5 text-emerald-400" />
                <h3 className="text-base font-bold text-white">Adopt Orphan Accounts</h3>
              </div>
              <button
                onClick={() => setIsSyncOrphansModalOpen(false)}
                className="text-gray-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-gray-300">
              Found <span className="font-bold text-amber-400">{orphanClients.length} orphaned client accounts</span> with unassigned sales representatives or inactive staff emails.
            </p>

            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">Adopt Under Executive Owner</label>
              <SearchableSelect
                value={orphanAdoptOwner}
                onChange={setOrphanAdoptOwner}
                options={salesOptions.map((opt) => ({
                  value: opt.emails[0] || opt.name,
                  label: `${opt.name} (${opt.emails[0] || 'No Email'})`
                }))}
                placeholder="Select executive owner..."
                searchPlaceholder="Search executive owner..."
                triggerClassName="!bg-[#1F1F1F] !border-[#333333] !text-white"
              />
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#242424]">
              <button
                type="button"
                onClick={() => setIsSyncOrphansModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSweepOrphanedClients}
                className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20"
              >
                Adopt All Orphans
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: Confirm Delete */}
      <ConfirmModal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          setIsDeleteModalOpen(false);
          setClientToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Enterprise Client Record"
        message={
          clientToDelete
            ? `Are you sure you want to delete "${clientToDelete.companyName || clientToDelete.name}"? This action removes the client from Firestore.`
            : 'Are you sure you want to delete this client?'
        }
        confirmText="Delete Client"
        variant="danger"
      />
    </div>
  );
}
