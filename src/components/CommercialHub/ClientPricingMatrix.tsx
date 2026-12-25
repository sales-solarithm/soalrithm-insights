'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  collection, 
  doc, 
  setDoc, 
  onSnapshot, 
  serverTimestamp,
  writeBatch,
  DocumentReference
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { 
  COLLECTIONS, 
  CapacityRow, 
  ScopeDocument,
  ImportInspectionReport,
  ImportSlabDiff,
  ImportIntegrityWarning
} from '@/src/config/schema';
import { sanitizeFirestorePayload, isZeroOrPositive } from '@/src/lib/firestoreSanitizer';
import { 
  normalizeCategoryKey, 
  resolveCanonicalCategory 
} from '@/src/lib/taxonomyService';
import {
  formatSafeIsoDate,
  normalizeScopeForComparison,
  toCanonicalScopeDisplay,
  parseCapacityRangeBounds,
  sortCapacitySlabs
} from '@/src/lib/projectUtils';
import {
  parsePricingOrCommissionWorkbook,
  commitChunkedFirestoreWrites,
  BatchWriteOperation,
  ParsedSlabRecord
} from '@/src/lib/excelParser';
import { ConfirmModal, PromptModal } from '@/src/components/ConfirmModal';
import ImportInspectionModal from './ImportInspectionModal';
import SearchableSelect from '@/src/components/SearchableSelect';
import { 
  Calculator, 
  Plus, 
  Save, 
  Download, 
  Upload, 
  Trash2, 
  RotateCcw, 
  CheckCircle2, 
  AlertCircle, 
  Zap,
  FileSpreadsheet,
  ShieldCheck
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
  { id: 'pre_design', name: 'PRE-DESIGN', hasSubServices: true, subServices: ['Standard', 'Complex', 'Express Tier'] },
  { id: 'detailed_engineering', name: 'DETAILED ENGINEERING', hasSubServices: true, subServices: ['Full EPC Package', 'Balance of System'] },
  { id: 'ceig', name: 'CEIG', hasSubServices: true, subServices: ['State CEIG Inspection', 'Central CEA Inspection'] },
  { id: 'pvsyst', name: 'PVSYST', hasSubServices: true, subServices: ['Yield Simulation', 'Bifacial Shading Study'] },
  { id: 'sld', name: 'SLD', hasSubServices: true, subServices: ['Single Line Diagram', 'Protection Scheme'] },
  { id: 'structure_analysis', name: 'STRUCTURE ANALYSIS', hasSubServices: true, subServices: ['STAAD Pro Wind Analysis', 'Purlin Optimization'] },
  { id: 'civil_bop', name: 'CIVIL / BOP', hasSubServices: false, subServices: [] },
  { id: 'ifp', name: 'IFP', hasSubServices: false, subServices: [] }
];

export interface ClientPricingMatrixProps {
  pricingRules?: any[];
}

