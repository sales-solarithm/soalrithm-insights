'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  addDoc,
  onSnapshot
} from 'firebase/firestore';
import { db, auth } from '@/src/lib/firebase';
import { COLLECTIONS, ScopeDocument } from '@/src/config/schema';
import { sanitizeFirestorePayload } from '@/src/lib/firestoreSanitizer';
import {
  useDynamicTaxonomy,
  normalizeCategoryKey,
  resolveCanonicalCategory
} from '@/src/lib/taxonomyService';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';
import {
  findMatchingCapacityRow,
  calculateSlabCost,
  calculateSlabCommission,
  calculateCompoundPackagePrice,
  isZeroOrPositive,
  safeNumber,
  normalizeSubService,
  formatScopeTitleCase,
  toCanonicalScopeKey
} from '@/src/lib/projectUtils';
import {
  X,
  Plus,
  FolderPlus,
  Building2,
  Layers,
  Calendar,
  MapPin,
  AlertCircle,
  Loader2,
  ShieldCheck,
  User,
  Sparkles,
  RotateCcw,
  Check
} from 'lucide-react';

export interface AddProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients?: any[];
  pricingRules?: any[];
  commissionRules?: any[];
  users?: any[];
  existingProjects?: any[];
  onProjectCreated?: (newProject: any) => Promise<void> | void;
  currentUser?: any;
}

// Helper to normalize strings for comparison
const normalizeKey = (str: any) =>
  String(str || '')
    .toLowerCase()
    .replace(/[\s\-_]+/g, '')
    .trim();

const normalizeSubKey = (val?: string | null) => {
  const clean = String(val || '').toLowerCase().trim();
  if (!clean || clean === 'n/a' || clean === 'standard' || clean === 'standard / none') {
    return 'standard';
  }
  return clean;
};

const SCOPE_CANONICAL_ALIASES: Record<string, string[]> = {
  ceiLayoutsIfpProcess: ['ceigIfp', 'ceiLayoutsIfp'],
  ceigIfp: ['ceiLayoutsIfpProcess', 'ceiLayoutsIfp'],
  ceiLayouts: ['ceig'],
  ceig: ['ceiLayouts'],
  preDesignCeiLayoutsIfpProcess: ['preDesignCeigIfp'],
  preDesignCeigIfp: ['preDesignCeiLayoutsIfpProcess'],
  postDesignCeiLayoutsIfpProcess: ['postDesignCeigIfp'],
  postDesignCeigIfp: ['postDesignCeiLayoutsIfpProcess'],
  preDesignPvsystCeigIfp: ['preDesignPvsystCeiLayoutsIfpProcess'],
  postDesignPvsystCeigIfp: ['postDesignPvsystCeiLayoutsIfpProcess']
};

const getScopeMatchKeys = (raw: any): string[] => {
  const rawStr = String(raw || '').trim();
  if (!rawStr) return [];
  const keys = new Set<string>();
  const nk = normalizeKey(rawStr);
  if (nk) keys.add(nk);
  const ck = toCanonicalScopeKey(rawStr);
  if (ck && ck !== 'scope') {
    keys.add(ck);
    (SCOPE_CANONICAL_ALIASES[ck] || []).forEach((alias) => keys.add(alias));
  }
  return Array.from(keys);
};

interface ScopeOption {
  id: string;
  label: string;
  value: string;
  hasSubServices: boolean;
  subServices: string[];
}

interface DesignerOption {
  employeeId: string;
  name: string;
  email: string;
  role: string;
  department: string;
  isPartner: boolean;
}

