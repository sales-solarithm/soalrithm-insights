'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  collection,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  query,
  where
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import {
  COLLECTIONS,
  APPROVAL_STATUS,
  APPROVAL_TYPES,
  ChangeRequestDocument,
  CanonicalProjectDocument
} from '@/src/config/schema';
import ApproveClientModal from './ApproveClientModal';
import ProjectInspectionModal from './ProjectInspectionModal';
import RejectChangeRequestModal from './RejectChangeRequestModal';
import ProjectEntryModal from './ProjectEntryModal';
import ConfirmModal from './ConfirmModal';
import DesignerSelect from './DesignerSelect';
import {
  DesignerProfile,
  assignDesignerToProject,
  fetchEligibleDesigners
} from '@/src/lib/designerService';
import {
  getEmployeeNameEnhanced,
  formatTwoPartName
} from '@/src/lib/projectUtils';
import { fmtINR } from '@/src/lib/invoicePdfEngine';
import {
  CheckSquare,
  Users,
  Briefcase,
  FolderKanban,
  KeyRound,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Trash2,
  Search,
  RefreshCw,
  Plus,
  Eye,
  Check,
  X,
  Clock,
  ArrowRight,
  Lock,
  Building2,
  Zap,
  Layers,
  ChevronRight,
  UserCheck,
  UserX,
  CheckCircle2,
  Filter,
  RotateCcw
} from 'lucide-react';

export type ApprovalsSubTab = 'clients' | 'designs' | 'passwords';

export interface ApprovalsTabProps {
  currentEmail?: string;
  currentRole?: string;
  clients?: any[];
  projects?: any[];
  users?: any[];
  pricingRules?: any[];
  onNavigateToProjects?: () => void;
  onNavigateToClients?: () => void;
}

