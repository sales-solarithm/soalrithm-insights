'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  collection,
  addDoc,
  serverTimestamp,
  getDocs
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, CanonicalProjectDocument } from '@/src/config/schema';
import DesignerSelect from './DesignerSelect';
import {
  DesignerProfile,
  bindProjectDesignerMetadata,
  findDesignerByMatch
} from '@/src/lib/designerService';
import {
  X,
  Plus,
  FolderPlus,
  Building2,
  Zap,
  Layers,
  Calendar,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Tag,
  ShieldCheck
} from 'lucide-react';
import { SCOPE_OPTIONS } from '@/src/lib/invoicePdfEngine';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';

export interface ProjectEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients?: any[];
  onProjectCreated?: (projectId: string, projectData: any) => void;
  currentUser?: any;
  existingProjects?: any[];
}

export default function ProjectEntryModal({
  isOpen,
  onClose,
  clients = [],
  onProjectCreated,
  currentUser,
  existingProjects = []
}: ProjectEntryModalProps) {
  // Suggest next project number
  const suggestedNumber = useMemo(() => {
    const year = new Date().getFullYear();
    const count = (existingProjects.length || 0) + 1;
    return `SOL-${year}-${String(count).padStart(3, '0')}`;
  }, [existingProjects]);

  const [projectNumber, setProjectNumber] = useState<string>('');
  const [projectName, setProjectName] = useState<string>('');
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [customClientName, setCustomClientName] = useState<string>('');
  const [plantCapacity, setPlantCapacity] = useState<string>('50');
  const [capacityUnit, setCapacityUnit] = useState<'KW' | 'MW'>('KW');
  const [scopeOfWork, setScopeOfWork] = useState<string>('Pre-Design');
  const [subService, setSubService] = useState<string>('Standard');
  const [location, setLocation] = useState<string>('Gujarat');
  const [projectDate, setProjectDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [pricingCategory, setPricingCategory] = useState<string>('T1');
  const [status, setStatus] = useState<string>('in_progress');

  // Designer selection state
  const [assignedDesignerEmail, setAssignedDesignerEmail] = useState<string>('');
  const [selectedDesignerProfile, setSelectedDesignerProfile] = useState<DesignerProfile | undefined>();

  // Submitting
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const { canonicalCategories, canonicalScopes } = useDynamicTaxonomy();

  const availableTiers = useMemo(() => {
    const map = new Map<string, string>();
    canonicalCategories.forEach((raw) => {
      const key = normalizeCategoryKey(raw);
      if (key && !map.has(key)) {
        map.set(key, resolveCanonicalCategory(raw, canonicalCategories));
      }
    });
    if (map.size === 0) return ['T1', 'T2', 'T3', 'T4'];
    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories]);

  const clientSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return (clients || []).map((c) => ({
      value: c.id || c.companyName || c.name,
      label: c.companyName || c.name || 'Unnamed Client',
      subLabel: c.city || undefined,
      badge: c.pricingCategory || undefined
    }));
  }, [clients]);

  const scopeSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    const merged = Array.from(new Set([...SCOPE_OPTIONS, ...(canonicalScopes || [])])).filter(Boolean);
    return merged.map((sc) => ({ value: sc, label: sc }));
  }, [canonicalScopes]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setProjectNumber(suggestedNumber);
      setProjectName('');
      setSelectedClientId('');
      setCustomClientName('');
      setPlantCapacity('50');
      setCapacityUnit('KW');
      setScopeOfWork('Pre-Design');
      setSubService('Standard');
      setLocation('Gujarat');
      setProjectDate(new Date().toISOString().split('T')[0]);
      setPricingCategory('T1');
      setStatus('in_progress');
      setAssignedDesignerEmail('');
      setSelectedDesignerProfile(undefined);
      setErrorMsg('');
      setSubmitting(false);
    }
  }, [isOpen, suggestedNumber]);

  // When client changes, auto-fill location and pricing category
  const handleClientSelect = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) return;

    const matched = clients.find((c) => c.id === clientId);
    if (matched) {
      setCustomClientName(matched.companyName || matched.name || '');
      if (matched.city) setLocation(matched.city);
      if (matched.pricingCategory) setPricingCategory(matched.pricingCategory);
    }
  };

  const handleDesignerChange = (emailOrId: string, designer?: DesignerProfile) => {
    setAssignedDesignerEmail(emailOrId);
    setSelectedDesignerProfile(designer);
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validation
    if (!projectNumber.trim()) {
      setErrorMsg('Project Number is required.');
      return;
    }
    if (!projectName.trim()) {
      setErrorMsg('Project Title / Name is required.');
      return;
    }

    const effectiveClientName = customClientName.trim() ||
      clients.find((c) => c.id === selectedClientId)?.companyName ||
      'Direct Client';

    const numCapacity = parseFloat(plantCapacity);
    if (isNaN(numCapacity) || numCapacity <= 0) {
      setErrorMsg('Please enter a valid plant capacity greater than 0.');
      return;
    }

    if (!assignedDesignerEmail) {
      setErrorMsg('Please assign a Technical Designer or Executive Partner.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      // Resolve designer profile if not already cached in state
      const designerObj = selectedDesignerProfile || findDesignerByMatch(assignedDesignerEmail);
      const designerMetadata = designerObj
        ? bindProjectDesignerMetadata(designerObj)
        : {
            assignedDesigner: assignedDesignerEmail,
            designerEmail: assignedDesignerEmail,
            designerId: `DES-${assignedDesignerEmail.split('@')[0]}`,
            designerName: assignedDesignerEmail.split('@')[0],
            isPartnerDesigner: false
          };

      const newProjectPayload: Record<string, any> = {
        projectNumber: projectNumber.trim().toUpperCase(),
        srNumber: projectNumber.trim().toUpperCase(),
        projectName: projectName.trim(),
        clientId: selectedClientId || 'MANUAL-CLIENT',
        clientName: effectiveClientName,
        plantCapacity: numCapacity,
        capacityUnit,
        scopeOfWork,
        subService,
        location: location.trim() || 'Gujarat',
        projectDate,
        date: projectDate,
        status,
        pricingCategory,
        rate: 0,
        projectValue: 0,
        projectCost: 0,
        designerCommission: 0,
        salesCommission: 0,
        paymentStatus: 'UNPAID',
        upgradeHistory: [],
        createdBy: currentUser?.email || 'Executive Lead',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        ...designerMetadata
      };

      const projectsColl = collection(db, COLLECTIONS.PROJECTS);
      const docRef = await addDoc(projectsColl, newProjectPayload);

      onProjectCreated?.(docRef.id, newProjectPayload);
      onClose();
    } catch (err: any) {
      console.error('ProjectEntryModal handleSubmit error:', err);
      setErrorMsg(err?.message || 'Failed to save new project document to Firestore.');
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
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#181818] border-b border-[#262626]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Direct Project Entry
              </h2>
              <p className="text-[11px] text-gray-400">
                Register a new solar deliverable with canonical designer assignment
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5 text-xs">
            {errorMsg && (
              <div className="flex items-center space-x-2 p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Row 1: Project Number & Project Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Project Number <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={projectNumber}
                  onChange={(e) => setProjectNumber(e.target.value)}
                  placeholder="e.g. SOL-2026-001"
                  className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 font-mono uppercase focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30"
                />
              </div>

              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Project Title / Name <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. Adani 50kW Rooftop Solar"
                  className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30"
                />
              </div>
            </div>

            {/* Row 2: Client Selection */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Approved Client Directory
                </label>
                <SearchableSelect
                  options={clientSelectOptions}
                  value={selectedClientId}
                  onChange={handleClientSelect}
                  placeholder="Select Existing Client..."
                  searchPlaceholder="Search approved clients..."
                  allOptionLabel="Select Existing Client (Manual Entry)..."
                  clearable
                  triggerClassName="!bg-[#1A1A1A] !border-[#333333] !text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Client Name (Display Override) <span className="text-[#D4AF37]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={customClientName}
                  onChange={(e) => setCustomClientName(e.target.value)}
                  placeholder="Company or Customer Name"
                  className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 focus:border-[#D4AF37]"
                />
              </div>
            </div>

            {/* Row 3: Plant Capacity & Unit */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Plant Capacity <span className="text-[#D4AF37]">*</span>
                </label>
                <div className="flex space-x-2">
                  <input
                    type="number"
                    step="any"
                    required
                    value={plantCapacity}
                    onChange={(e) => setPlantCapacity(e.target.value)}
                    placeholder="e.g. 50"
                    className="flex-1 bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 font-mono font-bold focus:border-[#D4AF37]"
                  />
                  <div className="flex p-0.5 bg-[#1A1A1A] rounded-lg border border-[#333333]">
                    {(['KW', 'MW'] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => setCapacityUnit(unit)}
                        className={`px-3 py-1 rounded text-xs font-bold transition-all ${
                          capacityUnit === unit
                            ? 'bg-[#D4AF37] text-black shadow-sm'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Location / City
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Ahmedabad, Gujarat"
                  className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 focus:border-[#D4AF37]"
                />
              </div>
            </div>

            {/* Row 4: Scope of Work & Sub-Service */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Engineering Scope of Work <span className="text-[#D4AF37]">*</span>
                </label>
                <SearchableSelect
                  options={scopeSelectOptions}
                  value={scopeOfWork}
                  onChange={setScopeOfWork}
                  placeholder="Select engineering scope..."
                  searchPlaceholder="Search scopes..."
                  triggerClassName="!bg-[#1A1A1A] !border-[#333333] !text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Sub-Service Classification
                </label>
                <SearchableSelect
                  options={[
                    { value: 'Standard', label: 'Standard Execution' },
                    { value: 'Complex', label: 'Complex Terrain / Industrial' },
                    { value: 'Express', label: 'Express Turnaround (Urgent)' }
                  ]}
                  value={subService}
                  onChange={setSubService}
                  searchPlaceholder="Filter sub-service..."
                  triggerClassName="!bg-[#1A1A1A] !border-[#333333] !text-white"
                />
              </div>
            </div>

            {/* Row 5: Canonical Designer/Partner Assignment */}
            <div className="p-4 bg-[#181818] rounded-xl border border-[#2B2B2B] space-y-2">
              <div className="flex items-center space-x-2 text-[#D4AF37] font-semibold">
                <ShieldCheck className="w-4 h-4" />
                <span>Technical Designer Assignment</span>
              </div>
              <DesignerSelect
                value={assignedDesignerEmail}
                onChange={handleDesignerChange}
                showBadges={true}
                required={true}
                placeholder="Assign Technical Designer or Partner..."
              />
            </div>

            {/* Row 6: Project Date & Initial Status */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Project Date
                </label>
                <input
                  type="date"
                  value={projectDate}
                  onChange={(e) => setProjectDate(e.target.value)}
                  className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-lg px-3 py-2 font-mono focus:border-[#D4AF37]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Pricing Tier
                </label>
                <SearchableSelect
                  options={availableTiers.map((t) => ({ value: t, label: `Category ${t}` }))}
                  value={pricingCategory}
                  onChange={setPricingCategory}
                  searchPlaceholder="Search pricing tier..."
                  triggerClassName="!bg-[#1A1A1A] !border-[#333333] !text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-gray-300">
                  Initial Status
                </label>
                <SearchableSelect
                  options={[
                    { value: 'in_progress', label: 'In Progress' },
                    { value: 'not_started', label: 'Not Started' },
                    { value: 'in_verification', label: 'In Verification' },
                    { value: 'completed', label: 'Completed' }
                  ]}
                  value={status}
                  onChange={setStatus}
                  searchPlaceholder="Filter status..."
                  triggerClassName="!bg-[#1A1A1A] !border-[#333333] !text-white"
                />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 flex items-center justify-between px-5 py-3 bg-[#181818] border-t border-[#262626]">
            <span className="text-[11px] text-gray-500">
              Assigned: {selectedDesignerProfile?.name || assignedDesignerEmail || 'None'}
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
                type="submit"
                disabled={submitting}
                className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-lg shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Creating Project...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-black" />
                    <span>Create Project Document</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
