'use client';

import React, { useState, useMemo, useRef } from 'react';
import {
  Users,
  Plus,
  Search,
  Filter,
  Download,
  Upload,
  FileSpreadsheet,
  Edit,
  Trash2,
  Building2,
  CreditCard,
  Banknote,
  FileText,
  CheckCircle2,
  X,
  AlertCircle,
  Briefcase,
  ShieldCheck,
  UserCheck,
  KeyRound,
  Save
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { collection, doc, deleteDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS } from '@/src/config/schema';
import { submitPasswordResetRequest, logAuditEvent } from '@/src/lib/masterHub';
import { formatIndianName, getFirstName, isZeroOrPositive, formatCurrency, parseSafeDate, formatSafeDate } from '@/src/lib/projectUtils';
import {
  provisionUserAndEmployee,
  deleteUserAndEmployeeRecord,
  sanitizeFirestorePayload,
  cleanSpreadsheetText,
  parseSpreadsheetDateToIso,
  parseEmployeeSpreadsheetRows,
  formatExcelStringColumns
} from '@/src/lib/userService';
import SearchableSelect from '@/src/components/SearchableSelect';

function formatSafeTableDate(val: any, fallback: string = '—'): string {
  if (!val) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed === '[object Object]') return fallback;
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const parts = trimmed.split('-');
      if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
  }
  const parsed = parseSafeDate(val);
  if (parsed && !isNaN(parsed.getTime())) {
    return formatSafeDate(parsed, 'slash') || fallback;
  }
  return typeof val === 'string' && val !== '[object Object]' ? val : fallback;
}

export interface AdminEmployee {
  id: string;
  empId: string;
  employeeId?: string;
  name: string;
  email: string;
  mobile?: string;
  phone?: string;
  department: string;
  designation: string;
  role?: string;
  dateOfJoining?: string;
  doj?: string;
  dateOfBirth?: string;
  dob?: string;
  basic?: number;
  basicPay?: number;
  bankName?: string;
  bank?: string;
  accountNumber?: string;
  accNo?: string;
  ifscCode?: string;
  ifsc?: string;
  pan?: string;
  panCardNumber?: string;
  aadhaarCardNumber?: string;
  houseAddress?: string;
  personalEmailAddress?: string;
  uan?: string;
  pfNo?: string;
  esicNo?: string;
  status?: 'active' | 'inactive' | 'on_leave';
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

interface EmployeeDirectoryProps {
  users: any[];
  setUsers: React.Dispatch<React.SetStateAction<any[]>>;
  clients?: any[];
  projects?: any[];
  onNavigateToSalaryStudio?: (employeeId?: string) => void;
}

const DEPARTMENT_PRESETS = [
  'Solar Design & Engineering',
  'Sales & Business Development',
  'Site & Operations',
  'Accounts & Finance',
  'Management & Executive',
  'Human Resources & Admin'
];

function safeIdString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 0 }) : '';
  }
  return String(value).trim();
}

const BANK_PRESETS = [
  'HDFC Bank',
  'State Bank of India',
  'ICICI Bank',
  'Axis Bank',
  'Bank of Baroda',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
  'IndusInd Bank',
  'Canara Bank',
  'Union Bank of India'
];