export default function ApprovalsTab({
  currentEmail = 'connect@solarithmdesign.com',
  currentRole = 'Executive Partner',
  clients: externalClients,
  projects: externalProjects,
  users: externalUsers,
  pricingRules = [],
  onNavigateToProjects,
  onNavigateToClients
}: ApprovalsTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<ApprovalsSubTab>('clients');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Firestore Data Collections
  const [liveClients, setLiveClients] = useState<any[]>([]);
  const [liveProjects, setLiveProjects] = useState<any[]>([]);
  const [changeRequests, setChangeRequests] = useState<any[]>([]);
  const [passwordRequests, setPasswordRequests] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Modals state
  const [clientToApprove, setClientToApprove] = useState<any | null>(null);
  const [approveClientModalOpen, setApproveClientModalOpen] = useState<boolean>(false);

  const [requestToInspect, setRequestToInspect] = useState<any | null>(null);
  const [inspectionProject, setInspectionProject] = useState<any | null>(null);
  const [inspectionModalOpen, setInspectionModalOpen] = useState<boolean>(false);

  const [requestToReject, setRequestToReject] = useState<any | null>(null);
  const [rejectModalOpen, setRejectModalOpen] = useState<boolean>(false);

  const [projectEntryModalOpen, setProjectEntryModalOpen] = useState<boolean>(false);

  // Quick Reassign Popover / Modal
  const [reassignTargetProject, setReassignTargetProject] = useState<any | null>(null);
  const [reassignDesigner, setReassignDesigner] = useState<string>('');
  const [reassignDesignerProfile, setReassignDesignerProfile] = useState<DesignerProfile | undefined>();
  const [reassignSubmitting, setReassignSubmitting] = useState<boolean>(false);

  // Generic Confirmation Modal state
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    confirmText?: string;
    variant?: 'danger' | 'warning' | 'primary';
    requireConfirmationText?: string;
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  // 1. Subscribe to Real-time Collections
  useEffect(() => {
    let unsubClients = () => {};
    let unsubProjects = () => {};
    let unsubChangeReqs = () => {};
    let unsubApprovals = () => {};
    let unsubEmployees = () => {};

    try {
      // Clients
      unsubClients = onSnapshot(collection(db, COLLECTIONS.CLIENTS), (snap) => {
        setLiveClients(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      });

      // Projects
      unsubProjects = onSnapshot(collection(db, COLLECTIONS.PROJECTS), (snap) => {
        setLiveProjects(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      });

      // Change Requests
      unsubChangeReqs = onSnapshot(collection(db, COLLECTIONS.CHANGE_REQUESTS), (snap) => {
        setChangeRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      });

      // Password Reset Approvals
      unsubApprovals = onSnapshot(collection(db, COLLECTIONS.APPROVALS), (snap) => {
        setPasswordRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      });

      // Employees Directory for real-time verification
      unsubEmployees = onSnapshot(collection(db, COLLECTIONS.EMPLOYEES), (snap) => {
        setEmployees(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setLoading(false);
      });
    } catch (err) {
      console.warn('ApprovalsTab listener error:', err);
      setLoading(false);
    }

    return () => {
      unsubClients();
      unsubProjects();
      unsubChangeReqs();
      unsubApprovals();
      unsubEmployees();
    };
  }, []);

  const allClients = externalClients && externalClients.length > 0 ? externalClients : liveClients;
  const allProjects = externalProjects && externalProjects.length > 0 ? externalProjects : liveProjects;
  const allStaff = externalUsers && externalUsers.length > 0 ? externalUsers : employees;

  // Filter pending items
  const pendingClients = useMemo(() => {
    return allClients.filter((c) => {
      const status = (c.status || '').toLowerCase().trim();
      return status === 'pending_approval' || status === 'pending';
    });
  }, [allClients]);

  const pendingDesigns = useMemo(() => {
    return allProjects.filter((p) => {
      const status = (p.status || '').toLowerCase().trim();
      return status === 'in_verification' || status === 'verification_pending';
    });
  }, [allProjects]);

  const pendingChangeRequests = useMemo(() => {
    return changeRequests.filter((r) => {
      const status = (r.status || 'pending').toLowerCase().trim();
      return status === 'pending';
    });
  }, [changeRequests]);

  const pendingPasswordRequests = useMemo(() => {
    return passwordRequests.filter((a) => {
      const status = (a.status || 'pending').toLowerCase().trim();
      const type = a.type || 'PASSWORD_RESET_REQUEST';
      return (
        status === 'pending' &&
        (type === 'PASSWORD_RESET_REQUEST' || type === 'PASSWORD_RESET')
      );
    });
  }, [passwordRequests]);

  // Counts for Sub-Tabs
  const clientCount = pendingClients.length;
  const designCount = pendingDesigns.length + pendingChangeRequests.length;
  const passwordCount = pendingPasswordRequests.length;
  const totalPending = clientCount + designCount + passwordCount;

  // Search filtering
  const q = searchQuery.toLowerCase().trim();

  const filteredClients = useMemo(() => {
    if (!q) return pendingClients;
    return pendingClients.filter(
      (c) =>
        (c.companyName || c.name || '').toLowerCase().includes(q) ||
        (c.contactPerson || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.gstin || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q)
    );
  }, [pendingClients, q]);

  const filteredDesigns = useMemo(() => {
    if (!q) return pendingDesigns;
    return pendingDesigns.filter(
      (p) =>
        (p.projectNumber || '').toLowerCase().includes(q) ||
        (p.projectName || p.name || '').toLowerCase().includes(q) ||
        (p.clientName || '').toLowerCase().includes(q) ||
        (p.designerEmail || p.designerName || '').toLowerCase().includes(q) ||
        (p.scopeOfWork || '').toLowerCase().includes(q)
    );
  }, [pendingDesigns, q]);

  const filteredChangeRequests = useMemo(() => {
    if (!q) return pendingChangeRequests;
    return pendingChangeRequests.filter(
      (r) =>
        (r.projectNumber || '').toLowerCase().includes(q) ||
        (r.requestedBy || '').toLowerCase().includes(q) ||
        (r.fieldToChange || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    );
  }, [pendingChangeRequests, q]);

  const filteredPasswordRequests = useMemo(() => {
    if (!q) return pendingPasswordRequests;
    return pendingPasswordRequests.filter(
      (a) =>
        (a.email || '').toLowerCase().includes(q) ||
        (a.requestedBy || '').toLowerCase().includes(q)
    );
  }, [pendingPasswordRequests, q]);

  // ================= ACTION HANDLERS =================

  // Client Actions
  const handleOpenClientApprove = (client: any) => {
    setClientToApprove(client);
    setApproveClientModalOpen(true);
  };

  const handleRejectClient = (client: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Reject Client Registration',
      variant: 'warning',
      message: (
        <span>
          Are you sure you want to decline registration for <strong>{client.companyName || client.name}</strong>?
          Their commercial status will be marked as rejected.
        </span>
      ),
      confirmText: 'Reject Client',
      onConfirm: async () => {
        try {
          const clientRef = doc(db, COLLECTIONS.CLIENTS, client.id);
          await updateDoc(clientRef, {
            status: 'rejected',
            rejectedBy: currentEmail,
            rejectedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } catch (err) {
          console.error('Failed to reject client:', err);
        }
      }
    });
  };

  const handleDeleteClient = (client: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Permanently Delete Client Document',
      variant: 'danger',
      requireConfirmationText: 'DELETE',
      message: (
        <span>
          This will permanently wipe <strong>{client.companyName || client.name}</strong> from Firestore.
          This action cannot be undone.
        </span>
      ),
      confirmText: 'Delete Permanently',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, COLLECTIONS.CLIENTS, client.id));
        } catch (err) {
          console.error('Failed to delete client:', err);
        }
      }
    });
  };

  // Design Actions
  const handleApproveDesign = (project: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Sign-Off & Approve Design Submission',
      variant: 'primary',
      message: (
        <span>
          Approve final engineering package for <strong>{project.projectNumber}</strong> ({project.projectName})?
          The project workflow status will advance to <strong>Completed</strong>.
        </span>
      ),
      confirmText: 'Sign-Off Design',
      onConfirm: async () => {
        try {
          const projectRef = doc(db, COLLECTIONS.PROJECTS, project.id);
          await updateDoc(projectRef, {
            status: 'completed',
            designApprovedBy: currentEmail,
            designApprovedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } catch (err) {
          console.error('Failed to approve design:', err);
        }
      }
    });
  };

  const handleRejectDesignToRevision = (project: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Return Deliverable for Design Revision',
      variant: 'warning',
      message: (
        <span>
          Return <strong>{project.projectNumber}</strong> to engineering for revisions?
          The assigned designer ({project.designerName || project.assignedDesigner || 'Team'})
          will be alerted to correct calculations.
        </span>
      ),
      confirmText: 'Return for Revision',
      onConfirm: async () => {
        try {
          const projectRef = doc(db, COLLECTIONS.PROJECTS, project.id);
          await updateDoc(projectRef, {
            status: 'in_revision',
            returnedForRevisionBy: currentEmail,
            returnedForRevisionAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        } catch (err) {
          console.error('Failed to return design for revision:', err);
        }
      }
    });
  };

  // Change Request Actions
  const handleOpenInspectionModal = (request: any) => {
    setRequestToInspect(request);
    const matched = allProjects.find((p) => p.id === request.projectId);
    setInspectionProject(matched || null);
    setInspectionModalOpen(true);
  };

  const handleOpenRejectModal = (request: any) => {
    setRequestToReject(request);
    setRejectModalOpen(true);
  };

  const handleDeleteChangeRequest = (request: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Delete Change Request',
      variant: 'danger',
      message: `Permanently delete pending field change request for ${request.projectNumber || 'project'}?`,
      confirmText: 'Delete Request',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, COLLECTIONS.CHANGE_REQUESTS, request.id));
        } catch (err) {
          console.error('Failed to delete change request:', err);
        }
      }
    });
  };

  // Password Request Actions
  const handleApprovePassword = async (request: any) => {
    try {
      const appRef = doc(db, COLLECTIONS.APPROVALS, request.id);
      await updateDoc(appRef, {
        status: APPROVAL_STATUS.APPROVED,
        approvedBy: currentEmail,
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error('Failed to approve password reset:', err);
    }
  };

  const handleRejectPassword = async (request: any) => {
    try {
      const appRef = doc(db, COLLECTIONS.APPROVALS, request.id);
      await updateDoc(appRef, {
        status: APPROVAL_STATUS.REJECTED,
        rejectedBy: currentEmail,
        rejectedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error('Failed to reject password reset:', err);
    }
  };

  const handleDeletePasswordRequest = (request: any) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Delete Password Reset Entry',
      variant: 'danger',
      message: `Delete password reset record for ${request.email}?`,
      confirmText: 'Delete',
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, COLLECTIONS.APPROVALS, request.id));
        } catch (err) {
          console.error('Failed to delete password request:', err);
        }
      }
    });
  };

  // Quick Reassign Designer Submission
  const handleConfirmReassign = async () => {
    if (!reassignTargetProject || !reassignDesignerProfile) return;
    try {
      setReassignSubmitting(true);
      await assignDesignerToProject(reassignTargetProject.id, reassignDesignerProfile);
      setReassignTargetProject(null);
      setReassignDesigner('');
      setReassignDesignerProfile(undefined);
    } catch (err) {
      console.error('Reassign failed:', err);
    } finally {
      setReassignSubmitting(false);
    }
  };

  // Helper to cross-reference employee email verification
  const checkEmployeeVerification = useCallback(
    (email?: string) => {
      if (!email) return null;
      const clean = email.trim().toLowerCase();
      return employees.find((emp) => {
        const empEmail = (emp.email || emp.workEmail || emp.personalEmailAddress || '').trim().toLowerCase();
        return empEmail === clean;
      });
    },
    [employees]
  );

  return (
    <div className="w-full space-y-6">
      {/* 1. Module Header & Top Search / Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white dark:bg-[#1A1A1A] p-6 rounded-2xl border border-gray-200 dark:border-[#2B2B2B] shadow-sm transition-colors">
        <div className="flex items-center space-x-4">
          <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center shrink-0 text-[#D4AF37]">
            <CheckSquare className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2.5">
              <h1 className="text-xl font-bold text-gray-900 dark:text-white tracking-tight">
                System Approvals Queue
              </h1>
              {totalPending > 0 ? (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 animate-pulse">
                  {totalPending} Pending
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  All Clear
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Executive review hub for commercial clients, design sign-offs, project field diffs, and system access.
            </p>
          </div>
        </div>

        {/* Search & Actions */}
        <div className="flex items-center space-x-3">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search queue records..."
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-200 dark:border-[#333333] text-gray-900 dark:text-white text-xs rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <button
            onClick={() => {
              setSearchQuery('');
            }}
            title="Reset Filters"
            className="p-2 rounded-xl text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-[#242424] border border-gray-200 dark:border-[#333333] transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 2. Sub-Tab Navigation Bar */}
      <div className="bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2B2B2B] rounded-2xl p-1.5 shadow-sm overflow-x-auto transition-colors">
        <nav className="flex space-x-2 min-w-max">
          {/* Sub-Tab A: Client Approvals */}
          <button
            onClick={() => setActiveSubTab('clients')}
            className={`flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeSubTab === 'clients'
                ? 'bg-[#D4AF37] text-black shadow-md font-bold'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Briefcase className="w-4 h-4" />
            <span>Client Commercial Approvals</span>
            <span
              className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                activeSubTab === 'clients'
                  ? 'bg-black/20 text-black'
                  : 'bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30'
              }`}
            >
              {clientCount}
            </span>
          </button>

          {/* Sub-Tab B: Design & Change Approvals */}
          <button
            onClick={() => setActiveSubTab('designs')}
            className={`flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeSubTab === 'designs'
                ? 'bg-[#D4AF37] text-black shadow-md font-bold'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Design &amp; Field Change Requests</span>
            <span
              className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                activeSubTab === 'designs'
                  ? 'bg-black/20 text-black'
                  : 'bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30'
              }`}
            >
              {designCount}
            </span>
          </button>

          {/* Sub-Tab C: Password Requests */}
          <button
            onClick={() => setActiveSubTab('passwords')}
            className={`flex items-center space-x-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold transition-all ${
              activeSubTab === 'passwords'
                ? 'bg-[#D4AF37] text-black shadow-md font-bold'
                : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-[#252525] hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>App Launcher Password Requests</span>
            <span
              className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
                activeSubTab === 'passwords'
                  ? 'bg-black/20 text-black'
                  : 'bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30'
              }`}
            >
              {passwordCount}
            </span>
          </button>
        </nav>
      </div>

      {/* 3. Sub-Tab A Content: Client Commercial Approvals */}
      {activeSubTab === 'clients' && (
        <div className="bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2B2B2B] rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#262626]">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Pending Client Commercial Approvals
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Review submitted client KYC, select Per kW slab or Fixed Package retainer, and stamp commercial terms.
              </p>
            </div>
            <span className="text-xs font-mono text-[#D4AF37]">
              {filteredClients.length} of {pendingClients.length} Pending Registration
            </span>
          </div>

          {filteredClients.length === 0 ? (
            <div className="text-center py-12 text-gray-400 dark:text-gray-500 border border-dashed border-gray-200 dark:border-[#2B2B2B] rounded-xl">
              <Briefcase className="w-8 h-8 mx-auto mb-2 text-[#D4AF37]" />
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                No clients currently awaiting commercial approval.
              </p>
              <p className="text-xs text-gray-400 mt-1">All registrations have been reviewed.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-[#262626] text-gray-500 dark:text-gray-400 uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-3">Company Name</th>
                    <th className="py-3 px-3">Contact Person</th>
                    <th className="py-3 px-3">City / Location</th>
                    <th className="py-3 px-3">GSTIN</th>
                    <th className="py-3 px-3">Submitted By / Sales</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#262626]">
                  {filteredClients.map((client) => {
                    const salesName = getEmployeeNameEnhanced(client.salesPersonEmail || client.salesEmail, allStaff);
                    return (
                      <tr key={client.id} className="hover:bg-gray-50 dark:hover:bg-[#202020] transition-colors">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-gray-900 dark:text-white">
                            {client.companyName || client.name || 'Unnamed Client'}
                          </div>
                          <span className="text-[10px] text-gray-400 font-mono">
                            Ref: {client.proposalNumber || client.proposalRef || 'None'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                          {client.contactPerson || 'N/A'}
                        </td>
                        <td className="py-3.5 px-3 text-gray-600 dark:text-gray-400">
                          {client.city || 'N/A'}
                        </td>
                        <td className="py-3.5 px-3 font-mono text-[11px] text-gray-700 dark:text-gray-300">
                          {client.gstin || 'Unregistered'}
                        </td>
                        <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                          {salesName ? formatTwoPartName(salesName) : 'Self Registered'}
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              onClick={() => handleOpenClientApprove(client)}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-sm transition-colors"
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleRejectClient(client)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-500 hover:bg-amber-500/10 border border-amber-500/30 transition-colors"
                            >
                              Reject
                            </button>
                            <button
                              onClick={() => handleDeleteClient(client)}
                              title="Delete Client"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. Sub-Tab B Content: Design Submissions & Change Requests */}
      {activeSubTab === 'designs' && (
        <div className="space-y-6">
          {/* Section 1: Pending Design Submissions */}
          <div className="bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2B2B2B] rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#262626]">
              <div>
                <div className="flex items-center space-x-2">
                  <h2 className="text-base font-bold text-gray-900 dark:text-white">
                    Deliverable Design Verification &amp; Sign-Off
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    {filteredDesigns.length} in verification
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Review engineering packages submitted by Solar PV designers before locking deliverables.
                </p>
              </div>

              <div className="flex items-center space-x-3">
                <button
                  onClick={() => setProjectEntryModalOpen(true)}
                  className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#E5C158] text-black text-xs font-bold shadow-md shadow-[#D4AF37]/20 transition-all"
                >
                  <Plus className="w-3.5 h-3.5 text-black" />
                  <span>+ New Project Entry</span>
                </button>
              </div>
            </div>

            {filteredDesigns.length === 0 ? (
              <div className="text-center py-8 text-gray-400 dark:text-gray-500 border border-dashed border-gray-200 dark:border-[#2B2B2B] rounded-xl">
                <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-500" />
                <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                  No deliverables currently awaiting design sign-off.
                </p>
                <p className="text-xs text-gray-400 mt-0.5">All engineering submissions are up to date.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-[#262626] text-gray-500 dark:text-gray-400 uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-3">Project Number &amp; Title</th>
                      <th className="py-3 px-3">Client</th>
                      <th className="py-3 px-3">Plant Capacity</th>
                      <th className="py-3 px-3">Scope of Work</th>
                      <th className="py-3 px-3">Assigned Designer</th>
                      <th className="py-3 px-3 text-right">Verification Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-[#262626]">
                    {filteredDesigns.map((project) => (
                      <tr key={project.id} className="hover:bg-gray-50 dark:hover:bg-[#202020] transition-colors">
                        <td className="py-3.5 px-3">
                          <span className="font-mono font-bold text-[#D4AF37] text-xs block">
                            {project.projectNumber || 'PROJ-???'}
                          </span>
                          <span className="text-gray-900 dark:text-white font-medium">
                            {project.projectName || project.name || 'Unnamed Project'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                          {project.clientName || 'N/A'}
                        </td>
                        <td className="py-3.5 px-3 font-mono font-bold text-gray-900 dark:text-white">
                          {project.plantCapacity ?? 0} {project.capacityUnit || 'KW'}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-gray-100 dark:bg-[#262626] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-[#333333]">
                            {project.scopeOfWork || 'Pre-Design'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                          <div className="font-semibold text-gray-900 dark:text-white">
                            {project.designerName || project.assignedDesigner || 'Unassigned'}
                          </div>
                          <span className="text-[10px] text-gray-400 truncate block">
                            {project.designerEmail || 'No email registered'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              onClick={() => {
                                setReassignTargetProject(project);
                                setReassignDesigner(project.designerEmail || '');
                              }}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white bg-gray-100 dark:bg-[#242424] border border-gray-200 dark:border-[#333333] transition-colors"
                            >
                              Reassign
                            </button>
                            <button
                              onClick={() => handleRejectDesignToRevision(project)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-500 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-colors"
                            >
                              Revision
                            </button>
                            <button
                              onClick={() => handleApproveDesign(project)}
                              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-sm transition-colors"
                            >
                              <Check className="w-3.5 h-3.5 text-black" />
                              <span>Sign-Off</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section 2: Field Modification Change Requests */}
          <div className="bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2B2B2B] rounded-2xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#262626]">
              <div>
                <div className="flex items-center space-x-2">
                  <h2 className="text-base font-bold text-gray-900 dark:text-white">
                    Project Field Change Requests
                  </h2>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                    {filteredChangeRequests.length} pending diffs
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Audit and approve proposed amendments to existing project capacities, scopes, or classifications.
                </p>
              </div>
            </div>

            {filteredChangeRequests.length === 0 ? (
              <div className="text-center py-8 text-gray-400 dark:text-gray-500 border border-dashed border-gray-200 dark:border-[#2B2B2B] rounded-xl">
                <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-[#D4AF37]" />
                <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                  Zero pending project change requests.
                </p>
                <p className="text-xs text-gray-400 mt-0.5">All field modification requests have been audited.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-[#262626] text-gray-500 dark:text-gray-400 uppercase text-[10px] tracking-wider">
                      <th className="py-3 px-3">Project Ref</th>
                      <th className="py-3 px-3">Requested By</th>
                      <th className="py-3 px-3">Target Field</th>
                      <th className="py-3 px-3">Current &rarr; Requested</th>
                      <th className="py-3 px-3">Stated Rationale</th>
                      <th className="py-3 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-[#262626]">
                    {filteredChangeRequests.map((request) => {
                      const requesterName = getEmployeeNameEnhanced(request.requestedBy, allStaff);
                      return (
                        <tr key={request.id} className="hover:bg-gray-50 dark:hover:bg-[#202020] transition-colors">
                          <td className="py-3.5 px-3 font-mono font-bold text-[#D4AF37]">
                            {request.projectNumber || 'PROJ-???'}
                          </td>
                          <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                            <span className="font-semibold block">{requesterName ? formatTwoPartName(requesterName) : request.requestedBy}</span>
                            <span className="text-[10px] text-gray-400 font-mono">{request.requestedBy}</span>
                          </td>
                          <td className="py-3.5 px-3 font-semibold text-gray-900 dark:text-white">
                            {request.fieldToChange}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex items-center space-x-1.5 font-mono text-[11px]">
                              <span className="line-through text-red-400">
                                {String(request.currentValue ?? '—')}
                              </span>
                              <ArrowRight className="w-3 h-3 text-gray-500" />
                              <span className="font-bold text-emerald-400">
                                {String(request.requestedValue ?? '—')}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-gray-400 italic max-w-xs truncate">
                            &ldquo;{request.reason || 'None'}&rdquo;
                          </td>
                          <td className="py-3.5 px-3 text-right">
                            <div className="flex items-center justify-end space-x-2">
                              <button
                                onClick={() => handleOpenInspectionModal(request)}
                                className="flex items-center space-x-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5 text-black" />
                                <span>Details</span>
                              </button>
                              <button
                                onClick={() => handleOpenRejectModal(request)}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-400 bg-red-950/20 hover:bg-red-900/30 border border-red-500/30 transition-colors"
                              >
                                Reject
                              </button>
                              <button
                                onClick={() => handleDeleteChangeRequest(request)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                                title="Delete Change Request"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Sub-Tab C Content: App Launcher Password Requests */}
      {activeSubTab === 'passwords' && (
        <div className="bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2B2B2B] rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-gray-200 dark:border-[#262626]">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                App Launcher Password Reset Requests
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Real-time cross-referencing against verified employee directory before granting password access.
              </p>
            </div>
            <span className="text-xs font-mono text-[#D4AF37]">
              {filteredPasswordRequests.length} Pending Password Authorization
            </span>
          </div>

          {filteredPasswordRequests.length === 0 ? (
            <div className="text-center py-12 text-gray-400 dark:text-gray-500 border border-dashed border-gray-200 dark:border-[#2B2B2B] rounded-xl">
              <ShieldCheck className="w-8 h-8 mx-auto mb-2 text-emerald-500" />
              <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                No password reset requests pending authorization.
              </p>
              <p className="text-xs text-gray-400 mt-1">All employee access credentials are verified.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-[#262626] text-gray-500 dark:text-gray-400 uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-3">Applicant Email</th>
                    <th className="py-3 px-3">Staff Verification Status</th>
                    <th className="py-3 px-3">Employee Record</th>
                    <th className="py-3 px-3">Request Type</th>
                    <th className="py-3 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-[#262626]">
                  {filteredPasswordRequests.map((request) => {
                    const matchedEmployee = checkEmployeeVerification(request.email);

                    return (
                      <tr key={request.id} className="hover:bg-gray-50 dark:hover:bg-[#202020] transition-colors">
                        <td className="py-3.5 px-3">
                          <span className="font-mono font-bold text-gray-900 dark:text-white block">
                            {request.email || 'unknown@solarithmdesign.com'}
                          </span>
                          <span className="text-[10px] text-gray-400">
                            Requested: {request.requestedAt || request.date || 'Recent'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          {matchedEmployee ? (
                            <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>Verified Employee</span>
                            </div>
                          ) : (
                            <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-500/10 text-red-400 border border-red-500/30">
                              <UserX className="w-3.5 h-3.5" />
                              <span>Unregistered Email</span>
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-3 text-gray-700 dark:text-gray-300">
                          {matchedEmployee ? (
                            <div>
                              <div className="font-semibold text-gray-900 dark:text-white">{matchedEmployee.name}</div>
                              <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">
                                ID: {matchedEmployee.employeeId || 'EMP-?'} • {matchedEmployee.department || 'Staff'}
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-500 italic">Not found in `/employees`</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-gray-100 dark:bg-[#262626] text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-[#333333]">
                            {request.type || 'PASSWORD_RESET'}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right">
                          <div className="flex items-center justify-end space-x-2">
                            <button
                              onClick={() => handleApprovePassword(request)}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-sm transition-colors"
                            >
                              Approve Password Reset
                            </button>
                            <button
                              onClick={() => handleRejectPassword(request)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-400 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 transition-colors"
                            >
                              Reject
                            </button>
                            <button
                              onClick={() => handleDeletePasswordRequest(request)}
                              title="Delete Request"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================= MODALS ================= */}

      {/* 1. Client Approval Modal */}
      {approveClientModalOpen && clientToApprove && (
        <ApproveClientModal
          isOpen={approveClientModalOpen}
          onClose={() => {
            setApproveClientModalOpen(false);
            setClientToApprove(null);
          }}
          client={clientToApprove}
          currentUser={{ email: currentEmail, role: currentRole }}
          pricingRules={pricingRules}
        />
      )}

      {/* 2. Project Inspection Modal */}
      {inspectionModalOpen && requestToInspect && (
        <ProjectInspectionModal
          isOpen={inspectionModalOpen}
          onClose={() => {
            setInspectionModalOpen(false);
            setRequestToInspect(null);
            setInspectionProject(null);
          }}
          changeRequest={requestToInspect}
          project={inspectionProject}
          currentUser={{ email: currentEmail, role: currentRole }}
          onRejectClick={(req) => {
            setInspectionModalOpen(false);
            handleOpenRejectModal(req);
          }}
        />
      )}

      {/* 3. Reject Change Request Modal */}
      {rejectModalOpen && requestToReject && (
        <RejectChangeRequestModal
          isOpen={rejectModalOpen}
          onClose={() => {
            setRejectModalOpen(false);
            setRequestToReject(null);
          }}
          changeRequest={requestToReject}
          currentUser={{ email: currentEmail, role: currentRole }}
        />
      )}

      {/* 4. Direct Project Entry Modal */}
      {projectEntryModalOpen && (
        <ProjectEntryModal
          isOpen={projectEntryModalOpen}
          onClose={() => setProjectEntryModalOpen(false)}
          clients={allClients}
          existingProjects={allProjects}
          currentUser={{ email: currentEmail, role: currentRole }}
        />
      )}

      {/* 5. Quick Designer Reassign Modal */}
      {reassignTargetProject && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
        >
          <div className="relative w-full max-w-md bg-[#161616] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#262626]">
              <div className="flex items-center space-x-2 text-white font-bold text-sm">
                <RotateCcw className="w-4 h-4 text-[#D4AF37]" />
                <span>Reassign Deliverable Designer</span>
              </div>
              <button
                onClick={() => setReassignTargetProject(null)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-gray-300 space-y-1">
              <span className="font-mono text-[#D4AF37] block font-bold">
                {reassignTargetProject.projectNumber}
              </span>
              <p>{reassignTargetProject.projectName}</p>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-gray-300">
                Select New Designer or Executive Partner
              </label>
              <DesignerSelect
                value={reassignDesigner}
                onChange={(email, profile) => {
                  setReassignDesigner(email);
                  setReassignDesignerProfile(profile);
                }}
                showBadges={true}
                placeholder="Assign to..."
              />
            </div>

            <div className="flex items-center justify-end space-x-3 pt-3 border-t border-[#262626]">
              <button
                type="button"
                onClick={() => setReassignTargetProject(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-400 hover:text-white bg-[#222222]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReassign}
                disabled={!reassignDesignerProfile || reassignSubmitting}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black disabled:opacity-50"
              >
                {reassignSubmitting ? 'Updating...' : 'Confirm Reassignment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Universal Confirmation Modal */}
      {confirmConfig.isOpen && (
        <ConfirmModal
          isOpen={confirmConfig.isOpen}
          onClose={() => setConfirmConfig((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={confirmConfig.onConfirm}
          title={confirmConfig.title}
          message={confirmConfig.message}
          confirmText={confirmConfig.confirmText}
          variant={confirmConfig.variant}
          requireConfirmationText={confirmConfig.requireConfirmationText}
        />
      )}
    </div>
  );
}
