'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  doc, 
  setDoc, 
  onSnapshot, 
  deleteDoc,
  serverTimestamp 
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, CapacityRow, ScopeDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload, isZeroOrPositive } from '@/src/lib/firestoreSanitizer';
import { PromptModal, ConfirmModal } from '@/src/components/ConfirmModal';
import { 
  Calculator, 
  Plus, 
  Save, 
  Download, 
  Upload, 
  Trash2, 
  RotateCcw, 
  Layers, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles,
  Search,
  Zap,
  TrendingUp,
  FileSpreadsheet
} from 'lucide-react';
import * as XLSX from 'xlsx';

// Standard 12 capacity slab ranges for Solarithm Universe
export const DEFAULT_12_CAPACITY_SLABS: CapacityRow[] = [
  { capacityRange: '1-10 kW', unit: 'KW', price: 800, priceType: 'Per KW' },
  { capacityRange: '11-25 kW', unit: 'KW', price: 750, priceType: 'Per KW' },
  { capacityRange: '26-50 kW', unit: 'KW', price: 700, priceType: 'Per KW' },
  { capacityRange: '51-100 kW', unit: 'KW', price: 650, priceType: 'Per KW' },
  { capacityRange: '101-200 kW', unit: 'KW', price: 600, priceType: 'Per KW' },
  { capacityRange: '201-500 kW', unit: 'KW', price: 500, priceType: 'Per KW' },
  { capacityRange: '501-1000 kW', unit: 'KW', price: 400, priceType: 'Per KW' },
  { capacityRange: '1001-2000 kW', unit: 'KW', price: 350, priceType: 'Per KW' },
  { capacityRange: '2001-3000 kW', unit: 'KW', price: 300, priceType: 'Per KW' },
  { capacityRange: '3001-4000 kW', unit: 'KW', price: 250, priceType: 'Per KW' },
  { capacityRange: '4001-5000 kW', unit: 'KW', price: 200, priceType: 'Per KW' },
  { capacityRange: 'ABOVE 5 MW', unit: 'MW', price: 150000, priceType: 'Per MW' }
];

export const STANDARD_CATEGORIES = [
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T0 Bhimani',
  'T7k'
];

export const FALLBACK_SCOPES = [
  { id: 'pre_design', name: 'PRE DESIGN', hasSubServices: true, subServices: ['Standard', 'Complex', 'Express Tier'] },
  { id: 'detailed_engineering', name: 'DETAILED ENGINEERING', hasSubServices: true, subServices: ['Full EPC Package', 'Balance of System'] },
  { id: 'ceig', name: 'CEIG', hasSubServices: true, subServices: ['State CEIG Inspection', 'Central CEA Inspection'] },
  { id: 'pvsyst', name: 'PVSYST', hasSubServices: true, subServices: ['Yield Simulation', 'Bifacial Shading Study'] },
  { id: 'sld', name: 'SLD', hasSubServices: true, subServices: ['Single Line Diagram', 'Protection Scheme'] },
  { id: 'structure_analysis', name: 'STRUCTURE ANALYSIS', hasSubServices: true, subServices: ['STAAD Pro Wind Analysis', 'Purlin Optimization'] },
  { id: 'civil_bop', name: 'CIVIL / BOP', hasSubServices: false, subServices: [] },
  { id: 'ifp', name: 'IFP', hasSubServices: false, subServices: [] }
];

