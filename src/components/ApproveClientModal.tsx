'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  doc,
  updateDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import {
  COLLECTIONS,
  CommercialModel,
  PackagePlanDocument,
  ClientSubscriptionPlan
} from '@/src/config/schema';
import {
  CANONICAL_DEFAULT_PACKAGE_PLANS,
  computeTotalAllowed,
  generatePlanDocId
} from './PackagePlansMatrix';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';
import {
  X,
  CheckCircle2,
  Building2,
  User,
  Phone,
  Mail,
  MapPin,
  FileText,
  Shield,
  Layers,
  Calendar,
  Sparkles,
  Lock,
  Unlock,
  AlertCircle,
  Loader2,
  TrendingUp,
  Receipt
} from 'lucide-react';
import SearchableSelect from './SearchableSelect';

export interface ApproveClientModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: any;
  onApproved?: (clientId: string) => void;
  currentUser?: any;
  pricingCategories?: string[];
  pricingRules?: any[];
}

export default function ApproveClientModal({
  isOpen,
  onClose,
  client,
  onApproved,
  currentUser,
  pricingCategories: externalCategories = [],
  pricingRules = []
}: ApproveClientModalProps) {
  // Commercial Model: PER_KW or FIXED_PACKAGE
  const [commercialModel, setCommercialModel] = useState<CommercialModel>('PER_KW');

  // Per kW selection
  const [selectedTier, setSelectedTier] = useState<string>('T1');

  // Fixed Package matrix states
  const [pkgScope, setPkgScope] = useState<string>('Pre-Design');
  const [pkgPpm, setPkgPpm] = useState<number>(100);
  const [pkgDuration, setPkgDuration] = useState<number>(3); // Default 3 Months
  const [customPriceUnlocked, setCustomPriceUnlocked] = useState<boolean>(false);
  const [customUpfrontPrice, setCustomUpfrontPrice] = useState<number>(70000);
  const [customBonusProjects, setCustomBonusProjects] = useState<number>(10);
  const [pkgStartDate, setPkgStartDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [fallbackTier, setFallbackTier] = useState<string>('T1');

  // Submission state
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const { canonicalCategories } = useDynamicTaxonomy(pricingRules);

  // Derived available tiers list strictly linked to Price Engine & canonical taxonomy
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
    if (externalCategories && externalCategories.length > 0) {
      externalCategories.forEach(registerTier);
    }
    if (pricingRules && pricingRules.length > 0) {
      pricingRules.forEach((r) => registerTier(r?.category || r?.pricingCategory || r?.tier));
    }
    if (client?.pricingCategory) {
      registerTier(client.pricingCategory);
    }

    if (map.size === 0) {
      return ['T1', 'T2', 'T3', 'T4'];
    }

    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories, externalCategories, pricingRules, client?.pricingCategory]);

  // Synchronize initial client state when modal opens
  useEffect(() => {
    if (client && isOpen) {
      setErrorMsg('');
      setSubmitting(false);

      if (client.commercialModel === 'FIXED_PACKAGE') {
        setCommercialModel('FIXED_PACKAGE');
        if (client.subscriptionPlan) {
          const sp = client.subscriptionPlan;
          setPkgScope(sp.scopeCovered || 'Pre-Design');
          setPkgPpm(sp.projectsPerMonth || 100);
          setPkgDuration(sp.durationMonths || 3);
          setCustomUpfrontPrice(sp.upfrontPrice || 70000);
          setCustomBonusProjects(sp.bonusProjects || 0);
          if (sp.startDate) setPkgStartDate(sp.startDate);
          if (sp.fallbackTier) {
            setFallbackTier(resolveCanonicalCategory(sp.fallbackTier, availableTiers) || 'T1');
          }
        }
      } else {
        setCommercialModel('PER_KW');
      }

      if (client.pricingCategory) {
        const canonical = resolveCanonicalCategory(client.pricingCategory, availableTiers);
        setSelectedTier(canonical || availableTiers[0] || 'T1');
      } else {
        setSelectedTier(availableTiers[0] || 'T1');
      }

      setPkgStartDate(new Date().toISOString().split('T')[0]);
    }
  }, [client, isOpen, availableTiers]);

  // Find canonical matching plan for matrix selection
  const canonicalMatchedPlan = useMemo(() => {
    return CANONICAL_DEFAULT_PACKAGE_PLANS.find(
      (p) =>
        p.scope.toLowerCase() === pkgScope.toLowerCase() &&
        p.projectsPerMonth === pkgPpm &&
        p.durationMonths === pkgDuration
    );
  }, [pkgScope, pkgPpm, pkgDuration]);

  // Keep custom values in sync with canonical selection if not unlocked
  useEffect(() => {
    if (!customPriceUnlocked && canonicalMatchedPlan) {
      setCustomUpfrontPrice(canonicalMatchedPlan.upfrontPrice);
      setCustomBonusProjects(canonicalMatchedPlan.bonusProjects);
    }
  }, [canonicalMatchedPlan, customPriceUnlocked]);

  // Effective upfront price and bonus projects
  const effectiveUpfrontPrice = customPriceUnlocked
    ? Math.max(0, Number(customUpfrontPrice) || 0)
    : canonicalMatchedPlan?.upfrontPrice || 0;

  const effectiveBonus = customPriceUnlocked
    ? Math.max(0, Number(customBonusProjects) || 0)
    : canonicalMatchedPlan?.bonusProjects || 0;

  const totalQuota = computeTotalAllowed(pkgPpm, pkgDuration, effectiveBonus);
  const effectiveCostPerProject = totalQuota > 0 ? Math.round(effectiveUpfrontPrice / totalQuota) : 0;

  // Compute End Date
  const computedEndDate = useMemo(() => {
    try {
      const start = new Date(pkgStartDate);
      if (isNaN(start.getTime())) return '';
      const end = new Date(start);
      end.setMonth(end.getMonth() + pkgDuration);
      return end.toISOString().split('T')[0];
    } catch {
      return '';
    }
  }, [pkgStartDate, pkgDuration]);

  if (!isOpen || !client) return null;

  const fmtINR = (val: number) => '₹' + Number(val || 0).toLocaleString('en-IN');

  const handleApprove = async () => {
    if (!client.id) {
      setErrorMsg('Client document ID is missing.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      const clientRef = doc(db, COLLECTIONS.CLIENTS, client.id);
      const todayISO = new Date().toISOString().split('T')[0];
      const approvedByEmail = currentUser?.email || currentUser?.name || 'Executive Lead';

      let updatePayload: Record<string, any> = {
        status: 'approved',
        approvedBy: approvedByEmail,
        approvedAt: serverTimestamp(),
        commercialModel,
        updatedAt: serverTimestamp()
      };

      if (commercialModel === 'PER_KW') {
        updatePayload.pricingCategory = selectedTier;
        updatePayload.subscriptionPlan = null;

        // Append to pricingCategoryHistory
        const existingHistory = Array.isArray(client.pricingCategoryHistory)
          ? [...client.pricingCategoryHistory]
          : [];
        existingHistory.push({
          tier: selectedTier,
          effectiveFrom: todayISO,
          effectiveTo: null
        });
        updatePayload.pricingCategoryHistory = existingHistory;
      } else {
        // FIXED_PACKAGE
        const planDocId = generatePlanDocId(pkgScope, pkgPpm, pkgDuration);
        const subPlan: ClientSubscriptionPlan = {
          planId: planDocId,
          planName: `${pkgScope} Quota (${pkgPpm} PPM - ${pkgDuration}M)`,
          scopeCovered: pkgScope,
          totalAllowedProjects: totalQuota,
          upfrontPrice: effectiveUpfrontPrice,
          durationMonths: pkgDuration,
          startDate: pkgStartDate,
          endDate: computedEndDate,
          active: true
        };

        updatePayload.subscriptionPlan = {
          ...subPlan,
          projectsPerMonth: pkgPpm,
          bonusProjects: effectiveBonus,
          fallbackTier
        };
        updatePayload.pricingCategory = fallbackTier;

        // Append to pricingCategoryHistory for the fallback tier
        const existingHistory = Array.isArray(client.pricingCategoryHistory)
          ? [...client.pricingCategoryHistory]
          : [];
        existingHistory.push({
          tier: fallbackTier,
          effectiveFrom: todayISO,
          effectiveTo: null
        });
        updatePayload.pricingCategoryHistory = existingHistory;
      }

      // 1. Update client document
      await updateDoc(clientRef, updatePayload);

      // 2. Synchronize linked proposal if proposalNumber exists
      const proposalRefNumber = client.proposalNumber || client.proposalRef || client.proposalId;
      if (proposalRefNumber) {
        try {
          const propQuery = query(
            collection(db, COLLECTIONS.PROPOSALS),
            where('proposalNumber', '==', proposalRefNumber)
          );
          const propSnap = await getDocs(propQuery);
          if (!propSnap.empty) {
            const propDoc = propSnap.docs[0];
            await updateDoc(doc(db, COLLECTIONS.PROPOSALS, propDoc.id), {
              status: 'approved',
              approvedAt: serverTimestamp(),
              pricingCategory: commercialModel === 'PER_KW' ? selectedTier : fallbackTier,
              commercialModel,
              updatedAt: serverTimestamp()
            });
          }
        } catch (propErr) {
          console.warn('Could not sync linked proposal status (non-fatal):', propErr);
        }
      }

      onApproved?.(client.id);
      onClose();
    } catch (err: any) {
      console.error('handleApprove error:', err);
      setErrorMsg(err?.message || 'Failed to approve client commercial terms. Please check connection.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden bg-[#141414] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl">
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#181818] border-b border-[#262626]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Commercial Approval &amp; Rate Classification
              </h2>
              <p className="text-[11px] text-gray-400">
                Assign contract terms, pricing tier, or subscription package for Solarithm Universe
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="flex items-center space-x-2 p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-red-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Client KYC Information Card */}
          <div className="p-4 rounded-xl bg-[#1A1A1A] border border-[#2B2B2B] space-y-3">
            <div className="flex items-center justify-between border-b border-[#262626] pb-2.5">
              <div className="flex items-center space-x-2">
                <Building2 className="w-4 h-4 text-[#D4AF37]" />
                <span className="font-bold text-white text-sm">
                  {client.companyName || client.name || 'Unnamed Company'}
                </span>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/10 text-amber-300 border border-amber-500/30">
                Pending Approval
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">Contact Person</span>
                <span className="text-gray-200 font-medium">{client.contactPerson || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">City / Location</span>
                <span className="text-gray-200 font-medium">{client.city || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">GSTIN</span>
                <span className="font-mono text-gray-200 text-[11px]">{client.gstin || 'Unregistered'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">Phone</span>
                <span className="text-gray-200">{client.phone || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">Email</span>
                <span className="text-gray-200 truncate block">{client.email || 'N/A'}</span>
              </div>
              <div>
                <span className="text-[10px] uppercase tracking-wider text-gray-500 block">Proposal Reference</span>
                <span className="font-mono text-[#D4AF37] font-semibold">
                  {client.proposalNumber || client.proposalRef || 'None'}
                </span>
              </div>
            </div>
          </div>

          {/* 2. Commercial Model Toggle Switch */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-400">
              Commercial Contract Model
            </label>
            <div className="grid grid-cols-2 gap-3 p-1 bg-[#1A1A1A] rounded-xl border border-[#2B2B2B]">
              <button
                type="button"
                onClick={() => setCommercialModel('PER_KW')}
                className={`flex items-center justify-center space-x-2 py-2.5 px-4 rounded-lg text-xs font-bold transition-all ${
                  commercialModel === 'PER_KW'
                    ? 'bg-[#D4AF37] text-black shadow-md shadow-[#D4AF37]/20'
                    : 'text-gray-400 hover:text-white hover:bg-[#242424]'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                <span>Per kW Slabs (Standard Tier)</span>
              </button>

              <button
                type="button"
                onClick={() => setCommercialModel('FIXED_PACKAGE')}
                className={`flex items-center justify-center space-x-2 py-2.5 px-4 rounded-lg text-xs font-bold transition-all ${
                  commercialModel === 'FIXED_PACKAGE'
                    ? 'bg-[#D4AF37] text-black shadow-md shadow-[#D4AF37]/20'
                    : 'text-gray-400 hover:text-white hover:bg-[#242424]'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>Fixed Package Retainer</span>
              </button>
            </div>
          </div>

          {/* 3. Conditional Form: PER_KW */}
          {commercialModel === 'PER_KW' && (
            <div className="p-4 rounded-xl bg-[#181818] border border-[#2B2B2B] space-y-4">
              <div className="flex items-center space-x-2 text-xs text-[#D4AF37] font-semibold">
                <Receipt className="w-4 h-4" />
                <span>Pricing Category Assignment</span>
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Projects delivered for this client will calculate dynamic contract rates, designer incentives,
                and sales commissions using standard capacity slabs configured under this pricing tier.
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Select Pricing Tier <span className="text-[#D4AF37]">*</span>
                </label>
                <SearchableSelect
                  value={selectedTier}
                  onChange={setSelectedTier}
                  options={availableTiers.map((tier) => ({
                    value: tier,
                    label: `Category ${tier} (Standard Slab Rules)`
                  }))}
                  searchPlaceholder="Search pricing tier..."
                  triggerClassName="!bg-[#121212] !border-[#333333] !text-white"
                />
              </div>
            </div>
          )}

          {/* 4. Conditional Form: FIXED_PACKAGE */}
          {commercialModel === 'FIXED_PACKAGE' && (
            <div className="p-5 rounded-xl bg-[#181818] border border-[#2B2B2B] space-y-5">
              <div className="flex items-center justify-between border-b border-[#262626] pb-3">
                <div className="flex items-center space-x-2 text-xs text-[#D4AF37] font-semibold">
                  <Sparkles className="w-4 h-4" />
                  <span>Package Quota Matrix Builder</span>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomPriceUnlocked(!customPriceUnlocked)}
                  className="flex items-center space-x-1.5 text-[11px] font-semibold text-gray-400 hover:text-white transition-colors"
                >
                  {customPriceUnlocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5 text-amber-400" />
                      <span className="text-amber-400">Custom Fee Unlocked</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-gray-500" />
                      <span>Unlock Custom Fee</span>
                    </>
                  )}
                </button>
              </div>

              {/* Step A: Scope Selection */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  1. Scope of Work Covered
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {['Pre-Design', 'Post-Design', 'Detailed Engineering'].map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setPkgScope(sc)}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-all ${
                        pkgScope === sc
                          ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white font-bold'
                          : 'bg-[#121212] border-[#2A2A2A] text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {sc}
                    </button>
                  ))}
                </div>
              </div>

              {/* Step B: Quota & Duration Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Monthly Quota (PPM) */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-gray-300">
                    2. Monthly Quota (Projects/Mo)
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[100, 200, 300].map((ppm) => (
                      <button
                        key={ppm}
                        type="button"
                        onClick={() => setPkgPpm(ppm)}
                        className={`py-2 px-2 text-center rounded-lg text-xs font-semibold border transition-all ${
                          pkgPpm === ppm
                            ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                            : 'bg-[#121212] border-[#2A2A2A] text-gray-400 hover:text-gray-200'
                        }`}
                      >
                        {ppm} PPM
                      </button>
                    ))}
                  </div>
                </div>

                {/* Duration */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-gray-300">
                    3. Retainer Duration
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[1, 3, 6].map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        onClick={() => setPkgDuration(dur)}
                        className={`py-2 px-2 text-center rounded-lg text-xs font-semibold border transition-all ${
                          pkgDuration === dur
                            ? 'bg-[#D4AF37] text-black font-bold border-[#D4AF37]'
                            : 'bg-[#121212] border-[#2A2A2A] text-gray-400 hover:text-gray-200'
                        }`}
                      >
                        {dur} {dur === 1 ? 'Month' : 'Months'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Step C: Custom Price Overrides if Unlocked */}
              {customPriceUnlocked && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-[#121212] rounded-xl border border-amber-500/30">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-amber-300">
                      Custom Upfront Retainer (₹)
                    </label>
                    <input
                      type="number"
                      value={customUpfrontPrice}
                      onChange={(e) => setCustomUpfrontPrice(Number(e.target.value) || 0)}
                      className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-1.5 font-mono focus:border-[#D4AF37]"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-amber-300">
                      Bonus Deliverables Quota
                    </label>
                    <input
                      type="number"
                      value={customBonusProjects}
                      onChange={(e) => setCustomBonusProjects(Number(e.target.value) || 0)}
                      className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-1.5 font-mono focus:border-[#D4AF37]"
                    />
                  </div>
                </div>
              )}

              {/* Step D: Live Metrics Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-[#121212] rounded-xl border border-[#262626]">
                  <span className="text-[10px] uppercase text-gray-500 block">Total Quota</span>
                  <span className="font-mono text-base font-bold text-[#D4AF37]">
                    {totalQuota} Projects
                  </span>
                  <span className="text-[10px] text-gray-500 block">
                    {effectiveBonus > 0 ? `(+${effectiveBonus} bonus)` : 'Standard'}
                  </span>
                </div>

                <div className="p-3 bg-[#121212] rounded-xl border border-[#262626]">
                  <span className="text-[10px] uppercase text-gray-500 block">Upfront Retainer</span>
                  <span className="font-mono text-base font-bold text-white">
                    {fmtINR(effectiveUpfrontPrice)}
                  </span>
                  <span className="text-[10px] text-gray-500 block">{pkgDuration} Mo total</span>
                </div>

                <div className="p-3 bg-[#121212] rounded-xl border border-[#262626]">
                  <span className="text-[10px] uppercase text-gray-500 block">Effective Unit Rate</span>
                  <span className="font-mono text-sm font-semibold text-emerald-400">
                    ~{fmtINR(effectiveCostPerProject)}
                  </span>
                  <span className="text-[10px] text-gray-500 block">per deliverable</span>
                </div>

                <div className="p-3 bg-[#121212] rounded-xl border border-[#262626]">
                  <span className="text-[10px] uppercase text-gray-500 block">Validity Expiry</span>
                  <span className="font-mono text-xs font-semibold text-gray-200">
                    {computedEndDate || 'N/A'}
                  </span>
                  <span className="text-[10px] text-gray-500 block">Auto-calculated</span>
                </div>
              </div>

              {/* Step E: Fallback Slab Tier */}
              <div className="space-y-1.5 pt-2 border-t border-[#262626]">
                <label className="block text-xs font-semibold text-gray-300">
                  Fallback Slab Tier (for out-of-scope or quota-exceeded projects)
                </label>
                <SearchableSelect
                  value={fallbackTier}
                  onChange={setFallbackTier}
                  options={availableTiers.map((tier) => ({
                    value: tier,
                    label: `Fallback Tier ${tier} (Applied when package exhausted)`
                  }))}
                  searchPlaceholder="Search fallback tier..."
                  triggerClassName="!bg-[#121212] !border-[#333333] !text-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3 bg-[#181818] border-t border-[#262626]">
          <span className="text-[11px] text-gray-400">
            {commercialModel === 'PER_KW'
              ? `Approved under Tier ${selectedTier}`
              : `Package Retainer: ${pkgScope} (${totalQuota} projects)`}
          </span>

          <div className="flex items-center space-x-3">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApprove}
              disabled={submitting}
              className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-lg shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Stamping Approval...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-black" />
                  <span>Approve Commercial Terms</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
