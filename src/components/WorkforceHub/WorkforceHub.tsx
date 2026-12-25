'use client';

import React, { useState, useMemo } from 'react';
import {
  Users,
  Building2,
  Briefcase,
  ShieldCheck,
  CreditCard,
  Banknote,
  SlidersHorizontal,
  Layers
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS } from '@/src/config/schema';
import EmployeeHRMSTab from './EmployeeHRMSTab';
import DepartmentsTab from './DepartmentsTab';
import { useDataCache } from '@/src/components/DataCacheContext';

export interface WorkforceHubProps {
  users?: any[];
  setUsers?: React.Dispatch<React.SetStateAction<any[]>>;
  clients?: any[];
  projects?: any[];
  onNavigateToSalaryStudio?: (employeeId?: string) => void;
  currentEmail?: string;
  currentRole?: string;
}

export type WorkforceSubTab = 'employees' | 'departments';

export default function WorkforceHub({
  users: externalUsers,
  setUsers: externalSetUsers,
  clients = [],
  projects = [],
  onNavigateToSalaryStudio,
  currentEmail = 'owner@solarithmdesign.com',
  currentRole = 'admin'
}: WorkforceHubProps) {
  const [internalUsers, setInternalUsers] = useState<any[]>([]);

  React.useEffect(() => {
    if (!externalUsers || externalUsers.length === 0) {
      const unsub = onSnapshot(
        collection(db, COLLECTIONS.USERS),
        (snap) => {
          setInternalUsers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        },
        (err) => {
          console.warn('[WorkforceHub] Users listener error:', err);
        }
      );
      return () => unsub();
    }
  }, [externalUsers]);

  const users = externalUsers && externalUsers.length > 0 ? externalUsers : internalUsers;
  const setUsers = externalSetUsers || setInternalUsers;

  const [activeSubTab, setActiveSubTab] = useState<WorkforceSubTab>('employees');
  const [targetDeptFilter, setTargetDeptFilter] = useState<string>('all');
  const { departments: cachedDepts } = useDataCache();

  // Handle drill-down from Departments tab to Staff filtered by department
  const handleSelectDepartmentForStaff = (deptName: string) => {
    setTargetDeptFilter(deptName);
    setActiveSubTab('employees');
  };

  // High-level aggregate metrics
  const stats = useMemo(() => {
    const totalStaff = users.length;
    const activeStaff = users.filter((u) => u.status === 'active' || u.active !== false).length;
    const totalDepartments = cachedDepts?.length || 7;
    const totalMonthlyPayroll = users.reduce((sum, u) => {
      const basic = Number(u.basicPay || u.basic || u.baseSalary || 0);
      return sum + (basic > 0 ? basic : 0);
    }, 0);

    return {
      totalStaff,
      activeStaff,
      totalDepartments,
      totalMonthlyPayroll
    };
  }, [users, cachedDepts]);

  return (
    <div className="space-y-6">
      {/* Master Hub Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-2xl bg-white dark:bg-gradient-to-r dark:from-[#181818] dark:via-[#151515] dark:to-[#121212] border border-gray-200 dark:border-[#282828] shadow-sm">
        <div className="flex items-center space-x-3.5">
          <div className="p-3 rounded-xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 text-[#D4AF37]">
            <Users className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white tracking-wide">Workforce & Organization Hub</h2>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-gray-100 dark:bg-[#242424] text-[#D4AF37] border border-gray-200 dark:border-[#3A3A3A] font-mono font-semibold">
                HRMS v2.6
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Centralized employee directory, KYC compliance, departmental governance, and automated payslip engine
            </p>
          </div>
        </div>

        {/* Quick KPI Badges */}
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
          <div className="px-3.5 py-1.5 rounded-xl bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#2C2C2C]">
            <span className="text-[10px] text-gray-500 block">TOTAL STAFF</span>
            <span className="font-bold text-gray-900 dark:text-white text-sm">{stats.totalStaff}</span>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 ml-1">({stats.activeStaff} Active)</span>
          </div>

          <div className="px-3.5 py-1.5 rounded-xl bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#2C2C2C]">
            <span className="text-[10px] text-gray-500 block">DEPARTMENTS</span>
            <span className="font-bold text-[#D4AF37] text-sm">{stats.totalDepartments} Units</span>
          </div>

          <div className="px-3.5 py-1.5 rounded-xl bg-gray-50 dark:bg-[#1C1C1C] border border-gray-200 dark:border-[#2C2C2C]">
            <span className="text-[10px] text-gray-500 block">PAYROLL COMMITMENT</span>
            <span className="font-bold text-emerald-600 dark:text-green-400 text-sm">
              ₹{stats.totalMonthlyPayroll.toLocaleString('en-IN')}/mo
            </span>
          </div>
        </div>
      </div>

      {/* Horizontal Sub-Tab Switcher */}
      <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#262626] pb-3">
        <div className="flex items-center space-x-2">
          {/* Sub-Tab A: Employee Directory & HRMS */}
          <button
            onClick={() => setActiveSubTab('employees')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeSubTab === 'employees'
                ? 'bg-[#D4AF37] text-black shadow-lg shadow-[#D4AF37]/20'
                : 'bg-gray-100 dark:bg-[#181818] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#222222] border border-gray-300 dark:border-[#2B2B2B]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Employee Directory & HRMS</span>
          </button>

          {/* Sub-Tab B: Department Management */}
          <button
            onClick={() => setActiveSubTab('departments')}
            className={`flex items-center space-x-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
              activeSubTab === 'departments'
                ? 'bg-[#D4AF37] text-black shadow-lg shadow-[#D4AF37]/20'
                : 'bg-gray-100 dark:bg-[#181818] text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#222222] border border-gray-300 dark:border-[#2B2B2B]'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Department Management</span>
          </button>
        </div>

        {activeSubTab === 'employees' && targetDeptFilter !== 'all' && (
          <div className="flex items-center space-x-2 text-xs">
            <span className="text-gray-500 dark:text-gray-400">Filtered by:</span>
            <span className="px-2 py-0.5 rounded bg-gray-100 dark:bg-[#242424] text-[#D4AF37] border border-gray-200 dark:border-[#333333] font-semibold">
              {targetDeptFilter}
            </span>
            <button
              onClick={() => setTargetDeptFilter('all')}
              className="text-gray-400 hover:text-gray-700 dark:hover:text-white text-[11px]"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tab Content (only mount active sub-tab) */}
      {activeSubTab === 'employees' && (
        <EmployeeHRMSTab
          users={users}
          setUsers={setUsers}
          initialDepartmentFilter={targetDeptFilter}
          onNavigateToSalaryStudio={onNavigateToSalaryStudio}
          currentEmail={currentEmail}
          currentRole={currentRole}
        />
      )}

      {activeSubTab === 'departments' && (
        <DepartmentsTab
          users={users}
          onSelectDepartmentForStaff={handleSelectDepartmentForStaff}
          currentEmail={currentEmail}
        />
      )}
    </div>
  );
}
