'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Building2,
  User,
  Phone,
  Mail,
  MapPin,
  FileText,
  AlertCircle,
  X,
  Save
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { logAuditEvent } from '@/src/lib/masterHub';
import { buildClientSalesOptions } from '@/src/lib/projectUtils';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';
import SearchableSelect from './SearchableSelect';

interface EditClientModalProps {
  client: any;
  users?: any[];
  pricingRules?: any[];
  isOpen: boolean;
  onClose: () => void;
  onClientUpdated: (updatedClient: any) => void;
}

export default function EditClientModal({
  client,
  users = [],
  pricingRules = [],
  isOpen,
  onClose,
  onClientUpdated
}: EditClientModalProps) {
  const { canonicalCategories } = useDynamicTaxonomy(pricingRules);

  // Dynamic pricing tiers linked strictly to Price Engine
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
    if (client?.pricingCategory || client?.pricingTier) {
      registerTier(client.pricingCategory || client.pricingTier);
    }

    if (map.size === 0) {
      return ['T1', 'T2', 'T3', 'T4'];
    }

    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories, pricingRules, client?.pricingCategory, client?.pricingTier]);

  const [formData, setFormData] = useState({
    companyName: client?.companyName || client?.name || '',
    contactPerson: client?.contactPerson || '',
    phone: client?.phone || client?.mobile || '',
    email: client?.email || '',
    city: client?.city || '',
    address: client?.address || client?.fullAddress || '',
    gstin: client?.gstin || '',
    salesPersonEmail: client?.salesPersonEmail || client?.salesEmail || client?.assignedSales || '',
    salesPersonName: client?.salesPersonName || '',
    pricingCategory: resolveCanonicalCategory(client?.pricingCategory || client?.pricingTier || 'T1', availableTiers) || 'T1',
    commercialModel: (client?.commercialModel || 'PER_KW') as 'PER_KW' | 'FIXED_PACKAGE'
  });

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const latestInitRef = useRef({ client, availableTiers });
  useEffect(() => {
    latestInitRef.current = { client, availableTiers };
  }, [client, availableTiers]);

  useEffect(() => {
    const { client: curClient, availableTiers: curTiers } = latestInitRef.current;
    if (isOpen && curClient) {
      setErrorMsg(null);
      setIsSaving(false);
      setFormData({
        companyName: curClient?.companyName || curClient?.name || '',
        contactPerson: curClient?.contactPerson || '',
        phone: curClient?.phone || curClient?.mobile || '',
        email: curClient?.email || '',
        city: curClient?.city || '',
        address: curClient?.address || curClient?.fullAddress || '',
        gstin: curClient?.gstin || '',
        salesPersonEmail: curClient?.salesPersonEmail || curClient?.salesEmail || curClient?.assignedSales || '',
        salesPersonName: curClient?.salesPersonName || '',
        pricingCategory:
          resolveCanonicalCategory(
            curClient?.pricingCategory || curClient?.pricingTier || 'T1',
            curTiers
          ) || 'T1',
        commercialModel: (curClient?.commercialModel || 'PER_KW') as 'PER_KW' | 'FIXED_PACKAGE'
      });
    }
  }, [isOpen, client?.id]);

  // Sales representatives list with clean names (owners included)
  const salesOptions = useMemo(() => {
    return buildClientSalesOptions([client], users);
  }, [client, users]);

  const resolvedSalesValue = useMemo(() => {
    if (formData.salesPersonName) {
      const matchName = salesOptions.find(
        (s) => s.name.toLowerCase() === formData.salesPersonName.toLowerCase()
      );
      if (matchName) return matchName.name;
    }
    if (formData.salesPersonEmail) {
      const matchEmail = salesOptions.find((s) =>
        s.emails.some((em) => em.toLowerCase() === formData.salesPersonEmail.toLowerCase())
      );
      if (matchEmail) return matchEmail.name;
    }
    return formData.salesPersonName || '';
  }, [formData.salesPersonName, formData.salesPersonEmail, salesOptions]);

  if (!isOpen || !client) return null;

  const handleSalesSelect = (selectedName: string) => {
    if (!selectedName || selectedName === 'unassigned') {
      setFormData((prev) => ({
        ...prev,
        salesPersonName: '',
        salesPersonEmail: ''
      }));
      return;
    }

    const matchedRep = salesOptions.find(
      (s) =>
        s.name.toLowerCase() === selectedName.toLowerCase() ||
        s.emails.some((em) => em.toLowerCase() === selectedName.toLowerCase())
    );
    const primaryEmail = matchedRep?.emails && matchedRep.emails.length > 0 ? matchedRep.emails[0] : '';

    setFormData((prev) => ({
      ...prev,
      salesPersonName: matchedRep?.name || selectedName,
      salesPersonEmail: primaryEmail
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.companyName.trim()) {
      setErrorMsg('Company Name is required.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const clientRef = doc(db, COLLECTIONS.CLIENTS, client.id);

      const payload = sanitizeFirestorePayload({
        companyName: formData.companyName.trim(),
        name: formData.companyName.trim(),
        contactPerson: formData.contactPerson.trim(),
        phone: formData.phone.trim(),
        mobile: formData.phone.trim(),
        email: formData.email.trim(),
        city: formData.city.trim(),
        address: formData.address.trim(),
        fullAddress: formData.address.trim(),
        gstin: formData.gstin.trim().toUpperCase(),
        salesPersonName: formData.salesPersonName.trim(),
        salesPersonEmail: formData.salesPersonEmail.trim(),
        pricingCategory: formData.pricingCategory.trim(),
        pricingTier: formData.pricingCategory.trim(),
        commercialModel: formData.commercialModel,
        updatedAt: new Date().toISOString()
      });

      await updateDoc(clientRef, payload);

      await logAuditEvent({
        action: 'CLIENT_UPDATED',
        target: client.id,
        details: {
          companyName: formData.companyName,
          salesPerson: formData.salesPersonName,
          pricingCategory: formData.pricingCategory,
          commercialModel: formData.commercialModel
        }
      });

      const updatedClientRecord = {
        ...client,
        ...payload,
        id: client.id
      };

      onClientUpdated(updatedClientRecord);
      onClose();
    } catch (err: any) {
      console.error('Error updating client:', err);
      setErrorMsg(err.message || 'Failed to update client profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl transition-colors">
        {/* Header */}
        <div className="shrink-0 flex justify-between items-center px-5 py-3.5 border-b border-gray-200 dark:border-[#333333] bg-gray-50/70 dark:bg-[#181818]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">Edit Client Profile</h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Update enterprise KYC details, sales attribution, and commercial rates.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2A2A2A] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Edit Form */}
        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
            {errorMsg && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center space-x-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          {/* Section 1: Enterprise Profile */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37] border-b border-gray-100 dark:border-[#2A2A2A] pb-1">
              Enterprise Identity & Contact
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Company Name *
                </label>
                <div className="relative">
                  <Building2 className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={formData.companyName}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                    placeholder="Solarithm Energy Pvt Ltd"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Contact Person
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={formData.contactPerson}
                    onChange={(e) => setFormData({ ...formData, contactPerson: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                    placeholder="Jay Shah"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Phone / Mobile
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    placeholder="client@enterprise.com"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Taxation & Location */}
          <div className="space-y-3 pt-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37] border-b border-gray-100 dark:border-[#2A2A2A] pb-1">
              Taxation & Physical Address
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  GSTIN (15 Digits)
                </label>
                <div className="relative">
                  <FileText className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={15}
                    value={formData.gstin}
                    onChange={(e) => setFormData({ ...formData, gstin: e.target.value.toUpperCase() })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#D4AF37]"
                    placeholder="24ABCDE1234F1Z5"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  City
                </label>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                    placeholder="Ahmedabad"
                  />
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Full Address
                </label>
                <textarea
                  rows={2}
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                  placeholder="Plot No. 12, GIDC Phase 2, Industrial Area, Gujarat, 382445"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Commercial Settings & Sales Rep */}
          <div className="space-y-3 pt-2">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37] border-b border-gray-100 dark:border-[#2A2A2A] pb-1">
              Commercial Model & Sales Attribution
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Commercial Model
                </label>
                <SearchableSelect
                  value={formData.commercialModel}
                  onChange={(val) => setFormData({ ...formData, commercialModel: val as any })}
                  placeholder="Select commercial model..."
                  searchPlaceholder="Search model..."
                  options={[
                    { value: 'PER_KW', label: 'Per kW Slabs (PER_KW)' },
                    { value: 'FIXED_PACKAGE', label: 'Fixed Package Retainer' }
                  ]}
                  triggerClassName="bg-gray-50 dark:bg-[#121212] border-gray-300 dark:border-[#333333] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Pricing Tier
                </label>
                <SearchableSelect
                  value={formData.pricingCategory}
                  onChange={(val) => setFormData({ ...formData, pricingCategory: val })}
                  placeholder="Select pricing tier..."
                  searchPlaceholder="Search pricing tier..."
                  options={availableTiers.map((tier) => ({
                    value: tier,
                    label: tier
                  }))}
                  triggerClassName="bg-gray-50 dark:bg-[#121212] border-gray-300 dark:border-[#333333] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Sales Representative
                </label>
                <SearchableSelect
                  value={resolvedSalesValue}
                  onChange={handleSalesSelect}
                  allOptionLabel="— Unassigned —"
                  placeholder="Select representative..."
                  searchPlaceholder="Search sales representative..."
                  clearable
                  options={salesOptions.map((rep) => ({
                    value: rep.name,
                    label: rep.name,
                    subLabel: rep.emails[0] || undefined
                  }))}
                  triggerClassName="bg-gray-50 dark:bg-[#121212] border-gray-300 dark:border-[#333333] rounded-lg"
                />
              </div>
            </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="shrink-0 px-5 py-3 border-t border-gray-200 dark:border-[#333333] bg-gray-50/80 dark:bg-[#181818] flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#2A2A2A] font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#e5be42] text-black font-bold flex items-center space-x-1.5 shadow-md shadow-[#D4AF37]/20 transition-all cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving Changes...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
