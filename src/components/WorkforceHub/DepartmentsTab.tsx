'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Building2,
  Plus,
  Search,
  Users,
  Edit,
  Trash2,
  ShieldCheck,
  Tag,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  RotateCcw,
  Sparkles,
  ArrowRight,
  Loader2
} from 'lucide-react';
import { collection, doc, setDoc, deleteDoc, onSnapshot, getDocs } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, DepartmentDocument } from '@/src/config/schema';
import { useDataCache } from '@/src/components/DataCacheContext';
import { ConfirmModal } from '@/src/components/ConfirmModal';
import { sanitizeFirestorePayload } from '@/src/lib/userService';
import { logAuditEvent } from '@/src/lib/masterHub';

interface DepartmentsTabProps {
  users?: any[];
  onSelectDepartmentForStaff?: (deptName: string) => void;
  currentEmail?: string;
}

const ALL_SYSTEM_ROLES = [
  { id: 'designer', label: 'Designer / Engineer', color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
  { id: 'lead_designer', label: 'Lead Designer', color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' },
  { id: 'sales', label: 'Sales Executive', color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
  { id: 'manager', label: 'Department Manager', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
  { id: 'admin', label: 'System Admin', color: 'bg-rose-500/10 text-rose-400 border-rose-500/20' },
  { id: 'owner', label: 'Executive Owner', color: 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/30' }
];

export const STANDARD_DEPARTMENTS: Omit<DepartmentDocument, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'dept_eng',
    code: 'ENG',
    name: 'Solar Engineering & Design',
    headOfDepartment: 'Lead Solar Engineer',
    description: 'Rooftop and ground-mount PV system design, 3D modeling, PVsyst analysis, electrical SLDs, and CEIG statutory engineering.',
    availableRoles: ['designer', 'lead_designer', 'manager']
  },
  {
    id: 'dept_sales',
    code: 'SALES',
    name: 'Sales & Business Development',
    headOfDepartment: 'Sales Director',
    description: 'Client acquisition, proposal generation, commercial contracts, EPC client management, and enterprise accounts.',
    availableRoles: ['sales', 'manager']
  },
  {
    id: 'dept_ops',
    code: 'OPS',
    name: 'Site & Field Operations',
    headOfDepartment: 'Operations Lead',
    description: 'Site survey verification, civil-structural feasibility, shadow analysis, and on-site interconnection dispatch.',
    availableRoles: ['designer', 'manager', 'lead_designer']
  },
  {
    id: 'dept_fin',
    code: 'FIN',
    name: 'Accounts & Financial Controllership',
    headOfDepartment: 'Finance Controller',
    description: 'Client retainers, invoicing, vendor reconciliation, tax compliance, and payroll ledger management.',
    availableRoles: ['manager', 'admin']
  },
  {
    id: 'dept_mgmt',
    code: 'MGMT',
    name: 'Executive Governance & Strategy',
    headOfDepartment: 'Managing Director',
    description: 'Corporate strategy, board governance, master hub oversight, investor relations, and strategic partnerships.',
    availableRoles: ['owner', 'admin']
  },
  {
    id: 'dept_hr',
    code: 'HR',
    name: 'Human Resources & People Operations',
    headOfDepartment: 'HR Lead',
    description: 'Talent acquisition, employee onboarding, KYC compliance, payroll execution, and organizational culture.',
    availableRoles: ['manager', 'admin']
  },
  {
    id: 'dept_tech',
    code: 'TECH',
    name: 'Technology & Systems',
    headOfDepartment: 'Principal Architect',
    description: 'Software platform architecture, tool registry, automation, and master database integrity.',
    availableRoles: ['admin', 'manager']
  }
];

export default function DepartmentsTab({
  users = [],
  onSelectDepartmentForStaff,
  currentEmail = 'owner@solarithmdesign.com'
}: DepartmentsTabProps) {
  const { departments: cachedDepts, setCachedDepartments } = useDataCache();
  const [departments, setDepartments] = useState<DepartmentDocument[]>(cachedDepts || []);
  const [loading, setLoading] = useState(!cachedDepts);
  const [searchTerm, setSearchTerm] = useState('');

  // Department Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentDocument | null>(null);
  const [deptName, setDeptName] = useState('');
  const [deptCode, setDeptCode] = useState('');
  const [deptLead, setDeptLead] = useState('');
  const [deptDescription, setDeptDescription] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['designer', 'manager']);
  const [savingDept, setSavingDept] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Delete State
  const [deptToDelete, setDeptToDelete] = useState<DepartmentDocument | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  // Initializing state
  const [isInitializing, setIsInitializing] = useState(false);

  // Real-time Firestore sync
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COLLECTIONS.DEPARTMENTS),
      (snapshot) => {
        const list: DepartmentDocument[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as any)
        }));
        setDepartments(list);
        setCachedDepartments(list);
        setLoading(false);
      },
      (err) => {
        console.warn('Departments listener warning:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [setCachedDepartments]);

  // Headcount mapping per department (matching employee department by name or code)
  const headcountMap = useMemo(() => {
    const map = new Map<string, number>();
    users.forEach((u) => {
      const d = String(u.department || u.dept || '').toLowerCase().trim();
      if (!d) return;
      departments.forEach((dept) => {
        const dName = dept.name.toLowerCase().trim();
        const dCode = dept.code.toLowerCase().trim();
        if (d.includes(dName) || dName.includes(d) || d === dCode) {
          map.set(dept.id, (map.get(dept.id) || 0) + 1);
        }
      });
    });
    return map;
  }, [users, departments]);

  // Filtered departments
  const filteredDepartments = useMemo(() => {
    if (!searchTerm.trim()) return departments;
    const q = searchTerm.toLowerCase().trim();
    return departments.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.headOfDepartment.toLowerCase().includes(q)
    );
  }, [departments, searchTerm]);

  // Open Create Modal
  const handleOpenCreateModal = () => {
    setEditingDept(null);
    setDeptName('');
    setDeptCode('');
    setDeptLead('');
    setDeptDescription('');
    setSelectedRoles(['designer', 'manager']);
    setModalError(null);
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (dept: DepartmentDocument) => {
    setEditingDept(dept);
    setDeptName(dept.name);
    setDeptCode(dept.code);
    setDeptLead(dept.headOfDepartment);
    setDeptDescription(dept.description);
    setSelectedRoles(dept.availableRoles || []);
    setModalError(null);
    setIsModalOpen(true);
  };

  // Toggle role in modal
  const handleToggleRole = (roleId: string) => {
    setSelectedRoles((prev) =>
      prev.includes(roleId) ? prev.filter((r) => r !== roleId) : [...prev, roleId]
    );
  };

  // Save Department
  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptName.trim() || !deptCode.trim()) {
      setModalError('Department Name and Code are required.');
      return;
    }

    try {
      setSavingDept(true);
      setModalError(null);

      const targetId = editingDept?.id || `dept_${deptCode.trim().toLowerCase()}`;
      const payload: Record<string, any> = {
        name: deptName.trim(),
        code: deptCode.trim().toUpperCase(),
        headOfDepartment: deptLead.trim() || 'Unassigned',
        description: deptDescription.trim(),
        availableRoles: selectedRoles,
        updatedAt: new Date().toISOString()
      };

      if (!editingDept) {
        payload.createdAt = new Date().toISOString();
      }

      const docRef = doc(db, COLLECTIONS.DEPARTMENTS, targetId);
      const sanitized = sanitizeFirestorePayload(payload);
      await setDoc(docRef, { id: targetId, ...sanitized }, { merge: true });

      await logAuditEvent({
        action: editingDept ? 'DEPARTMENT_UPDATED' : 'DEPARTMENT_CREATED',
        target: targetId,
        actor: currentEmail,
        details: { name: deptName, code: deptCode, availableRoles: selectedRoles }
      });

      setIsModalOpen(false);
    } catch (err: any) {
      console.error('Error saving department:', err);
      setModalError(err.message || 'Failed to save department.');
    } finally {
      setSavingDept(false);
    }
  };

  // Delete Department
  const handleConfirmDelete = async () => {
    if (!deptToDelete) return;
    try {
      const docRef = doc(db, COLLECTIONS.DEPARTMENTS, deptToDelete.id);
      await deleteDoc(docRef);

      await logAuditEvent({
        action: 'DEPARTMENT_DELETED',
        target: deptToDelete.id,
        actor: currentEmail,
        details: { name: deptToDelete.name, code: deptToDelete.code }
      });

      setIsDeleteModalOpen(false);
      setDeptToDelete(null);
    } catch (err) {
      console.error('Error deleting department:', err);
      alert('Failed to delete department.');
    }
  };

  // One-click Provision Standard Departments
  const handleInitializeStandardDepartments = async () => {
    try {
      setIsInitializing(true);
      const now = new Date().toISOString();

      for (const stdDept of STANDARD_DEPARTMENTS) {
        const docRef = doc(db, COLLECTIONS.DEPARTMENTS, stdDept.id);
        const sanitized = sanitizeFirestorePayload({
          ...stdDept,
          createdAt: now,
          updatedAt: now
        });
        await setDoc(docRef, sanitized, { merge: true });
      }

      await logAuditEvent({
        action: 'STANDARD_DEPARTMENTS_INITIALIZED',
        actor: currentEmail,
        details: { count: STANDARD_DEPARTMENTS.length }
      });

      alert('Solarithm 7 Canonical Departments successfully provisioned!');
    } catch (err: any) {
      console.error('Error initializing standard departments:', err);
      alert(err.message || 'Failed to initialize standard departments.');
    } finally {
      setIsInitializing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Action Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-2xl bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#262626]">
        <div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white tracking-wide">
            Department Governance & Role Gatekeeping
          </h3>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
            Configure corporate units, assign department heads, and restrict system roles authorized for each division
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {/* Initialize Standard Departments Button */}
          {departments.length === 0 && (
            <button
              onClick={handleInitializeStandardDepartments}
              disabled={isInitializing}
              className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-emerald-600 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors"
            >
              {isInitializing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>Initialize 7 Standard Departments</span>
            </button>
          )}

          {/* Add Department CTA */}
          <button
            onClick={handleOpenCreateModal}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20"
          >
            <Plus className="w-4 h-4" />
            <span>Create Department</span>
          </button>
        </div>
      </div>

      {/* Search Toolbar */}
      <div className="flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-gray-400 dark:text-gray-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search departments by name, code, description, or lead..."
            className="w-full bg-white dark:bg-[#181818] border border-gray-200 dark:border-[#2E2E2E] rounded-xl pl-9 pr-4 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">
          {filteredDepartments.length} Departments Registered
        </span>
      </div>

      {/* Departments Grid Cards */}
      {loading ? (
        <div className="p-12 text-center text-gray-500">
          <Loader2 className="w-8 h-8 mx-auto animate-spin text-[#D4AF37] mb-2" />
          <p className="text-xs">Synchronizing departmental registry...</p>
        </div>
      ) : filteredDepartments.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#141414] border border-gray-200 dark:border-[#242424] rounded-2xl space-y-3">
          <Building2 className="w-12 h-12 mx-auto text-gray-400 dark:text-gray-600" />
          <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300">No Departments Found</h4>
          <p className="text-xs text-gray-500 max-w-sm mx-auto">
            Get started by initializing Solarithm&apos;s 7 standard enterprise departments or creating a custom unit.
          </p>
          <button
            onClick={handleInitializeStandardDepartments}
            disabled={isInitializing}
            className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158]"
          >
            <Sparkles className="w-4 h-4" />
            <span>Initialize Standard Departments</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDepartments.map((dept) => {
            const count = headcountMap.get(dept.id) || 0;
            return (
              <div
                key={dept.id}
                className="bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#242424] hover:border-gray-300 dark:hover:border-[#383838] rounded-2xl p-5 flex flex-col justify-between space-y-4 shadow-sm hover:shadow-xl transition-all"
              >
                {/* Card Top: Code & Actions */}
                <div>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center space-x-2.5">
                      <span className="font-mono font-bold text-xs px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-[#242424] text-[#D4AF37] border border-gray-200 dark:border-[#333333]">
                        {dept.code}
                      </span>
                      <h4 className="font-bold text-sm text-gray-900 dark:text-white tracking-wide">{dept.name}</h4>
                    </div>

                    <div className="flex items-center space-x-1">
                      <button
                        onClick={() => handleOpenEditModal(dept)}
                        title="Edit Department"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#252525] transition-colors"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          setDeptToDelete(dept);
                          setIsDeleteModalOpen(true);
                        }}
                        title="Delete Department"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-gray-600 dark:text-gray-400 mt-2 line-clamp-2 leading-relaxed">
                    {dept.description || 'No description provided.'}
                  </p>
                </div>

                {/* Card Middle: Head of Dept & Headcount */}
                <div className="pt-3 border-t border-gray-100 dark:border-[#222222] flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] text-gray-400 dark:text-gray-500 block">Head of Department</span>
                    <span className="font-semibold text-gray-800 dark:text-gray-300">{dept.headOfDepartment}</span>
                  </div>

                  <button
                    onClick={() => onSelectDepartmentForStaff && onSelectDepartmentForStaff(dept.name)}
                    className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-gray-100 dark:bg-[#202020] hover:bg-gray-200 dark:hover:bg-[#282828] text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white border border-gray-200 dark:border-[#333333] transition-colors"
                    title="View staff in this department"
                  >
                    <Users className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span className="font-bold font-mono">{count}</span>
                    <span className="text-[10px] text-gray-400">Staff</span>
                    <ArrowRight className="w-3 h-3 text-gray-500 ml-0.5" />
                  </button>
                </div>

                {/* Card Bottom: Permitted Roles Cloud */}
                <div className="pt-2 border-t border-[#222222]">
                  <span className="text-[10px] text-gray-500 block mb-1.5">Permitted System Roles</span>
                  <div className="flex flex-wrap gap-1.5">
                    {dept.availableRoles && dept.availableRoles.length > 0 ? (
                      dept.availableRoles.map((roleId) => {
                        const found = ALL_SYSTEM_ROLES.find((r) => r.id === roleId);
                        return (
                          <span
                            key={roleId}
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${
                              found ? found.color : 'bg-gray-800 text-gray-300 border-gray-700'
                            }`}
                          >
                            {found ? found.label : roleId}
                          </span>
                        );
                      })
                    ) : (
                      <span className="text-[10px] text-gray-500 italic">No role restrictions set</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT DEPARTMENT MODAL */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/85 backdrop-blur-md">
          <div className="relative w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden bg-[#161616] border border-[#2E2E2E] rounded-2xl shadow-2xl">
            <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-[#242424] bg-[#1A1A1A]">
              <div className="flex items-center space-x-2.5">
                <Building2 className="w-5 h-5 text-[#D4AF37]" />
                <h3 className="text-base font-bold text-white tracking-wide">
                  {editingDept ? `Edit Department: ${editingDept.name}` : 'Create Corporate Department'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-[#242424] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDepartment} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
                {modalError && (
                  <div className="p-3 bg-red-950/60 border border-red-800/60 rounded-xl flex items-center space-x-2.5 text-red-300 text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                    <span>{modalError}</span>
                  </div>
                )}
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-[11px] font-medium text-gray-300 mb-1">
                    Department Name <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    placeholder="e.g. Solar Engineering & Design"
                    className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-gray-300 mb-1">
                    Code <span className="text-red-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={deptCode}
                    onChange={(e) => setDeptCode(e.target.value.toUpperCase())}
                    placeholder="ENG"
                    maxLength={6}
                    className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs font-mono font-bold text-[#D4AF37] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">
                  Head of Department / Lead
                </label>
                <input
                  type="text"
                  value={deptLead}
                  onChange={(e) => setDeptLead(e.target.value)}
                  placeholder="e.g. Lead Solar Engineer"
                  className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-300 mb-1">
                  Description & Scope of Division
                </label>
                <textarea
                  rows={3}
                  value={deptDescription}
                  onChange={(e) => setDeptDescription(e.target.value)}
                  placeholder="Summarize the core operational and technical responsibilities of this unit..."
                  className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              {/* Tag Cloud of Permitted Roles */}
              <div className="pt-2 border-t border-[#242424]">
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                    Authorized System Roles Gatekeeping
                  </label>
                  <span className="text-[10px] text-gray-400">Click to toggle allowed roles</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {ALL_SYSTEM_ROLES.map((r) => {
                    const isSelected = selectedRoles.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleToggleRole(r.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-white shadow-md'
                            : 'bg-[#1F1F1F] border-[#333333] text-gray-400 hover:text-gray-200 hover:border-gray-600'
                        }`}
                      >
                        <span className="text-xs font-semibold">{r.label}</span>
                        {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="shrink-0 px-5 py-3 border-t border-[#242424] bg-[#1A1A1A] flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={savingDept}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingDept}
                  className="flex items-center space-x-2 px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-md shadow-[#D4AF37]/20 disabled:opacity-50"
                >
                  {savingDept ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{editingDept ? 'Update Department' : 'Save Department'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM MODAL */}
      <ConfirmModal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          setIsDeleteModalOpen(false);
          setDeptToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete Corporate Department"
        message={
          deptToDelete
            ? `Are you sure you want to delete "${deptToDelete.name}" (${deptToDelete.code})? Staff currently assigned to this department will not be deleted, but may need to be reassigned.`
            : 'Are you sure you want to delete this department?'
        }
        confirmText="Delete Department"
        variant="danger"
      />
    </div>
  );
}