export function ClientPricingMatrix() {
  const [categories, setCategories] = useState<string[]>(STANDARD_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>('T1');
  const [scopes, setScopes] = useState<ScopeDocument[]>(FALLBACK_SCOPES as ScopeDocument[]);
  const [selectedScopeName, setSelectedScopeName] = useState<string>('PRE DESIGN');
  const [selectedSubService, setSelectedSubService] = useState<string>('Standard');
  const [slabs, setSlabs] = useState<CapacityRow[]>(DEFAULT_12_CAPACITY_SLABS);
  
  const [allPricingRules, setAllPricingRules] = useState<any[]>([]);
  const [isLoadingRules, setIsLoadingRules] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Modals
  const [isAddCatModalOpen, setIsAddCatModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Simulator
  const [simCapacity, setSimCapacity] = useState<number>(125);
  const [simUnit, setSimUnit] = useState<'KW' | 'MW'>('KW');

  // 1. Listen to Scopes from Firestore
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

  // 2. Listen to Pricing Categories
  useEffect(() => {
    const unsub = onSnapshot(collection(db, COLLECTIONS.PRICING_CATEGORIES), (snap) => {
      const cats = new Set<string>(STANDARD_CATEGORIES);
      snap.docs.forEach((d) => {
        const name = d.data().name || d.id;
        if (name) cats.add(name);
      });
      setCategories(Array.from(cats));
    });
    return () => unsub();
  }, []);

  // 3. Listen to all Pricing Rules
  useEffect(() => {
    setIsLoadingRules(true);
    const unsub = onSnapshot(collection(db, COLLECTIONS.PRICING_RULES), (snap) => {
      const rules = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setAllPricingRules(rules);
      setIsLoadingRules(false);
    });
    return () => unsub();
  }, []);

  // Current scope object
  const currentScopeObj = useMemo(() => {
    return scopes.find((s) => s.name.toUpperCase() === selectedScopeName.toUpperCase()) || scopes[0];
  }, [scopes, selectedScopeName]);

  // Sub-services list for current scope
  const availableSubServices = useMemo(() => {
    if (!currentScopeObj || !currentScopeObj.hasSubServices || currentScopeObj.subServices.length === 0) {
      return ['Standard / None'];
    }
    return currentScopeObj.subServices;
  }, [currentScopeObj]);

  // Ensure subService selection matches available options
  useEffect(() => {
    if (availableSubServices.length > 0 && !availableSubServices.includes(selectedSubService)) {
      setSelectedSubService(availableSubServices[0]);
    }
  }, [availableSubServices, selectedSubService]);

  // Derive document key: category_scope_subService
  const ruleDocId = useMemo(() => {
    const c = selectedCategory.trim().replace(/\s+/g, '_').toLowerCase();
    const s = selectedScopeName.trim().replace(/\s+/g, '_').toLowerCase();
    const sub = (selectedSubService === 'Standard / None' ? '' : selectedSubService).trim().replace(/\s+/g, '_').toLowerCase();
    return sub ? `${c}_${s}_${sub}` : `${c}_${s}`;
  }, [selectedCategory, selectedScopeName, selectedSubService]);

  // When Category, Scope, or Sub-Service changes, load the matching rule or fall back to default slabs
  useEffect(() => {
    if (allPricingRules.length === 0) return;

    const matched = allPricingRules.find((r) => {
      const rId = String(r.id || '').toLowerCase();
      if (rId === ruleDocId.toLowerCase()) return true;

      const catMatches = String(r.category || r.tier || '').trim().toLowerCase() === selectedCategory.trim().toLowerCase();
      const scopeMatches = String(r.scope || r.scopeOfWork || '').trim().toLowerCase() === selectedScopeName.trim().toLowerCase();
      const subMatches = selectedSubService === 'Standard / None' 
        ? !r.subService || r.subService === 'Standard / None'
        : String(r.subService || '').trim().toLowerCase() === selectedSubService.trim().toLowerCase();

      return catMatches && scopeMatches && subMatches;
    });

    if (matched && Array.isArray(matched.capacityRows) && matched.capacityRows.length > 0) {
      setSlabs(matched.capacityRows);
    } else {
      setSlabs(DEFAULT_12_CAPACITY_SLABS);
    }
  }, [selectedCategory, selectedScopeName, selectedSubService, allPricingRules, ruleDocId]);

  // Handle slab field edit
  const handleUpdateSlab = (index: number, field: keyof CapacityRow, value: any) => {
    setSlabs((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  // Add new slab row
  const handleAddSlabRow = () => {
    setSlabs((prev) => [
      ...prev,
      { capacityRange: 'Custom Range', unit: 'KW', price: 500, priceType: 'Per KW' }
    ]);
  };

  // Remove slab row
  const handleRemoveSlabRow = (index: number) => {
    if (slabs.length <= 1) return;
    setSlabs((prev) => prev.filter((_, i) => i !== index));
  };

  // Reset to default 12 slabs
  const handleResetDefaults = () => {
    setSlabs(DEFAULT_12_CAPACITY_SLABS);
    setStatusNotice({ text: 'Reset matrix to standard 12 Solarithm default slabs.', type: 'info' });
  };

  // Save to Firestore
  const handleSaveMatrix = async () => {
    try {
      setIsSaving(true);
      setStatusNotice(null);

      const payload = sanitizeFirestorePayload({
        category: selectedCategory,
        scope: selectedScopeName,
        subService: selectedSubService === 'Standard / None' ? '' : selectedSubService,
        capacityRows: slabs.map((s) => ({
          capacityRange: String(s.capacityRange || '').trim(),
          unit: s.unit || 'KW',
          price: isZeroOrPositive(s.price) ? Number(s.price) : 0,
          priceType: s.priceType || 'Per KW'
        })),
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, COLLECTIONS.PRICING_RULES, ruleDocId), payload, { merge: true });

      setStatusNotice({
        text: `Matrix for ${selectedCategory} • ${selectedScopeName} saved successfully! ✓`,
        type: 'success'
      });
    } catch (err: any) {
      console.error('Failed to save pricing rule matrix:', err);
      setStatusNotice({ text: err?.message || 'Failed to save matrix configuration.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  // Export Matrix to Excel
  const handleExportExcel = () => {
    const data = slabs.map((s, idx) => ({
      'S.No': idx + 1,
      'Category': selectedCategory,
      'Scope of Work': selectedScopeName,
      'Sub-Service': selectedSubService,
      'Capacity Range': s.capacityRange,
      'Unit': s.unit,
      'Price (INR)': s.price,
      'Price Type': s.priceType
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Pricing Matrix');
    const fileName = `Solarithm_Pricing_${selectedCategory}_${selectedScopeName.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setStatusNotice({ text: `Exported ${fileName} successfully ✓`, type: 'success' });
  };

  // Import Matrix from Excel
  const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const rawJson: any[] = XLSX.utils.sheet_to_json(ws);

        if (!rawJson || rawJson.length === 0) {
          setStatusNotice({ text: 'Spreadsheet has no rows or invalid format.', type: 'error' });
          return;
        }

        const parsedRows: CapacityRow[] = rawJson.map((row) => ({
          capacityRange: String(row['Capacity Range'] || row['capacityRange'] || row['Range'] || '1-100 kW'),
          unit: (row['Unit'] || row['unit'] || 'KW').toUpperCase() === 'MW' ? 'MW' : 'KW',
          price: Number(row['Price (INR)'] ?? row['price'] ?? row['Price'] ?? 0),
          priceType: String(row['Price Type'] || row['priceType'] || 'Per KW') as any
        }));

        setSlabs(parsedRows);
        setStatusNotice({ text: `Imported ${parsedRows.length} capacity slabs from spreadsheet ✓`, type: 'success' });
      } catch (err: any) {
        setStatusNotice({ text: `Failed to parse spreadsheet: ${err?.message}`, type: 'error' });
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsBinaryString(file);
  };

  // Add Category prompt submit
  const handleAddCategorySubmit = async (newCatName: string) => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    try {
      const catId = trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      await setDoc(doc(db, COLLECTIONS.PRICING_CATEGORIES, catId), {
        name: trimmed,
        createdAt: serverTimestamp()
      });
      setCategories((prev) => Array.from(new Set([...prev, trimmed])));
      setSelectedCategory(trimmed);
      setStatusNotice({ text: `Added new category "${trimmed}" ✓`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to create category:', err);
    }
  };

  // Simulator calculation
  const simulatedCost = useMemo(() => {
    const rawCap = simUnit === 'MW' ? simCapacity * 1000 : simCapacity;
    // Find matching slab
    for (const slab of slabs) {
      const range = slab.capacityRange.toUpperCase();
      if (range.includes('ABOVE') || range.includes('>')) {
        const num = parseFloat(range.replace(/[^\d.]/g, ''));
        const threshold = slab.unit === 'MW' ? num * 1000 : num;
        if (rawCap >= threshold) {
          return slab.priceType === 'Fixed' ? slab.price : slab.price * (slab.unit === 'MW' ? simCapacity : rawCap);
        }
      } else if (range.includes('-')) {
        const parts = range.split('-');
        const min = parseFloat(parts[0].replace(/[^\d.]/g, ''));
        const max = parseFloat(parts[1].replace(/[^\d.]/g, ''));
        const minKW = slab.unit === 'MW' ? min * 1000 : min;
        const maxKW = slab.unit === 'MW' ? max * 1000 : max;
        if (rawCap >= minKW && rawCap <= maxKW) {
          return slab.priceType === 'Fixed' ? slab.price : slab.price * (slab.unit === 'MW' ? simCapacity : rawCap);
        }
      }
    }
    const last = slabs[slabs.length - 1];
    return last ? (last.priceType === 'Fixed' ? last.price : last.price * rawCap) : 0;
  }, [simCapacity, simUnit, slabs]);

  return (
    <div className="space-y-6">
      {/* Top Filter & Action Bar */}
      <div className="bg-white dark:bg-[#1E1E1E] p-5 rounded-2xl border border-gray-200 dark:border-[#333333] shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* 1. Category Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                1. Pricing Category (Tier)
              </label>
              <button
                type="button"
                onClick={() => setIsAddCatModalOpen(true)}
                className="text-[11px] text-[#D4AF37] hover:underline font-semibold flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Tier
              </button>
            </div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3.5 py-2.5 text-xs text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37]"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {/* 2. Scope of Work Selector */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              2. Scope of Work
            </label>
            <select
              value={selectedScopeName}
              onChange={(e) => setSelectedScopeName(e.target.value)}
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3.5 py-2.5 text-xs text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37]"
            >
              {scopes.map((s) => (
                <option key={s.id || s.name} value={s.name}>
                  {s.name} {s.hasSubServices ? `(${s.subServices.length} sub-tiers)` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Sub-Service Tier */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              3. Sub-Service Tier
            </label>
            <select
              value={selectedSubService}
              onChange={(e) => setSelectedSubService(e.target.value)}
              disabled={availableSubServices.length <= 1 && availableSubServices[0] === 'Standard / None'}
              className="w-full bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3.5 py-2.5 text-xs text-gray-900 dark:text-white font-semibold focus:outline-none focus:border-[#D4AF37] disabled:opacity-50"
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

      {/* Main 12-Capacity Slab Matrix Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] overflow-hidden shadow-sm">
        {/* Table Header Bar */}
        <div className="p-4 border-b border-gray-200 dark:border-[#333333] flex flex-wrap items-center justify-between gap-3 bg-gray-50/50 dark:bg-[#161616]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20">
              <Calculator className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900 dark:text-white">
                Capacity Slabs Matrix • {selectedCategory} • {selectedScopeName}
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Configure deliverable pricing across 12 standard engineering capacity tiers
              </p>
            </div>
          </div>

          {/* Action buttons */}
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
              title="Reset matrix to default 12 Solarithm slabs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset 12 Slabs</span>
            </button>

            <button
              type="button"
              onClick={handleSaveMatrix}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Matrix Configuration'}</span>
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
                <th className="py-3 px-4 font-semibold w-36">Price Type</th>
                <th className="py-3 px-4 font-semibold w-48 text-right">Price (₹ INR)</th>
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
                      <option value="KW">kW (Kilowatt)</option>
                      <option value="MW">MW (Megawatt)</option>
                      <option value="W">W (Watt)</option>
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
                      <option value="Per W">Per Watt</option>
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
                        className="w-32 text-right bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400 focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-center">
                    <button
                      type="button"
                      onClick={() => handleRemoveSlabRow(idx)}
                      disabled={slabs.length <= 1}
                      className="text-gray-400 hover:text-red-500 disabled:opacity-20 transition-colors p-1"
                      title="Remove row"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Table Bottom bar */}
        <div className="p-4 bg-gray-50/50 dark:bg-[#161616] border-t border-gray-200 dark:border-[#333333] flex items-center justify-between">
          <button
            type="button"
            onClick={handleAddSlabRow}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Capacity Slab</span>
          </button>
          <span className="text-xs text-gray-500 font-medium">
            Total {slabs.length} slab tier{slabs.length !== 1 ? 's' : ''} configured
          </span>
        </div>
      </div>

      {/* Real-Time Price Engine Simulator */}
      <div className="bg-gradient-to-r from-amber-500/5 via-orange-500/5 to-transparent p-5 rounded-2xl border border-[#D4AF37]/25 shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37]">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                Live Pricing Slab Simulator
              </h4>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Evaluate calculated client billing cost instantly based on configured matrix
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 bg-white dark:bg-[#121212] border border-gray-300 dark:border-[#333333] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-gray-500 font-semibold mr-1">Test Capacity:</span>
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
              <div className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400">
                Evaluated Cost
              </div>
              <div className="text-base font-black font-mono text-[#D4AF37]">
                ₹ {simulatedCost.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Add Category Modal */}
      <PromptModal
        isOpen={isAddCatModalOpen}
        onClose={() => setIsAddCatModalOpen(false)}
        onSubmit={handleAddCategorySubmit}
        title="Add Pricing Category (Tier)"
        description="Create a new pricing tier to apply across engineering deliverables and client proposals."
        inputLabel="Category Code / Name (e.g. T5, T6, Custom Corporate)"
        placeholder="Enter category name..."
      />
    </div>
  );
}

export default ClientPricingMatrix;