export default function EmployeeDirectory({
  users,
  setUsers,
  onNavigateToSalaryStudio
}: EmployeeDirectoryProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<AdminEmployee | null>(null);
  const [deleteConfirmationId, setDeleteConfirmationId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importedRows, setImportedRows] = useState<any[]>([]);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [replaceEntireRoster, setReplaceEntireRoster] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    empId: '',
    name: '',
    email: '',
    mobile: '',
    phone: '',
    department: 'Solar Design & Engineering',
    customDepartment: '',
    designation: '',
    role: 'employee',
    dateOfJoining: '',
    dateOfBirth: '',
    basic: 25000,
    bankName: 'HDFC Bank',
    customBankName: '',
    accountNumber: '',
    ifscCode: '',
    pan: '',
    panCardNumber: '',
    aadhaarCardNumber: '',
    houseAddress: '',
    personalEmailAddress: '',
    uan: '',
    pfNo: '',
    esicNo: '',
    status: 'active'
  });

  const showToast = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToastMessage({ text, type });
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const handleRequestPasswordReset = async (emp: AdminEmployee) => {
    if (!emp.email) {
      showToast('Cannot request password reset: employee email is missing.', 'error');
      return;
    }
    try {
      showToast(`Submitting password reset approval for ${emp.name}...`, 'info');
      await submitPasswordResetRequest({
        requestedEmail: emp.email,
        email: emp.email,
        employeeId: emp.employeeId || emp.empId,
        name: emp.name,
        requestedBy: 'admin_portal'
      });
      showToast(`Password reset approval requested for ${emp.email}!`, 'success');
    } catch (err: any) {
      console.error('Password reset request error:', err);
      showToast(err.message || 'Failed to submit password reset request', 'error');
    }
  };

  const normalizedEmployees = useMemo<AdminEmployee[]>(() => {
    if (!Array.isArray(users)) return [];
    const seenIds = new Set<string>();

    return users.map((u, index) => {
      const fallbackId = `emp_${index + 1}`;
      let id = u.id || fallbackId;
      if (seenIds.has(id)) {
        id = `${id}-${index}`;
      }
      seenIds.add(id);

      const empId = cleanSpreadsheetText(u.employeeId || u.empId) || `SOL-EMP-${String(index + 1).padStart(3, '0')}`;
      const name = formatIndianName(u.fullName || u.name || u.displayName || u.employeeName || 'Unnamed Employee');
      const department = cleanSpreadsheetText(u.department || u.dept) || 'Solar Design & Engineering';
      const designation = cleanSpreadsheetText(u.designation) || 'Associate';
      const role = cleanSpreadsheetText(u.role) || 'employee';
      const rawBasic = u.basic ?? u.basicPay ?? u.baseSalary;
      const basic = isZeroOrPositive(rawBasic) ? Number(rawBasic) : 0;
      const bankName = cleanSpreadsheetText(u.bankName || u.bank);
      const accountNumber = cleanSpreadsheetText(safeIdString(u.accountNumber || u.accNo || u.bankAccountNo || ''));
      const ifscCode = cleanSpreadsheetText(u.ifscCode || u.ifsc);
      const rawDateOfJoining = parseSpreadsheetDateToIso(u.dateOfJoining || u.doj);
      const rawDateOfBirth = parseSpreadsheetDateToIso(u.dateOfBirth || u.dob);
      const dateOfJoining = formatSafeTableDate(rawDateOfJoining, '—');
      const dateOfBirth = formatSafeTableDate(rawDateOfBirth, '');
      const pan = cleanSpreadsheetText(u.panCardNumber || u.pan);
      const panCardNumber = pan;
      const aadhaarCardNumber = cleanSpreadsheetText(safeIdString(u.aadhaarCardNumber || ''));
      const houseAddress = cleanSpreadsheetText(u.houseAddress || u.address);
      const personalEmailAddress = cleanSpreadsheetText(u.personalEmailAddress || u.personalEmail);
      const mobile = cleanSpreadsheetText(safeIdString(u.phone || u.mobile || ''));

      return {
        ...u,
        id,
        empId,
        employeeId: empId,
        name,
        email: cleanSpreadsheetText(u.email || u.officialEmail || u.officialWorkEmail),
        mobile,
        phone: mobile,
        department,
        designation,
        role,
        basic,
        basicPay: basic,
        bankName,
        accountNumber,
        ifscCode,
        rawDateOfJoining,
        rawDateOfBirth,
        dateOfJoining,
        dateOfBirth,
        pan,
        panCardNumber,
        aadhaarCardNumber,
        houseAddress,
        personalEmailAddress,
        uan: cleanSpreadsheetText(u.uan),
        pfNo: cleanSpreadsheetText(u.pfNo),
        esicNo: cleanSpreadsheetText(u.esicNo),
        status: u.status || (u.active !== false ? 'active' : 'inactive'),
        active: (u.status || (u.active !== false ? 'active' : 'inactive')) === 'active'
      };
    });
  }, [users]);

  const filteredEmployees = useMemo(() => {
    return normalizedEmployees.filter((emp) => {
      if (departmentFilter !== 'all') {
        const empDept = (emp.department || '').toLowerCase();
        if (!empDept.includes(departmentFilter.toLowerCase())) {
          return false;
        }
      }

      if (statusFilter !== 'all') {
        const isActive = emp.status === 'active' || emp.active !== false;
        if (statusFilter === 'active' && !isActive) return false;
        if (statusFilter === 'inactive' && isActive) return false;
      }

      if (searchTerm) {
        const q = searchTerm.toLowerCase().trim();
        const matchesName = emp.name.toLowerCase().includes(q);
        const matchesId = emp.empId.toLowerCase().includes(q);
        const matchesDesignation = emp.designation.toLowerCase().includes(q);
        const matchesDept = emp.department.toLowerCase().includes(q);
        const matchesEmail = emp.email.toLowerCase().includes(q);
        const matchesBank = (emp.bankName || '').toLowerCase().includes(q);
        return matchesName || matchesId || matchesDesignation || matchesDept || matchesEmail || matchesBank;
      }

      return true;
    });
  }, [normalizedEmployees, searchTerm, departmentFilter, statusFilter]);

  const metrics = useMemo(() => {
    const total = normalizedEmployees.length;
    const activeCount = normalizedEmployees.filter(e => e.status === 'active' || e.active !== false).length;
    const totalBasicPayroll = normalizedEmployees.reduce(
      (sum, e) => sum + (isZeroOrPositive(e.basic) ? Number(e.basic) : 0),
      0
    );
    const withBanking = normalizedEmployees.filter(e => e.bankName && e.accountNumber && e.ifscCode).length;
    const depts = new Set(normalizedEmployees.map(e => e.department).filter(Boolean));

    return {
      total,
      activeCount,
      totalBasicPayroll,
      withBanking,
      departmentsCount: depts.size
    };
  }, [normalizedEmployees]);

  const handleOpenAddModal = () => {
    const nextSeq = String(normalizedEmployees.length + 1).padStart(3, '0');
    setEditingEmployee(null);
    setFormData({
      empId: `SOL-EMP-${nextSeq}`,
      name: '',
      email: '',
      mobile: '',
      phone: '',
      department: 'Solar Design & Engineering',
      customDepartment: '',
      designation: '',
      role: 'employee',
      dateOfJoining: new Date().toISOString().split('T')[0],
      dateOfBirth: '',
      basic: 25000,
      bankName: 'HDFC Bank',
      customBankName: '',
      accountNumber: '',
      ifscCode: '',
      pan: '',
      panCardNumber: '',
      aadhaarCardNumber: '',
      houseAddress: '',
      personalEmailAddress: '',
      uan: '',
      pfNo: '',
      esicNo: '',
      status: 'active'
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (emp: AdminEmployee) => {
    setEditingEmployee(emp);
    const isDeptPreset = DEPARTMENT_PRESETS.includes(emp.department);
    const cleanedBank = cleanSpreadsheetText(emp.bankName);
    const isBankPreset = BANK_PRESETS.includes(cleanedBank);

    setFormData({
      empId: emp.employeeId || emp.empId || '',
      name: emp.name || '',
      email: cleanSpreadsheetText(emp.email),
      mobile: cleanSpreadsheetText(emp.phone || emp.mobile || ''),
      phone: cleanSpreadsheetText(emp.phone || emp.mobile || ''),
      department: isDeptPreset ? emp.department : 'custom',
      customDepartment: isDeptPreset ? '' : emp.department,
      designation: cleanSpreadsheetText(emp.designation),
      role: emp.role || 'employee',
      dateOfJoining: parseSpreadsheetDateToIso(emp.rawDateOfJoining || emp.dateOfJoining || emp.doj),
      dateOfBirth: parseSpreadsheetDateToIso(emp.rawDateOfBirth || emp.dateOfBirth || emp.dob),
      basic: isZeroOrPositive(emp.basic) ? Number(emp.basic) : 0,
      bankName: !cleanedBank ? '' : isBankPreset ? cleanedBank : 'custom',
      customBankName: isBankPreset ? '' : cleanedBank,
      accountNumber: cleanSpreadsheetText(safeIdString(emp.accountNumber || emp.accNo || '')),
      ifscCode: cleanSpreadsheetText(emp.ifscCode || emp.ifsc || ''),
      pan: cleanSpreadsheetText(emp.panCardNumber || emp.pan || ''),
      panCardNumber: cleanSpreadsheetText(emp.panCardNumber || emp.pan || ''),
      aadhaarCardNumber: cleanSpreadsheetText(safeIdString(emp.aadhaarCardNumber || '')),
      houseAddress: cleanSpreadsheetText(emp.houseAddress),
      personalEmailAddress: cleanSpreadsheetText(emp.personalEmailAddress),
      uan: cleanSpreadsheetText(emp.uan),
      pfNo: cleanSpreadsheetText(emp.pfNo),
      esicNo: cleanSpreadsheetText(emp.esicNo),
      status: emp.status || 'active'
    });
    setIsModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      showToast('Employee name is required', 'error');
      return;
    }
    if (!formData.empId.trim()) {
      showToast('Employee ID is required', 'error');
      return;
    }

    setIsSaving(true);

    const finalDepartment = formData.department === 'custom'
      ? (formData.customDepartment.trim() || 'Operations')
      : formData.department;

    const finalBankName = formData.bankName === 'custom'
      ? cleanSpreadsheetText(formData.customBankName)
      : cleanSpreadsheetText(formData.bankName);

    try {
      // Provision via canonical Auth UID and sanitized payload (Audit DAT-01 / ING-01)
      const { uid: canonicalUid, empId: canonicalEmpId, payload: savedPayload } = await provisionUserAndEmployee(
        db,
        {
          ...formData,
          department: finalDepartment,
          bankName: finalBankName,
          customDepartment: undefined,
          customBankName: undefined
        },
        {
          existingEmployee: editingEmployee,
          authUid: editingEmployee?.authUid || editingEmployee?.uid
        }
      );

      const recordForState: AdminEmployee = {
        ...savedPayload,
        id: canonicalEmpId,
        uid: canonicalUid,
        authUid: canonicalUid,
        empId: canonicalEmpId,
        employeeId: canonicalEmpId
      } as unknown as AdminEmployee;

      await logAuditEvent({
        action: editingEmployee && editingEmployee.id ? 'EMPLOYEE_UPDATED' : 'EMPLOYEE_CREATED',
        target: savedPayload.email || canonicalEmpId,
        details: { id: canonicalEmpId, uid: canonicalUid, name: savedPayload.name, department: finalDepartment }
      });

      if (editingEmployee && editingEmployee.id) {
        setUsers((prev) =>
          prev.map((u) => (u.id === editingEmployee.id || u.empId === canonicalEmpId ? { ...u, ...recordForState } : u))
        );
        showToast(`Employee "${savedPayload.name}" updated successfully!`, 'success');
      } else {
        setUsers((prev) => [recordForState, ...prev]);
        showToast(`Employee "${savedPayload.name}" created successfully!`, 'success');
      }

      setIsModalOpen(false);
      setEditingEmployee(null);
    } catch (err: any) {
      console.error('Error saving employee:', err);
      showToast(err.message || 'Failed to save employee record', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEmployee = async (id: string) => {
    try {
      const targetEmp = users.find((u) => u.id === id);
      await deleteUserAndEmployeeRecord(
        db,
        id,
        targetEmp?.authUid || targetEmp?.uid,
        targetEmp?.email,
        {
          empId: targetEmp?.empId || targetEmp?.employeeId,
          personalEmail: targetEmp?.personalEmail || targetEmp?.personalEmailAddress,
          officialEmail: targetEmp?.officialEmail || targetEmp?.officialWorkEmail
        }
      );

      await logAuditEvent({
        action: 'EMPLOYEE_DELETED',
        target: targetEmp?.email || id,
        details: { id, name: targetEmp?.name }
      });

      setUsers((prev) => prev.filter((u) => u.id !== id));
      showToast('Employee deleted successfully', 'info');
      setDeleteConfirmationId(null);
    } catch (err: any) {
      console.error('Delete error:', err);
      showToast(err.message || 'Failed to delete employee', 'error');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      let rawJson: any[] = [];
      if (file.name.toLowerCase().endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        rawJson = Array.isArray(parsed) ? parsed : [];
      } else {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: false });
        const wsName = wb.SheetNames[0];
        const ws = wb.Sheets[wsName];
        rawJson = XLSX.utils.sheet_to_json(ws, { raw: true, defval: '' });
      }

      if (rawJson.length === 0) {
        showToast('The selected file contains no readable rows.', 'error');
        return;
      }

      const mappedRows = parseEmployeeSpreadsheetRows(rawJson);
      if (mappedRows.length === 0) {
        showToast('No valid employee records found in the uploaded sheet.', 'error');
        return;
      }

      setReplaceEntireRoster(false);
      setImportedRows(mappedRows);
      setIsImportModalOpen(true);
    } catch (err) {
      console.error('Error parsing spreadsheet:', err);
      showToast('Failed to parse file. Please upload a valid .xlsx, .csv, or .json file.', 'error');
    }
  };

  const handleExecuteImport = async () => {
    try {
      setIsImporting(true);
      const provisionedEmpDocIds = new Set<string>();
      const provisionedUserUids = new Set<string>();
      const provisionedRecords: any[] = [];

      for (const row of importedRows) {
        const res = await provisionUserAndEmployee(db, row);
        provisionedEmpDocIds.add(res.empId);
        provisionedUserUids.add(res.uid);
        provisionedRecords.push({
          ...res.payload,
          id: res.empId,
          empId: res.empId,
          employeeId: res.empId,
          uid: res.uid,
          authUid: res.uid
        });
      }

      let deletedStaleCount = 0;
      if (replaceEntireRoster && provisionedEmpDocIds.size > 0) {
        const [empSnap, userSnap] = await Promise.all([
          getDocs(collection(db, COLLECTIONS.EMPLOYEES)),
          getDocs(collection(db, COLLECTIONS.USERS))
        ]);
        const deletePromises: Promise<void>[] = [];
        empSnap.forEach((docSnap) => {
          if (!provisionedEmpDocIds.has(docSnap.id)) {
            deletePromises.push(deleteDoc(doc(db, COLLECTIONS.EMPLOYEES, docSnap.id)));
            deletedStaleCount++;
          }
        });
        userSnap.forEach((docSnap) => {
          if (!provisionedUserUids.has(docSnap.id)) {
            deletePromises.push(deleteDoc(doc(db, COLLECTIONS.USERS, docSnap.id)));
          }
        });
        if (deletePromises.length > 0) {
          await Promise.all(deletePromises);
        }
      }

      if (replaceEntireRoster) {
        setUsers(provisionedRecords);
      } else {
        setUsers((prev) => {
          const importedEmails = new Set(
            provisionedRecords.map((r) => String(r.email || '').toLowerCase()).filter(Boolean)
          );
          const importedIds = new Set(
            provisionedRecords.map((r) => String(r.empId || r.id || '').toUpperCase()).filter(Boolean)
          );
          const remaining = prev.filter((u) => {
            const uId = String(u.empId || u.employeeId || u.id || '').toUpperCase();
            const uEmail = String(u.email || '').toLowerCase();
            return !importedIds.has(uId) && (!uEmail || !importedEmails.has(uEmail));
          });
          return [...provisionedRecords, ...remaining];
        });
      }

      await logAuditEvent({
        action: 'EMPLOYEE_ROSTER_BULK_IMPORTED',
        target: 'workforce_directory',
        details: {
          count: provisionedRecords.length,
          replaceEntireRoster,
          deletedStaleCount
        }
      });

      const syncNote = replaceEntireRoster && deletedStaleCount > 0
        ? ` Removed ${deletedStaleCount} stale/duplicate record(s).`
        : '';
      showToast(`Imported ${provisionedRecords.length} employee records!${syncNote}`, 'success');
      setIsImportModalOpen(false);
      setImportedRows([]);
      setReplaceEntireRoster(false);
    } catch (err: any) {
      console.error('Error importing roster:', err);
      showToast(err.message || 'Bulk import failed.', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleDownloadTemplate = () => {
    const templateData = [
      {
        'Employee ID': 'SOL-EMP-001',
        'Full Name': 'Rahul Sharma',
        'Official Work Email': 'rahul.sharma@solarithmdesign.com',
        'Personal Email Address': 'rahul.personal@gmail.com',
        'Mobile': '9876543210',
        'Role': 'designer',
        'Department': 'Solar Design & Engineering',
        'Designation': 'Senior Solar Design Engineer',
        'Basic Monthly Pay': 45000,
        'Date of Joining (YYYY-MM-DD)': '2026-01-15',
        'Date of Birth (YYYY-MM-DD)': '1995-06-20',
        'Bank Name': 'HDFC Bank',
        'Account Number': '50100456789123',
        'IFSC Code': 'HDFC0001234',
        'PAN Card Number': 'ABCDE1234F',
        'Aadhaar Card Number': '123456789012',
        'House Address': '123 Sunrise Enclave, Delhi',
        'Status': 'active'
      }
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    formatExcelStringColumns(ws, ['Account Number', 'Aadhaar Card Number', 'Mobile']);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template');
    XLSX.writeFile(wb, 'Employee_Import_Template.xlsx');
    showToast('Template downloaded: Employee_Import_Template.xlsx', 'success');
  };

  const handleExportExcel = () => {
    if (filteredEmployees.length === 0) {
      showToast('No employee records to export', 'info');
      return;
    }

    const exportRows = filteredEmployees.map((e) => ({
      'Employee ID': e.empId,
      'Full Name': e.name,
      'Official Work Email': cleanSpreadsheetText(e.email),
      'Personal Email Address': cleanSpreadsheetText(e.personalEmailAddress),
      'Mobile': cleanSpreadsheetText(e.mobile),
      'Role': cleanSpreadsheetText(e.role),
      'Department': cleanSpreadsheetText(e.department),
      'Designation': cleanSpreadsheetText(e.designation),
      'Basic Monthly Pay': isZeroOrPositive(e.basic) ? Number(e.basic) : 0,
      'Date of Joining (YYYY-MM-DD)': parseSpreadsheetDateToIso(e.rawDateOfJoining || e.dateOfJoining || e.doj),
      'Date of Birth (YYYY-MM-DD)': parseSpreadsheetDateToIso(e.rawDateOfBirth || e.dateOfBirth || e.dob),
      'Bank Name': cleanSpreadsheetText(e.bankName),
      'Account Number': cleanSpreadsheetText(e.accountNumber),
      'IFSC Code': cleanSpreadsheetText(e.ifscCode),
      'PAN Card Number': cleanSpreadsheetText(e.pan),
      'Aadhaar Card Number': cleanSpreadsheetText(e.aadhaarCardNumber),
      'House Address': cleanSpreadsheetText(e.houseAddress),
      'Status': e.status || 'active'
    }));

    const ws = XLSX.utils.json_to_sheet(exportRows);
    formatExcelStringColumns(ws, ['Account Number', 'Aadhaar Card Number', 'Mobile']);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Employees Master');
    XLSX.writeFile(wb, `Solarithm_Workforce_Roster_${new Date().toISOString().split('T')[0]}.xlsx`);
    showToast('Employee directory exported to Excel!', 'success');
  };

  return (
    <div className="w-full space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl shadow-2xl flex items-center space-x-3 text-sm font-medium border transition-all ${
            toastMessage.type === 'success'
              ? 'bg-white dark:bg-[#1E1E1E] text-emerald-600 dark:text-emerald-400 border-emerald-500/40'
              : toastMessage.type === 'error'
              ? 'bg-white dark:bg-[#2D1515] text-rose-600 dark:text-rose-400 border-rose-500/40'
              : 'bg-white dark:bg-[#1E1E1E] text-[#D4AF37] border-[#D4AF37]/40'
          }`}
        >
          {toastMessage.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />}
          {toastMessage.type === 'error' && <AlertCircle className="w-5 h-5 text-rose-500 shrink-0" />}
          {toastMessage.type === 'info' && <ShieldCheck className="w-5 h-5 text-[#D4AF37] shrink-0" />}
          <span className="text-gray-900 dark:text-white">{toastMessage.text}</span>
          <button onClick={() => setToastMessage(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-lg bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
              <Users className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-gray-900 dark:text-white tracking-wide">Employee Administration</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Centralized HR records, administrative details, compensation, and banking configurations.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileUpload}
            accept=".xlsx,.xls,.csv,.json"
            className="hidden"
            id="excel-employee-import-input"
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 text-xs font-semibold flex items-center space-x-1.5 transition-colors shadow-sm"
          >
            <Upload className="w-4 h-4" />
            <span>Import Excel</span>
          </button>

          <button
            onClick={handleDownloadTemplate}
            className="px-3.5 py-2 rounded-lg bg-white dark:bg-[#1E1E1E] hover:bg-gray-100 dark:hover:bg-[#2A2A2A] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#333333] text-xs font-semibold flex items-center space-x-1.5 transition-colors shadow-sm"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#D4AF37]" />
            <span>Download Template</span>
          </button>

          <button
            onClick={handleExportExcel}
            className="px-3.5 py-2 rounded-lg bg-white dark:bg-[#1E1E1E] hover:bg-gray-100 dark:hover:bg-[#2A2A2A] text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-[#333333] text-xs font-semibold flex items-center space-x-1.5 transition-colors shadow-sm"
          >
            <Download className="w-4 h-4 text-emerald-500" />
            <span>Export Excel</span>
          </button>

          <button
            onClick={handleOpenAddModal}
            className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#e5be42] text-black text-xs font-bold flex items-center space-x-1.5 transition-all shadow-md shadow-[#D4AF37]/20"
          >
            <Plus className="w-4 h-4" />
            <span>Add Employee</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Overview Cards (UIX-01 Light/Dark contrast compliance) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-5 shadow-sm transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Total Workforce</span>
            <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono">{metrics.total}</div>
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
              <span>Active Status:</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{metrics.activeCount} Active</span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-5 shadow-sm transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Monthly Basic Payroll</span>
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Banknote className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono">
              {formatCurrency(metrics.totalBasicPayroll)}
            </div>
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
              <span>Average Basic:</span>
              <span className="font-mono text-gray-700 dark:text-gray-300">
                {formatCurrency(metrics.total > 0 ? metrics.totalBasicPayroll / metrics.total : 0)}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-5 shadow-sm transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Banking Setup</span>
            <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono">
              {metrics.withBanking} / {metrics.total}
            </div>
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
              <span>Direct Deposit Ready:</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {metrics.total > 0 ? `${Math.round((metrics.withBanking / metrics.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-5 shadow-sm transition-all">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Departments</span>
            <div className="p-2 rounded-lg bg-gray-100 dark:bg-[#121212] text-[#D4AF37]">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2">
            <div className="text-2xl font-bold text-gray-900 dark:text-white font-mono">{metrics.departmentsCount}</div>
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 flex items-center justify-between border-t border-gray-100 dark:border-[#2A2A2A] pt-2">
              <span>Operational Units:</span>
              <span className="text-gray-700 dark:text-gray-300">Design, Sales, Ops</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm transition-colors">
        <div className="flex items-center space-x-3 flex-1 min-w-[260px]">
          <Search className="w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by Employee ID, Name, Designation, Department..."
            className="bg-transparent border-none text-xs text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none w-full"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center space-x-2">
            <Filter className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
            <SearchableSelect
              compact
              className="w-48"
              value={departmentFilter}
              onChange={setDepartmentFilter}
              options={[
                { value: 'all', label: 'All Departments' },
                ...DEPARTMENT_PRESETS.map((dept) => ({ value: dept, label: dept }))
              ]}
              placeholder="All Departments"
              searchPlaceholder="Search department..."
            />
          </div>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-xl shadow-sm p-5 overflow-x-auto whitespace-nowrap border border-gray-200 dark:border-[#333333] transition-colors">
        <table className="w-full text-left text-xs whitespace-nowrap min-w-[950px]">
          <thead>
            <tr className="text-gray-500 dark:text-gray-400 uppercase text-[11px] border-b border-gray-200 dark:border-[#333333]">
              <th className="pb-3 px-3.5 font-semibold">Employee ID</th>
              <th className="pb-3 px-3.5 font-semibold">Name</th>
              <th className="pb-3 px-3.5 font-semibold">Email</th>
              <th className="pb-3 px-3.5 font-semibold">Designation</th>
              <th className="pb-3 px-3.5 font-semibold">Department</th>
              <th className="pb-3 px-3.5 font-semibold text-right">Basic Pay</th>
              <th className="pb-3 px-3.5 font-semibold">Bank Name</th>
              <th className="pb-3 px-3.5 font-semibold">Account Number</th>
              <th className="pb-3 px-3.5 font-semibold">Status</th>
              <th className="pb-3 px-3.5 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-[#2A2A2A]">
            {filteredEmployees.map((emp, index) => (
              <tr key={emp.id ? `${emp.id}-${index}` : `employee-${index}`} className="hover:bg-gray-50 dark:hover:bg-[#252525] transition-colors">
                <td className="py-3.5 px-3.5 font-mono text-xs font-bold text-[#D4AF37]">
                  {emp.empId}
                </td>
                <td className="py-3.5 px-3.5 font-semibold text-gray-900 dark:text-white">
                  {emp.name}
                </td>
                <td className="py-3.5 px-3.5 text-gray-600 dark:text-gray-300 font-mono">
                  {emp.email || '—'}
                </td>
                <td className="py-3.5 px-3.5 font-medium text-gray-800 dark:text-gray-200">
                  {emp.designation || 'Associate'}
                </td>
                <td className="py-3.5 px-3.5">
                  <span className="inline-block px-2 py-0.5 rounded bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30 text-[10px] font-semibold">
                    {emp.department || '—'}
                  </span>
                </td>
                <td className="py-3.5 px-3.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {formatCurrency(isZeroOrPositive(emp.basic) ? Number(emp.basic) : 0)}
                </td>
                <td className="py-3.5 px-3.5 text-gray-700 dark:text-gray-200">
                  {emp.bankName || '—'}
                </td>
                <td className="py-3.5 px-3.5 font-mono text-gray-600 dark:text-gray-300">
                  {safeIdString(emp.accountNumber) || '—'}
                </td>
                <td className="py-3.5 px-3.5">
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20">
                    Active
                  </span>
                </td>
                <td className="py-3.5 px-3.5 text-right">
                  <div className="inline-flex items-center space-x-1.5">
                    {onNavigateToSalaryStudio && (
                      <button
                        onClick={() => onNavigateToSalaryStudio(emp.id)}
                        className="px-2 py-1 rounded bg-gray-100 dark:bg-[#2A2A2A] hover:bg-gray-200 dark:hover:bg-[#333333] text-[#D4AF37] text-[11px] font-semibold"
                        title="Generate Salary Slip"
                      >
                        Salary Slip
                      </button>
                    )}
                    <button
                      onClick={() => handleRequestPasswordReset(emp)}
                      className="p-1 rounded bg-gray-100 dark:bg-[#2A2A2A] text-amber-500"
                      title="Reset Password Approval"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleOpenEditModal(emp)}
                      className="p-1 rounded bg-gray-100 dark:bg-[#2A2A2A] text-[#D4AF37]"
                      title="Edit"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeleteConfirmationId(emp.id)}
                      className="p-1 rounded bg-gray-100 dark:bg-[#2A2A2A] text-rose-500"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Delete Confirmation Modal */}
      {deleteConfirmationId && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">Confirm Delete</h3>
            <p className="text-xs text-gray-600 dark:text-gray-300">
              Are you sure you want to delete this employee record?
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                onClick={() => setDeleteConfirmationId(null)}
                className="px-3.5 py-1.5 rounded-lg text-gray-600 dark:text-gray-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDeleteEmployee(deleteConfirmationId)}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Comprehensive Edit/Add Employee Modal (All 5 Sections) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
          <div className="relative w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl transition-colors">
            {/* Modal Header */}
            <div className="shrink-0 flex justify-between items-center px-5 py-3.5 border-b border-gray-200 dark:border-[#333333] bg-gray-50/70 dark:bg-[#181818]">
              <div className="flex items-center space-x-3">
                <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">
                    {editingEmployee ? `Edit ${formatIndianName(editingEmployee.name)}` : 'Add New Employee'}
                  </h3>
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Comprehensive HR records, department attribution, statutory IDs, and banking configurations.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-[#2A2A2A] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEmployee} className="flex-1 min-h-0 flex flex-col overflow-hidden text-xs">
              <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              {/* Section 1: Personal & Contact */}
              <div className="space-y-3">
                <div className="flex items-center space-x-2 border-b border-gray-100 dark:border-[#2A2A2A] pb-1.5">
                  <Users className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    1. Personal & Contact Information
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="e.g. Jay Shah"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Employee ID *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.empId}
                      onChange={(e) => setFormData({ ...formData, empId: e.target.value.toUpperCase() })}
                      placeholder="e.g. SOL-EMP-001"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Work Email
                    </label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      placeholder="employee@solarithmdesign.com"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Personal Email
                    </label>
                    <input
                      type="email"
                      value={formData.personalEmailAddress}
                      onChange={(e) => setFormData({ ...formData, personalEmailAddress: e.target.value })}
                      placeholder="personal@gmail.com"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Mobile / Phone Number
                    </label>
                    <input
                      type="text"
                      value={formData.mobile}
                      onChange={(e) => setFormData({ ...formData, mobile: e.target.value, phone: e.target.value })}
                      placeholder="+91 98765 43210"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      House Address
                    </label>
                    <textarea
                      rows={2}
                      value={formData.houseAddress}
                      onChange={(e) => setFormData({ ...formData, houseAddress: e.target.value })}
                      placeholder="Residential Address, City, State, PIN"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Role & Department */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center space-x-2 border-b border-gray-100 dark:border-[#2A2A2A] pb-1.5">
                  <Briefcase className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    2. Role & Organizational Department
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Designation
                    </label>
                    <input
                      type="text"
                      value={formData.designation}
                      onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                      placeholder="e.g. Senior Solar Design Engineer"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-medium focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      System Role
                    </label>
                    <SearchableSelect
                      value={formData.role}
                      onChange={(val) => setFormData({ ...formData, role: val })}
                      options={[
                        { value: 'employee', label: 'Employee' },
                        { value: 'designer', label: 'Designer' },
                        { value: 'sales', label: 'Sales' },
                        { value: 'partner', label: 'Partner' },
                        { value: 'owner', label: 'Owner' }
                      ]}
                      placeholder="Select system role..."
                      searchPlaceholder="Search role..."
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Employment Status
                    </label>
                    <SearchableSelect
                      value={formData.status}
                      onChange={(val) => setFormData({ ...formData, status: val })}
                      options={[
                        { value: 'active', label: 'Active' },
                        { value: 'inactive', label: 'Inactive' },
                        { value: 'on_leave', label: 'On Leave' }
                      ]}
                      placeholder="Select status..."
                      searchPlaceholder="Search status..."
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Department
                    </label>
                    <SearchableSelect
                      value={formData.department}
                      onChange={(val) => setFormData({ ...formData, department: val })}
                      options={[
                        ...DEPARTMENT_PRESETS.map((dept) => ({ value: dept, label: dept })),
                        { value: 'custom', label: 'Other / Custom Department...' }
                      ]}
                      placeholder="Select department..."
                      searchPlaceholder="Search department..."
                    />

                    {formData.department === 'custom' && (
                      <input
                        type="text"
                        value={formData.customDepartment}
                        onChange={(e) => setFormData({ ...formData, customDepartment: e.target.value })}
                        placeholder="Enter custom department name"
                        className="mt-2 w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Section 3: Important Dates */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center space-x-2 border-b border-gray-100 dark:border-[#2A2A2A] pb-1.5">
                  <FileText className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    3. Milestone Dates
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Date of Joining (DOJ)
                    </label>
                    <input
                      type="date"
                      value={formData.dateOfJoining}
                      onChange={(e) => setFormData({ ...formData, dateOfJoining: e.target.value })}
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Date of Birth (DOB)
                    </label>
                    <input
                      type="date"
                      value={formData.dateOfBirth}
                      onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value })}
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Compensation & Banking */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center space-x-2 border-b border-gray-100 dark:border-[#2A2A2A] pb-1.5">
                  <Banknote className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    4. Payroll & Banking Information
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Monthly Basic Pay (₹) *
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.basic}
                      onChange={(e) => setFormData({ ...formData, basic: e.target.value === '' ? 0 : Number(e.target.value) })}
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono font-bold focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Bank Name
                    </label>
                    <SearchableSelect
                      value={formData.bankName}
                      onChange={(val) => setFormData((prev) => ({ ...prev, bankName: val }))}
                      clearable
                      options={[
                        ...BANK_PRESETS.map((b) => ({ value: b, label: b })),
                        { value: 'custom', label: 'Other / Custom Bank...' }
                      ]}
                      placeholder="Select bank..."
                      searchPlaceholder="Search bank..."
                    />
                    {formData.bankName === 'custom' && (
                      <input
                        type="text"
                        value={formData.customBankName}
                        onChange={(e) => setFormData({ ...formData, customBankName: e.target.value })}
                        placeholder="Enter bank name"
                        className="mt-2 w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Bank Account Number
                    </label>
                    <input
                      type="text"
                      value={formData.accountNumber}
                      onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value.trim() })}
                      placeholder="e.g. 50100456789123"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      IFSC Code (Strict Uppercase)
                    </label>
                    <input
                      type="text"
                      maxLength={11}
                      value={formData.ifscCode}
                      onChange={(e) => setFormData({ ...formData, ifscCode: e.target.value.toUpperCase().trim() })}
                      placeholder="HDFC0001234"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                </div>
              </div>

              {/* Section 5: Statutory & Tax Identification */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center space-x-2 border-b border-gray-100 dark:border-[#2A2A2A] pb-1.5">
                  <CreditCard className="w-4 h-4 text-[#D4AF37]" />
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                    5. Tax & Identity Identifiers
                  </h4>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      PAN Card Number (10 Chars)
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={formData.panCardNumber}
                      onChange={(e) => setFormData({ ...formData, panCardNumber: e.target.value.toUpperCase().trim(), pan: e.target.value.toUpperCase().trim() })}
                      placeholder="ABCDE1234F"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      Aadhaar Card Number (12 Digits)
                    </label>
                    <input
                      type="text"
                      maxLength={12}
                      value={formData.aadhaarCardNumber}
                      onChange={(e) => setFormData({ ...formData, aadhaarCardNumber: e.target.value.replace(/\D/g, '').slice(0, 12) })}
                      placeholder="123456789012"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      UAN (Universal Account No.)
                    </label>
                    <input
                      type="text"
                      value={formData.uan}
                      onChange={(e) => setFormData({ ...formData, uan: e.target.value.trim() })}
                      placeholder="100123456789"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      PF Number
                    </label>
                    <input
                      type="text"
                      value={formData.pfNo}
                      onChange={(e) => setFormData({ ...formData, pfNo: e.target.value.trim().toUpperCase() })}
                      placeholder="MH/BAN/0012345/000/0000123"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono uppercase focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>

                  <div>
                    <label className="block text-gray-700 dark:text-gray-300 font-semibold mb-1">
                      ESIC Number
                    </label>
                    <input
                      type="text"
                      value={formData.esicNo}
                      onChange={(e) => setFormData({ ...formData, esicNo: e.target.value.trim() })}
                      placeholder="1234567890"
                      className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:outline-none focus:border-[#D4AF37]"
                    />
                  </div>
                </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="shrink-0 px-5 py-3 border-t border-gray-200 dark:border-[#333333] bg-gray-50/80 dark:bg-[#181818] flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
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
                  <span>{isSaving ? 'Saving Record...' : (editingEmployee ? 'Update Employee' : 'Create Employee')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Roster Import Preview Modal */}
      {isImportModalOpen && (() => {
        const importedEmailSet = new Set(importedRows.map((r) => String(r.email || '').toLowerCase()).filter(Boolean));
        const importedIdSet = new Set(importedRows.map((r) => String(r.empId || '').toUpperCase()).filter(Boolean));
        const staleCount = normalizedEmployees.filter((emp) => {
          const empIdUpper = String(emp.empId || '').toUpperCase();
          const emailLower = String(emp.email || '').toLowerCase();
          return !importedIdSet.has(empIdUpper) && (!emailLower || !importedEmailSet.has(emailLower));
        }).length;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-sm">
            <div className="relative w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#161616] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl">
              <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-gray-200 dark:border-[#2A2A2A]">
                <div className="flex items-center space-x-2.5">
                  <FileSpreadsheet className="w-5 h-5 text-cyan-500" />
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    Preview Roster Import ({importedRows.length} Rows)
                  </h3>
                </div>
                <button
                  onClick={() => {
                    setIsImportModalOpen(false);
                    setReplaceEntireRoster(false);
                  }}
                  className="text-gray-400 hover:text-gray-700 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Review mapped staff records before committing atomic writes to Firestore. Existing duplicates sharing the same work or personal email are merged into the canonical Employee ID.
                </p>

                <label className="flex items-start space-x-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceEntireRoster}
                    onChange={(e) => setReplaceEntireRoster(e.target.checked)}
                    className="mt-0.5 rounded border-amber-500/50 text-[#D4AF37] focus:ring-[#D4AF37]"
                  />
                  <div className="text-xs">
                    <div className="font-bold text-amber-700 dark:text-amber-300">
                      Replace Entire Roster (Sync with Excel)
                    </div>
                    <p className="text-gray-700 dark:text-gray-300 mt-0.5">
                      Remove any existing staff records in Firestore that are NOT in this Excel file
                      {staleCount > 0 ? ` (${staleCount} unlinked/stale record(s) outside this sheet)` : ''}, so Firestore matches your master roster 1:1.
                    </p>
                  </div>
                </label>

                <div className="overflow-x-auto border border-gray-200 dark:border-[#2E2E2E] rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-100 dark:bg-[#1E1E1E] text-gray-600 dark:text-gray-400 border-b border-gray-200 dark:border-[#2E2E2E]">
                        <th className="p-2.5">Emp ID</th>
                        <th className="p-2.5">Name</th>
                        <th className="p-2.5">Official Work Email</th>
                        <th className="p-2.5">Role</th>
                        <th className="p-2.5">Department</th>
                        <th className="p-2.5">Basic</th>
                        <th className="p-2.5">DOJ</th>
                        <th className="p-2.5">DOB</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#242424] text-gray-800 dark:text-gray-300">
                      {importedRows.map((r, i) => (
                        <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#1D1D1D]">
                          <td className="p-2.5 font-mono text-[#D4AF37] whitespace-nowrap">{r.empId}</td>
                          <td className="p-2.5 font-semibold whitespace-nowrap">{r.name}</td>
                          <td className="p-2.5 whitespace-nowrap">{r.email || '—'}</td>
                          <td className="p-2.5 whitespace-nowrap">{r.role}</td>
                          <td className="p-2.5 whitespace-nowrap">{r.department}</td>
                          <td className="p-2.5 font-mono whitespace-nowrap">₹{r.basic}</td>
                          <td className="p-2.5 font-mono whitespace-nowrap">{r.dateOfJoining || '—'}</td>
                          <td className="p-2.5 font-mono whitespace-nowrap">{r.dateOfBirth || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="shrink-0 flex items-center justify-end space-x-3 px-5 py-3.5 border-t border-gray-200 dark:border-[#2A2A2A] bg-gray-50 dark:bg-[#181818]">
                <button
                  type="button"
                  onClick={() => {
                    setIsImportModalOpen(false);
                    setReplaceEntireRoster(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 bg-gray-200 dark:bg-[#222222] hover:bg-gray-300 dark:hover:bg-[#2C2C2C]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleExecuteImport}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#e5be42] transition-all disabled:opacity-50"
                >
                  {isImporting
                    ? 'Syncing...'
                    : replaceEntireRoster
                    ? `Sync & Replace (${importedRows.length} Records)`
                    : `Commit ${importedRows.length} Records`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
