'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2,
  User,
  Mail,
  Phone,
  MapPin,
  FileText,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  Calendar,
  Layers,
  Briefcase,
  Calculator,
  Loader2,
  Tag
} from 'lucide-react';
import { doc, setDoc, updateDoc, collection, addDoc } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, CLIENT_FIELDS } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { logAuditEvent } from '@/src/lib/masterHub';
import { buildClientSalesOptions } from '@/src/lib/projectUtils';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';
import SearchableSelect from './SearchableSelect';

interface ClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  onClientSaved: (client: any) => void;
  client?: any | null;
  users?: any[];
  proposals?: any[];
  pricingRules?: any[];
  currentEmail?: string;
}

const SCOPE_OPTIONS = [
  'Pre-Design',
  'Detailed Engineering',
  'CEIG / Statutory Approvals',
  'Turnkey Engineering (Pre + Post)',
  'Full Design Package'
];

export default function ClientModal({
  isOpen,
  onClose,
  onClientSaved,
  client = null,
  users = [],
  proposals = [],
  pricingRules = [],
  currentEmail = 'owner@solarithmdesign.com'
}: ClientModalProps) {
  const isEditing = Boolean(client && client.id);

  // Form states
  const [companyName, setCompanyName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  
  // Sales attribution
  const [salesPersonEmail, setSalesPersonEmail] = useState('');
  const [salesPersonName, setSalesPersonName] = useState('');

  // Proposal binding
  const [proposalNumber, setProposalNumber] = useState('');

  // Commercial Model Engine
  const [commercialModel, setCommercialModel] = useState<'PER_KW' | 'FIXED_PACKAGE'>('PER_KW');
  const [pricingCategory, setPricingCategory] = useState('T1');
  const [status, setStatus] = useState<'approved' | 'pending_approval' | 'rejected'>('approved');

  // Fixed Package Retainer parameters
  const [scopeCovered, setScopeCovered] = useState('Pre-Design');
  const [ppm, setPpm] = useState<number>(100);
  const [durationMonths, setDurationMonths] = useState<number>(3);
  const [bonusProjects, setBonusProjects] = useState<number>(10);
  const [upfrontPrice, setUpfrontPrice] = useState<number>(135000);
  const [startDate, setStartDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [fallbackTier, setFallbackTier] = useState('T1');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sales options
  const salesOptions = useMemo(() => {
    return buildClientSalesOptions(client ? [client] : [], users);
  }, [client, users]);

  const { canonicalCategories } = useDynamicTaxonomy(pricingRules);

  // Pricing tiers linked strictly to Price Engine / dynamic taxonomy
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
    if (client?.pricingCategory) {
      registerTier(client.pricingCategory);
    }

    if (map.size === 0) {
      return ['T1', 'T2', 'T3', 'T4'];
    }

    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories, pricingRules, client?.pricingCategory]);

  const latestInitRef = useRef({ client, availableTiers });
  useEffect(() => {
    latestInitRef.current = { client, availableTiers };
  }, [client, availableTiers]);

  // Initialize or reset form
  useEffect(() => {
    if (isOpen) {
      const { client: curClient, availableTiers: curTiers } = latestInitRef.current;
      setErrorMsg(null);
      if (curClient) {
        const resolvedClientTier =
          resolveCanonicalCategory(curClient.pricingCategory || 'T1', curTiers) || 'T1';
        setCompanyName(curClient.companyName || curClient.name || '');
        setContactPerson(curClient.contactPerson || '');
        setEmail(curClient.email || '');
        setPhone(curClient.phone || curClient.mobile || '');
        setCity(curClient.city || '');
        setGstin(curClient.gstin || '');
        setAddress(curClient.address || curClient.fullAddress || '');
        setSalesPersonEmail(curClient.salesPersonEmail || curClient.salesEmail || curClient.assignedSales || '');
        setSalesPersonName(curClient.salesPersonName || '');
        setProposalNumber(curClient.proposalNumber || '');
        setPricingCategory(resolvedClientTier);
        setStatus(curClient.status || 'approved');
        setCommercialModel((curClient.commercialModel || 'PER_KW') as 'PER_KW' | 'FIXED_PACKAGE');

        if (curClient.subscriptionPlan) {
          setScopeCovered(curClient.subscriptionPlan.scopeCovered || 'Pre-Design');
          setDurationMonths(curClient.subscriptionPlan.durationMonths || 3);
          setUpfrontPrice(curClient.subscriptionPlan.upfrontPrice || 135000);
          setStartDate(curClient.subscriptionPlan.startDate || new Date().toISOString().split('T')[0]);
          if (curClient.subscriptionPlan.fallbackTier) {
            setFallbackTier(
              resolveCanonicalCategory(curClient.subscriptionPlan.fallbackTier, curTiers) || 'T1'
            );
          }
        }
      } else {
        // Reset defaults for new client
        const defaultTier = curTiers[0] || 'T1';
        setCompanyName('');
        setContactPerson('');
        setEmail('');
        setPhone('');
        setCity('');
        setGstin('');
        setAddress('');
        setSalesPersonEmail('');
        setSalesPersonName('');
        setProposalNumber('');
        setPricingCategory(defaultTier);
        setStatus('approved');
        setCommercialModel('PER_KW');
        setScopeCovered('Pre-Design');
        setPpm(100);
        setDurationMonths(3);
        setBonusProjects(10);
        setUpfrontPrice(135000);
        setStartDate(new Date().toISOString().split('T')[0]);
        setFallbackTier(defaultTier);
      }
    }
  }, [isOpen, client?.id]);

  // Retainer calculation formulas
  const totalAllowedProjects = useMemo(() => {
    return (ppm * durationMonths) + (Number(bonusProjects) || 0);
  }, [ppm, durationMonths, bonusProjects]);

  const effectiveCostPerProject = useMemo(() => {
    if (!totalAllowedProjects || totalAllowedProjects <= 0) return 0;
    return Math.round((upfrontPrice / totalAllowedProjects) * 100) / 100;
  }, [upfrontPrice, totalAllowedProjects]);

  const computedEndDate = useMemo(() => {
    if (!startDate) return '';
    const d = new Date(startDate);
    if (isNaN(d.getTime())) return '';
    d.setMonth(d.getMonth() + durationMonths);
    return d.toISOString().split('T')[0];
  }, [startDate, durationMonths]);

  // Sync pricing tier when proposal changes (canonical resolution against Price Engine tiers)
  const handleProposalSelect = (selectedPropNum: string) => {
    setProposalNumber(selectedPropNum);
    if (!selectedPropNum) return;
    const match = proposals.find((p) => (p.proposalNumber || p.id) === selectedPropNum);
    const rawCat = match?.pricingCategory || match?.category;
    if (rawCat) {
      const canonical = resolveCanonicalCategory(rawCat, availableTiers);
      setPricingCategory(canonical || rawCat);
    }
  };

  const handleSalesSelect = (val: string) => {
    if (!val || val === 'unassigned') {
      setSalesPersonName('');
      setSalesPersonEmail('');
      return;
    }
    const found = salesOptions.find(
      (o) =>
        o.name === val ||
        o.emails.some((em) => em.toLowerCase() === val.toLowerCase())
    );
    if (found) {
      setSalesPersonName(found.name);
      setSalesPersonEmail(found.emails[0] || val);
    } else {
      setSalesPersonName(val);
      setSalesPersonEmail(val);
    }
  };

  const resolvedSalesSelectValue = useMemo(() => {
    if (salesPersonName) {
      const matchByName = salesOptions.find((o) => o.name === salesPersonName);
      if (matchByName) return matchByName.name;
    }
    if (salesPersonEmail) {
      const matchByEmail = salesOptions.find((o) =>
        o.emails.some((em) => em.toLowerCase() === salesPersonEmail.toLowerCase())
      );
      if (matchByEmail) return matchByEmail.name;
    }
    return salesPersonName || salesPersonEmail || '';
  }, [salesPersonName, salesPersonEmail, salesOptions]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim()) {
      setErrorMsg('Company Name is required.');
      return;
    }

    try {
      setSaving(true);
      setErrorMsg(null);

      const clientPayload: Record<string, any> = {
        companyName: companyName.trim(),
        contactPerson: contactPerson.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        city: city.trim(),
        gstin: gstin.trim().toUpperCase(),
        address: address.trim(),
        salesPersonEmail: salesPersonEmail.trim(),
        salesPersonName: salesPersonName.trim(),
        proposalNumber: proposalNumber.trim(),
        pricingCategory: pricingCategory.trim(),
        status,
        commercialModel,
        updatedAt: new Date().toISOString()
      };

      if (commercialModel === 'FIXED_PACKAGE') {
        clientPayload.subscriptionPlan = {
          planName: `${scopeCovered} ${durationMonths}M Retainer`,
          scopeCovered,
          projectsPerMonth: ppm,
          durationMonths,
          bonusProjects,
          totalAllowedProjects,
          upfrontPrice,
          effectiveCostPerProject,
          startDate,
          endDate: computedEndDate,
          fallbackTier,
          active: true
        };
      }

      // Add effective-dated pricing category entry if new or tier changed
      const historyEntry = {
        tier: pricingCategory,
        effectiveFrom: new Date().toISOString().split('T')[0],
        effectiveTo: null,
        reason: isEditing ? 'Tier updated via Owner Client Modal' : 'Initial Client Registration',
        updatedBy: currentEmail
      };

      if (client?.pricingCategoryHistory && Array.isArray(client.pricingCategoryHistory)) {
        if (client.pricingCategory !== pricingCategory) {
          // Close previous open-ended entry
          const prevHistory = client.pricingCategoryHistory.map((item: any) => {
            if (!item.effectiveTo) {
              return { ...item, effectiveTo: new Date().toISOString().split('T')[0] };
            }
            return item;
          });
          clientPayload.pricingCategoryHistory = [...prevHistory, historyEntry];
        }
      } else {
        clientPayload.pricingCategoryHistory = [historyEntry];
      }

      let targetId = client?.id;

      if (isEditing && targetId) {
        const clientRef = doc(db, COLLECTIONS.CLIENTS, targetId);
        const sanitized = sanitizeFirestorePayload(clientPayload);
        await updateDoc(clientRef, sanitized);

        await logAuditEvent({
          action: 'CLIENT_UPDATED',
          target: targetId,
          actor: currentEmail,
          details: { companyName, pricingCategory, commercialModel }
        });

        onClientSaved({ id: targetId, ...sanitized });
      } else {
        // Creating new client
        clientPayload.createdAt = new Date().toISOString();
        const sanitized = sanitizeFirestorePayload(clientPayload);
        const colRef = collection(db, COLLECTIONS.CLIENTS);
        const docRef = await addDoc(colRef, sanitized);
        targetId = docRef.id;

        await logAuditEvent({
          action: 'CLIENT_CREATED',
          target: targetId,
          actor: currentEmail,
          details: { companyName, pricingCategory, commercialModel }
        });

        onClientSaved({ id: targetId, ...sanitized });
      }

      onClose();
    } catch (err: any) {
      console.error('Error saving client:', err);
      setErrorMsg(err.message || 'Failed to save client details.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-md">
      <div className="relative w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#141414] border border-gray-200 dark:border-[#2A2A2A] rounded-2xl shadow-2xl">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-gray-200 dark:border-[#222222] bg-gray-50 dark:bg-[#181818]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37]">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white tracking-wide">
                {isEditing ? `Edit Enterprise Client: ${client?.companyName || ''}` : 'Register Enterprise Client'}
              </h2>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Full KYC compliance, proposal linking, and dual commercial model engine
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-white rounded-lg hover:bg-gray-100 dark:hover:bg-[#242424] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
            {/* Error Notification */}
            {errorMsg && (
              <div className="p-3 bg-red-950/60 border border-red-800/60 rounded-xl flex items-center space-x-3 text-red-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                <span>{errorMsg}</span>
              </div>
            )}
          {/* SECTION 1: KYC & Identity */}
          <div>
            <h3 className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider mb-3 flex items-center gap-2">
              <Building2 className="w-4 h-4" />
              1. Enterprise Identity & KYC
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Company Name <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Adani Solar Projects Pvt Ltd"
                    className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Contact Person</label>
                <div className="relative">
                  <User className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="e.g. Rajesh Sharma"
                    className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">GSTIN</label>
                <input
                  type="text"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="24AAACC1206D1ZM"
                  className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 uppercase font-mono focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Work Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="procurement@adani.com"
                    className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Phone / Mobile</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">City / Region</label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Ahmedabad, Gujarat"
                    className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Registered Billing Address</label>
                <textarea
                  rows={2}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, Industrial Area, PIN Code"
                  className="w-full bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#333333] rounded-lg px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: Sales Attribution & Commercial Binding */}
          <div className="pt-4 border-t border-gray-200 dark:border-[#222222]">
            <h3 className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider mb-3 flex items-center gap-2">
              <Briefcase className="w-4 h-4" />
              2. Sales Attribution & Proposal Binding
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Sales Executive Attribution</label>
                <SearchableSelect
                  value={resolvedSalesSelectValue}
                  onChange={handleSalesSelect}
                  allOptionLabel="— Unassigned (Orphan Client) —"
                  placeholder="Select sales executive..."
                  searchPlaceholder="Search sales executive..."
                  clearable
                  options={salesOptions.map((opt) => ({
                    value: opt.name,
                    label: opt.name,
                    subLabel: opt.emails[0] || 'No Email',
                    badge: `${opt.clientCount} clients`
                  }))}
                  triggerClassName="bg-gray-50 dark:bg-[#1C1C1C] border-gray-200 dark:border-[#333333] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Associated Proposal Reference</label>
                <SearchableSelect
                  value={proposalNumber}
                  onChange={handleProposalSelect}
                  allOptionLabel="— Direct Onboarding (No Proposal) —"
                  placeholder="Select proposal..."
                  searchPlaceholder="Search proposal number or client..."
                  clearable
                  options={proposals.map((p) => {
                    const pNum = p.proposalNumber || p.id;
                    const tierBadge = p.pricingCategory
                      ? resolveCanonicalCategory(p.pricingCategory, availableTiers)
                      : undefined;
                    return {
                      value: pNum,
                      label: pNum,
                      subLabel: p.clientName || undefined,
                      badge: tierBadge
                    };
                  })}
                  triggerClassName="bg-gray-50 dark:bg-[#1C1C1C] border-gray-200 dark:border-[#333333] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Approval Status</label>
                <SearchableSelect
                  value={status}
                  onChange={(val) => setStatus(val as any)}
                  placeholder="Select status..."
                  searchPlaceholder="Filter statuses..."
                  options={[
                    { value: 'approved', label: 'Approved & Active' },
                    { value: 'pending_approval', label: 'Pending Approval' },
                    { value: 'rejected', label: 'Rejected / Inactive' }
                  ]}
                  triggerClassName="bg-gray-50 dark:bg-[#1C1C1C] border-gray-200 dark:border-[#333333] rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* SECTION 3: Commercial Model Engine */}
          <div className="pt-4 border-t border-gray-200 dark:border-[#222222]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider flex items-center gap-2">
                <Calculator className="w-4 h-4" />
                3. Commercial Model Engine
              </h3>
              <div className="flex bg-gray-100 dark:bg-[#1E1E1E] p-1 rounded-xl border border-gray-200 dark:border-[#333333]">
                <button
                  type="button"
                  onClick={() => setCommercialModel('PER_KW')}
                  className={`px-3 py-1 text-xs rounded-lg font-semibold transition-all ${
                    commercialModel === 'PER_KW'
                      ? 'bg-[#D4AF37] text-black shadow-md'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  Per kW Slabs (Standard)
                </button>
                <button
                  type="button"
                  onClick={() => setCommercialModel('FIXED_PACKAGE')}
                  className={`px-3 py-1 text-xs rounded-lg font-semibold transition-all ${
                    commercialModel === 'FIXED_PACKAGE'
                      ? 'bg-[#D4AF37] text-black shadow-md'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  Fixed Package Retainer
                </button>
              </div>
            </div>

            {commercialModel === 'PER_KW' ? (
              /* Per kW Slabs Selector */
              <div className="p-4 bg-gray-50 dark:bg-[#181818] rounded-xl border border-gray-200 dark:border-[#282828] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-gray-900 dark:text-white">Active Pricing Slab Tier</span>
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Standard capacity slab rates applied per project plant capacity (kW / MW)
                    </p>
                  </div>
                  <div className="w-52">
                    <SearchableSelect
                      value={pricingCategory}
                      onChange={setPricingCategory}
                      placeholder="Select tier..."
                      searchPlaceholder="Search pricing tier..."
                      options={availableTiers.map((t) => ({
                        value: t,
                        label: `${t} Tier`,
                        badge: t
                      }))}
                      triggerClassName="bg-white dark:bg-[#202020] border-gray-300 dark:border-[#3A3A3A] rounded-lg font-bold text-[#D4AF37]"
                    />
                  </div>
                </div>
              </div>
            ) : (
              /* Fixed Package Retainer Engine */
              <div className="p-4 bg-gray-50 dark:bg-[#181818] rounded-xl border border-[#D4AF37]/30 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Scope of Work */}
                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Retainer Scope Covered</label>
                    <SearchableSelect
                      value={scopeCovered}
                      onChange={setScopeCovered}
                      placeholder="Select scope..."
                      searchPlaceholder="Search scope..."
                      options={SCOPE_OPTIONS.map((sc) => ({
                        value: sc,
                        label: sc
                      }))}
                      triggerClassName="bg-white dark:bg-[#202020] border-gray-300 dark:border-[#3A3A3A] rounded-lg"
                    />
                  </div>

                  {/* Monthly Quota (PPM) */}
                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Monthly Quota (PPM)</label>
                    <div className="flex gap-2">
                      {[100, 200, 300].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            setPpm(num);
                            // Auto-adjust default fee: ₹450 / project
                            setUpfrontPrice(num * durationMonths * 450);
                          }}
                          className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition-all ${
                            ppm === num
                              ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
                              : 'bg-white dark:bg-[#222222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#333333] hover:border-gray-500'
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Duration */}
                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Contract Duration</label>
                    <div className="flex gap-2">
                      {[
                        { m: 1, label: '1M', bonus: 0 },
                        { m: 3, label: '3M', bonus: 10 },
                        { m: 6, label: '6M', bonus: 30 }
                      ].map(({ m, label, bonus }) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            setDurationMonths(m);
                            setBonusProjects(bonus);
                            setUpfrontPrice(ppm * m * 450);
                          }}
                          className={`flex-1 py-1.5 text-xs font-bold rounded-lg border transition-all ${
                            durationMonths === m
                              ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
                              : 'bg-white dark:bg-[#222222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#333333] hover:border-gray-500'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Pricing & Bonus Row */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2 border-t border-gray-200 dark:border-[#262626]">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Upfront Fee (₹)</label>
                    <input
                      type="number"
                      value={upfrontPrice}
                      onChange={(e) => setUpfrontPrice(Number(e.target.value) || 0)}
                      className="w-full bg-white dark:bg-[#202020] border border-gray-300 dark:border-[#3A3A3A] rounded-lg px-3 py-2 text-xs font-mono font-bold text-emerald-600 dark:text-green-400 focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Bonus Projects</label>
                    <input
                      type="number"
                      value={bonusProjects}
                      onChange={(e) => setBonusProjects(Number(e.target.value) || 0)}
                      className="w-full bg-white dark:bg-[#202020] border border-gray-300 dark:border-[#3A3A3A] rounded-lg px-3 py-2 text-xs font-mono text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Retainer Start Date</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full bg-white dark:bg-[#202020] border border-gray-300 dark:border-[#3A3A3A] rounded-lg px-3 py-2 text-xs text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-700 dark:text-gray-300 mb-1">Fallback Slab Tier</label>
                    <SearchableSelect
                      value={fallbackTier}
                      onChange={setFallbackTier}
                      placeholder="Select fallback tier..."
                      searchPlaceholder="Search pricing tier..."
                      options={availableTiers.map((t) => ({
                        value: t,
                        label: `${t}`,
                        subLabel: 'For over-quota projects'
                      }))}
                      triggerClassName="bg-white dark:bg-[#202020] border-gray-300 dark:border-[#3A3A3A] rounded-lg"
                    />
                  </div>
                </div>

                {/* Computed Retainer Summary Banner */}
                <div className="p-3 bg-gray-100 dark:bg-[#131313] rounded-xl border border-gray-200 dark:border-[#333333] flex flex-wrap items-center justify-between text-xs gap-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-gray-500 dark:text-gray-400">Total Quota:</span>
                    <span className="font-bold text-gray-900 dark:text-white bg-white dark:bg-[#222222] px-2 py-0.5 rounded border border-gray-300 dark:border-[#333333]">
                      {totalAllowedProjects} projects
                    </span>
                    <span className="text-[10px] text-gray-500 dark:text-gray-400">
                      ({ppm} × {durationMonths} + {bonusProjects} bonus)
                    </span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-gray-500 dark:text-gray-400">Effective Cost:</span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                      ₹{effectiveCostPerProject.toLocaleString('en-IN')}/project
                    </span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="text-gray-500 dark:text-gray-400">Coverage End Date:</span>
                    <span className="font-mono font-semibold text-gray-800 dark:text-gray-200">
                      {computedEndDate || '—'}
                    </span>
                  </div>
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="shrink-0 px-5 py-3 border-t border-gray-200 dark:border-[#222222] bg-gray-50/80 dark:bg-[#181818] flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-[#202020] hover:bg-gray-200 dark:hover:bg-[#2A2A2A] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center space-x-2 px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{isEditing ? 'Update Client Record' : 'Register Enterprise Client'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
