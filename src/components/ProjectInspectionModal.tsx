'use client';

import React, { useState } from 'react';
import {
  doc,
  updateDoc,
  serverTimestamp,
  getDoc
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import {
  COLLECTIONS,
  ChangeRequestDocument,
  CanonicalProjectDocument,
  ProjectUpgradeRecord
} from '@/src/config/schema';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Building2,
  Zap,
  Layers,
  Banknote,
  Calendar,
  User,
  Shield,
  Loader2,
  FileText,
  AlertCircle
} from 'lucide-react';
import { fmtINR } from '@/src/lib/invoicePdfEngine';

export interface ProjectInspectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  changeRequest: ChangeRequestDocument | any;
  project?: CanonicalProjectDocument | any;
  onApproved?: (requestId: string, projectId: string) => void;
  onRejectClick?: (changeRequest: any) => void;
  pricingRules?: any[];
  currentUser?: any;
}

export default function ProjectInspectionModal({
  isOpen,
  onClose,
  changeRequest,
  project,
  onApproved,
  onRejectClick,
  pricingRules = [],
  currentUser
}: ProjectInspectionModalProps) {
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen || !changeRequest) return null;

  const targetProjectId = changeRequest.projectId || project?.id;
  const projectNumber = changeRequest.projectNumber || project?.projectNumber || 'PROJ-???';
  const projectName = project?.projectName || project?.name || 'Solar Project';

  const fieldToChange = changeRequest.fieldToChange || 'unknown';
  const currentValue = changeRequest.currentValue;
  const requestedValue = changeRequest.requestedValue;
  const reason = changeRequest.reason || 'No specific rationale supplied.';
  const requestedBy = changeRequest.requestedBy || 'Project Coordinator';
  const requestStatus = changeRequest.status || 'pending';

  // Check if field affects financial calculations (capacity, scope, tier)
  const isPricingImpacting = [
    'plantCapacity',
    'capacity',
    'scopeOfWork',
    'scope',
    'pricingCategory',
    'tier',
    'subService'
  ].includes(fieldToChange);

  // Friendly label for fields
  const formatFieldLabel = (field: string) => {
    switch (field) {
      case 'plantCapacity':
      case 'capacity':
        return 'Plant Capacity';
      case 'scopeOfWork':
      case 'scope':
        return 'Engineering Scope of Work';
      case 'pricingCategory':
      case 'tier':
        return 'Pricing Tier';
      case 'designerEmail':
      case 'assignedDesigner':
        return 'Assigned Technical Designer';
      case 'subService':
        return 'Sub-Service Classification';
      case 'projectName':
        return 'Project Title';
      case 'status':
        return 'Workflow Status';
      default:
        return field.replace(/([A-Z])/g, ' $1').replace(/^./, (str) => str.toUpperCase());
    }
  };

  const formatDisplayValue = (val: any) => {
    if (val === undefined || val === null || val === '') return '—';
    if (typeof val === 'number') {
      if (fieldToChange.toLowerCase().includes('capacity')) {
        return `${val} ${project?.capacityUnit || 'KW'}`;
      }
      return val.toString();
    }
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    return String(val);
  };

  // Direct approval action: updates project doc & marks change request APPROVED
  const handleApproveDirectly = async () => {
    if (!changeRequest.id) {
      setErrorMsg('Change request ID is missing.');
      return;
    }
    if (!targetProjectId) {
      setErrorMsg('Target project ID is missing.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      const approvedByEmail = currentUser?.email || currentUser?.name || 'Executive Lead';
      const todayISO = new Date().toISOString().split('T')[0];

      // 1. Fetch latest project snapshot if needed
      const projectRef = doc(db, COLLECTIONS.PROJECTS, targetProjectId);
      let latestProjectData = project;
      if (!latestProjectData) {
        const snap = await getDoc(projectRef);
        if (snap.exists()) {
          latestProjectData = { id: snap.id, ...snap.data() };
        }
      }

      // 2. Prepare Project update payload
      const projectUpdates: Record<string, any> = {
        [fieldToChange]: requestedValue,
        updatedAt: serverTimestamp()
      };

      // If scope of work changed and project has assignedScopes, sync
      if (fieldToChange === 'scopeOfWork' || fieldToChange === 'scope') {
        projectUpdates.scopeOfWork = requestedValue;
      }

      // If plant capacity changed, record upgrade history record
      if (
        (fieldToChange === 'plantCapacity' || fieldToChange === 'scopeOfWork') &&
        latestProjectData
      ) {
        const newUpgradeRecord: ProjectUpgradeRecord = {
          upgradeId: `upg_${Date.now()}`,
          upgradeDate: todayISO,
          previousScope: latestProjectData.scopeOfWork || 'Standard',
          newScope: fieldToChange === 'scopeOfWork' ? requestedValue : latestProjectData.scopeOfWork || 'Standard',
          previousCapacity: latestProjectData.plantCapacity ?? 0,
          newCapacity: fieldToChange === 'plantCapacity' ? requestedValue : latestProjectData.plantCapacity ?? 0,
          costDifferential: 0,
          reason: `Approved Change Request #${changeRequest.id.slice(0, 7)}: ${reason}`
        };

        const existingUpgrades = Array.isArray(latestProjectData.upgradeHistory)
          ? [...latestProjectData.upgradeHistory]
          : [];
        existingUpgrades.push(newUpgradeRecord);
        projectUpdates.upgradeHistory = existingUpgrades;
      }

      // 3. Atomically update project document
      await updateDoc(projectRef, projectUpdates);

      // 4. Mark change request as approved
      const changeReqRef = doc(db, COLLECTIONS.CHANGE_REQUESTS, changeRequest.id);
      await updateDoc(changeReqRef, {
        status: 'approved',
        approvedBy: approvedByEmail,
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      onApproved?.(changeRequest.id, targetProjectId);
      onClose();
    } catch (err: any) {
      console.error('handleApproveDirectly error:', err);
      setErrorMsg(err?.message || 'Failed to approve and apply project change. Please try again.');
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
      <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden bg-[#141414] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl">
        {/* Modal Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[#181818] border-b border-[#262626]">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-white tracking-wide">
                  Project Change Request Inspection
                </h2>
                <span className="font-mono text-xs text-[#D4AF37] bg-[#222222] px-2 py-0.5 rounded border border-[#333333]">
                  {projectNumber}
                </span>
              </div>
              <p className="text-[11px] text-gray-400">
                {projectName} • Requested by <strong className="text-gray-300">{requestedBy}</strong>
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

          {/* 1. Before & After Visual Diff Banner */}
          <div className="p-4 rounded-xl bg-[#1A1A1A] border border-[#2B2B2B] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Target Modification: <span className="text-[#D4AF37]">{formatFieldLabel(fieldToChange)}</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  requestStatus === 'approved'
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    : requestStatus === 'rejected'
                    ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                    : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                }`}
              >
                {requestStatus}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-[#121212] rounded-xl border border-[#262626]">
              {/* Current Value (Crossed out) */}
              <div className="flex-1 space-y-1">
                <span className="text-[10px] uppercase text-gray-500 block">Current Database Value</span>
                <div className="p-2.5 bg-red-950/20 border border-red-500/30 rounded-lg text-xs font-mono text-red-400 line-through truncate">
                  {formatDisplayValue(currentValue)}
                </div>
              </div>

              {/* Arrow */}
              <div className="flex items-center justify-center text-gray-500 px-2">
                <ArrowRight className="w-5 h-5 text-[#D4AF37]" />
              </div>

              {/* Requested Value (Highlighted in Green) */}
              <div className="flex-1 space-y-1">
                <span className="text-[10px] uppercase text-gray-500 block">Requested Value</span>
                <div className="p-2.5 bg-emerald-950/20 border border-emerald-500/40 rounded-lg text-xs font-mono font-bold text-emerald-400 truncate">
                  {formatDisplayValue(requestedValue)}
                </div>
              </div>
            </div>

            {/* Reason Blockquote */}
            <div className="p-3 bg-[#141414] rounded-lg border-l-2 border-[#D4AF37] text-xs text-gray-300">
              <span className="text-[10px] uppercase font-bold text-gray-500 block mb-0.5">
                Stated Rationale:
              </span>
              <p className="italic leading-relaxed">&ldquo;{reason}&rdquo;</p>
            </div>
          </div>

          {/* 2. Pricing Recalculation Alert Banner if applicable */}
          {isPricingImpacting && (
            <div className="flex items-start space-x-3 p-3.5 bg-amber-950/30 border border-amber-500/40 rounded-xl text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <strong className="font-bold text-amber-300 block">Pricing Impact Notice:</strong>
                <p className="text-amber-200/90 leading-relaxed text-[11px]">
                  Modifying this field directly impacts plant calculations, contract rates, designer incentives,
                  and sales commission allocations. Approving will automatically apply and audit this delta.
                </p>
              </div>
            </div>
          )}

          {/* 3. Full Project Snapshot Cards */}
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block">
              Active Project Document Snapshot
            </span>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {/* Card 1: Client Information */}
              <div className="p-4 bg-[#181818] rounded-xl border border-[#2B2B2B] space-y-2.5">
                <div className="flex items-center space-x-2 text-[#D4AF37] font-semibold pb-1.5 border-b border-[#262626]">
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Client Information</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Client Name</span>
                    <span className="text-white font-medium truncate block">
                      {project?.clientName || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Location</span>
                    <span className="text-gray-300 truncate block">{project?.location || 'Gujarat'}</span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Client ID</span>
                    <span className="font-mono text-gray-300 truncate block">
                      {project?.clientId || 'N/A'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Pricing Category</span>
                    <span className="font-mono text-[#D4AF37] font-bold">
                      {project?.pricingCategory || 'T1'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: Plant & Installation */}
              <div className="p-4 bg-[#181818] rounded-xl border border-[#2B2B2B] space-y-2.5">
                <div className="flex items-center space-x-2 text-[#D4AF37] font-semibold pb-1.5 border-b border-[#262626]">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Plant &amp; Installation</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Plant Capacity</span>
                    <span className="text-white font-bold font-mono">
                      {project?.plantCapacity ?? '0'} {project?.capacityUnit || 'KW'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Sub-Service</span>
                    <span className="text-gray-300">{project?.subService || 'Standard'}</span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Project Date</span>
                    <span className="font-mono text-gray-300">{project?.projectDate || project?.date || '—'}</span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Status</span>
                    <span className="text-emerald-400 font-semibold uppercase text-[10px]">
                      {project?.status || 'Active'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 3: Scope of Work & Engineering */}
              <div className="p-4 bg-[#181818] rounded-xl border border-[#2B2B2B] space-y-2.5">
                <div className="flex items-center space-x-2 text-[#D4AF37] font-semibold pb-1.5 border-b border-[#262626]">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Engineering Scope &amp; Staff</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="col-span-2">
                    <span className="text-gray-500 block text-[10px] uppercase">Current Scope of Work</span>
                    <span className="text-white font-semibold truncate block">
                      {project?.scopeOfWork || 'Pre-Design'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Assigned Designer</span>
                    <span className="text-gray-200 truncate block">
                      {project?.designerName || project?.assignedDesigner || 'Unassigned'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Sales Representative</span>
                    <span className="text-gray-200 truncate block">
                      {project?.salesPersonName || project?.salesPerson || 'Unassigned'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 4: Financials & Allocations */}
              <div className="p-4 bg-[#181818] rounded-xl border border-[#2B2B2B] space-y-2.5">
                <div className="flex items-center space-x-2 text-[#D4AF37] font-semibold pb-1.5 border-b border-[#262626]">
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Commercial &amp; Incentives</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Contract Value</span>
                    <span className="font-mono text-white font-bold">
                      {fmtINR(project?.projectValue ?? project?.finalCost ?? 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Designer Fee</span>
                    <span className="font-mono text-emerald-400 font-semibold">
                      {fmtINR(project?.designerCommission ?? 0)}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Sales Comm.</span>
                    <span className="font-mono text-emerald-400 font-semibold">
                      {fmtINR(project?.salesCommission ?? 0)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Actions */}
        <div className="shrink-0 flex items-center justify-between px-5 py-3 bg-[#181818] border-t border-[#262626]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors"
          >
            Close
          </button>

          <div className="flex items-center space-x-3">
            {requestStatus === 'pending' && onRejectClick && (
              <button
                type="button"
                onClick={() => onRejectClick(changeRequest)}
                disabled={submitting}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-red-300 bg-red-950/30 hover:bg-red-900/40 border border-red-500/40 transition-colors"
              >
                Reject Request
              </button>
            )}

            {requestStatus === 'pending' && (
              <button
                type="button"
                onClick={handleApproveDirectly}
                disabled={submitting}
                className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-lg shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Applying Changes...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-black" />
                    <span>Approve &amp; Apply Directly</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