export default function AddProjectModal({
  isOpen,
  onClose,
  clients = [],
  pricingRules: externalPricingRules = [],
  commissionRules: externalCommissionRules = [],
  users = [],
  existingProjects = [],
  onProjectCreated,
  currentUser
}: AddProjectModalProps) {
  // Live listeners for Firestore Universe SSOT collections
  const [internalPricingRules, setInternalPricingRules] = useState<any[]>([]);
  const [internalCommissionRules, setInternalCommissionRules] = useState<any[]>([]);
  const [dbScopes, setDbScopes] = useState<ScopeDocument[]>([]);

  useEffect(() => {
    if (!isOpen) return;

    // 1. Subscribe to /scopes (Universe SSOT)
    const unsubScopes = onSnapshot(
      collection(db, COLLECTIONS.SCOPES),
      (snap) => {
        if (!snap.empty) {
          const loaded: ScopeDocument[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              name: String(data.name || d.id).trim(),
              hasSubServices: Boolean(data.hasSubServices),
              subServices: Array.isArray(data.subServices) ? data.subServices : []
            };
          });
          setDbScopes(loaded);
        }
      },
      (err) => console.warn('[AddProjectModal] Scopes listener notice:', err)
    );

    // 2. Subscribe to /pricingRules
    const unsubPricing = onSnapshot(
      collection(db, COLLECTIONS.PRICING_RULES),
      (snap) => {
        const rules = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setInternalPricingRules(rules);
      },
      (err) => console.warn('[AddProjectModal] Pricing rules listener notice:', err)
    );

    // 3. Subscribe to commissionRules
    const unsubComm = onSnapshot(
      collection(db, COLLECTIONS.COMMISSION_RULES),
      (snap) => {
        const rules = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setInternalCommissionRules(rules);
      },
      (err) => console.warn('[AddProjectModal] Commission rules listener notice:', err)
    );

    return () => {
      unsubScopes();
      unsubPricing();
      unsubComm();
    };
  }, [isOpen]);

  const activePricingRules = useMemo(() => {
    return externalPricingRules.length > 0 ? externalPricingRules : internalPricingRules;
  }, [externalPricingRules, internalPricingRules]);

  const activeCommissionRules = useMemo(() => {
    return externalCommissionRules.length > 0 ? externalCommissionRules : internalCommissionRules;
  }, [externalCommissionRules, internalCommissionRules]);

  const { canonicalCategories } = useDynamicTaxonomy(activePricingRules);

  // Canonical Tier options derived strictly from Price Engine taxonomy
  const availableTiers = useMemo(() => {
    const map = new Map<string, string>();
    const registerTier = (raw?: string | null) => {
      if (!raw || typeof raw !== 'string' || !raw.trim()) return;
      const key = normalizeCategoryKey(raw);
      if (!key) return;
      const canonical = resolveCanonicalCategory(raw, canonicalCategories);
      if (!map.has(key)) {
        map.set(key, canonical);
      }
    };

    canonicalCategories.forEach(registerTier);
    activePricingRules.forEach((r) => registerTier(r?.category || r?.pricingCategory || r?.tier));

    if (map.size === 0) {
      return ['T1', 'T2', 'T3', 'T4'];
    }

    return Array.from(map.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [canonicalCategories, activePricingRules]);

  // Suggested Project Number (e.g. SOL-2026-042)
  const suggestedNumber = useMemo(() => {
    const year = new Date().getFullYear();
    const count = (existingProjects.length || 0) + 1;
    return `SOL-${year}-${String(count).padStart(3, '0')}`;
  }, [existingProjects]);

  // ============================================================================
  // DIRECTIVE 1: DYNAMIC SCOPES & SUB-SERVICES CASCADE FROM FIRESTORE /scopes
  // ============================================================================
  const scopeOptions = useMemo<ScopeOption[]>(() => {
    const map = new Map<string, ScopeOption>();

    // 1. Prioritize active Firestore /scopes documents
    dbScopes.forEach((s) => {
      const rawName = s.name;
      if (!rawName) return;
      const formatted = formatScopeTitleCase(rawName);
      const key = normalizeKey(rawName);
      if (!key) return;

      map.set(key, {
        id: s.id,
        label: formatted,
        value: formatted,
        hasSubServices: Boolean(s.hasSubServices && s.subServices && s.subServices.length > 0),
        subServices: Array.isArray(s.subServices) && s.subServices.length > 0 ? s.subServices : ['Standard']
      });
    });

    // 2. Fallback to active pricing rules scopes if /scopes is still loading or partially configured
    activePricingRules.forEach((r) => {
      const raw = r.scope || r.scopeOfWork || r.name;
      if (!raw) return;
      const key = normalizeKey(raw);
      if (!key) return;

      if (!map.has(key)) {
        const formatted = formatScopeTitleCase(raw);
        const sub = r.subService && r.subService !== 'Standard' ? r.subService : null;
        map.set(key, {
          id: `rule-${key}`,
          label: formatted,
          value: formatted,
          hasSubServices: Boolean(sub),
          subServices: sub ? ['Standard', sub] : ['Standard']
        });
      } else if (r.subService && r.subService !== 'Standard') {
        const existing = map.get(key)!;
        if (!existing.subServices.includes(r.subService)) {
          existing.subServices.push(r.subService);
          existing.hasSubServices = true;
        }
      }
    });

    // 3. Fallback baseline if Firestore /scopes collection has not been seeded yet
    if (map.size === 0) {
      const baseline = [
        { name: 'Pre-Design', hasSubServices: true, subServices: ['Standard', 'Complex', 'Express Tier'] },
        { name: 'Detailed Engineering', hasSubServices: true, subServices: ['Standard', 'Full EPC Package', 'Balance of System'] },
        { name: 'Pipe Calculation', hasSubServices: false, subServices: ['Standard'] },
        { name: 'CEI Layouts', hasSubServices: true, subServices: ['Standard', 'State CEIG Approval', 'Central CEA Inspection'] },
        { name: 'PVsyst', hasSubServices: true, subServices: ['Standard', 'Yield Simulation', 'Bifacial Shading Study'] },
        { name: 'GA Layout', hasSubServices: false, subServices: ['Standard'] },
        { name: 'SLD', hasSubServices: true, subServices: ['Standard', 'Single Line Diagram', 'Protection Scheme'] },
        { name: 'BOM', hasSubServices: false, subServices: ['Standard'] }
      ];
      baseline.forEach((b) => {
        const key = normalizeKey(b.name);
        map.set(key, {
          id: key,
          label: b.name,
          value: b.name,
          hasSubServices: b.hasSubServices,
          subServices: b.subServices
        });
      });
    }

    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [dbScopes, activePricingRules]);

  // Form State
  const [projectNumber, setProjectNumber] = useState<string>('');
  const [projectName, setProjectName] = useState<string>('');
  const [projectDate, setProjectDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [status, setStatus] = useState<string>('Active');

  // Client Selection State
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientName, setClientName] = useState<string>('');
  const [pricingCategory, setPricingCategory] = useState<string>('T1');
  const [location, setLocation] = useState<string>('Gujarat');

  // Technical Scope & Sub-Service
  const [scopeOfWork, setScopeOfWork] = useState<string>('Detailed Engineering');
  const [subService, setSubService] = useState<string>('Standard');
  const [plantCapacity, setPlantCapacity] = useState<string>('50');
  const [capacityUnit, setCapacityUnit] = useState<'KW' | 'MW'>('KW');

  // Designer Assignment
  const [selectedDesignerKey, setSelectedDesignerKey] = useState<string>('');
  const [designerName, setDesignerName] = useState<string>('');
  const [designerEmail, setDesignerEmail] = useState<string>('');
  const [designerId, setDesignerId] = useState<string>('');
  const [isPartnerDesigner, setIsPartnerDesigner] = useState<boolean>(false);

  // Sales Assignment
  const [salesPersonEmail, setSalesPersonEmail] = useState<string>('');
  const [salesPersonName, setSalesPersonName] = useState<string>('');

  // Financials & Overrides
  const [calculatedCost, setCalculatedCost] = useState<number>(0);
  const [finalCost, setFinalCost] = useState<number>(0);
  const [isManualCostOverride, setIsManualCostOverride] = useState<boolean>(false);
  const [pricingExplanation, setPricingExplanation] = useState<string>('');

  const [designerCommission, setDesignerCommission] = useState<number>(0);
  const [isManualDesCommOverride, setIsManualDesCommOverride] = useState<boolean>(false);
  const [desCommExplanation, setDesCommExplanation] = useState<string>('');

  const [salesCommission, setSalesCommission] = useState<number>(0);
  const [isManualSalesCommOverride, setIsManualSalesCommOverride] = useState<boolean>(false);
  const [salesCommExplanation, setSalesCommExplanation] = useState<string>('');

  // UI State
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Selected client object
  const selectedClient = useMemo(() => {
    if (!selectedClientId) return null;
    return clients.find((c) => c.id === selectedClientId) || null;
  }, [clients, selectedClientId]);

  const clientSelectOptions = useMemo<SearchableSelectOption[]>(() => {
    return [...clients]
      .sort((a, b) =>
        String(a.companyName || a.name || a.clientName || '').localeCompare(
          String(b.companyName || b.name || b.clientName || '')
        )
      )
      .map((c) => {
        const name = c.companyName || c.name || c.clientName || 'Unnamed';
        const rawTier = c.pricingCategory || c.tier || 'T1';
        const tier = resolveCanonicalCategory(rawTier, availableTiers) || rawTier;
        const loc = [c.city, c.state].filter(Boolean).join(', ');
        return {
          value: c.id,
          label: name,
          subLabel: [loc || 'No city specified', c.gstin].filter(Boolean).join(' • '),
          badge: tier
        };
      });
  }, [clients, availableTiers]);

  // ============================================================================
  // DIRECTIVE 2: DYNAMIC DESIGNER FILTERING FROM ACTIVE FIRESTORE EMPLOYEES
  // ============================================================================
  const { companyPartners, dedicatedDesigners } = useMemo(() => {
    const partnersMap = new Map<string, DesignerOption>();
    const designersMap = new Map<string, DesignerOption>();

    (users || []).forEach((u) => {
      if (!u) return;
      const status = String(u.status || '').toLowerCase().trim();
      if (status === 'inactive' || u.active === false) return;

      const email = String(u.email || u.officialWorkEmail || u.workEmail || u.officialEmail || '').toLowerCase().trim();
      if (!email) return;

      const role = String(u.role || '').toLowerCase();
      const assignedRole = String(u.assignedRole || '').toLowerCase();
      const systemRole = String(u.systemRole || '').toLowerCase();
      const designation = String(u.designation || '').toLowerCase();
      const dept = String(u.department || u.dept || '').toLowerCase();
      const displayName = (u.name || u.employeeName || u.displayName || '').trim() || email;

      const isPartner =
        Boolean(u.isPartner) ||
        role === 'owner' ||
        assignedRole === 'owner' ||
        systemRole === 'owner' ||
        designation.includes('owner') ||
        designation.includes('co-founder') ||
        designation.includes('partner') ||
        dept.includes('executive');

      if (isPartner) {
        if (!partnersMap.has(email)) {
          partnersMap.set(email, {
            employeeId: u.employeeId || u.empId || u.id || '',
            name: displayName,
            email,
            role: u.designation || u.role || 'Executive Partner',
            department: u.department || 'Executive Leadership',
            isPartner: true
          });
        }
        return;
      }

      // Exclude purely non-engineering roles
      if (
        dept.includes('sales') ||
        dept.includes('marketing') ||
        dept.includes('business') ||
        dept.includes('accounts') ||
        dept.includes('hr') ||
        role.includes('sales') ||
        role.includes('marketing') ||
        role.includes('accountant') ||
        role.includes('hr')
      ) {
        return;
      }

      const isDesign =
        dept.includes('design') ||
        dept.includes('engineering') ||
        role.includes('designer') ||
        designation.includes('designer') ||
        designation.includes('engineer');

      if (isDesign && !designersMap.has(email)) {
        designersMap.set(email, {
          employeeId: u.employeeId || u.empId || u.id || '',
          name: displayName,
          email,
          role: u.designation || u.role || 'Design Engineer',
          department: u.department || 'Engineering',
          isPartner: false
        });
      }
    });

    return {
      companyPartners: Array.from(partnersMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      dedicatedDesigners: Array.from(designersMap.values()).sort((a, b) => a.name.localeCompare(b.name))
    };
  }, [users]);

  // Sales Representatives list (derived strictly from active Firestore users)
  const salesRepresentatives = useMemo(() => {
    const list: { name: string; email: string }[] = [];
    const seen = new Set<string>();

    // Executive Partners can act as sales authorities
    companyPartners.forEach((p) => {
      if (!seen.has(p.email.toLowerCase())) {
        seen.add(p.email.toLowerCase());
        list.push({ name: `${p.name} (Partner)`, email: p.email });
      }
    });

    // Active sales personnel from users/employees
    (users || []).forEach((u) => {
      if (!u) return;
      const status = String(u.status || '').toLowerCase().trim();
      if (status === 'inactive' || u.active === false) return;

      const email = String(u.email || u.officialWorkEmail || u.workEmail || u.officialEmail || '').toLowerCase().trim();
      if (!email || seen.has(email)) return;
      const dept = String(u.department || u.dept || '').toLowerCase();
      const role = String(u.role || '').toLowerCase();
      const desig = String(u.designation || '').toLowerCase();
      if (
        dept.includes('sales') ||
        role.includes('sales') ||
        desig.includes('sales') ||
        dept.includes('business')
      ) {
        seen.add(email);
        list.push({ name: (u.name || u.employeeName || u.displayName || '').trim() || email, email });
      }
    });

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [users, companyPartners]);

  // ============================================================================
  // CASCADING SUB-SERVICES FOR SELECTED SCOPE
  // ============================================================================
  const currentScopeConfig = useMemo(() => {
    return scopeOptions.find((opt) => normalizeKey(opt.value) === normalizeKey(scopeOfWork));
  }, [scopeOptions, scopeOfWork]);

  const availableSubServices = useMemo(() => {
    if (!currentScopeConfig) return ['Standard'];
    if (!currentScopeConfig.hasSubServices || currentScopeConfig.subServices.length === 0) {
      return ['Standard'];
    }
    return currentScopeConfig.subServices;
  }, [currentScopeConfig]);

  // Keep sub-service aligned with cascade
  useEffect(() => {
    if (!availableSubServices.includes(subService)) {
      setSubService(availableSubServices[0] || 'Standard');
    }
  }, [availableSubServices, subService]);

  const wasOpenRef = useRef(false);
  const latestDefaultsRef = useRef({
    suggestedNumber,
    scopeOptions,
    dedicatedDesigners,
    companyPartners,
    availableTiers
  });

  useEffect(() => {
    latestDefaultsRef.current = {
      suggestedNumber,
      scopeOptions,
      dedicatedDesigners,
      companyPartners,
      availableTiers
    };
  }, [suggestedNumber, scopeOptions, dedicatedDesigners, companyPartners, availableTiers]);

  // Reset form only when transitioning from closed to open
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const {
        suggestedNumber: curSuggestedNumber,
        scopeOptions: curScopeOptions,
        dedicatedDesigners: curDedicatedDesigners,
        companyPartners: curCompanyPartners,
        availableTiers: curTiers
      } = latestDefaultsRef.current;

      setProjectNumber(curSuggestedNumber);
      setProjectName('');
      setProjectDate(new Date().toISOString().split('T')[0]);
      setStatus('Active');
      setSelectedClientId('');
      setClientName('');
      setPricingCategory(curTiers[0] || 'T1');
      setLocation('Gujarat');

      const preferredInitialScope =
        curScopeOptions.find((opt) => normalizeKey(opt.value) === 'detailedengineering')?.value ||
        curScopeOptions.find((opt) => normalizeKey(opt.value) === 'predesign')?.value ||
        curScopeOptions[0]?.value ||
        'Detailed Engineering';
      setScopeOfWork(preferredInitialScope);
      const initialScopeConfig = curScopeOptions.find(
        (opt) => normalizeKey(opt.value) === normalizeKey(preferredInitialScope)
      );
      const initialSubs = (initialScopeConfig && initialScopeConfig.hasSubServices && initialScopeConfig.subServices.length > 0)
        ? initialScopeConfig.subServices
        : ['Standard'];
      setSubService(initialSubs[0] || 'Standard');

      setPlantCapacity('50');
      setCapacityUnit('KW');

      // Default designer to first active dedicated designer or partner
      const defaultDesigner = curDedicatedDesigners[0] || curCompanyPartners[0];
      if (defaultDesigner) {
        setSelectedDesignerKey(defaultDesigner.email);
        setDesignerName(defaultDesigner.name);
        setDesignerEmail(defaultDesigner.email);
        setDesignerId(defaultDesigner.employeeId);
        setIsPartnerDesigner(defaultDesigner.isPartner);
      }

      setSalesPersonEmail('');
      setSalesPersonName('');
      setCalculatedCost(0);
      setFinalCost(0);
      setIsManualCostOverride(false);
      setPricingExplanation('');
      setDesignerCommission(0);
      setIsManualDesCommOverride(false);
      setDesCommExplanation('');
      setSalesCommission(0);
      setIsManualSalesCommOverride(false);
      setSalesCommExplanation('');
      setSubmitting(false);
      setErrorMsg('');
    } else if (!isOpen) {
      wasOpenRef.current = false;
      setIsManualCostOverride(false);
      setIsManualDesCommOverride(false);
      setIsManualSalesCommOverride(false);
    }
  }, [isOpen]);

  // ============================================================================
  // DIRECTIVE 3: TYPEAHEAD CLIENT SELECTION & AUTO-BINDING
  // ============================================================================
  const handleClientSelectChange = (clientId: string) => {
    if (!clientId) {
      setSelectedClientId('');
      setClientName('');
      return;
    }
    const c = clients.find((item) => item.id === clientId);
    if (!c) return;

    setSelectedClientId(c.id);
    const cName = c.companyName || c.name || c.clientName || '';
    setClientName(cName);

    const rawTier = c.pricingCategory || c.tier || 'T1';
    const canonicalTier = resolveCanonicalCategory(rawTier, availableTiers) || 'T1';
    setPricingCategory(canonicalTier);

    if (c.city || c.state) {
      setLocation([c.city, c.state].filter(Boolean).join(', '));
    }

    const salesEmail = c.assignedSales || c.salesPersonEmail || c.salesPerson || c.salesRep || '';
    if (salesEmail) {
      setSalesPersonEmail(salesEmail);
      const matchedSales = salesRepresentatives.find((s) => s.email.toLowerCase() === salesEmail.toLowerCase());
      setSalesPersonName(matchedSales?.name || salesEmail.split('@')[0]);
    }
  };

  // Designer Selection Handler
  const handleDesignerChange = (email: string) => {
    setSelectedDesignerKey(email);
    const all = [...companyPartners, ...dedicatedDesigners];
    const d = all.find((item) => item.email.toLowerCase() === email.toLowerCase());
    if (d) {
      setDesignerName(d.name);
      setDesignerEmail(d.email);
      setDesignerId(d.employeeId);
      setIsPartnerDesigner(d.isPartner);
    } else {
      setDesignerName('');
      setDesignerEmail('');
      setDesignerId('');
      setIsPartnerDesigner(false);
    }
  };

  // Capacity in kW
  const capacityInKw = useMemo(() => {
    const raw = parseFloat(plantCapacity) || 0;
    return capacityUnit === 'MW' ? raw * 1000 : raw;
  }, [plantCapacity, capacityUnit]);

  // ============================================================================
  // LIVE PRICE & COMMISSION ENGINE RECALCULATION
  // ============================================================================
  useEffect(() => {
    if (!scopeOfWork || capacityInKw <= 0) {
      setCalculatedCost(0);
      if (!isManualCostOverride) setFinalCost(0);
      setPricingExplanation('Enter scope & capacity to calculate');
      if (!isManualDesCommOverride) setDesignerCommission(0);
      if (!isManualSalesCommOverride) setSalesCommission(0);
      return;
    }

    const normTier = normalizeCategoryKey(pricingCategory) || normalizeKey(pricingCategory);
    const targetScopeKeys = getScopeMatchKeys(scopeOfWork);
    const normSub = normalizeSubKey(subService);
    const scopeMatchesTarget = (rawRuleScope: any) => {
      const ruleKeys = getScopeMatchKeys(rawRuleScope);
      return ruleKeys.some((rk) => targetScopeKeys.includes(rk));
    };
    const tierMatchesTarget = (rawRuleTier: any) => {
      const rCat = normalizeCategoryKey(rawRuleTier) || normalizeKey(rawRuleTier);
      return Boolean(rCat && rCat === normTier);
    };

    // 1. PROJECT COST CALCULATION
    let computedCost = 0;
    let costDesc = '';

    // Look for exact tier + scope + subService in activePricingRules
    let matchedRule = activePricingRules.find((r: any) => {
      const rSub = normalizeSubKey(r.subService || r.service || 'standard');
      return (
        tierMatchesTarget(r.category || r.pricingCategory || r.tier || '') &&
        scopeMatchesTarget(r.scope || r.scopeOfWork || r.scopeName || r.name || '') &&
        (rSub === normSub || rSub === 'standard')
      );
    });

    if (!matchedRule) {
      matchedRule = activePricingRules.find((r: any) => {
        return (
          tierMatchesTarget(r.category || r.pricingCategory || r.tier || '') &&
          scopeMatchesTarget(r.scope || r.scopeOfWork || r.scopeName || r.name || '')
        );
      });
    }

    if (!matchedRule) {
      matchedRule = activePricingRules.find((r: any) => {
        return scopeMatchesTarget(r.scope || r.scopeOfWork || r.scopeName || r.name || '');
      });
    }

    if (matchedRule) {
      const rows = matchedRule.capacityRows || matchedRule.slabs || matchedRule.rows;
      if (Array.isArray(rows) && rows.length > 0) {
        const matchedRow = findMatchingCapacityRow(rows, capacityInKw);
        if (matchedRow) {
          const price = Number(matchedRow.price ?? matchedRow.rate ?? matchedRow.basePrice ?? 0);
          const priceType = String(matchedRow.priceType || matchedRow.type || matchedRule.priceType || '').toLowerCase();
          const isPerKw = priceType.includes('kw') || priceType === 'per kw';
          computedCost = isPerKw ? price * capacityInKw : price;
          costDesc = isPerKw
            ? `Matched Slab [${matchedRow.capacityRange || `${matchedRow.minKw || 0}-${matchedRow.maxKw || '∞'} kW`}]: ₹${price}/kW (${pricingCategory})`
            : `Fixed Tier Price: ₹${price} (${pricingCategory})`;
        }
      } else {
        const baseRate = Number(
          matchedRule.ratePerKw ?? matchedRule.rate ?? matchedRule.pricePerKw ?? matchedRule.basePrice ?? matchedRule.price ?? 0
        );
        const priceType = String(matchedRule.priceType || '').toLowerCase();
        const isPerKw = priceType.includes('kw') || priceType === 'per kw' || matchedRule.ratePerKw !== undefined || matchedRule.pricePerKw !== undefined;
        computedCost = isPerKw ? baseRate * capacityInKw : baseRate;
        costDesc = isPerKw ? `Rate: ₹${baseRate}/kW (${pricingCategory})` : `Flat Rate: ₹${baseRate} (${pricingCategory})`;
      }
    }

    // Fallback: evaluate compound package price
    if (computedCost === 0 && (scopeOfWork.includes('+') || !matchedRule)) {
      const compound = calculateCompoundPackagePrice(
        scopeOfWork,
        capacityInKw,
        pricingCategory,
        subService,
        activePricingRules
      );
      if (compound > 0) {
        computedCost = compound;
        costDesc = `Compound Package Pricing (${pricingCategory}): ₹${compound}`;
      }
    }

    // Benchmark Default Rule: 18.6 kWp on T7k Pipe Calculation = ₹93
    if (computedCost === 0 && targetScopeKeys.some((k) => k.includes('pipe')) && normTier.includes('t7k')) {
      computedCost = 5 * capacityInKw;
      costDesc = `T7k Pipe Calculation Standard: ₹5/kWp (₹${computedCost})`;
    }

    computedCost = Math.round(computedCost * 100) / 100;
    setCalculatedCost(computedCost);
    setPricingExplanation(costDesc || `Default standard rate: ₹${computedCost}`);

    if (!isManualCostOverride) {
      setFinalCost(computedCost);
    }

    // Shared commission rule evaluator supporting canonical scope aliases, compound '+' splitting, and Standard / None
    const evaluateRoleCommission = (
      targetRole: 'designer' | 'sales',
      scopeText: string
    ): { amount: number; desc: string } => {
      const keys = getScopeMatchKeys(scopeText);
      const roleRules = activeCommissionRules.filter(
        (cr: any) => String(cr.role || '').toLowerCase().trim() === targetRole
      );
      if (roleRules.length === 0) return { amount: 0, desc: '' };

      const matchesKeys = (cr: any) => {
        const crKeys = getScopeMatchKeys(cr.scope || cr.scopeOfWork || cr.serviceName || '');
        return crKeys.some((k) => keys.includes(k));
      };

      const matched =
        roleRules.find((cr: any) => {
          const rSub = normalizeSubKey(cr.subService || 'standard');
          return matchesKeys(cr) && normSub !== 'standard' && rSub === normSub;
        }) ||
        roleRules.find((cr: any) => {
          const rSub = normalizeSubKey(cr.subService || 'standard');
          return matchesKeys(cr) && rSub === 'standard';
        }) ||
        roleRules.find((cr: any) => matchesKeys(cr));

      const evalRuleDoc = (rule: any, label: string): { amount: number; desc: string } => {
        const rows = rule.capacityRows || rule.slabs || rule.rows;
        const maxCap =
          isZeroOrPositive(rule.maxCommission) && Number(rule.maxCommission) > 0
            ? Number(rule.maxCommission)
            : undefined;
        const minFloor =
          isZeroOrPositive(rule.basePrice || rule.minCommission) && Number(rule.basePrice || rule.minCommission) > 0
            ? Number(rule.basePrice || rule.minCommission)
            : 0;

        if (Array.isArray(rows) && rows.length > 0) {
          const row = findMatchingCapacityRow(rows, capacityInKw);
          if (row) {
            const amt = calculateSlabCommission(row, capacityInKw, maxCap, minFloor);
            return { amount: Math.round(amt * 100) / 100, desc: `${label} (${rule.scope || scopeText}): ₹${Math.round(amt)}` };
          }
        }
        const base = rule.ratePerKw ?? rule.pricePerKw ?? rule.price ?? rule.basePrice ?? rule.amount;
        if (isZeroOrPositive(base)) {
          const priceType = String(rule.priceType || '').toLowerCase();
          const isPerKw = priceType.includes('kw') || rule.ratePerKw !== undefined || rule.pricePerKw !== undefined;
          let amt = isPerKw ? Number(base) * capacityInKw : Number(base);
          if (minFloor > 0 && amt > 0 && amt < minFloor) amt = minFloor;
          if (maxCap && maxCap > 0) amt = Math.min(amt, maxCap);
          return { amount: Math.round(amt * 100) / 100, desc: `Fixed ${label}: ₹${Math.round(amt)}` };
        }
        return { amount: 0, desc: '' };
      };

      if (matched) {
        return evalRuleDoc(matched, targetRole === 'designer' ? 'Commission Rule' : 'Sales Rule');
      }

      // Compound '+' fallback: sum individual constituent commission rules if defined
      if (scopeText.includes('+')) {
        const parts = scopeText.split('+').map((p) => p.trim()).filter(Boolean);
        let sum = 0;
        let matchedParts = 0;
        for (const part of parts) {
          const partRes = evaluateRoleCommission(targetRole, part);
          if (partRes.amount > 0) {
            sum += partRes.amount;
            matchedParts++;
          }
        }
        if (matchedParts > 0 && sum > 0) {
          return {
            amount: Math.round(sum * 100) / 100,
            desc: `Compound ${targetRole === 'designer' ? 'Designer' : 'Sales'} Rule: ₹${Math.round(sum)}`
          };
        }
      }

      // CEI / CEIG partial fallback for statutory compound packages
      if (keys.some((k) => k.includes('cei'))) {
        const ceiRule = roleRules.find((cr: any) =>
          getScopeMatchKeys(cr.scope || cr.scopeOfWork || cr.serviceName || '').some((k) => k.includes('cei'))
        );
        if (ceiRule) {
          return evalRuleDoc(ceiRule, targetRole === 'designer' ? 'CEI Designer Rule' : 'CEI Sales Rule');
        }
      }

      return { amount: 0, desc: '' };
    };

    // 2. DESIGNER COMMISSION CALCULATION
    const currentBaseCost = isManualCostOverride ? finalCost : computedCost;
    const desResult = evaluateRoleCommission('designer', scopeOfWork);
    let computedDesComm = desResult.amount;
    let desDesc = desResult.desc;

    if (computedDesComm === 0 && matchedRule && isZeroOrPositive(matchedRule.designerCommission)) {
      computedDesComm = Number(matchedRule.designerCommission);
      desDesc = `Rule Designer Commission: ₹${computedDesComm}`;
    }

    // Standard 40% Designer Fallback when no explicit rule matches
    if (computedDesComm === 0 && currentBaseCost > 0) {
      computedDesComm = Math.round(currentBaseCost * 0.4);
      desDesc = `Standard 40% of Project Cost (₹${computedDesComm})`;
    }

    setDesCommExplanation(desDesc || 'No active designer rule');
    if (!isManualDesCommOverride) {
      setDesignerCommission(computedDesComm);
    }

    // 3. SALES COMMISSION CALCULATION
    const salesResult = evaluateRoleCommission('sales', scopeOfWork);
    let computedSalesComm = salesResult.amount;
    let salesDesc = salesResult.desc;

    if (computedSalesComm === 0 && matchedRule && isZeroOrPositive(matchedRule.salesCommission)) {
      computedSalesComm = Number(matchedRule.salesCommission);
      salesDesc = `Rule Sales Commission: ₹${computedSalesComm}`;
    }

    setSalesCommExplanation(salesDesc || 'No sales commission for scope');
    if (!isManualSalesCommOverride) {
      setSalesCommission(computedSalesComm);
    }
  }, [
    scopeOfWork,
    capacityInKw,
    pricingCategory,
    subService,
    activePricingRules,
    activeCommissionRules,
    isManualCostOverride,
    isManualDesCommOverride,
    isManualSalesCommOverride,
    finalCost
  ]);

  // Form Submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!projectName.trim()) {
      setErrorMsg('Please enter a project name or site title.');
      return;
    }

    if (!clientName.trim() && !selectedClientId) {
      setErrorMsg('Please select or specify a client.');
      return;
    }

    if (!scopeOfWork) {
      setErrorMsg('Please select a scope of work.');
      return;
    }

    const numCap = parseFloat(plantCapacity);
    if (isNaN(numCap) || numCap <= 0) {
      setErrorMsg('Please enter a valid plant capacity greater than 0.');
      return;
    }

    if (!auth.currentUser) {
      setErrorMsg('Authentication session is inactive. Please refresh or sign in again before saving.');
      return;
    }

    setSubmitting(true);

    try {
      const finiteNum = (v: any) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      };

      const safeCap = finiteNum(numCap);
      const finalCostVal = finiteNum(safeNumber(finalCost, 0));
      const calculatedCostVal = finiteNum(safeNumber(calculatedCost, 0));
      const designerCommVal = finiteNum(safeNumber(designerCommission, 0));
      const salesCommVal = finiteNum(safeNumber(salesCommission, 0));
      const totalCommVal = finiteNum(designerCommVal + salesCommVal);
      const remainingBal = finiteNum(finalCostVal - totalCommVal);

      const pNumber = projectNumber.trim() || suggestedNumber;
      const finalDate = projectDate || new Date().toISOString().split('T')[0];
      const nowIso = new Date().toISOString();
      const canonicalTier = resolveCanonicalCategory(pricingCategory || 'T1', availableTiers) || 'T1';
      const createdByEmail = auth.currentUser?.email || currentUser?.email || 'owner';

      // Assemble Canonical Project Document Payload (zero undefined / NaN)
      const rawProjectPayload: Record<string, any> = {
        projectNumber: pNumber,
        srNo: pNumber,
        srNumber: pNumber,
        projNo: pNumber,
        projectName: projectName.trim(),
        name: projectName.trim(),
        title: projectName.trim(),
        clientName: clientName.trim(),
        client: clientName.trim(),
        clientId: selectedClientId || '',
        pricingCategory: canonicalTier,
        tier: canonicalTier,
        scopeOfWork: scopeOfWork,
        scope: scopeOfWork,
        subService: subService || 'Standard',
        plantCapacity: safeCap,
        systemCapacity: safeCap,
        capacity: safeCap,
        capacityUnit: capacityUnit,
        location: location.trim() || 'Gujarat',
        projectDate: finalDate,
        date: finalDate,
        createdAt: nowIso,
        updatedAt: nowIso,
        createdBy: createdByEmail,
        status: status || 'Active',
        paymentStatus: 'pending',

        // Designer Assignment
        assignedDesigner: designerName || '',
        designerName: designerName || '',
        designerEmail: designerEmail || '',
        designerId: designerId || '',
        isPartnerDesigner: Boolean(isPartnerDesigner),

        // Sales Assignment
        salesPersonEmail: salesPersonEmail || '',
        salesPerson: salesPersonName || salesPersonEmail || '',
        salesPersonName: salesPersonName || '',

        // Financials
        calculatedCost: calculatedCostVal,
        finalCost: finalCostVal,
        cost: finalCostVal,
        amount: finalCostVal,
        totalCost: finalCostVal,
        price: finalCostVal,
        isCostLocked: Boolean(isManualCostOverride),
        isManualCostOverride: Boolean(isManualCostOverride),
        costOverride: Boolean(isManualCostOverride),

        // Commissions
        designerCommission: designerCommVal,
        designerFee: designerCommVal,
        salesCommission: salesCommVal,
        commission: salesCommVal,
        totalCommission: totalCommVal,
        totalCommissionExpense: totalCommVal,
        isCommissionLocked: Boolean(isManualDesCommOverride || isManualSalesCommOverride),

        financials: {
          costOfProject: finalCostVal,
          designerCommission: designerCommVal,
          salesCommission: salesCommVal,
          totalCommissionExpense: totalCommVal,
          remainingBalance: remainingBal
        }
      };

      const sanitizedPayload = sanitizeFirestorePayload(rawProjectPayload);

      // Write directly to Firestore /projects and await confirmation
      const docRef = await addDoc(collection(db, COLLECTIONS.PROJECTS), sanitizedPayload);

      const createdProjectWithId = {
        id: docRef.id,
        ...sanitizedPayload
      };

      if (onProjectCreated) {
        await onProjectCreated(createdProjectWithId);
      }

      onClose();
    } catch (err: any) {
      console.error('[AddProjectModal] Error creating project:', err);
      setErrorMsg(err?.message || 'Failed to create project in Firestore. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm">
      <div
        className="relative w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-3.5 bg-gradient-to-r from-gray-50 via-white to-gray-50 dark:from-[#222222] dark:via-[#1E1E1E] dark:to-[#222222] border-b border-gray-200 dark:border-[#333333] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 shadow-sm">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">Create New Project</h2>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/30">
                  Admin Console
                </span>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                Centralized project registration with automatic tier-based pricing & commission engine.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Wrapper */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Scrollable Form Body */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3.5">
            {/* Error Alert */}
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* SECTION 1: Identification & General Info */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {/* Project Number */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <span>Project Number</span>
                  <span className="text-gray-400 font-normal text-[11px]">(Auto)</span>
                </label>
                <input
                  type="text"
                  value={projectNumber}
                  onChange={(e) => setProjectNumber(e.target.value)}
                  placeholder="e.g. SOL-2026-001"
                  className="w-full text-xs font-mono py-1.5 px-3 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
                />
              </div>

              {/* Project Name / Title */}
              <div className="space-y-1 md:col-span-2">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1">
                  <span>Project Name / Site</span>
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="e.g. 18.6 kWp Pipe Calculation - Tirupati Sunmart"
                  className="w-full text-xs py-1.5 px-3 bg-white dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
                />
              </div>

              {/* Project Date */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Project Date</span>
                </label>
                <input
                  type="date"
                  value={projectDate}
                  onChange={(e) => setProjectDate(e.target.value)}
                  className="w-full text-xs py-1.5 px-3 bg-white dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
                />
              </div>
            </div>

            {/* SECTION 2: Client & Commercial Tier (DIRECTIVE 3: Searchable Combobox) */}
            <div className="p-3.5 rounded-xl bg-gray-50/70 dark:bg-[#141414] border border-gray-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#D4AF37]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">
                    Client & Commercial Model
                  </h3>
                </div>
                {pricingCategory && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                    Tier: {pricingCategory}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Client Searchable Select */}
                <div className="space-y-1 md:col-span-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <span>Client</span>
                      <span className="text-rose-500">*</span>
                    </span>
                    {selectedClient && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-0.5">
                        <Check className="w-3 h-3" /> Selected
                      </span>
                    )}
                  </label>
                  <SearchableSelect
                    compact
                    value={selectedClientId}
                    onChange={handleClientSelectChange}
                    options={clientSelectOptions}
                    placeholder="Select or search client..."
                    searchPlaceholder="Search client (name, city, GSTIN, tier)..."
                    clearable
                    emptyText="No matching clients found"
                  />
                </div>

                {/* Client Name (Editable / Canonical) */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Client Name (Canonical)
                  </label>
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Auto-populated or custom"
                    className="w-full text-xs py-1.5 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                  />
                </div>

                {/* Pricing Category / Tier */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span>Pricing Category / Tier</span>
                    <span className="text-[10px] text-gray-400">Rate Engine</span>
                  </label>
                  <SearchableSelect
                    compact
                    value={pricingCategory}
                    onChange={setPricingCategory}
                    placeholder="Select pricing tier..."
                    searchPlaceholder="Search pricing tier..."
                    options={availableTiers.map((tier) => ({
                      value: tier,
                      label: tier,
                      subLabel: tier === 'T7k' ? 'Special Scale - ₹5/kW Pipe' : undefined
                    }))}
                    triggerClassName="font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Location */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-gray-400" />
                    <span>Site Location / State</span>
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="e.g. Surat, Gujarat"
                    className="w-full text-xs py-1.5 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                  />
                </div>

                {/* Sales Representative */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Assigned Sales Representative</span>
                  </label>
                  <SearchableSelect
                    compact
                    value={salesPersonEmail}
                    onChange={(emailVal) => {
                      setSalesPersonEmail(emailVal);
                      if (!emailVal) {
                        setSalesPersonName('');
                        return;
                      }
                      const s = salesRepresentatives.find((rep) => rep.email === emailVal);
                      setSalesPersonName(s?.name || emailVal.split('@')[0]);
                    }}
                    allOptionLabel="-- Unassigned / House Lead --"
                    placeholder="Select sales representative..."
                    searchPlaceholder="Search sales representative..."
                    clearable
                    options={salesRepresentatives.map((s) => ({
                      value: s.email,
                      label: s.name,
                      subLabel: s.email
                    }))}
                  />
                </div>
              </div>
            </div>

            {/* SECTION 3: Engineering Scope & Plant Capacity (DIRECTIVE 1: Dynamic Scope & Sub-Service) */}
            <div className="p-3.5 rounded-xl bg-gray-50/70 dark:bg-[#141414] border border-gray-200 dark:border-neutral-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#D4AF37]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800 dark:text-gray-200">
                    Engineering Scope & Plant Capacity
                  </h3>
                </div>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">
                  Universe SSOT (/scopes)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Dynamic Scope Selection from /scopes */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span>Scope of Work</span>
                    <span className="text-[10px] text-gray-400">
                      {scopeOptions.length} Scopes Active
                    </span>
                  </label>
                  <SearchableSelect
                    compact
                    value={scopeOfWork}
                    onChange={setScopeOfWork}
                    placeholder="Select scope of work..."
                    searchPlaceholder="Search scopes of work..."
                    options={scopeOptions.map((sc) => ({
                      value: sc.value,
                      label: sc.label,
                      badge: sc.hasSubServices ? `${sc.subServices.length} sub` : undefined
                    }))}
                  />
                </div>

                {/* Cascading Sub-Service Dropdown */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span>Sub-Service / Structure</span>
                    {availableSubServices.length > 1 ? (
                      <span className="text-[10px] text-[#D4AF37] font-semibold">
                        {availableSubServices.length} Options
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-400">Standard</span>
                    )}
                  </label>
                  <SearchableSelect
                    compact
                    value={subService}
                    onChange={setSubService}
                    disabled={availableSubServices.length <= 1}
                    placeholder="Select sub-service..."
                    searchPlaceholder="Search sub-services..."
                    options={availableSubServices.map((sub) => ({
                      value: sub,
                      label: sub
                    }))}
                  />
                </div>

                {/* Plant Capacity & Unit */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span>Plant Capacity</span>
                    <span className="text-[10px] text-gray-400">Total Size</span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0.1"
                      value={plantCapacity}
                      onChange={(e) => setPlantCapacity(e.target.value)}
                      placeholder="e.g. 18.6"
                      className="w-full text-xs py-1.5 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                    />
                    <div className="w-24 shrink-0">
                      <SearchableSelect
                        compact
                        value={capacityUnit}
                        onChange={(val) => setCapacityUnit(val as 'KW' | 'MW')}
                        searchPlaceholder="Unit..."
                        options={[
                          { value: 'KW', label: 'kWp' },
                          { value: 'MW', label: 'MWp' }
                        ]}
                        triggerClassName="font-bold"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Status & Strict Designer Selection (DIRECTIVE 2) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Initial Status
                  </label>
                  <SearchableSelect
                    compact
                    value={status}
                    onChange={setStatus}
                    placeholder="Select status..."
                    searchPlaceholder="Filter status..."
                    options={[
                      { value: 'Active', label: 'Active' },
                      { value: 'In Progress', label: 'In Progress' },
                      { value: 'Approved', label: 'Approved' },
                      { value: 'In Revision', label: 'In Revision' },
                      { value: 'Completed', label: 'Completed' }
                    ]}
                  />
                </div>

                {/* Strict Two-Group Designer Dropdown */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Assign Designer</span>
                    </span>
                    {isPartnerDesigner ? (
                      <span className="text-[10px] text-amber-500 font-bold">Executive Technical Lead</span>
                    ) : (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold">Dedicated Engineer</span>
                    )}
                  </label>
                  <SearchableSelect
                    compact
                    value={selectedDesignerKey}
                    onChange={handleDesignerChange}
                    allOptionLabel="-- Choose Technical Designer --"
                    placeholder="Select designer..."
                    searchPlaceholder="Search designer by name, ID, role..."
                    clearable
                    options={[
                      ...companyPartners.map((d) => ({
                        value: d.email,
                        label: d.name,
                        subLabel: `${d.employeeId} - ${d.role}`,
                        badge: 'Partner',
                        group: 'Company Partners (Executive & Technical Leads)'
                      })),
                      ...dedicatedDesigners.map((d) => ({
                        value: d.email,
                        label: d.name,
                        subLabel: `${d.employeeId} - ${d.role}`,
                        badge: 'Engineer',
                        group: 'Dedicated Solar PV Designers'
                      }))
                    ]}
                  />
                </div>
              </div>
            </div>

            {/* SECTION 4: Live Price Engine & Commissions */}
            <div className="p-3.5 rounded-xl bg-gradient-to-br from-amber-500/5 via-amber-500/10 to-transparent dark:from-[#D4AF37]/5 dark:via-[#D4AF37]/10 dark:to-transparent border border-[#D4AF37]/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-900 dark:text-white">
                    Price Engine & Commission Calculations
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-[#D4AF37] bg-[#D4AF37]/15 px-2.5 py-0.5 rounded-full border border-[#D4AF37]/30">
                  {pricingExplanation}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* Project Final Cost */}
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      Project Cost (Billing)
                    </span>
                    {isManualCostOverride && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsManualCostOverride(false);
                          setFinalCost(calculatedCost);
                        }}
                        className="text-[10px] text-[#D4AF37] flex items-center gap-1 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-xs text-gray-400 font-bold">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={finalCost}
                      onChange={(e) => {
                        setIsManualCostOverride(true);
                        setFinalCost(parseFloat(e.target.value) || 0);
                      }}
                      className="w-full text-sm font-bold pl-7 pr-3 py-1.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
                    <span>Engine Calculated:</span>
                    <span className="font-mono font-bold text-gray-800 dark:text-gray-200">
                      ₹{calculatedCost.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* Designer Commission */}
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      Designer Commission
                    </span>
                    {isManualDesCommOverride && (
                      <button
                        type="button"
                        onClick={() => setIsManualDesCommOverride(false)}
                        className="text-[10px] text-[#D4AF37] flex items-center gap-1 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-xs text-gray-400 font-bold">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={designerCommission}
                      onChange={(e) => {
                        setIsManualDesCommOverride(true);
                        setDesignerCommission(parseFloat(e.target.value) || 0);
                      }}
                      className="w-full text-sm font-bold pl-7 pr-3 py-1.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                    />
                  </div>
                  <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                    {desCommExplanation}
                  </div>
                </div>

                {/* Sales Commission */}
                <div className="p-3 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                      Sales Commission
                    </span>
                    {isManualSalesCommOverride && (
                      <button
                        type="button"
                        onClick={() => setIsManualSalesCommOverride(false)}
                        className="text-[10px] text-[#D4AF37] flex items-center gap-1 hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" /> Reset
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-xs text-gray-400 font-bold">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={salesCommission}
                      onChange={(e) => {
                        setIsManualSalesCommOverride(true);
                        setSalesCommission(parseFloat(e.target.value) || 0);
                      }}
                      className="w-full text-sm font-bold pl-7 pr-3 py-1.5 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                    />
                  </div>
                  <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                    {salesCommExplanation}
                  </div>
                </div>
              </div>

              {/* Bottom Net Margin Summary */}
              <div className="px-3 py-2 rounded-xl bg-white/70 dark:bg-[#121212]/70 border border-gray-200 dark:border-neutral-800 flex items-center justify-between text-xs">
                <span className="text-gray-600 dark:text-gray-400">
                  Net Company Retained:
                </span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                  ₹{Math.max(0, finalCost - (designerCommission + salesCommission)).toLocaleString('en-IN')}
                </span>
              </div>
            </div>
          </div>

          {/* Action Footer (Pinned at bottom) */}
          <div className="shrink-0 px-5 py-3 border-t border-gray-200 dark:border-[#333333] bg-gray-50/80 dark:bg-[#141414] flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-gray-300 dark:border-neutral-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-black" />
                  <span>Registering Project...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4 text-black" />
                  <span>Create & Register Project</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