export function ClientPricingMatrix({ pricingRules: externalPricingRules }: ClientPricingMatrixProps = {}) {
  const [categories, setCategories] = useState<string[]>(STANDARD_CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>('T1');
  const [scopes, setScopes] = useState<ScopeDocument[]>(FALLBACK_SCOPES as ScopeDocument[]);
  const [selectedScopeName, setSelectedScopeName] = useState<string>('PRE-DESIGN');
  const [selectedSubService, setSelectedSubService] = useState<string>('Standard');
  const [slabs, setSlabs] = useState<CapacityRow[]>(DEFAULT_12_CAPACITY_SLABS);
  
  const [allPricingRules, setAllPricingRules] = useState<any[]>(externalPricingRules || []);
  const [isLoadingRules, setIsLoadingRules] = useState<boolean>(!(externalPricingRules && externalPricingRules.length > 0));
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Modals & Excel Import state
  const [isAddCatModalOpen, setIsAddCatModalOpen] = useState(false);
  const [isInspectionModalOpen, setIsInspectionModalOpen] = useState(false);
  const [inspectionReport, setInspectionReport] = useState<ImportInspectionReport | null>(null);
  const [pendingImportRows, setPendingImportRows] = useState<ParsedSlabRecord[]>([]);
  const [detectedScopeSubs, setDetectedScopeSubs] = useState<Map<string, Set<string>>>(new Map());
  const [isCommitting, setIsCommitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Raw /scopes docs for exact audit reconciliation without extra reads
  const [rawScopeDocs, setRawScopeDocs] = useState<ScopeDocument[]>([]);

  // Audit & Clean Matrix state
  interface CleanupBatchOp {
    type: 'set' | 'delete';
    ref: DocumentReference;
    data?: Record<string, any>;
  }

  interface AuditCleanupPlan {
    duplicateCeigRules: { docId: string; label: string; canonicalTarget: string }[];
    rulesToSortOrFix: number;
    overlapSlabsRemoved: number;
    brokenTimestampsFixed: number;
    rulesToNormalizeScope: number;
    migratedDocCount: number;
    scopesToUpdate: number;
    duplicateScopeDocsRemoved: number;
    orphanScopes: { docId: string; name: string }[];
    baseOps: CleanupBatchOp[];
    orphanDeleteOps: CleanupBatchOp[];
  }

  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditPlan, setAuditPlan] = useState<AuditCleanupPlan | null>(null);
  const [deleteOrphanScopesChecked, setDeleteOrphanScopesChecked] = useState(false);
  const [isCleaningMatrix, setIsCleaningMatrix] = useState(false);

  // Simulator
  const [simCapacity, setSimCapacity] = useState<number>(125);
  const [simUnit, setSimUnit] = useState<'KW' | 'MW'>('KW');

  // 1. Listen to Scopes from Firestore (/scopes)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COLLECTIONS.SCOPES),
      (snap) => {
        if (!snap.empty) {
          const rawDocs: ScopeDocument[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || d.id).trim(),
              hasSubServices: Boolean(data.hasSubServices),
              subServices: Array.isArray(data.subServices)
                ? data.subServices.map((s: any) => String(s || '').trim()).filter(Boolean)
                : [],
              createdAt: data.createdAt,
              updatedAt: data.updatedAt
            };
          });
          setRawScopeDocs(rawDocs);

          const dedupMap = new Map<string, ScopeDocument>();
          rawDocs.forEach((rawDoc) => {
            const canonicalName = toCanonicalScopeDisplay(rawDoc.name);
            const compKey = normalizeScopeForComparison(canonicalName);
            const incomingSubs = rawDoc.subServices || [];

            const existing = dedupMap.get(compKey);
            if (!existing) {
              dedupMap.set(compKey, {
                id: rawDoc.id,
                name: canonicalName,
                hasSubServices: incomingSubs.length > 1 || Boolean(rawDoc.hasSubServices && incomingSubs.length > 0),
                subServices: [...incomingSubs],
                createdAt: rawDoc.createdAt
              });
            } else {
              const seenSub = new Set(existing.subServices.map((s) => s.toLowerCase()));
              incomingSubs.forEach((sub) => {
                if (!seenSub.has(sub.toLowerCase())) {
                  seenSub.add(sub.toLowerCase());
                  existing.subServices.push(sub);
                }
              });
              existing.hasSubServices = existing.subServices.length > 1;
            }
          });
          const loaded = Array.from(dedupMap.values()).sort((a, b) =>
            a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          );
          setScopes(loaded);
          setSelectedScopeName((prev) => {
            const prevKey = normalizeScopeForComparison(prev);
            const matched = loaded.find((s) => normalizeScopeForComparison(s.name) === prevKey);
            return matched ? matched.name : loaded[0].name;
          });
        } else {
          setRawScopeDocs([]);
        }
      },
      (err) => {
        console.warn('[ClientPricingMatrix] Scopes listener error:', err);
        setIsLoadingRules(false);
      }
    );
    return () => unsub();
  }, []);

  // 2. Listen to Pricing Categories from Firestore (/pricingCategories)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COLLECTIONS.PRICING_CATEGORIES),
      (snap) => {
        const cats = new Set<string>(STANDARD_CATEGORIES);
        snap.docs.forEach((d) => {
          const name = d.data().name || d.id;
          if (name) cats.add(name);
        });
        setCategories(Array.from(cats));
      },
      (err) => {
        console.warn('[ClientPricingMatrix] Categories listener error:', err);
        setIsLoadingRules(false);
      }
    );
    return () => unsub();
  }, []);

  // 3. Deduplicated canonical categories
  const deduplicatedCategories = useMemo(() => {
    const map = new Map<string, string>();
    STANDARD_CATEGORIES.forEach((cat) => {
      const norm = normalizeCategoryKey(cat);
      if (!map.has(norm)) {
        map.set(norm, resolveCanonicalCategory(cat));
      }
    });
    categories.forEach((cat) => {
      const norm = normalizeCategoryKey(cat);
      if (!map.has(norm)) {
        map.set(norm, resolveCanonicalCategory(cat));
      }
    });
    return Array.from(map.values()).sort((a, b) => 
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [categories]);

  useEffect(() => {
    if (deduplicatedCategories.length > 0) {
      const canonicalSelected = resolveCanonicalCategory(selectedCategory, deduplicatedCategories);
      if (canonicalSelected !== selectedCategory && deduplicatedCategories.includes(canonicalSelected)) {
        setSelectedCategory(canonicalSelected);
      } else if (!deduplicatedCategories.includes(selectedCategory)) {
        setSelectedCategory(deduplicatedCategories[0]);
      }
    }
  }, [deduplicatedCategories, selectedCategory]);

  // 4. Listen to all Pricing Rules (/pricingRules)
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, COLLECTIONS.PRICING_RULES),
      (snap) => {
        const rules = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setAllPricingRules(rules);
        setIsLoadingRules(false);
      },
      (err) => {
        console.warn('[ClientPricingMatrix] Pricing rules listener error:', err);
        setIsLoadingRules(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (externalPricingRules && externalPricingRules.length > 0 && allPricingRules.length === 0) {
      setAllPricingRules(externalPricingRules);
    }
  }, [externalPricingRules, allPricingRules.length]);

  const currentScopeObj = useMemo(() => {
    const selectedKey = normalizeScopeForComparison(selectedScopeName);
    return scopes.find((s) => normalizeScopeForComparison(s.name) === selectedKey) || scopes[0];
  }, [scopes, selectedScopeName]);

  const availableSubServices = useMemo(() => {
    if (!currentScopeObj || currentScopeObj.subServices.length === 0) {
      return ['Standard / None'];
    }
    if (currentScopeObj.subServices.length === 1 && currentScopeObj.subServices[0].toLowerCase() === 'standard') {
      return ['Standard / None'];
    }
    if (!currentScopeObj.hasSubServices && currentScopeObj.subServices.length <= 1) {
      return ['Standard / None'];
    }
    return currentScopeObj.subServices;
  }, [currentScopeObj]);

  useEffect(() => {
    if (availableSubServices.length > 0 && !availableSubServices.includes(selectedSubService)) {
      setSelectedSubService(availableSubServices[0]);
    }
  }, [availableSubServices, selectedSubService]);

  const ruleDocId = useMemo(() => {
    const c = normalizeCategoryKey(selectedCategory).replace(/\s+/g, '_');
    const s = selectedScopeName.trim().replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
    const sub = (selectedSubService === 'Standard / None' ? '' : selectedSubService).trim().replace(/[^a-zA-Z0-9]+/g, '_').toLowerCase();
    return sub ? `${c}_${s}_${sub}` : `${c}_${s}`;
  }, [selectedCategory, selectedScopeName, selectedSubService]);

  useEffect(() => {
    if (allPricingRules.length === 0) return;

    const selectedScopeKey = normalizeScopeForComparison(selectedScopeName);
    const matched = allPricingRules.find((r) => {
      const rId = String(r.id || '').toLowerCase();
      if (rId === ruleDocId.toLowerCase()) return true;

      const catMatches = normalizeCategoryKey(r.category || r.tier) === normalizeCategoryKey(selectedCategory);
      const scopeMatches = normalizeScopeForComparison(r.scope || r.scopeOfWork || '') === selectedScopeKey;
      const subMatches = selectedSubService === 'Standard / None' 
        ? !r.subService || r.subService === 'Standard / None' || String(r.subService).trim().toLowerCase() === 'standard'
        : String(r.subService || '').trim().toLowerCase() === selectedSubService.trim().toLowerCase();

      return catMatches && scopeMatches && subMatches;
    });

    if (matched && Array.isArray(matched.capacityRows) && matched.capacityRows.length > 0) {
      setSlabs(sortCapacitySlabs(matched.capacityRows));
    } else {
      setSlabs(DEFAULT_12_CAPACITY_SLABS);
    }
  }, [selectedCategory, selectedScopeName, selectedSubService, allPricingRules, ruleDocId]);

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
      { capacityRange: 'Custom Range', unit: 'KW', price: 500, priceType: 'Per KW' }
    ]);
  };

  const handleRemoveSlabRow = (index: number) => {
    if (slabs.length <= 1) return;
    setSlabs((prev) => prev.filter((_, i) => i !== index));
  };

  const handleResetDefaults = () => {
    setSlabs(DEFAULT_12_CAPACITY_SLABS);
    setStatusNotice({ text: 'Reset matrix to standard 12 Solarithm default slabs.', type: 'info' });
  };

  const handleSaveMatrix = async () => {
    try {
      setIsSaving(true);
      setStatusNotice(null);

      const canonicalScope = toCanonicalScopeDisplay(selectedScopeName, scopes);
      const sortedSlabs = sortCapacitySlabs(
        slabs.map((s) => ({
          capacityRange: String(s.capacityRange || '').trim(),
          unit: s.unit || 'KW',
          price: isZeroOrPositive(s.price) ? Number(s.price) : 0,
          priceType: s.priceType || 'Per KW'
        }))
      );
      setSlabs(sortedSlabs);

      const payload = sanitizeFirestorePayload({
        category: selectedCategory,
        scope: canonicalScope,
        subService: (selectedSubService === 'Standard / None' || selectedSubService.toLowerCase() === 'standard') ? '' : selectedSubService,
        capacityRows: sortedSlabs,
        updatedAt: serverTimestamp()
      });

      await setDoc(doc(db, COLLECTIONS.PRICING_RULES, ruleDocId), payload, { merge: true });

      setStatusNotice({
        text: `Matrix for ${selectedCategory} • ${canonicalScope} saved successfully! ✓`,
        type: 'success'
      });
    } catch (err: any) {
      console.error('Failed to save pricing rule matrix:', err);
      setStatusNotice({ text: err?.message || 'Failed to save matrix configuration.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportExcel = () => {
    const sortedSlabs = sortCapacitySlabs(slabs);
    const data = sortedSlabs.map((s, idx) => ({
      'S.No': idx + 1,
      'Category': selectedCategory,
      'Scope of Work': toCanonicalScopeDisplay(selectedScopeName, scopes),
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

  const handleExportAllPricingExcel = () => {
    if (isLoadingRules || allPricingRules.length === 0) return;

    const tierMap = new Map<string, string>();
    categories.forEach((cat) => {
      const clean = String(cat || '').trim();
      if (!clean) return;
      const norm = normalizeCategoryKey(clean);
      if (!tierMap.has(norm)) {
        tierMap.set(norm, resolveCanonicalCategory(clean, deduplicatedCategories));
      }
    });
    allPricingRules.forEach((rule) => {
      const rawCat = String(rule.category || rule.tier || '').trim();
      if (!rawCat) return;
      const norm = normalizeCategoryKey(rawCat);
      if (!tierMap.has(norm)) {
        tierMap.set(norm, resolveCanonicalCategory(rawCat, deduplicatedCategories));
      }
    });
    const orderedTiers = Array.from(tierMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );

    interface FlatPricingEntry {
      ruleId: string;
      category: string;
      scope: string;
      scopeCompKey: string;
      subService: string;
      slabNumber: number;
      capacityRange: string;
      unit: string;
      priceType: string;
      price: number;
      lastUpdated: string;
    }

    const flatRecords: FlatPricingEntry[] = [];
    const ruleCountByTierNorm = new Map<string, number>();

    // Track rule counts and distinct sub-services per canonical scope for Sheet 3 reconciliation
    const scopeReconcileMap = new Map<string, {
      id: string;
      name: string;
      subServicesMap: Map<string, string>;
      activeRulesCount: number;
    }>();

    scopes.forEach((s) => {
      const canonicalName = toCanonicalScopeDisplay(s.name, scopes);
      const compKey = normalizeScopeForComparison(canonicalName);
      if (!compKey) return;
      const subMap = new Map<string, string>();
      (s.subServices || []).forEach((sub) => {
        const cleanSub = String(sub || '').trim();
        if (!cleanSub || cleanSub.toLowerCase() === 'standard / none') return;
        const label = cleanSub.toLowerCase() === 'standard' ? 'STANDARD' : cleanSub;
        const key = label.toLowerCase();
        if (!subMap.has(key)) subMap.set(key, label);
      });
      scopeReconcileMap.set(compKey, {
        id: s.id || compKey.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: canonicalName,
        subServicesMap: subMap,
        activeRulesCount: 0
      });
    });

    allPricingRules.forEach((rule) => {
      const rawCat = String(rule.category || rule.tier || 'Standard').trim();
      const catNorm = normalizeCategoryKey(rawCat);
      const canonicalCat = tierMap.get(catNorm) || resolveCanonicalCategory(rawCat, orderedTiers);
      ruleCountByTierNorm.set(catNorm, (ruleCountByTierNorm.get(catNorm) || 0) + 1);

      const rawScope = String(rule.scope || rule.scopeOfWork || 'General').trim();
      const scope = toCanonicalScopeDisplay(rawScope, scopes);
      const scopeCompKey = normalizeScopeForComparison(scope);
      const rawSub = String(rule.subService || '').trim();
      const isStandardSub = !rawSub || rawSub.toLowerCase() === 'standard / none' || rawSub.toLowerCase() === 'standard';
      const subService = isStandardSub ? 'Standard / None' : rawSub;
      const lastUpdated = formatSafeIsoDate(rule.updatedAt || rule.createdAt);
      const ruleId = String(rule.id || '');

      // Reconcile into scopeReconcileMap
      let scopeEntry = scopeReconcileMap.get(scopeCompKey);
      if (!scopeEntry) {
        scopeEntry = {
          id: scopeCompKey.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          name: scope,
          subServicesMap: new Map<string, string>(),
          activeRulesCount: 0
        };
        scopeReconcileMap.set(scopeCompKey, scopeEntry);
      }
      scopeEntry.activeRulesCount += 1;
      const reconciledSubLabel = isStandardSub ? 'STANDARD' : rawSub;
      const reconciledSubKey = reconciledSubLabel.toLowerCase();
      if (!scopeEntry.subServicesMap.has(reconciledSubKey)) {
        scopeEntry.subServicesMap.set(reconciledSubKey, reconciledSubLabel);
      }

      const rawSlabList =
        Array.isArray(rule.capacityRows) && rule.capacityRows.length > 0
          ? rule.capacityRows
          : Array.isArray(rule.slabs) && rule.slabs.length > 0
            ? rule.slabs
            : null;

      if (rawSlabList) {
        const sortedSlabList = sortCapacitySlabs(rawSlabList);
        sortedSlabList.forEach((slab: any, idx: number) => {
          const unit = String(slab.unit || rule.unit || 'KW').toUpperCase().trim() || 'KW';
          const priceType = String(slab.priceType || rule.priceType || (unit === 'MW' ? 'Per MW' : 'Per KW')).trim();
          const rawPrice = isZeroOrPositive(slab.price)
            ? slab.price
            : isZeroOrPositive(slab.rate)
              ? slab.rate
              : isZeroOrPositive(slab.ratePerKw)
                ? slab.ratePerKw
                : isZeroOrPositive(slab.basePrice)
                  ? slab.basePrice
                  : 0;

          flatRecords.push({
            ruleId,
            category: canonicalCat,
            scope,
            scopeCompKey,
            subService,
            slabNumber: idx + 1,
            capacityRange: String(slab.capacityRange || slab.range || slab.slab || 'All Capacities').trim(),
            unit,
            priceType,
            price: isZeroOrPositive(rawPrice) ? Number(rawPrice) : 0,
            lastUpdated
          });
        });
      } else {
        const flatPriceCandidate = isZeroOrPositive(rule.basePrice)
          ? rule.basePrice
          : isZeroOrPositive(rule.ratePerKw)
            ? rule.ratePerKw
            : isZeroOrPositive(rule.pricePerKw)
              ? rule.pricePerKw
              : isZeroOrPositive(rule.price)
                ? rule.price
                : isZeroOrPositive(rule.rate)
                  ? rule.rate
                  : 0;
        const unit = String(rule.unit || 'KW').toUpperCase().trim() || 'KW';
        const isPerKw = isZeroOrPositive(rule.ratePerKw) || isZeroOrPositive(rule.pricePerKw);
        const priceType = String(
          rule.priceType || (isPerKw ? 'Per KW' : isZeroOrPositive(rule.basePrice) ? 'Fixed' : 'Per KW')
        ).trim();

        flatRecords.push({
          ruleId,
          category: canonicalCat,
          scope,
          scopeCompKey,
          subService,
          slabNumber: 1,
          capacityRange: String(rule.capacityRange || 'All Capacities').trim(),
          unit,
          priceType,
          price: isZeroOrPositive(flatPriceCandidate) ? Number(flatPriceCandidate) : 0,
          lastUpdated
        });
      }
    });

    // Sort Sheet 1: Category -> Scope -> Sub-Service -> Slab #
    flatRecords.sort((a, b) => {
      const catCmp = a.category.localeCompare(b.category, undefined, { numeric: true, sensitivity: 'base' });
      if (catCmp !== 0) return catCmp;
      const scopeCmp = a.scope.localeCompare(b.scope, undefined, { numeric: true, sensitivity: 'base' });
      if (scopeCmp !== 0) return scopeCmp;
      const subCmp = a.subService.localeCompare(b.subService, undefined, { numeric: true, sensitivity: 'base' });
      if (subCmp !== 0) return subCmp;
      return a.slabNumber - b.slabNumber;
    });

    // Sheet 1: All Pricing Rules
    const sheet1Rows = flatRecords.map((rec, idx) => ({
      'S.No': idx + 1,
      'Rule ID': rec.ruleId,
      'Category / Tier': rec.category,
      'Scope of Work': rec.scope,
      'Sub-Service': rec.subService,
      'Slab #': rec.slabNumber,
      'Capacity Range': rec.capacityRange,
      'Unit': rec.unit,
      'Price Type': rec.priceType,
      'Price (INR)': rec.price,
      'Last Updated': rec.lastUpdated
    }));

    // Sheet 2: Tier Comparison Matrix (grouped by canonical scope comparison key so PRE-DESIGN == PRE DESIGN)
    interface PivotEntry {
      scope: string;
      subService: string;
      capacityRange: string;
      unit: string;
      priceType: string;
      minSlabNumber: number;
      pricesByTier: Map<string, number>;
    }

    const pivotMap = new Map<string, PivotEntry>();
    flatRecords.forEach((rec) => {
      const capKey = rec.capacityRange.toLowerCase().replace(/\s+/g, '');
      const key = `${rec.scopeCompKey}:::${rec.subService.toLowerCase()}:::${capKey}:::${rec.unit.toLowerCase()}:::${rec.priceType.toLowerCase()}`;
      let entry = pivotMap.get(key);
      if (!entry) {
        entry = {
          scope: rec.scope,
          subService: rec.subService,
          capacityRange: rec.capacityRange,
          unit: rec.unit,
          priceType: rec.priceType,
          minSlabNumber: rec.slabNumber,
          pricesByTier: new Map<string, number>()
        };
        pivotMap.set(key, entry);
      } else {
        entry.minSlabNumber = Math.min(entry.minSlabNumber, rec.slabNumber);
      }
      entry.pricesByTier.set(rec.category, rec.price);
    });

    const sortedPivotEntries = Array.from(pivotMap.values()).sort((a, b) => {
      const scopeCmp = a.scope.localeCompare(b.scope, undefined, { numeric: true, sensitivity: 'base' });
      if (scopeCmp !== 0) return scopeCmp;
      const subCmp = a.subService.localeCompare(b.subService, undefined, { numeric: true, sensitivity: 'base' });
      if (subCmp !== 0) return subCmp;
      const boundsA = parseCapacityRangeBounds(a.capacityRange, a.unit);
      const boundsB = parseCapacityRangeBounds(b.capacityRange, b.unit);
      if (boundsA.isAbove !== boundsB.isAbove) return boundsA.isAbove ? 1 : -1;
      if (boundsA.minKw !== boundsB.minKw) return boundsA.minKw - boundsB.minKw;
      if (boundsA.maxKw !== boundsB.maxKw) return boundsA.maxKw - boundsB.maxKw;
      return a.minSlabNumber - b.minSlabNumber;
    });

    const sheet2Rows = sortedPivotEntries.map((entry) => {
      const row: Record<string, string | number> = {
        'Scope of Work': entry.scope,
        'Sub-Service': entry.subService,
        'Capacity Range': entry.capacityRange,
        'Unit': entry.unit,
        'Price Type': entry.priceType
      };
      orderedTiers.forEach((tier) => {
        row[tier] = entry.pricesByTier.has(tier) ? entry.pricesByTier.get(tier)! : '';
      });
      return row;
    });

    // Sheet 3: Scopes & Sub-Services (reconciled against allPricingRules)
    const sheet3Rows = Array.from(scopeReconcileMap.values())
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
      .map((entry) => {
        const subs = Array.from(entry.subServicesMap.values()).sort((a, b) => {
          if (a.toUpperCase() === 'STANDARD') return -1;
          if (b.toUpperCase() === 'STANDARD') return 1;
          return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
        });
        return {
          'Scope ID': entry.id,
          'Scope Name': entry.name,
          'Has Sub-Services': subs.length > 1 ? 'Yes' : 'No',
          'Sub-Services': subs.join(', '),
          'Active Rules Count': entry.activeRulesCount
        };
      });

    // Sheet 4: Categories
    const categoriesStateNorms = new Set(categories.map((c) => normalizeCategoryKey(c)));
    const sheet4Rows = orderedTiers.map((tier, idx) => {
      const norm = normalizeCategoryKey(tier);
      const count = ruleCountByTierNorm.get(norm) || 0;
      return {
        'S.No': idx + 1,
        'Category / Tier': tier,
        'Canonical Key': norm,
        'Configured Rules': count,
        'Source': categoriesStateNorms.has(norm) ? 'Categories Directory' : 'Pricing Rules'
      };
    });

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.json_to_sheet(sheet1Rows, {
      header: ['S.No', 'Rule ID', 'Category / Tier', 'Scope of Work', 'Sub-Service', 'Slab #', 'Capacity Range', 'Unit', 'Price Type', 'Price (INR)', 'Last Updated']
    });
    const ws2 = XLSX.utils.json_to_sheet(sheet2Rows, {
      header: ['Scope of Work', 'Sub-Service', 'Capacity Range', 'Unit', 'Price Type', ...orderedTiers]
    });
    const ws3 = XLSX.utils.json_to_sheet(sheet3Rows, {
      header: ['Scope ID', 'Scope Name', 'Has Sub-Services', 'Sub-Services', 'Active Rules Count']
    });
    const ws4 = XLSX.utils.json_to_sheet(sheet4Rows, {
      header: ['S.No', 'Category / Tier', 'Canonical Key', 'Configured Rules', 'Source']
    });

    XLSX.utils.book_append_sheet(wb, ws1, 'All Pricing Rules');
    XLSX.utils.book_append_sheet(wb, ws2, 'Tier Comparison Matrix');
    XLSX.utils.book_append_sheet(wb, ws3, 'Scopes & Sub-Services');
    XLSX.utils.book_append_sheet(wb, ws4, 'Categories');

    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const fileName = `Solarithm_Complete_Pricing_Matrix_${dateStr}.xlsx`;
    XLSX.writeFile(wb, fileName);

    setStatusNotice({
      text: `Exported ${fileName} (${flatRecords.length} slab rows across ${orderedTiers.length} tiers & ${allPricingRules.length} saved rules) ✓`,
      type: 'success'
    });
  };

  // Universal Multi-Sheet & Cross-Tab Excel Import + Pre-Commit Diff Inspection
  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const parsed = await parsePricingOrCommissionWorkbook(file, {
        mode: 'pricing',
        knownCategories: deduplicatedCategories,
        knownScopes: scopes,
        fallbackCategory: selectedCategory,
        fallbackScope: selectedScopeName
      });

      // Build lookup map from existing Firestore pricingRules
      const existingSlabMap = new Map<string, { price: number; unit: string; priceType: string }>();
      const existingRuleSlabsByGroup = new Map<string, { label: string; slabs: CapacityRow[] }>();

      allPricingRules.forEach((rule) => {
        const ruleCatKey = normalizeCategoryKey(rule.category || rule.tier || '');
        const ruleScopeDisplay = toCanonicalScopeDisplay(rule.scope || rule.scopeOfWork || '', scopes);
        const ruleScopeKey = normalizeScopeForComparison(ruleScopeDisplay);
        const ruleSubRaw = String(rule.subService || '').trim().toLowerCase();
        const cleanSub = ruleSubRaw === 'standard / none' || ruleSubRaw === 'standard' ? '' : ruleSubRaw;
        const ruleGroupKey = `${ruleCatKey}:::${ruleScopeKey}:::${cleanSub}`;

        if (Array.isArray(rule.capacityRows)) {
          existingRuleSlabsByGroup.set(ruleGroupKey, {
            label: `${rule.category || rule.tier} • ${ruleScopeDisplay}${cleanSub ? ` (${rule.subService})` : ''}`,
            slabs: [...rule.capacityRows]
          });
          rule.capacityRows.forEach((slab: CapacityRow) => {
            const rangeKey = String(slab.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            const lookupKey = `${ruleCatKey}:::${ruleScopeKey}:::${cleanSub}:::${rangeKey}`;
            existingSlabMap.set(lookupKey, {
              price: Number(slab.price ?? 0),
              unit: String(slab.unit || 'KW').toUpperCase(),
              priceType: slab.priceType || 'Per KW'
            });
          });
        }
      });

      const existingCategoryKeys = new Set(deduplicatedCategories.map((c) => normalizeCategoryKey(c)));
      const existingScopeMap = new Map<string, ScopeDocument>();
      scopes.forEach((s) => existingScopeMap.set(normalizeScopeForComparison(s.name), s));

      const detectedCategories = new Set<string>();
      const detectedScopeMap = new Map<string, Set<string>>();
      const touchedRuleKeys = new Set<string>();

      const newSlabs: ImportSlabDiff[] = [];
      const modifiedSlabs: ImportSlabDiff[] = [];
      let identicalCount = 0;

      // Filter & deduplicate parsed rows (strictly skip null/NaN/dash/negative while preserving literal 0)
      const uniqueParsedMap = new Map<string, ParsedSlabRecord>();
      parsed.rows.forEach((row) => {
        if (typeof row.price !== 'number' || Number.isNaN(row.price) || !isZeroOrPositive(row.price)) {
          return;
        }
        const canonicalScope = toCanonicalScopeDisplay(row.scope, scopes);
        const normalizedRow: ParsedSlabRecord = { ...row, scope: canonicalScope };
        const catNormKey = normalizeCategoryKey(normalizedRow.category);
        const scopeNormKey = normalizeScopeForComparison(canonicalScope);
        const cleanSubKey = (!normalizedRow.subService || normalizedRow.subService.toLowerCase() === 'standard' || normalizedRow.subService.toLowerCase() === 'standard / none')
          ? ''
          : normalizedRow.subService.trim().toLowerCase();
        const rangeKey = normalizedRow.capacityRange.trim().toLowerCase().replace(/\s+/g, '');
        const lookupKey = `${catNormKey}:::${scopeNormKey}:::${cleanSubKey}:::${rangeKey}`;
        uniqueParsedMap.set(lookupKey, normalizedRow);
      });

      const deduplicatedRows = Array.from(uniqueParsedMap.values());
      const incomingByGroup = new Map<string, { label: string; rows: CapacityRow[] }>();

      deduplicatedRows.forEach((row) => {
        const catNormKey = normalizeCategoryKey(row.category);
        const scopeNormKey = normalizeScopeForComparison(row.scope);
        const cleanSubKey = (!row.subService || row.subService.toLowerCase() === 'standard' || row.subService.toLowerCase() === 'standard / none')
          ? ''
          : row.subService.trim().toLowerCase();
        const rangeKey = row.capacityRange.trim().toLowerCase().replace(/\s+/g, '');
        const lookupKey = `${catNormKey}:::${scopeNormKey}:::${cleanSubKey}:::${rangeKey}`;
        const ruleGroupKey = `${catNormKey}:::${scopeNormKey}:::${cleanSubKey}`;

        detectedCategories.add(row.category);
        touchedRuleKeys.add(ruleGroupKey);

        if (!incomingByGroup.has(ruleGroupKey)) {
          incomingByGroup.set(ruleGroupKey, {
            label: `${row.category} • ${row.scope}${cleanSubKey ? ` (${row.subService})` : ''}`,
            rows: []
          });
        }
        incomingByGroup.get(ruleGroupKey)!.rows.push({
          capacityRange: row.capacityRange,
          unit: row.unit,
          price: row.price,
          priceType: row.priceType
        });

        if (!detectedScopeMap.has(row.scope)) {
          detectedScopeMap.set(row.scope, new Set<string>());
        }
        if (cleanSubKey === '') {
          detectedScopeMap.get(row.scope)!.add('STANDARD');
        } else {
          detectedScopeMap.get(row.scope)!.add(row.subService.trim());
        }

        const existing = existingSlabMap.get(lookupKey);
        if (existing) {
          if (
            existing.price === row.price &&
            existing.priceType === row.priceType &&
            existing.unit === row.unit
          ) {
            identicalCount++;
          } else {
            modifiedSlabs.push({
              category: row.category,
              scope: row.scope,
              subService: row.subService,
              capacityRange: row.capacityRange,
              unit: row.unit,
              priceType: row.priceType,
              oldPrice: existing.price,
              newPrice: row.price,
              type: 'modified'
            });
          }
        } else {
          newSlabs.push({
            category: row.category,
            scope: row.scope,
            subService: row.subService,
            capacityRange: row.capacityRange,
            unit: row.unit,
            priceType: row.priceType,
            newPrice: row.price,
            type: 'new'
          });
        }
      });

      // Compute Data Integrity Warnings (overlaps & intermediate/upper gaps) across merged slabs per rule
      const integrityWarnings: ImportIntegrityWarning[] = [];
      incomingByGroup.forEach((incomingGroup, groupKey) => {
        const existingGroup = existingRuleSlabsByGroup.get(groupKey);
        const mergedMap = new Map<string, CapacityRow>();
        if (existingGroup) {
          existingGroup.slabs.forEach((s) => {
            const rKey = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            if (rKey) mergedMap.set(rKey, s);
          });
        }
        incomingGroup.rows.forEach((s) => {
          const rKey = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
          if (rKey) mergedMap.set(rKey, s);
        });

        const sortedMerged = sortCapacitySlabs(Array.from(mergedMap.values()));
        const nonFlat = sortedMerged
          .map((slab) => ({
            slab,
            bounds: parseCapacityRangeBounds(slab.capacityRange, slab.unit)
          }))
          .filter((item) => !item.bounds.isFlat);

        for (let i = 1; i < nonFlat.length; i++) {
          const prev = nonFlat[i - 1];
          const curr = nonFlat[i];

          if (prev.bounds.isAbove && curr.bounds.isAbove) {
            integrityWarnings.push({
              type: 'overlap',
              ruleLabel: incomingGroup.label,
              message: `Multiple open-ended slabs: "${prev.slab.capacityRange}" and "${curr.slab.capacityRange}".`
            });
          } else if (!prev.bounds.isAbove && curr.bounds.isAbove) {
            if (Number.isFinite(prev.bounds.maxKw) && curr.bounds.minKw < prev.bounds.maxKw) {
              integrityWarnings.push({
                type: 'overlap',
                ruleLabel: incomingGroup.label,
                message: `Upper slab "${curr.slab.capacityRange}" overlaps bounded slab "${prev.slab.capacityRange}".`
              });
            }
          } else if (!prev.bounds.isAbove && !curr.bounds.isAbove) {
            if (Number.isFinite(prev.bounds.maxKw) && curr.bounds.minKw <= prev.bounds.maxKw) {
              integrityWarnings.push({
                type: 'overlap',
                ruleLabel: incomingGroup.label,
                message: `Slab "${curr.slab.capacityRange}" overlaps with "${prev.slab.capacityRange}".`
              });
            } else if (Number.isFinite(prev.bounds.maxKw) && curr.bounds.minKw - prev.bounds.maxKw > 1.001) {
              const gapStart = Math.round(prev.bounds.maxKw) + 1;
              const gapEnd = Math.round(curr.bounds.minKw) - 1;
              integrityWarnings.push({
                type: 'gap',
                ruleLabel: incomingGroup.label,
                message: `Capacity gap between "${prev.slab.capacityRange}" and "${curr.slab.capacityRange}" (missing ${gapStart}–${gapEnd} kW).`
              });
            }
          }
        }

        const boundedSlabs = nonFlat.filter((item) => !item.bounds.isAbove);
        if (boundedSlabs.length >= 2 && !nonFlat.some((item) => item.bounds.isAbove)) {
          const lastBounded = boundedSlabs[boundedSlabs.length - 1];
          integrityWarnings.push({
            type: 'gap',
            ruleLabel: incomingGroup.label,
            message: `No open-ended upper "ABOVE ..." slab configured above "${lastBounded.slab.capacityRange}".`
          });
        }
      });

      const newCategories = Array.from(detectedCategories).filter(
        (cat) => !existingCategoryKeys.has(normalizeCategoryKey(cat))
      );

      const newScopes: { name: string; subServices: string[] }[] = [];
      detectedScopeMap.forEach((subSet, scopeName) => {
        const existingScope = existingScopeMap.get(normalizeScopeForComparison(scopeName));
        if (!existingScope) {
          newScopes.push({
            name: scopeName,
            subServices: Array.from(subSet)
          });
        } else {
          const existingSubsLower = new Set((existingScope.subServices || []).map((s) => s.toLowerCase()));
          const addedSubs = Array.from(subSet).filter((s) => !existingSubsLower.has(s.toLowerCase()));
          if (addedSubs.length > 0) {
            newScopes.push({
              name: existingScope.name,
              subServices: addedSubs
            });
          }
        }
      });

      const report: ImportInspectionReport = {
        mode: 'pricing',
        totalRowsParsed: deduplicatedRows.length,
        newCategories,
        newScopes,
        newSlabs,
        modifiedSlabs,
        identicalCount,
        targetRulesCount: touchedRuleKeys.size,
        sheetNames: parsed.sheetNames,
        diagnostics: parsed.diagnostics,
        integrityWarnings
      };

      setInspectionReport(report);
      setPendingImportRows(deduplicatedRows);
      setDetectedScopeSubs(detectedScopeMap);
      setIsInspectionModalOpen(true);
    } catch (err: any) {
      console.error('Failed to parse spreadsheet:', err);
      setStatusNotice({ text: `Failed to inspect spreadsheet: ${err?.message || 'Invalid workbook'}`, type: 'error' });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Chunked batch commit (<= 450 ops per writeBatch) to /pricingCategories, /scopes, and /pricingRules
  const handleConfirmCommitImport = async () => {
    if (!inspectionReport || pendingImportRows.length === 0) return;

    try {
      setIsCommitting(true);
      const batchOps: BatchWriteOperation[] = [];

      // 1. Register new pricing categories in /pricingCategories
      for (const newCat of inspectionReport.newCategories) {
        const catId = normalizeCategoryKey(newCat).replace(/[^a-z0-9]+/g, '_');
        batchOps.push({
          ref: doc(db, COLLECTIONS.PRICING_CATEGORIES, catId),
          data: {
            id: catId,
            name: newCat,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          }
        });
      }

      // 2. Register new scopes & merge newly discovered subServices into /scopes
      const existingScopeByComp = new Map<string, ScopeDocument>();
      scopes.forEach((s) => existingScopeByComp.set(normalizeScopeForComparison(s.name), s));

      detectedScopeSubs.forEach((subSet, scopeName) => {
        const canonicalScopeName = toCanonicalScopeDisplay(scopeName, scopes);
        const existingScope = existingScopeByComp.get(normalizeScopeForComparison(canonicalScopeName));
        const importedSubs = Array.from(subSet);

        if (!existingScope) {
          const scopeId = canonicalScopeName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
          const cleanSubs = importedSubs.length > 1
            ? importedSubs
            : importedSubs.filter((s) => s.toLowerCase() !== 'standard');
          batchOps.push({
            ref: doc(db, COLLECTIONS.SCOPES, scopeId),
            data: {
              name: canonicalScopeName,
              hasSubServices: cleanSubs.length > 1,
              subServices: importedSubs,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            }
          });
        } else {
          const currentSubs = existingScope.subServices || [];
          const currentLower = new Set(currentSubs.map((s) => s.toLowerCase()));
          const additions = importedSubs.filter((s) => !currentLower.has(s.toLowerCase()));
          if (additions.length > 0) {
            const mergedSubs = [...currentSubs, ...additions];
            const scopeId = existingScope.id || canonicalScopeName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
            batchOps.push({
              ref: doc(db, COLLECTIONS.SCOPES, scopeId),
              data: {
                name: toCanonicalScopeDisplay(existingScope.name, scopes),
                hasSubServices: mergedSubs.length > 1,
                subServices: mergedSubs,
                updatedAt: serverTimestamp()
              }
            });
          }
        }
      });

      // 3. Group pending rows by (Category + Scope + SubService)
      const groups = new Map<string, {
        category: string;
        scope: string;
        subService: string;
        rows: CapacityRow[];
      }>();

      pendingImportRows.forEach((row) => {
        const canonicalScope = toCanonicalScopeDisplay(row.scope, scopes);
        const cNorm = normalizeCategoryKey(row.category);
        const sNorm = normalizeScopeForComparison(canonicalScope);
        const subNorm = (row.subService && row.subService.toLowerCase() !== 'standard' && row.subService.toLowerCase() !== 'standard / none')
          ? row.subService.trim().toLowerCase()
          : '';
        const groupKey = `${cNorm}:::${sNorm}:::${subNorm}`;

        if (!groups.has(groupKey)) {
          groups.set(groupKey, {
            category: row.category,
            scope: canonicalScope,
            subService: (row.subService.toLowerCase() === 'standard' || row.subService === 'Standard / None') ? '' : row.subService,
            rows: []
          });
        }
        groups.get(groupKey)!.rows.push({
          capacityRange: row.capacityRange,
          unit: row.unit,
          price: row.price,
          priceType: row.priceType
        });
      });

      // 4. Smart merge & numerically sort capacity slabs under /pricingRules
      const updatedRulesLocal = [...allPricingRules];

      for (const [_, group] of groups.entries()) {
        const cSlug = normalizeCategoryKey(group.category).replace(/\s+/g, '_');
        const sSlug = group.scope.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const subSlug = group.subService ? group.subService.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') : '';
        const docId = subSlug ? `${cSlug}_${sSlug}_${subSlug}` : `${cSlug}_${sSlug}`;

        const groupScopeComp = normalizeScopeForComparison(group.scope);
        const existingIdxInAll = updatedRulesLocal.findIndex((r) => {
          const rId = String(r.id || '').toLowerCase();
          if (rId === docId.toLowerCase()) return true;
          const catMatches = normalizeCategoryKey(r.category || r.tier) === normalizeCategoryKey(group.category);
          const scopeMatches = normalizeScopeForComparison(r.scope || r.scopeOfWork || '') === groupScopeComp;
          const rSub = String(r.subService || '').trim().toLowerCase();
          const gSub = group.subService.trim().toLowerCase();
          return catMatches && scopeMatches && (rSub === gSub || (!rSub && !gSub));
        });

        const existingRule = existingIdxInAll >= 0 ? updatedRulesLocal[existingIdxInAll] : null;
        const mergedSlabs: CapacityRow[] = existingRule && Array.isArray(existingRule.capacityRows)
          ? [...existingRule.capacityRows]
          : [];

        let groupMutated = !existingRule;

        group.rows.forEach((newSlab) => {
          const rangeKey = String(newSlab.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
          const existingIdx = mergedSlabs.findIndex(
            (s) => String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '') === rangeKey
          );

          if (existingIdx >= 0) {
            const cur = mergedSlabs[existingIdx];
            if (
              Number(cur.price) !== Number(newSlab.price) ||
              cur.unit !== newSlab.unit ||
              cur.priceType !== newSlab.priceType
            ) {
              mergedSlabs[existingIdx] = {
                ...cur,
                price: Number(newSlab.price),
                unit: newSlab.unit,
                priceType: newSlab.priceType
              };
              groupMutated = true;
            }
          } else {
            mergedSlabs.push(newSlab);
            groupMutated = true;
          }
        });

        if (groupMutated) {
          const sortedMerged = sortCapacitySlabs(
            mergedSlabs.map((s) => ({
              capacityRange: String(s.capacityRange || '').trim(),
              unit: s.unit || 'KW',
              price: isZeroOrPositive(s.price) ? Number(s.price) : 0,
              priceType: s.priceType || 'Per KW'
            }))
          );

          const rulePayload = {
            category: group.category,
            scope: group.scope,
            subService: group.subService,
            capacityRows: sortedMerged,
            updatedAt: serverTimestamp()
          };

          batchOps.push({
            ref: doc(db, COLLECTIONS.PRICING_RULES, existingRule?.id || docId),
            data: rulePayload
          });

          if (existingIdxInAll >= 0) {
            updatedRulesLocal[existingIdxInAll] = { ...existingRule, ...rulePayload };
          } else {
            updatedRulesLocal.push({ id: docId, ...rulePayload });
          }
        }
      }

      // Execute chunked batch writes (<= 450 operations per Firestore batch)
      await commitChunkedFirestoreWrites(batchOps, 450);

      // Update local React state immediately
      if (inspectionReport.newCategories.length > 0) {
        setCategories((prev) => Array.from(new Set([...prev, ...inspectionReport.newCategories])));
      }
      setAllPricingRules(updatedRulesLocal);

      setStatusNotice({
        text: `Import committed successfully! Added ${inspectionReport.newSlabs.length} new slabs, updated ${inspectionReport.modifiedSlabs.length} rates, auto-registered ${inspectionReport.newCategories.length} tiers and ${inspectionReport.newScopes.length} scopes. Skipped ${inspectionReport.identicalCount} identical slabs. ✓`,
        type: 'success'
      });

      setIsInspectionModalOpen(false);
      setInspectionReport(null);
      setPendingImportRows([]);
      setDetectedScopeSubs(new Map());
    } catch (err: any) {
      console.error('Failed to commit import:', err);
      setStatusNotice({ text: `Failed to commit import: ${err?.message}`, type: 'error' });
    } finally {
      setIsCommitting(false);
    }
  };

  const handleAddCategorySubmit = async (newCatName: string) => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    try {
      const canonical = resolveCanonicalCategory(trimmed);
      const catId = normalizeCategoryKey(canonical).replace(/[^a-z0-9]+/g, '_');
      await setDoc(doc(db, COLLECTIONS.PRICING_CATEGORIES, catId), {
        id: catId,
        name: canonical,
        createdAt: serverTimestamp()
      }, { merge: true });
      setCategories((prev) => Array.from(new Set([...prev, canonical])));
      setSelectedCategory(canonical);
      setStatusNotice({ text: `Added new category "${canonical}" ✓`, type: 'success' });
    } catch (err: any) {
      console.error('Failed to create category:', err);
    }
  };

  // Protected One-Click Audit & Clean Matrix Builder (Pre-Commit Audit)
  const buildPricingAuditPlan = (): AuditCleanupPlan => {
    const DUPLICATE_CEIG_PAIRS: Array<{ legacyComp: string; canonicalComp: string; canonicalLabel: string }> = [
      {
        legacyComp: normalizeScopeForComparison('PRE-DESIGN + CEIG + IFP'),
        canonicalComp: normalizeScopeForComparison('PRE-DESIGN + CEI LAYOUTS + IFP PROCESS'),
        canonicalLabel: 'PRE-DESIGN + CEI LAYOUTS + IFP PROCESS'
      },
      {
        legacyComp: normalizeScopeForComparison('POST-DESIGN + CEIG + IFP'),
        canonicalComp: normalizeScopeForComparison('POST-DESIGN + CEI LAYOUTS + IFP PROCESS'),
        canonicalLabel: 'POST-DESIGN + CEI LAYOUTS + IFP PROCESS'
      },
      {
        legacyComp: normalizeScopeForComparison('PRE-DESIGN + PVSYST + CEIG + IFP'),
        canonicalComp: normalizeScopeForComparison('PRE-DESIGN + PVSYST + CEI LAYOUTS + IFP PROCESS'),
        canonicalLabel: 'PRE-DESIGN + PVSYST + CEI LAYOUTS + IFP PROCESS'
      },
      {
        legacyComp: normalizeScopeForComparison('POST-DESIGN + PVSYST + CEIG + IFP'),
        canonicalComp: normalizeScopeForComparison('POST-DESIGN + PVSYST + CEI LAYOUTS + IFP PROCESS'),
        canonicalLabel: 'POST-DESIGN + PVSYST + CEI LAYOUTS + IFP PROCESS'
      }
    ];

    const isBrokenOrFutureTimestamp = (val: any): boolean => {
      if (!val) return true;
      let ms = NaN;
      try {
        if (typeof val?.toDate === 'function') {
          ms = val.toDate().getTime();
        } else if (typeof val?.seconds === 'number') {
          ms = val.seconds * 1000;
        } else if (typeof val?._seconds === 'number') {
          ms = val._seconds * 1000;
        } else if (val instanceof Date) {
          ms = val.getTime();
        } else if (typeof val === 'string') {
          if (val.includes('[object Object]') || val.trim() === '') return true;
          ms = Date.parse(val);
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          ms = val > 1e12 ? val : val * 1000;
        } else {
          return true;
        }
      } catch {
        return true;
      }
      if (!Number.isFinite(ms)) return true;
      const minValid = 1577836800000; // 2020-01-01
      const maxValid = Date.now() + 60_000; // allow 1 min clock skew
      return ms < minValid || ms > maxValid;
    };

    const getCleanSubKey = (subVal: any): { cleanSub: string; subNorm: string } => {
      const raw = String(subVal || '').trim();
      const lower = raw.toLowerCase();
      if (!raw || lower === 'standard' || lower === 'standard / none') {
        return { cleanSub: '', subNorm: '' };
      }
      return { cleanSub: raw, subNorm: lower };
    };

    // Pass 1: Index all canonical CEI LAYOUTS + IFP PROCESS rules by (tierNorm, scopeComp, subNorm)
    const canonicalCeiKeys = new Set<string>();
    allPricingRules.forEach((rule) => {
      const catNorm = normalizeCategoryKey(rule.category || rule.tier || '');
      const scopeComp = normalizeScopeForComparison(rule.scope || rule.scopeOfWork || '');
      const { subNorm } = getCleanSubKey(rule.subService);
      if (DUPLICATE_CEIG_PAIRS.some((p) => p.canonicalComp === scopeComp)) {
        canonicalCeiKeys.add(`${catNorm}:::${scopeComp}:::${subNorm}`);
      }
    });

    const baseOps: CleanupBatchOp[] = [];
    const deleteIdsSet = new Set<string>();
    const duplicateCeigRules: { docId: string; label: string; canonicalTarget: string }[] = [];

    allPricingRules.forEach((rule) => {
      const ruleId = String(rule.id || '');
      if (!ruleId) return;
      const catLabel = String(rule.category || rule.tier || '').trim();
      const catNorm = normalizeCategoryKey(catLabel);
      const rawScope = String(rule.scope || rule.scopeOfWork || '').trim();
      const scopeComp = normalizeScopeForComparison(rawScope);
      const { cleanSub, subNorm } = getCleanSubKey(rule.subService);

      const matchedPair = DUPLICATE_CEIG_PAIRS.find((p) => p.legacyComp === scopeComp);
      if (matchedPair) {
        const canonicalLookup = `${catNorm}:::${matchedPair.canonicalComp}:::${subNorm}`;
        if (canonicalCeiKeys.has(canonicalLookup)) {
          deleteIdsSet.add(ruleId);
          duplicateCeigRules.push({
            docId: ruleId,
            label: `${catLabel} • ${rawScope}${cleanSub ? ` (${cleanSub})` : ''}`,
            canonicalTarget: matchedPair.canonicalLabel
          });
          baseOps.push({
            type: 'delete',
            ref: doc(db, COLLECTIONS.PRICING_RULES, ruleId)
          });
        }
      }
    });

    // Pass 2: Normalize Hyphenation, Fix 3-9/3-20 Overlaps, Sort Slabs & Fix Broken Timestamps
    const survivingRules = allPricingRules.filter((r) => !deleteIdsSet.has(String(r.id || '')));
    const survivingById = new Map<string, any>();
    survivingRules.forEach((r) => {
      if (r.id) survivingById.set(String(r.id), r);
    });

    let rulesToSortOrFix = 0;
    let overlapSlabsRemoved = 0;
    let brokenTimestampsFixed = 0;
    let rulesToNormalizeScope = 0;
    let migratedDocCount = 0;

    // Accumulate target doc merges in case migrating a legacy doc merges into an existing canonical docId
    const pendingRuleSetByDocId = new Map<string, Record<string, any>>();
    const migratedSourceIds = new Set<string>();

    // Track surviving rules grouped by canonical scope for /scopes reconciliation
    const survivingByScopeComp = new Map<string, {
      canonicalName: string;
      activeRulesCount: number;
      subServicesMap: Map<string, string>;
    }>();

    const recordScopeUsage = (canonicalScope: string, cleanSub: string) => {
      const compKey = normalizeScopeForComparison(canonicalScope);
      if (!compKey) return;
      let entry = survivingByScopeComp.get(compKey);
      if (!entry) {
        entry = {
          canonicalName: canonicalScope,
          activeRulesCount: 0,
          subServicesMap: new Map<string, string>()
        };
        survivingByScopeComp.set(compKey, entry);
      }
      entry.activeRulesCount += 1;
      const label = cleanSub ? cleanSub : 'STANDARD';
      const key = label.toLowerCase();
      if (!entry.subServicesMap.has(key)) {
        entry.subServicesMap.set(key, label);
      }
    };

    survivingRules.forEach((rule) => {
      const ruleId = String(rule.id || '');
      if (!ruleId) return;

      const rawCat = String(rule.category || rule.tier || 'Standard').trim();
      const canonicalCat = resolveCanonicalCategory(rawCat, deduplicatedCategories);
      const rawScope = String(rule.scope || rule.scopeOfWork || '').trim();
      const canonicalScope = toCanonicalScopeDisplay(rawScope);
      const { cleanSub } = getCleanSubKey(rule.subService);

      recordScopeUsage(canonicalScope, cleanSub);

      const scopeChanged = rawScope !== canonicalScope;
      if (scopeChanged) {
        rulesToNormalizeScope++;
      }

      const rawRows = Array.isArray(rule.capacityRows) ? rule.capacityRows : [];
      const has3to20 = rawRows.some((s: any) => {
        const b = parseCapacityRangeBounds(String(s?.capacityRange || ''), s?.unit);
        return !b.isFlat && !b.isAbove && b.minKw === 3 && b.maxKw === 20;
      });

      let localOverlapRemoved = 0;
      const filteredRows = rawRows.filter((s: any) => {
        if (!has3to20) return true;
        const b = parseCapacityRangeBounds(String(s?.capacityRange || ''), s?.unit);
        const is3to9 = !b.isFlat && !b.isAbove && b.minKw === 3 && b.maxKw === 9;
        const priceNum = isZeroOrPositive(s?.price) ? Number(s.price) : 0;
        if (is3to9 && priceNum === 0) {
          localOverlapRemoved++;
          return false;
        }
        return true;
      });
      overlapSlabsRemoved += localOverlapRemoved;

      const cleanedSlabs: CapacityRow[] = sortCapacitySlabs(
        filteredRows.map((s: any) => ({
          capacityRange: String(s?.capacityRange || '').trim(),
          unit: (String(s?.unit || 'KW').toUpperCase().trim() || 'KW') as 'W' | 'KW' | 'MW',
          price: isZeroOrPositive(s?.price) ? Number(s.price) : 0,
          priceType: (s?.priceType || 'Per KW') as 'Fixed' | 'Per KW' | 'Per MW' | 'Per W'
        }))
      );

      const rowsChanged =
        localOverlapRemoved > 0 ||
        cleanedSlabs.length !== rawRows.length ||
        cleanedSlabs.some((slab, idx) => {
          const orig = rawRows[idx];
          if (!orig) return true;
          return (
            String(orig.capacityRange || '').trim() !== slab.capacityRange ||
            String(orig.unit || 'KW').toUpperCase().trim() !== slab.unit ||
            Number(isZeroOrPositive(orig.price) ? orig.price : 0) !== slab.price ||
            String(orig.priceType || 'Per KW') !== slab.priceType
          );
        });

      const tsBroken = isBrokenOrFutureTimestamp(rule.updatedAt);
      const createdAtBroken = rule.createdAt ? isBrokenOrFutureTimestamp(rule.createdAt) : false;
      if (tsBroken || createdAtBroken) {
        brokenTimestampsFixed++;
      }
      if (rowsChanged) {
        rulesToSortOrFix++;
      }

      const cSlug = normalizeCategoryKey(canonicalCat).replace(/[^a-z0-9]+/g, '_');
      const sSlug = canonicalScope.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const subSlug = cleanSub ? cleanSub.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') : '';
      const canonicalDocId = subSlug ? `${cSlug}_${sSlug}_${subSlug}` : `${cSlug}_${sSlug}`;

      const needsDocMigration = scopeChanged && ruleId !== canonicalDocId;

      if (needsDocMigration) {
        migratedDocCount++;
        migratedSourceIds.add(ruleId);

        const targetExisting = pendingRuleSetByDocId.get(canonicalDocId) || survivingById.get(canonicalDocId);
        let mergedTargetRows = cleanedSlabs;

        if (targetExisting && Array.isArray(targetExisting.capacityRows)) {
          const rangeMap = new Map<string, CapacityRow>();
          targetExisting.capacityRows.forEach((s: CapacityRow) => {
            const k = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            if (k) rangeMap.set(k, s);
          });
          cleanedSlabs.forEach((s) => {
            const k = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            if (!k) return;
            const prev = rangeMap.get(k);
            if (!prev || (Number(prev.price || 0) === 0 && s.price > 0)) {
              rangeMap.set(k, s);
            }
          });
          mergedTargetRows = sortCapacitySlabs(Array.from(rangeMap.values()));
        }

        pendingRuleSetByDocId.set(canonicalDocId, {
          category: canonicalCat,
          scope: canonicalScope,
          subService: cleanSub,
          capacityRows: mergedTargetRows,
          updatedAt: serverTimestamp(),
          ...(createdAtBroken || !rule.createdAt ? { createdAt: serverTimestamp() } : {})
        });
      } else if (scopeChanged || rowsChanged || tsBroken || createdAtBroken) {
        const existingQueued = pendingRuleSetByDocId.get(ruleId);
        let mergedRows = cleanedSlabs;
        if (existingQueued && Array.isArray(existingQueued.capacityRows)) {
          const rangeMap = new Map<string, CapacityRow>();
          existingQueued.capacityRows.forEach((s: CapacityRow) => {
            const k = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            if (k) rangeMap.set(k, s);
          });
          cleanedSlabs.forEach((s) => {
            const k = String(s.capacityRange || '').trim().toLowerCase().replace(/\s+/g, '');
            if (!k) return;
            const prev = rangeMap.get(k);
            if (!prev || (Number(prev.price || 0) === 0 && s.price > 0)) {
              rangeMap.set(k, s);
            }
          });
          mergedRows = sortCapacitySlabs(Array.from(rangeMap.values()));
        }

        pendingRuleSetByDocId.set(ruleId, {
          category: canonicalCat,
          scope: canonicalScope,
          subService: cleanSub,
          capacityRows: mergedRows,
          updatedAt: serverTimestamp(),
          ...(createdAtBroken ? { createdAt: serverTimestamp() } : {})
        });
      }
    });

    pendingRuleSetByDocId.forEach((data, docId) => {
      baseOps.push({
        type: 'set',
        ref: doc(db, COLLECTIONS.PRICING_RULES, docId),
        data
      });
    });

    migratedSourceIds.forEach((oldId) => {
      if (!pendingRuleSetByDocId.has(oldId)) {
        baseOps.push({
          type: 'delete',
          ref: doc(db, COLLECTIONS.PRICING_RULES, oldId)
        });
      }
    });

    // Pass 3: Reconcile /scopes Collection
    const rawScopesByComp = new Map<string, ScopeDocument[]>();
    rawScopeDocs.forEach((sDoc) => {
      const compKey = normalizeScopeForComparison(sDoc.name);
      if (!compKey) return;
      if (!rawScopesByComp.has(compKey)) {
        rawScopesByComp.set(compKey, []);
      }
      rawScopesByComp.get(compKey)!.push(sDoc);
    });

    const allScopeCompKeys = new Set<string>([
      ...rawScopesByComp.keys(),
      ...survivingByScopeComp.keys()
    ]);

    let scopesToUpdate = 0;
    let duplicateScopeDocsRemoved = 0;
    const orphanScopes: { docId: string; name: string }[] = [];
    const orphanDeleteOps: CleanupBatchOp[] = [];

    allScopeCompKeys.forEach((compKey) => {
      const ruleGroup = survivingByScopeComp.get(compKey);
      const rawDocs = rawScopesByComp.get(compKey) || [];
      const activeCount = ruleGroup?.activeRulesCount || 0;

      if (activeCount === 0) {
        // Orphan scope with 0 active rules -> flag for optional confirmation
        rawDocs.forEach((sDoc) => {
          orphanScopes.push({
            docId: sDoc.id,
            name: toCanonicalScopeDisplay(sDoc.name)
          });
          orphanDeleteOps.push({
            type: 'delete',
            ref: doc(db, COLLECTIONS.SCOPES, sDoc.id)
          });
        });
        return;
      }

      const canonicalName = ruleGroup!.canonicalName;
      const canonicalDocSlug = canonicalName.toLowerCase().replace(/[^a-z0-9]+/g, '_');

      // Merge subServices from rawDocs + active rules
      const mergedSubMap = new Map<string, string>(ruleGroup!.subServicesMap);
      rawDocs.forEach((sDoc) => {
        (sDoc.subServices || []).forEach((sub) => {
          const clean = String(sub || '').trim();
          if (!clean || clean.toLowerCase() === 'standard / none') return;
          const label = clean.toLowerCase() === 'standard' ? 'STANDARD' : clean;
          const key = label.toLowerCase();
          if (!mergedSubMap.has(key)) mergedSubMap.set(key, label);
        });
      });

      const mergedSubs = Array.from(mergedSubMap.values()).sort((a, b) => {
        if (a.toUpperCase() === 'STANDARD') return -1;
        if (b.toUpperCase() === 'STANDARD') return 1;
        return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
      });
      const expectedHasSub = mergedSubs.length > 1;

      // Choose primary scope doc (prefer canonicalDocSlug, otherwise first existing doc)
      const primaryDoc = rawDocs.find((d) => d.id === canonicalDocSlug) || rawDocs[0] || null;
      const targetScopeId = primaryDoc ? primaryDoc.id : canonicalDocSlug;

      // Queue deletes for any duplicate rawDocs within the same canonical scope group
      if (rawDocs.length > 1) {
        rawDocs.forEach((d) => {
          if (d.id !== targetScopeId) {
            duplicateScopeDocsRemoved++;
            baseOps.push({
              type: 'delete',
              ref: doc(db, COLLECTIONS.SCOPES, d.id)
            });
          }
        });
      }

      const existingSubsRaw = (primaryDoc?.subServices || [])
        .map((s) => s.trim())
        .filter(Boolean);
      const subsMismatch =
        existingSubsRaw.length !== mergedSubs.length ||
        mergedSubs.some((s, idx) => (existingSubsRaw[idx] || '') !== s);

      const needsScopeWrite =
        !primaryDoc ||
        primaryDoc.name !== canonicalName ||
        Boolean(primaryDoc.hasSubServices) !== expectedHasSub ||
        subsMismatch ||
        isBrokenOrFutureTimestamp(primaryDoc.updatedAt);

      if (needsScopeWrite) {
        scopesToUpdate++;
        baseOps.push({
          type: 'set',
          ref: doc(db, COLLECTIONS.SCOPES, targetScopeId),
          data: {
            name: canonicalName,
            hasSubServices: expectedHasSub,
            subServices: mergedSubs,
            updatedAt: serverTimestamp(),
            ...(!primaryDoc ? { createdAt: serverTimestamp() } : {})
          }
        });
      }
    });

    return {
      duplicateCeigRules,
      rulesToSortOrFix,
      overlapSlabsRemoved,
      brokenTimestampsFixed,
      rulesToNormalizeScope,
      migratedDocCount,
      scopesToUpdate,
      duplicateScopeDocsRemoved,
      orphanScopes,
      baseOps,
      orphanDeleteOps
    };
  };

  const handleOpenAuditCleanup = () => {
    const plan = buildPricingAuditPlan();
    setAuditPlan(plan);
    setDeleteOrphanScopesChecked(false);
    setIsAuditModalOpen(true);
  };

  const handleExecuteAuditCleanup = async () => {
    if (!auditPlan) return;
    const opsToCommit = deleteOrphanScopesChecked
      ? [...auditPlan.baseOps, ...auditPlan.orphanDeleteOps]
      : [...auditPlan.baseOps];

    if (opsToCommit.length === 0) {
      setIsAuditModalOpen(false);
      return;
    }

    try {
      setIsCleaningMatrix(true);
      const CHUNK_LIMIT = 450;
      for (let i = 0; i < opsToCommit.length; i += CHUNK_LIMIT) {
        const chunk = opsToCommit.slice(i, i + CHUNK_LIMIT);
        const batch = writeBatch(db);
        for (const op of chunk) {
          if (op.type === 'delete') {
            batch.delete(op.ref);
          } else {
            batch.set(op.ref, sanitizeFirestorePayload(op.data || {}), { merge: true });
          }
        }
        await batch.commit();
      }

      const deletedOrphansCount = deleteOrphanScopesChecked ? auditPlan.orphanScopes.length : 0;
      setStatusNotice({
        text: `Matrix audit & cleanup complete! Removed ${auditPlan.duplicateCeigRules.length} duplicate CEIG+IFP rules, sorted/fixed ${auditPlan.rulesToSortOrFix} rules, normalized ${auditPlan.rulesToNormalizeScope} scope names, updated ${auditPlan.scopesToUpdate} /scopes docs${deletedOrphansCount > 0 ? `, and deleted ${deletedOrphansCount} orphan scopes` : ''}. ✓`,
        type: 'success'
      });
      setIsAuditModalOpen(false);
      setAuditPlan(null);
    } catch (err: any) {
      console.error('Failed to execute pricing matrix cleanup:', err);
      setStatusNotice({ text: `Cleanup failed: ${err?.message || 'Unknown Firestore error'}`, type: 'error' });
    } finally {
      setIsCleaningMatrix(false);
    }
  };

  const simulatedCost = useMemo(() => {
    const rawCap = simUnit === 'MW' ? simCapacity * 1000 : simCapacity;
    for (const slab of slabs) {
      const range = slab.capacityRange.toUpperCase();
      const isMwPricing = slab.unit === 'MW' || String(slab.priceType || '').toLowerCase().includes('per mw');
      const multiplier = isMwPricing ? rawCap / 1000 : rawCap;
      if (range.includes('ABOVE') || range.includes('>')) {
        const num = parseFloat(range.replace(/[^\d.]/g, ''));
        const threshold = slab.unit === 'MW' ? num * 1000 : num;
        if (rawCap >= threshold) {
          return slab.priceType === 'Fixed' ? slab.price : slab.price * multiplier;
        }
      } else if (range.includes('-')) {
        const parts = range.split('-');
        const min = parseFloat(parts[0].replace(/[^\d.]/g, ''));
        const max = parseFloat(parts[1].replace(/[^\d.]/g, ''));
        const minKW = slab.unit === 'MW' ? min * 1000 : min;
        const maxKW = slab.unit === 'MW' ? max * 1000 : max;
        if (rawCap >= minKW && rawCap <= maxKW) {
          return slab.priceType === 'Fixed' ? slab.price : slab.price * multiplier;
        }
      }
    }
    const last = slabs[slabs.length - 1];
    if (!last) return 0;
    if (last.priceType === 'Fixed') return last.price;
    const isLastMw = last.unit === 'MW' || String(last.priceType || '').toLowerCase().includes('per mw');
    return last.price * (isLastMw ? rawCap / 1000 : rawCap);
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
                className="text-[11px] text-[#D4AF37] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Tier
              </button>
            </div>
            <SearchableSelect
              value={selectedCategory}
              onChange={setSelectedCategory}
              options={deduplicatedCategories.map((c) => ({ value: c, label: c }))}
              searchPlaceholder="Search pricing category..."
            />
          </div>

          {/* 2. Scope of Work Selector */}
          <div>
            <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider mb-1.5">
              2. Scope of Work
            </label>
            <SearchableSelect
              value={selectedScopeName}
              onChange={setSelectedScopeName}
              options={scopes.map((s) => ({
                value: s.name,
                label: s.name,
                badge: s.hasSubServices ? `${s.subServices.length} sub-tiers` : undefined
              }))}
              searchPlaceholder="Search scope of work..."
            />
          </div>

          {/* 3. Sub-Service Tier */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 uppercase tracking-wider">
                3. Sub-Service Tier
              </label>
              {isLoadingRules && (
                <span className="text-[10px] text-amber-500 font-semibold animate-pulse">
                  Syncing rules...
                </span>
              )}
            </div>
            <SearchableSelect
              value={selectedSubService}
              onChange={setSelectedSubService}
              disabled={availableSubServices.length <= 1 && availableSubServices[0] === 'Standard / None'}
              options={availableSubServices.map((sub) => ({ value: sub, label: sub }))}
              searchPlaceholder="Filter sub-service..."
            />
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
              className="text-xs opacity-60 hover:opacity-100 font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Main 12-Capacity Slab Matrix Table */}
      <div className="bg-white dark:bg-[#1E1E1E] rounded-2xl border border-gray-200 dark:border-[#333333] overflow-hidden shadow-sm">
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
                Configure deliverable pricing across standard engineering capacity tiers
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={handleExportAllPricingExcel}
              disabled={isLoadingRules || allPricingRules.length === 0}
              title="Export Entire Matrix (All Tiers & Scopes)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#D4AF37]/10 text-[#D4AF37] hover:bg-[#D4AF37]/20 border border-[#D4AF37]/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export All Rules</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-[#252525] text-gray-700 dark:text-gray-200 hover:text-[#D4AF37] border border-gray-200 dark:border-[#333333] transition-colors cursor-pointer"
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
              onClick={handleOpenAuditCleanup}
              disabled={isLoadingRules || isCleaningMatrix}
              title="Audit & Clean Pricing Matrix and Scope Taxonomy"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Audit & Clean Matrix</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors cursor-pointer"
              title="Reset matrix to default 12 Solarithm slabs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset 12 Slabs</span>
            </button>

            <button
              type="button"
              onClick={handleSaveMatrix}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#D4AF37] hover:bg-[#E5C158] text-black shadow-md shadow-[#D4AF37]/20 transition-all disabled:opacity-50 cursor-pointer"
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
                    <SearchableSelect
                      compact
                      className="w-32"
                      value={row.unit}
                      onChange={(val) => handleUpdateSlab(idx, 'unit', val)}
                      options={[
                        { value: 'KW', label: 'kW (Kilowatt)' },
                        { value: 'MW', label: 'MW (Megawatt)' },
                        { value: 'W', label: 'W (Watt)' }
                      ]}
                      searchPlaceholder="Unit..."
                    />
                  </td>
                  <td className="py-2.5 px-4">
                    <SearchableSelect
                      compact
                      className="w-36"
                      value={row.priceType}
                      onChange={(val) => handleUpdateSlab(idx, 'priceType', val)}
                      options={[
                        { value: 'Per KW', label: 'Per kW' },
                        { value: 'Fixed', label: 'Fixed Amount' },
                        { value: 'Per MW', label: 'Per MW' },
                        { value: 'Per W', label: 'Per Watt' }
                      ]}
                      searchPlaceholder="Price type..."
                    />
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
                      className="text-gray-400 hover:text-red-500 disabled:opacity-20 transition-colors p-1 cursor-pointer"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer"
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
              <SearchableSelect
                compact
                className="w-20"
                value={simUnit}
                onChange={(val) => setSimUnit(val as any)}
                options={[
                  { value: 'KW', label: 'kW' },
                  { value: 'MW', label: 'MW' }
                ]}
                searchPlaceholder="Unit..."
              />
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

      {/* Import Pre-Commit Inspection & Diff Report Modal */}
      <ImportInspectionModal
        isOpen={isInspectionModalOpen}
        onClose={() => {
          if (!isCommitting) {
            setIsInspectionModalOpen(false);
            setInspectionReport(null);
            setPendingImportRows([]);
            setDetectedScopeSubs(new Map());
          }
        }}
        report={inspectionReport}
        onConfirmCommit={handleConfirmCommitImport}
        isCommitting={isCommitting}
      />

      {/* Protected Audit & Clean Matrix Confirmation Modal */}
      <ConfirmModal
        isOpen={isAuditModalOpen}
        onClose={() => {
          if (!isCleaningMatrix) {
            setIsAuditModalOpen(false);
            setAuditPlan(null);
          }
        }}
        onConfirm={handleExecuteAuditCleanup}
        isLoading={isCleaningMatrix}
        variant={auditPlan && (auditPlan.baseOps.length > 0 || (deleteOrphanScopesChecked && auditPlan.orphanDeleteOps.length > 0)) ? 'warning' : 'primary'}
        title="Audit & Clean Pricing Matrix"
        confirmText={
          auditPlan && (auditPlan.baseOps.length > 0 || (deleteOrphanScopesChecked && auditPlan.orphanDeleteOps.length > 0))
            ? 'Execute Cleanup Batch'
            : 'Done (Already Clean)'
        }
        message={
          auditPlan ? (
            <div className="space-y-3">
              <p className="text-xs text-gray-300 font-medium">
                {auditPlan.baseOps.length === 0 && auditPlan.orphanScopes.length === 0
                  ? 'All pricing rules and scopes in Firestore are already normalized, sorted, and reconciled. 0 writes needed.'
                  : `Will remove ${auditPlan.duplicateCeigRules.length} duplicate CEIG+IFP rules, sort/fix ${auditPlan.rulesToSortOrFix} rules, normalize ${auditPlan.rulesToNormalizeScope} scope names, and update ${auditPlan.scopesToUpdate} /scopes docs.`}
              </p>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="p-2.5 rounded-lg bg-[#1F1F1F] border border-[#333333]">
                  <div className="text-gray-400">Duplicate CEIG+IFP Rules</div>
                  <div className="text-sm font-bold text-red-400 mt-0.5">{auditPlan.duplicateCeigRules.length} to delete</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1F1F1F] border border-[#333333]">
                  <div className="text-gray-400">Rules Sorted / Overlap Fixed</div>
                  <div className="text-sm font-bold text-amber-400 mt-0.5">
                    {auditPlan.rulesToSortOrFix} ({auditPlan.overlapSlabsRemoved} zero-slabs)
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1F1F1F] border border-[#333333]">
                  <div className="text-gray-400">Scope Hyphenation / Timestamps</div>
                  <div className="text-sm font-bold text-emerald-400 mt-0.5">
                    {auditPlan.rulesToNormalizeScope} names • {auditPlan.brokenTimestampsFixed} dates
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#1F1F1F] border border-[#333333]">
                  <div className="text-gray-400">/scopes Reconciled</div>
                  <div className="text-sm font-bold text-indigo-400 mt-0.5">
                    {auditPlan.scopesToUpdate} updates{auditPlan.duplicateScopeDocsRemoved > 0 ? ` • ${auditPlan.duplicateScopeDocsRemoved} deduped` : ''}
                  </div>
                </div>
              </div>

              {auditPlan.duplicateCeigRules.length > 0 && (
                <div className="max-h-24 overflow-y-auto bg-[#121212] border border-[#2C2C2C] rounded-lg p-2 space-y-1 text-[10px] text-gray-400">
                  <div className="font-bold text-gray-300 uppercase tracking-wider">Duplicate Rules Marked for Deletion:</div>
                  {auditPlan.duplicateCeigRules.map((item) => (
                    <div key={item.docId} className="truncate">
                      • {item.label} <span className="text-gray-500">(covered by {item.canonicalTarget})</span>
                    </div>
                  ))}
                </div>
              )}

              {auditPlan.orphanScopes.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <div className="text-[11px] font-bold text-amber-300">
                    Orphan Scopes Flagged (0 active pricing rules): {auditPlan.orphanScopes.length}
                  </div>
                  <div className="text-[10px] text-amber-200/80 max-h-16 overflow-y-auto">
                    {auditPlan.orphanScopes.map((o) => o.name).join(', ')}
                  </div>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-[11px] text-gray-200">
                    <input
                      type="checkbox"
                      checked={deleteOrphanScopesChecked}
                      onChange={(e) => setDeleteOrphanScopesChecked(e.target.checked)}
                      className="mt-0.5 rounded border-gray-600 bg-[#1F1F1F] text-amber-500 focus:ring-amber-500"
                    />
                    <span>
                      Confirm deletion of these {auditPlan.orphanScopes.length} orphan scope document(s) from <code className="text-amber-300">/scopes</code>
                    </span>
                  </label>
                </div>
              )}
            </div>
          ) : null
        }
      />
    </div>
  );
}

export default ClientPricingMatrix;
