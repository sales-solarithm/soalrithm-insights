'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  doc, 
  setDoc, 
  onSnapshot, 
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, CapacityRow, ScopeDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload, isZeroOrPositive } from '@/src/lib/firestoreSanitizer';
import { 
  Users, 
  Save, 
  Download, 
  Upload, 
  Trash2, 
  RotateCcw, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  Plus,
  Zap,
  Award,
  DollarSign
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { FALLBACK_SCOPES } from './ClientPricingMatrix';

// Default 12 slabs for Designer and Sales commissions
export const DEFAULT_DESIGNER_COMMISSION_SLABS: CapacityRow[] = [
  { capacityRange: '1-10 kW', unit: 'KW', price: 100, priceType: 'Per KW' },
  { capacityRange: '11-25 kW', unit: 'KW', price: 80, priceType: 'Per KW' },
  { capacityRange: '26-50 kW', unit: 'KW', price: 60, priceType: 'Per KW' },
  { capacityRange: '51-100 kW', unit: 'KW', price: 40, priceType: 'Per KW' },
  { capacityRange: '101-200 kW', unit: 'KW', price: 30, priceType: 'Per KW' },
  { capacityRange: '201-500 kW', unit: 'KW', price: 20, priceType: 'Per KW' },
  { capacityRange: '501-1000 kW', unit: 'KW', price: 15, priceType: 'Per KW' },
  { capacityRange: '1001-2000 kW', unit: 'KW', price: 10, priceType: 'Per KW' },
  { capacityRange: '2001-3000 kW', unit: 'KW', price: 8, priceType: 'Per KW' },
  { capacityRange: '3001-4000 kW', unit: 'KW', price: 6, priceType: 'Per KW' },
  { capacityRange: '4001-5000 kW', unit: 'KW', price: 5, priceType: 'Per KW' },
  { capacityRange: 'ABOVE 5 MW', unit: 'MW', price: 5000, priceType: 'Per MW' }
];

export const DEFAULT_SALES_COMMISSION_SLABS: CapacityRow[] = [
  { capacityRange: '1-10 kW', unit: 'KW', price: 80, priceType: 'Per KW' },
  { capacityRange: '11-25 kW', unit: 'KW', price: 60, priceType: 'Per KW' },
  { capacityRange: '26-50 kW', unit: 'KW', price: 45, priceType: 'Per KW' },
  { capacityRange: '51-100 kW', unit: 'KW', price: 30, priceType: 'Per KW' },
  { capacityRange: '101-200 kW', unit: 'KW', price: 25, priceType: 'Per KW' },
  { capacityRange: '201-500 kW', unit: 'KW', price: 18, priceType: 'Per KW' },
  { capacityRange: '501-1000 kW', unit: 'KW', price: 12, priceType: 'Per KW' },
  { capacityRange: '1001-2000 kW', unit: 'KW', price: 8, priceType: 'Per KW' },
  { capacityRange: '2001-3000 kW', unit: 'KW', price: 6, priceType: 'Per KW' },
  { capacityRange: '3001-4000 kW', unit: 'KW', price: 5, priceType: 'Per KW' },
  { capacityRange: '4001-5000 kW', unit: 'KW', price: 4, priceType: 'Per KW' },
  { capacityRange: 'ABOVE 5 MW', unit: 'MW', price: 3500, priceType: 'Per MW' }
];

export function CommissionMatrix() {
  const [role, setRole] = useState<'Designer' | 'Sales'>('Designer');
  const [scopes, setScopes] = useState<ScopeDocument[]>(FALLBACK_SCOPES as ScopeDocument[]);
  const [selectedScopeName, setSelectedScopeName] = useState<string>('PRE DESIGN');
  const [selectedSubService, setSelectedSubService] = useState<string>('Standard');
  const [maxCommissionCap, setMaxCommissionCap] = useState<number>(50000);
  const [slabs, setSlabs] = useState<CapacityRow[]>(DEFAULT_DESIGNER_COMMISSION_SLABS);

  const [allCommissionRules, setAllCommissionRules] = useState<any[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Simulator
  const [simCapacity, setSimCapacity] = useState<number>(150);
  const [simUnit, setSimUnit] = useState<'KW' | 'MW'>('KW');

  // 1. Listen to Scopes
  useEffect(() => {
    const unsub = onSnapshot(collection(db, COLLECTIONS.SCOPES), (snap) => {
      if (!snap.empty) {
        const loaded: ScopeDocument[] = snap.docs.map((d) => ({
          id: d.id,
          name: d.data().name || d.id,
          hasSubServices: Boolean(d.data().hasSubServices),
          subServices: Array.isArray(d.data().subServices) ? d.data().subServices : [],
          createdAt: d.data().createdAt
        }));
        setScopes(loaded);
        if (!loaded.some((s) => s.name.toUpperCase() === selectedScopeName.toUpperCase())) {
          setSelectedScopeName(loaded[0].name);
        }
      }
    });
    return () => unsub();
  }, [selectedScopeName]);

  // 2. Listen to Commission Rules
  useEffect(() => {
    const unsub = onSnapshot(collection(db, COLLECTIONS.COMMISSION_RULES), (snap) => {
      const rules = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setAllCommissionRules(rules);
    });
    return () => unsub();
  }, []);

  // Scope & sub-services resolution
  const currentScopeObj = useMemo(() => {
    return scopes.find((s) => s.name.toUpperCase() === selectedScopeName.toUpperCase()) || scopes[0];
  }, [scopes, selectedScopeName]);

  const availableSubServices = useMemo(() => {
    if (!currentScopeObj || !currentScopeObj.hasSubServices || currentScopeObj.subServices.length === 0) {
      return ['Standard / None'];
    }
    return currentScopeObj.subServices;
  }, [currentScopeObj]);

  useEffect(() => {
    if (availableSubServices.length > 0 && !availableSubServices.includes(selectedSubService)) {
      setSelectedSubService(availableSubServices[0]);
    }
  }, [availableSubServices, selectedSubService]);

  // Derived Doc ID: role_scope_subService
  const ruleDocId = useMemo(() => {
    const r = role.toLowerCase();
    const s = selectedScopeName.trim().replace(/\s+/g, '_').toLowerCase();
    const sub = (selectedSubService === 'Standard / None' ? '' : selectedSubService).trim().replace(/\s+/g, '_').toLowerCase();
    return sub ? `${r}_${s}_${sub}` : `${r}_${s}`;
  }, [role, selectedScopeName, selectedSubService]);

  // Load matching rule or defaults
  useEffect(() => {
    if (allCommissionRules.length === 0) {
      setSlabs(role === 'Designer' ? DEFAULT_DESIGNER_COMMISSION_SLABS : DEFAULT_SALES_COMMISSION_SLABS);
      setMaxCommissionCap(role === 'Designer' ? 50000 : 25000);
      return;
    }

    const matched = allCommissionRules.find((r) => {
      const rId = String(r.id || '').toLowerCase();
      if (rId === ruleDocId.toLowerCase()) return true;

      const roleMatches = String(r.role || '').trim().toLowerCase() === role.toLowerCase();
      const scopeMatches = String(r.scope || r.scopeOfWork || '').trim().toLowerCase() === selectedScopeName.trim().toLowerCase();
      const subMatches = selectedSubService === 'Standard / None'
        ? !r.subService || r.subService === 'Standard / None'
        : String(r.subService || '').trim().toLowerCase() === selectedSubService.trim().toLowerCase();

      return roleMatches && scopeMatches && subMatches;
    });

    if (matched && Array.isArray(matched.capacityRows) && matched.capacityRows.length > 0) {
      setSlabs(matched.capacityRows);
      if (isZeroOrPositive(matched.maxCommission)) {
        setMaxCommissionCap(Number(matched.maxCommission));
      }
    } else {
      setSlabs(role === 'Designer' ? DEFAULT_DESIGNER_COMMISSION_SLABS : DEFAULT_SALES_COMMISSION_SLABS);
      setMaxCommissionCap(role === 'Designer' ? 50000 : 25000);
    }
  }, [role, selectedScopeName, selectedSubService, allCommissionRules, ruleDocId]);

  // Edit Slab
  const handleUpdateSlab = (index: number, field: keyof CapacityRow, value: any) => {
    setSlabs((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleAddSlabRow = () => {
    setSlabs((prev) => [
      ...prev,
      { capacityRange: 'Custom Range', unit: 'KW', price: 25, priceType: 'Per KW' }
    ]);
  };

  const handleRemoveSlabRow = (index: number) => {
    if (slabs.length <= 1) return;
    setSlabs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResetDefaults = () => {
    setSlabs(role === 'Designer' ? DEFAULT_DESIGNER_COMMISSION_SLABS : DEFAULT_SALES_COMMISSION_SLABS);
    setMaxCommissionCap(role === 'Designer' ? 50000 : 25000);
    setStatusNotice({ text: `Reset to standard Solarithm ${role} commission slabs.`, type: 'info' });
  };

  // Save changes
  const handleSaveCommissionRules = async () => {
    try {
      setIsSaving(true);
      setStatusNotice(null);

      const payload = sanitizeFirestorePayload({
        role,
        scope: selectedScopeName,
        subService: selectedSubService === 'Standard / None' ? '' : selectedSubService,
        maxCommission: isZeroOrPositive(maxCommissionCap) ? Number(maxCommissionCap) : 50000,
        capacityRows: slabs.map((s) => ({
          capacityRange: String(s.capacityRange || '').trim(),
          unit: s.unit || 'KW',
          price: isZeroOrPositive(s.price) ? Number(s.price) : 0,
          priceType: s.priceType || 'Per KW'
        })),
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, COLLECTIONS.COMMISSION_RULES, ruleDocId), payload, { merge: true });

      setStatusNotice({
        text: `${role} Commission Rules for ${selectedScopeName} saved successfully! ✓`,
        type: 'success'
      });
    } catch (err: any) {
      console.error('Failed to save commission rules:', err);
      setStatusNotice({ text: err?.message || 'Failed to save commission matrix.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    const data = slabs.map((s, idx) => ({
      'S.No': idx + 1,
      'Role': role,
      'Scope of Work': selectedScopeName,
      'Sub-Service': selectedSubService,
      'Max Cap (INR)': maxCommissionCap,
      'Capacity Range': s.capacityRange,
      'Unit': s.unit,
      'Rate (INR)': s.price,
      'Rate Type': s.priceType
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Commission Matrix');
    const fileName = `Solarithm_Commission_${role}_${selectedScopeName.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setStatusNotice({ text: `Exported ${fileName} successfully ✓`, type: 'success' });
  };

  // Excel Import
  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rawJson: any[] = XLSX.utils.sheet_to_json(ws);

        if (!rawJson || rawJson.length === 0) {
          setStatusNotice({ text: 'Spreadsheet has no rows.', type: 'error' });
          return;
        }

        const parsedRows: CapacityRow[] = rawJson.map((row) => ({
          capacityRange: String(row['Capacity Range'] || row['capacityRange'] || row['Range'] || '1-100 kW'),
          unit: (row['Unit'] || row['unit'] || 'KW').toUpperCase() === 'MW' ? 'MW' : 'KW',
          price: Number(row['Rate (INR)'] ?? row['price'] ?? row['Rate'] ?? row['Price'] ?? 0),
          priceType: String(row['Rate Type'] || row['priceType'] || 'Per KW') as any
        }));

        setSlabs(parsedRows);
        setStatusNotice({ text: `Imported ${parsedRows.length} commission slabs from spreadsheet ✓`, type: 'success' });
      } catch (err: any) {
        setStatusNotice({ text: `Failed to import spreadsheet: ${err?.message}`, type: 'error' });
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsBinaryString(file);
  };

  // Simulated calculation
  const { uncappedAmount, finalCommission, isCapped } = useMemo(() => {
    const rawCap = simUnit === 'MW' ? simCapacity * 1000 : simCapacity;
    let rate = 0;
    let type = 'Per KW';

    for (const slab of slabs) {
      const range = slab.capacityRange.toUpperCase();
      if (range.includes('ABOVE') || range.includes('>')) {
        const num = parseFloat(range.replace(/[^\d.]/g, ''));
        const threshold = slab.unit === 'MW' ? num * 1000 : num;
        if (rawCap >= threshold) {
          rate = slab.price;
          type = slab.priceType;
          break;
        }
      } else if (range.includes('-')) {
        const parts = range.split('-');
        const min = parseFloat(parts[0].replace(/[^\d.]/g, ''));
        const max = parseFloat(parts[1].replace(/[^\d.]/g, ''));
        const minKW = slab.unit === 'MW' ? min * 1000 : min;
        const maxKW = slab.unit === 'MW' ? max * 1000 : max;
        if (rawCap >= minKW && rawCap <= maxKW) {
          rate = slab.price;
          type = slab.priceType;
          break;
        }
      }
    }

    if (rate === 0 && slabs.length > 0) {
      rate = slabs[slabs.length - 1].price;
      type = slabs[slabs.length - 1].priceType;
    }

    const calc = type === 'Fixed' ? rate : rate * (simUnit === 'MW' ? simCapacity : rawCap);
    const cap = maxCommissionCap > 0 ? maxCommissionCap : Infinity;
    const finalVal = Math.min(calc, cap);

    return {
      uncappedAmount: calc,
      finalCommission: finalVal,
      isCapped: calc > cap
    };
  }, [simCapacity, simUnit, slabs, maxCommissionCap]);

  return (
    <div className="space-y-6">
      {/* Top Controls Bar */}
      <div className="bg-white dark:bg-[#1E1E1E] p-5 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* Role Switcher */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Target Role
            </label>
            <div className="flex items-center gap-2 bg-gray-100 dark:bg-[#121212] p-1 rounded-xl border border-gray-200 dark:border-[#333333]">
              <button
                type="button"
                onClick={() => setRole('Designer')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  role === 'Designer'
                    ? 'bg-[#D4AF37] text-black shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Designer
              </button>
              <button
                type="button"
                onClick={() => setRole('Sales')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  role === 'Sales'
                    ? 'bg-[#D4AF37] text-black shadow-sm'
                    : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                Sales Rep
              </button>
            </div>
          </div>

          {/* Max Cap */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Max Payout Cap (₹ / Project)
            </label>
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400 font-mono text-xs">
                ₹
              </span>
              <input
                type="number"
                min="0"
                value={maxCommissionCap}
                onChange={(e) => setMaxCommissionCap(parseFloat(e.target.value) || 0)}
                className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl pl-7 pr-3 py-2 text-xs font-mono font-bold text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                placeholder="50000"
              />
            </div>
          </div>

          {/* Scope Selector */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Scope of Work
            </label>
            <select
              value={selectedScopeName}
              onChange={(e) => setSelectedScopeName(e.target.value)}
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3.5 py-2 text-xs text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37]"
            >
              {scopes.map((s) => (
                <option key={s.id || s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Sub-Service Tier */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              Sub-Service Tier
            </label>
            <select
              value={selectedSubService}
              onChange={(e) => setSelectedSubService(e.target.value)}
              disabled={availableSubServices.length <= 1 && availableSubServices[0] === 'Standard / None'}
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3.5 py-2 text-xs text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37] disabled:opacity-50"
            >
              {availableSubServices.map((sub) => (
                <option key={sub} value={sub}>
                  {sub}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Status Notice */}
        {statusNotice && (
          <div
            className={`mt-4 p-3 rounded-xl text-xs flex items-center justify-between ${
              statusNotice.type === 'success'
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                : statusNotice.type === 'error'
                ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                : 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
            }`}
          >
            <div className="flex items-center gap-2">
              {statusNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusNotice.text}</span>
            </div>
            <button
              onClick={() => setStatusNotice(null)}
              className="text-xs opacity-60 hover:opacity-100 font-bold"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Main 12-Capacity Slab Commission Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] overflow-hidden shadow-sm">
        <div className="p-4 border-b border-gray-200 dark:border-[#333333] flex flex-wrap items-center justify-between gap-3 bg-gray-50/50 dark:bg-[#161616]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Award className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                {role} Incentive Matrix • {selectedScopeName}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Individual project commission tiers capped at ₹{maxCommissionCap.toLocaleString('en-IN')} max payout
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Excel</span>
            </button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportExcel}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset 12 Slabs</span>
            </button>

            <button
              type="button"
              onClick={handleSaveCommissionRules}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Manual Changes'}</span>
            </button>
          </div>
        </div>

        {/* Matrix Grid */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead>
              <tr className="bg-gray-100/60 dark:bg-[#222222] text-gray-600 dark:text-gray-400 uppercase text-[11px] border-b border-gray-200 dark:border-[#333333]">
                <th className="py-3 px-4 font-semibold w-12 text-center">#</th>
                <th className="py-3 px-4 font-semibold">Capacity Range</th>
                <th className="py-3 px-4 font-semibold w-28">Unit</th>
                <th className="py-3 px-4 font-semibold w-36">Rate Type</th>
                <th className="py-3 px-4 font-semibold w-48 text-right">Commission Rate (₹)</th>
                <th className="py-3 px-4 font-semibold w-16 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#2C2C2C]">
              {slabs.map((row, idx) => (
                <tr
                  key={idx}
                  className="hover:bg-gray-50/80 dark:hover:bg-[#252525]/60 transition-colors"
                >
                  <td className="py-2.5 px-4 text-center font-mono text-gray-400 font-bold">
                    {idx + 1}
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="text"
                      value={row.capacityRange}
                      onChange={(e) => handleUpdateSlab(idx, 'capacityRange', e.target.value)}
                      className="w-full bg-transparent border-b border-transparent hover:border-gray-300 dark:hover:border-gray-600 focus:border-[#D4AF37] px-1 py-1 text-xs font-semibold text-gray-900 dark:text-white focus:outline-none"
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <select
                      value={row.unit}
                      onChange={(e) => handleUpdateSlab(idx, 'unit', e.target.value)}
                      className="bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2 py-1 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                    >
                      <option value="KW">kW</option>
                      <option value="MW">MW</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-4">
                    <select
                      value={row.priceType}
                      onChange={(e) => handleUpdateSlab(idx, 'priceType', e.target.value)}
                      className="bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2 py-1 text-xs font-medium text-gray-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
                    >
                      <option value="Per KW">Per kW</option>
                      <option value="Fixed">Fixed Amount</option>
                      <option value="Per MW">Per MW</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5 justify-end">
                      <span className="text-gray-400 font-mono">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.price}
                        onChange={(e) => handleUpdateSlab(idx, 'price', parseFloat(e.target.value) || 0)}
                        className="w-32 text-right bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-amber-600 dark:text-amber-400 focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <button
                      type="button"
                      onClick={() => handleRemoveSlabRow(idx)}
                      disabled={slabs.length <= 1}
                      className="text-gray-400 hover:text-red-500 disabled:opacity-20 transition-colors p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="p-4 bg-gray-50/50 dark:bg-[#161616] border-t border-gray-200 dark:border-[#333333] flex items-center justify-between">
          <button
            type="button"
            onClick={handleAddSlabRow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Capacity Tier</span>
          </button>
          <span className="text-xs text-gray-500 font-medium">
            Active Cap: ₹{maxCommissionCap.toLocaleString('en-IN')} max / deliverable
          </span>
        </div>
      </div>

      {/* Real-Time Commission Simulator */}
      <div className="bg-gradient-to-r from-amber-500/5 via-orange-500/5 to-transparent p-5 rounded-2xl border border-[#D4AF37]/25 shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37]">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                Live Commission Payout Simulator
              </h4>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Test project capacity to simulate {role} incentive calculation against max payout cap
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 bg-white dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-gray-500 font-semibold mr-1">Project Size:</span>
              <input
                type="number"
                min="1"
                value={simCapacity}
                onChange={(e) => setSimCapacity(parseFloat(e.target.value) || 0)}
                className="w-20 bg-transparent text-xs font-bold text-gray-900 dark:text-white focus:outline-none"
              />
              <select
                value={simUnit}
                onChange={(e) => setSimUnit(e.target.value as any)}
                className="bg-transparent text-xs font-semibold text-[#D4AF37] focus:outline-none cursor-pointer"
              >
                <option value="KW">kW</option>
                <option value="MW">MW</option>
              </select>
            </div>

            <div className="bg-[#D4AF37]/10 border border-[#D4AF37]/30 rounded-xl px-4 py-2 text-right">
              <div className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400 flex items-center justify-end gap-1">
                <span>Calculated Payout</span>
                {isCapped && (
                  <span className="text-[9px] bg-red-500/20 text-red-400 px-1 rounded uppercase">
                    Capped
                  </span>
                )}
              </div>
              <div className="text-base font-black font-mono text-[#D4AF37]">
                ₹ {finalCommission.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </div>
              {isCapped && (
                <div className="text-[10px] text-gray-400 line-through">
                  Uncapped: ₹{uncappedAmount.toLocaleString('en-IN')}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CommissionMatrix;
