'use client';

import React, { useState, useMemo } from 'react';
import {
  Building2,
  User,
  Phone,
  Mail,
  MapPin,
  FileText,
  BadgePercent,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  Users
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { logAuditEvent } from '@/src/lib/masterHub';
import { buildClientSalesOptions } from '@/src/lib/projectUtils';

interface EditClientModalProps {
  client: any;
  users?: any[];
  pricingRules?: any[];
  isOpen: boolean;
  onClose: () => void;
  onClientUpdated: (updatedClient: any) => void;
}

const DEFAULT_TIERS = [
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
  'T7',
  'T8',
  'T0 Bhimani',
  'T7k'
];

export default function EditClientModal({
  client,
  users = [],
  pricingRules = [],
  isOpen,
  onClose,
  onClientUpdated
}: EditClientModalProps) {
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
    pricingCategory: client?.pricingCategory || client?.pricingTier || 'T1',
    commercialModel: (client?.commercialModel || 'PER_KW') as 'PER_KW' | 'FIXED_PACKAGE'
  });

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sales representatives list with clean names (owners included)
  const salesOptions = useMemo(() => {
    return buildClientSalesOptions([client], users);
  }, [client, users]);

  // Dynamic pricing tiers
  const availableTiers = useMemo(() => {
    const tierSet = new Set<string>(DEFAULT_TIERS);
    pricingRules.forEach((r) => {
      const cat = r.category || r.tier;
      if (cat && typeof cat === 'string') {
        tierSet.add(cat.trim().toUpperCase());
      }
    });
    if (client?.pricingCategory) {
      tierSet.add(String(client.pricingCategory).trim());
    }
    return Array.from(tierSet);
  }, [pricingRules, client]);

  if (!isOpen || !client) return null;

  const handleSalesSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedName = e.target.value;
    if (!selectedName || selectedName === 'unassigned') {
      setFormData((prev) => ({
        ...prev,
        salesPersonName: '',
        salesPersonEmail: ''
      }));
      return;
    }

    const matchedRep = salesOptions.find((s) => s.name.toLowerCase() === selectedName.toLowerCase());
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
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-5 my-8 transition-colors">
        {/* Header */}
        <div className="flex justify-between items-center border-b border-gray-200 dark:border-[#333333] pb-3.5">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900 dark:text-white">Edit Client Profile</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Update enterprise KYC details, sales attribution, and commercial rates.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Edit Form */}
        <form onSubmit={handleSave} className="space-y-4 text-xs">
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
                <select
                  value={formData.commercialModel}
                  onChange={(e) => setFormData({ ...formData, commercialModel: e.target.value as any })}
                  className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37] cursor-pointer"
                >
                  <option value="PER_KW">Per kW Slabs (PER_KW)</option>
                  <option value="FIXED_PACKAGE">Fixed Package Retainer</option>
                </select>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Pricing Tier
                </label>
                <div className="relative">
                  <BadgePercent className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <select
                    value={formData.pricingCategory}
                    onChange={(e) => setFormData({ ...formData, pricingCategory: e.target.value })}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37] cursor-pointer"
                  >
                    {availableTiers.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                  Sales Representative
                </label>
                <div className="relative">
                  <Users className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <select
                    value={formData.salesPersonName || 'unassigned'}
                    onChange={handleSalesSelect}
                    className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg pl-9 pr-3 py-2 text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37] cursor-pointer"
                  >
                    <option value="unassigned">— Unassigned —</option>
                    {salesOptions.map((rep) => (
                      <option key={rep.name} value={rep.name}>
                        {rep.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end gap-2.5 pt-4 border-t border-gray-200 dark:border-[#333333]">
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
