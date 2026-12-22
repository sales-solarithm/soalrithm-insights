'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  collection,
  addDoc,
  onSnapshot
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, ScopeDocument } from '@/src/config/schema';
import {
  findMatchingCapacityRow,
  calculateSlabCost,
  calculateSlabCommission,
  calculateCompoundPackagePrice,
  isZeroOrPositive,
  safeNumber,
  normalizeSubService,
  formatScopeTitleCase
} from '@/src/lib/projectUtils';
import {
  X,
  Plus,
  FolderPlus,
  Building2,
  Layers,
  Calendar,
  MapPin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  User,
  Sparkles,
  RotateCcw,
  Search,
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

// Canonical Tier options
export const CANONICAL_PRICING_TIERS = [
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
  'T7',
  'T8',
  'T7k',
  'T0 Bhimani'
];

// Helper to normalize strings for comparison
const normalizeKey = (str: any) =>
  String(str || '')
    .toLowerCase()
    .replace(/[\s\-_]+/g, '')
    .trim();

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
  onProjectCreated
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
      collection(db, 'commissionRules'),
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

  // Client Selection State (Typeahead Combobox)
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientSearchQuery, setClientSearchQuery] = useState<string>('');
  const [isClientDropdownOpen, setIsClientDropdownOpen] = useState<boolean>(false);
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

  // Combobox container ref for click-outside
  const clientComboboxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (clientComboboxRef.current && !clientComboboxRef.current.contains(e.target as Node)) {
        setIsClientDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filtered clients for Typeahead Combobox
  const filteredClients = useMemo(() => {
    const q = clientSearchQuery.toLowerCase().trim();
    if (!q) return clients;
    return clients.filter((c) => {
      const name = String(c.companyName || c.name || c.clientName || '').toLowerCase();
      const city = String(c.city || '').toLowerCase();
      const state = String(c.state || '').toLowerCase();
      const gstin = String(c.gstin || '').toLowerCase();
      const tier = String(c.pricingCategory || c.tier || '').toLowerCase();
      return name.includes(q) || city.includes(q) || state.includes(q) || gstin.includes(q) || tier.includes(q);
    });
  }, [clients, clientSearchQuery]);

  // Selected client object
  const selectedClient = useMemo(() => {
    if (!selectedClientId) return null;
    return clients.find((c) => c.id === selectedClientId) || null;
  }, [clients, selectedClientId]);

  // ============================================================================
  // DIRECTIVE 2: STRICT DESIGNER FILTERING (ZERO SALES PERSONNEL)
  // ============================================================================
  const { companyPartners, dedicatedDesigners } = useMemo(() => {
    // 1. Executive Technical Partners
    const partners: DesignerOption[] = [
      {
        employeeId: 'SDM-JS-001',
        name: 'Jay Shah',
        email: 'connect@solarithmdesign.com',
        role: 'Executive Partner & Technical Lead',
        department: 'Executive Leadership',
        isPartner: true
      },
      {
        employeeId: 'SDM-DD-002',
        name: 'Deep Davara',
        email: 'deepdavara.23@solarithmdesign.com',
        role: 'Managing Partner & Technical Director',
        department: 'Executive Leadership',
        isPartner: true
      }
    ];

    // 2. Canonical Dedicated Solar PV Designers
    const designersMap = new Map<string, DesignerOption>();
    const canonicalDesignersList: DesignerOption[] = [
      {
        employeeId: 'SOL-EMP-003',
        name: 'Kaushil Parmar',
        email: 'kaushilparmar.04@solarithmdesign.com',
        role: 'Senior Solar PV Design Engineer',
        department: 'Engineering',
        isPartner: false
      },
      {
        employeeId: 'SOL-EMP-004',
        name: 'Om Sheladiya',
        email: 'sheladiyaom.08@solarithmdesign.com',
        role: 'Solar PV Design Engineer',
        department: 'Engineering',
        isPartner: false
      },
      {
        employeeId: 'SOL-EMP-005',
        name: 'Pratham Solanke',
        email: 'prathamsolanke.05@solarithmdesign.com',
        role: 'Solar PV Design Engineer',
        department: 'Engineering',
        isPartner: false
      }
    ];

    canonicalDesignersList.forEach((d) => {
      designersMap.set(d.email.toLowerCase().trim(), d);
    });

    // 3. Strict exclusion set: NEVER allow sales, marketing, estimation, or accounts personnel
    const EXCLUDED_EMAILS = new Set([
      'hastisavani.07@solarithmdesign.com',
      'krinadhami.11@solarithmdesign.com',
      'krinalbodra.12@solarithmdesign.com'
    ]);

    // 4. Safely include any other genuine technical design engineers from users/employees
    users.forEach((u) => {
      const email = String(u.email || '').toLowerCase().trim();
      const name = String(u.name || '').toLowerCase().trim();
      const role = String(u.role || u.designation || '').toLowerCase();
      const dept = String(u.department || '').toLowerCase();

      if (!email || EXCLUDED_EMAILS.has(email)) return;
      if (name.includes('hasti') || name.includes('krina') || name.includes('krinal')) return;

      // Exclude non-engineering roles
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

      // Must strictly be in Design / Engineering
      const isDesign = dept.includes('design') || dept.includes('engineering') || role.includes('designer');
      const isPartner = name.includes('jay shah') || name.includes('deep davara') || email.includes('connect@') || email.includes('deepdavara');

      if (isPartner) return; // Already in partners array

      if (isDesign && !designersMap.has(email)) {
        designersMap.set(email, {
          employeeId: u.employeeId || u.empId || `SOL-EMP-${designersMap.size + 3}`,
          name: u.name || email.split('@')[0],
          email: email,
          role: u.designation || u.role || 'Design Engineer',
          department: u.department || 'Engineering',
          isPartner: false
        });
      }
    });

    return {
      companyPartners: partners,
      dedicatedDesigners: Array.from(designersMap.values()).sort((a, b) => a.name.localeCompare(b.name))
    };
  }, [users]);

  // Sales Representatives list
  const salesRepresentatives = useMemo(() => {
    const list: { name: string; email: string }[] = [];
    const seen = new Set<string>();

    // Partners can act as sales authorities
    companyPartners.forEach((p) => {
      if (!seen.has(p.email.toLowerCase())) {
        seen.add(p.email.toLowerCase());
        list.push({ name: `${p.name} (Partner)`, email: p.email });
      }
    });

    // Add sales personnel from users
    users.forEach((u) => {
      const email = String(u.email || '').toLowerCase().trim();
      if (!email || seen.has(email)) return;
      const dept = String(u.department || '').toLowerCase();
      const role = String(u.role || '').toLowerCase();
      if (
        dept.includes('sales') ||
        role.includes('sales') ||
        dept.includes('business') ||
        email.includes('hasti') ||
        email.includes('krina') ||
        email.includes('krinal')
      ) {
        seen.add(email);
        list.push({ name: u.name || email, email: email });
      }
    });

    return list;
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

  // Reset form on open
  useEffect(() => {
    if (isOpen) {
      setProjectNumber(suggestedNumber);
      setProjectName('');
      setProjectDate(new Date().toISOString().split('T')[0]);
      setStatus('Active');
      setSelectedClientId('');
      setClientSearchQuery('');
      setIsClientDropdownOpen(false);
      setClientName('');
      setPricingCategory('T1');
      setLocation('Gujarat');

      const initialScope = scopeOptions[0]?.value || 'Detailed Engineering';
      setScopeOfWork(initialScope);
      const initialScopeConfig = scopeOptions.find((opt) => normalizeKey(opt.value) === normalizeKey(initialScope));
      const initialSubs = (initialScopeConfig && initialScopeConfig.hasSubServices && initialScopeConfig.subServices.length > 0)
        ? initialScopeConfig.subServices
        : ['Standard'];
      setSubService(initialSubs[0] || 'Standard');

      setPlantCapacity('50');
      setCapacityUnit('KW');

      // Default designer to Kaushil Parmar or first dedicated designer
      const defaultDesigner = dedicatedDesigners[0] || companyPartners[0];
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
    }
  }, [isOpen, suggestedNumber, scopeOptions, dedicatedDesigners, companyPartners]);

  // ============================================================================
  // DIRECTIVE 3: TYPEAHEAD CLIENT SELECTION & AUTO-BINDING
  // ============================================================================
  const handleSelectClient = (c: any) => {
    setSelectedClientId(c.id);
    const cName = c.companyName || c.name || c.clientName || '';
    setClientName(cName);
    setPricingCategory(c.pricingCategory || c.tier || 'T1');

    if (c.city || c.state) {
      setLocation([c.city, c.state].filter(Boolean).join(', '));
    }

    const salesEmail = c.assignedSales || c.salesPersonEmail || c.salesPerson || c.salesRep || '';
    if (salesEmail) {
      setSalesPersonEmail(salesEmail);
      const matchedSales = salesRepresentatives.find((s) => s.email.toLowerCase() === salesEmail.toLowerCase());
      setSalesPersonName(matchedSales?.name || salesEmail.split('@')[0]);
    }

    setIsClientDropdownOpen(false);
    setClientSearchQuery('');
  };

  const handleClearClient = () => {
    setSelectedClientId('');
    setClientName('');
    setClientSearchQuery('');
    setIsClientDropdownOpen(true);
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
      setDesignerCommission(0);
      setSalesCommission(0);
      return;
    }

    const normTier = normalizeKey(pricingCategory);
    const normScope = normalizeKey(scopeOfWork);
    const normSub = normalizeSubService(subService);

    // 1. PROJECT COST CALCULATION
    let computedCost = 0;
    let costDesc = '';

    // Look for exact tier + scope + subService in activePricingRules
    let matchedRule = activePricingRules.find((r: any) => {
      const rTier = normalizeKey(r.category || r.pricingCategory || r.tier || '');
      const rScope = normalizeKey(r.scope || r.scopeOfWork || r.scopeName || r.name || '');
      const rSub = normalizeSubService(r.subService || r.service || 'standard');
      return rTier === normTier && rScope === normScope && (rSub === normSub || rSub === 'standard');
    });

    if (!matchedRule) {
      matchedRule = activePricingRules.find((r: any) => {
        const rTier = normalizeKey(r.category || r.pricingCategory || r.tier || '');
        const rScope = normalizeKey(r.scope || r.scopeOfWork || r.scopeName || r.name || '');
        return rTier === normTier && rScope === normScope;
      });
    }

    if (!matchedRule) {
      matchedRule = activePricingRules.find((r: any) => {
        const rScope = normalizeKey(r.scope || r.scopeOfWork || r.scopeName || r.name || '');
        return rScope === normScope;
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
    if (computedCost === 0 && normScope.includes('pipe') && normTier.includes('t7k')) {
      computedCost = 5 * capacityInKw;
      costDesc = `T7k Pipe Calculation Standard: ₹5/kWp (₹${computedCost})`;
    }

    computedCost = Math.round(computedCost * 100) / 100;
    setCalculatedCost(computedCost);
    setPricingExplanation(costDesc || `Default standard rate: ₹${computedCost}`);

    if (!isManualCostOverride) {
      setFinalCost(computedCost);
    }

    // 2. DESIGNER COMMISSION CALCULATION
    const currentBaseCost = isManualCostOverride ? finalCost : computedCost;
    let computedDesComm = 0;
    let desDesc = '';

    const desRule = activeCommissionRules.find((cr: any) => {
      const rRole = String(cr.role || '').toLowerCase().trim();
      const rScope = normalizeKey(cr.scope || cr.scopeOfWork || cr.serviceName || '');
      const rSub = normalizeSubService(cr.subService || 'standard');
      return rRole === 'designer' && rScope === normScope && (rSub === normSub || rSub === 'standard');
    }) || activeCommissionRules.find((cr: any) => {
      const rRole = String(cr.role || '').toLowerCase().trim();
      const rScope = normalizeKey(cr.scope || cr.scopeOfWork || cr.serviceName || '');
      return rRole === 'designer' && rScope === normScope;
    });

    if (desRule) {
      const rows = desRule.capacityRows || desRule.slabs;
      if (Array.isArray(rows) && rows.length > 0) {
        const row = findMatchingCapacityRow(rows, capacityInKw);
        if (row) {
          const maxCap = isZeroOrPositive(desRule.maxCommission) ? Number(desRule.maxCommission) : 3000;
          const minFloor = isZeroOrPositive(desRule.basePrice || desRule.minCommission) ? Number(desRule.basePrice || desRule.minCommission) : 0;
          computedDesComm = calculateSlabCommission(row, capacityInKw, maxCap, minFloor);
          desDesc = `Commission Rule Slab: ₹${computedDesComm}`;
        }
      } else {
        const base = desRule.price ?? desRule.basePrice ?? desRule.amount;
        if (isZeroOrPositive(base)) {
          const maxCap = isZeroOrPositive(desRule.maxCommission) ? Number(desRule.maxCommission) : 3000;
          computedDesComm = maxCap > 0 ? Math.min(Number(base), maxCap) : Number(base);
          desDesc = `Fixed Commission Rule: ₹${computedDesComm}`;
        }
      }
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
    let computedSalesComm = 0;
    let salesDesc = '';

    const salesRule = activeCommissionRules.find((cr: any) => {
      const rRole = String(cr.role || '').toLowerCase().trim();
      const rScope = normalizeKey(cr.scope || cr.scopeOfWork || cr.serviceName || '');
      const rSub = normalizeSubService(cr.subService || 'standard');
      return rRole === 'sales' && rScope === normScope && (rSub === normSub || rSub === 'standard');
    }) || activeCommissionRules.find((cr: any) => {
      const rRole = String(cr.role || '').toLowerCase().trim();
      const rScope = normalizeKey(cr.scope || cr.scopeOfWork || cr.serviceName || '');
      return rRole === 'sales' && rScope === normScope;
    });

    if (salesRule) {
      const rows = salesRule.capacityRows || salesRule.slabs;
      if (Array.isArray(rows) && rows.length > 0) {
        const row = findMatchingCapacityRow(rows, capacityInKw);
        if (row) {
          const maxCap = isZeroOrPositive(salesRule.maxCommission) ? Number(salesRule.maxCommission) : 3000;
          const minFloor = isZeroOrPositive(salesRule.basePrice || salesRule.minCommission) ? Number(salesRule.basePrice || salesRule.minCommission) : 0;
          computedSalesComm = calculateSlabCommission(row, capacityInKw, maxCap, minFloor);
          salesDesc = `Sales Commission Slab: ₹${computedSalesComm}`;
        }
      } else {
        const base = salesRule.price ?? salesRule.basePrice ?? salesRule.amount;
        if (isZeroOrPositive(base)) {
          const maxCap = isZeroOrPositive(salesRule.maxCommission) ? Number(salesRule.maxCommission) : 3000;
          computedSalesComm = maxCap > 0 ? Math.min(Number(base), maxCap) : Number(base);
          salesDesc = `Fixed Sales Rule: ₹${computedSalesComm}`;
        }
      }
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
    isManualSalesCommOverride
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

    setSubmitting(true);

    try {
      const finalCostVal = safeNumber(finalCost, 0);
      const calculatedCostVal = safeNumber(calculatedCost, 0);
      const designerCommVal = safeNumber(designerCommission, 0);
      const salesCommVal = safeNumber(salesCommission, 0);
      const totalCommVal = designerCommVal + salesCommVal;

      const pNumber = projectNumber.trim() || suggestedNumber;
      const finalDate = projectDate || new Date().toISOString().split('T')[0];

      // Assemble Canonical Project Document Payload
      const newProjectPayload: Record<string, any> = {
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
        pricingCategory: pricingCategory || 'T1',
        tier: pricingCategory || 'T1',
        scopeOfWork: scopeOfWork,
        scope: scopeOfWork,
        subService: subService || 'Standard',
        plantCapacity: numCap,
        systemCapacity: numCap,
        capacity: numCap,
        capacityUnit: capacityUnit,
        location: location.trim() || 'Gujarat',
        projectDate: finalDate,
        date: finalDate,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: status || 'Active',
        paymentStatus: 'pending',

        // Designer Assignment
        assignedDesigner: designerName || '',
        designerName: designerName || '',
        designerEmail: designerEmail || '',
        designerId: designerId || '',
        isPartnerDesigner: isPartnerDesigner,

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
        isCostLocked: isManualCostOverride,
        isManualCostOverride: isManualCostOverride,
        costOverride: isManualCostOverride,

        // Commissions
        designerCommission: designerCommVal,
        designerFee: designerCommVal,
        salesCommission: salesCommVal,
        commission: salesCommVal,
        totalCommission: totalCommVal,
        totalCommissionExpense: totalCommVal,
        isCommissionLocked: isManualDesCommOverride || isManualSalesCommOverride,

        financials: {
          costOfProject: finalCostVal,
          designerCommission: designerCommVal,
          salesCommission: salesCommVal,
          totalCommissionExpense: totalCommVal,
          remainingBalance: finalCostVal - totalCommVal
        }
      };

      // Write directly to Firestore /projects
      const docRef = await addDoc(collection(db, COLLECTIONS.PROJECTS), newProjectPayload);

      const createdProjectWithId = {
        id: docRef.id,
        ...newProjectPayload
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
      <div 
        className="relative w-full max-w-4xl bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#333333] rounded-2xl shadow-2xl overflow-hidden my-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-gray-50 via-white to-gray-50 dark:from-[#222222] dark:via-[#1E1E1E] dark:to-[#222222] border-b border-gray-200 dark:border-[#333333] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 shadow-sm">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">Create New Project</h2>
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
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-lg hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-400">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          {/* SECTION 1: Identification & General Info */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {/* Project Number */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                <span>Project Number</span>
                <span className="text-gray-400 font-normal text-[11px]">(Auto)</span>
              </label>
              <input
                type="text"
                value={projectNumber}
                onChange={(e) => setProjectNumber(e.target.value)}
                placeholder="e.g. SOL-2026-001"
                className="w-full text-xs font-mono py-2 px-3 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
              />
            </div>

            {/* Project Name / Title */}
            <div className="space-y-1.5 md:col-span-2">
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
                className="w-full text-xs py-2 px-3 bg-white dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
              />
            </div>

            {/* Project Date */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Project Date</span>
              </label>
              <input
                type="date"
                value={projectDate}
                onChange={(e) => setProjectDate(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-white dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
              />
            </div>
          </div>

          {/* SECTION 2: Client & Commercial Tier (DIRECTIVE 3: Searchable Combobox) */}
          <div className="p-4 rounded-xl bg-gray-50/70 dark:bg-[#141414] border border-gray-200 dark:border-neutral-800 space-y-4">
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

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Client Combobox / Typeahead */}
              <div className="space-y-1.5 md:col-span-1" ref={clientComboboxRef}>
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

                {selectedClient ? (
                  // Selected Client Pill Card
                  <div className="flex items-center justify-between p-2 rounded-xl bg-amber-500/10 border border-[#D4AF37]/40 text-xs min-h-[38px]">
                    <div className="truncate pr-2">
                      <div className="font-bold text-gray-900 dark:text-white truncate">
                        {clientName}
                      </div>
                      <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                        {location || 'Gujarat'} • Tier: {pricingCategory}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearClient}
                      className="px-2 py-1 rounded-lg text-[10px] font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-neutral-700 flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
                      title="Clear Selection and search another client"
                    >
                      <X className="w-3 h-3 text-gray-500" />
                      <span>Change</span>
                    </button>
                  </div>
                ) : (
                  // Search Input with Typeahead Dropdown
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-3 pointer-events-none" />
                      <input
                        type="text"
                        value={clientSearchQuery}
                        onChange={(e) => {
                          setClientSearchQuery(e.target.value);
                          setIsClientDropdownOpen(true);
                        }}
                        onFocus={() => setIsClientDropdownOpen(true)}
                        placeholder="Search client (e.g. Som, Kot)..."
                        className="w-full text-xs py-2 pl-8 pr-7 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37] text-gray-900 dark:text-gray-100"
                      />
                      {clientSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setClientSearchQuery('')}
                          className="absolute right-2.5 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {isClientDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 max-h-60 overflow-y-auto rounded-xl bg-white dark:bg-[#1E1E1E] border border-gray-200 dark:border-neutral-700 shadow-2xl p-1.5 space-y-1">
                        {filteredClients.length === 0 ? (
                          <div className="p-3 text-center text-xs text-gray-400">
                            No matching clients found
                          </div>
                        ) : (
                          filteredClients.map((c) => {
                            const name = c.companyName || c.name || c.clientName || 'Unnamed';
                            const tier = c.pricingCategory || c.tier || 'T1';
                            const loc = [c.city, c.state].filter(Boolean).join(', ');
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleSelectClient(c)}
                                className="w-full text-left p-2 rounded-lg hover:bg-[#D4AF37]/10 dark:hover:bg-[#D4AF37]/15 flex items-center justify-between gap-2 transition-colors cursor-pointer group"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-gray-900 dark:text-white group-hover:text-[#D4AF37] truncate">
                                    {name}
                                  </div>
                                  <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                                    {loc || 'No city specified'}
                                    {c.gstin ? ` • ${c.gstin}` : ''}
                                  </div>
                                </div>
                                <span className="shrink-0 px-2 py-0.5 rounded text-[10px] font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                                  {tier}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Client Name (Editable / Canonical) */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Client Name (Canonical)
                </label>
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Auto-populated or custom"
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                />
              </div>

              {/* Pricing Category / Tier */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                  <span>Pricing Category / Tier</span>
                  <span className="text-[10px] text-gray-400">Controls Rate Engine</span>
                </label>
                <select
                  value={pricingCategory}
                  onChange={(e) => setPricingCategory(e.target.value)}
                  className="w-full text-xs font-bold py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                >
                  {CANONICAL_PRICING_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier} {tier === 'T7k' ? '(Special Scale - ₹5/kW Pipe)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              {/* Location */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-gray-400" />
                  <span>Site Location / State</span>
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Surat, Gujarat"
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                />
              </div>

              {/* Sales Representative */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Assigned Sales Representative</span>
                </label>
                <select
                  value={salesPersonEmail}
                  onChange={(e) => {
                    setSalesPersonEmail(e.target.value);
                    const s = salesRepresentatives.find((rep) => rep.email === e.target.value);
                    setSalesPersonName(s?.name || e.target.value.split('@')[0]);
                  }}
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                >
                  <option value="">-- Unassigned / House Lead --</option>
                  {salesRepresentatives.map((s) => (
                    <option key={s.email} value={s.email}>
                      {s.name} ({s.email})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 3: Engineering Scope & Plant Capacity (DIRECTIVE 1: Dynamic Scope & Sub-Service) */}
          <div className="p-4 rounded-xl bg-gray-50/70 dark:bg-[#141414] border border-gray-200 dark:border-neutral-800 space-y-4">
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

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Dynamic Scope Selection from /scopes */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                  <span>Scope of Work</span>
                  <span className="text-[10px] text-gray-400">
                    {scopeOptions.length} Scopes Active
                  </span>
                </label>
                <select
                  value={scopeOfWork}
                  onChange={(e) => setScopeOfWork(e.target.value)}
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                >
                  {scopeOptions.map((sc) => (
                    <option key={sc.id} value={sc.value}>
                      {sc.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Cascading Sub-Service Dropdown */}
              <div className="space-y-1.5">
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
                <select
                  value={subService}
                  onChange={(e) => setSubService(e.target.value)}
                  disabled={availableSubServices.length <= 1}
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
                >
                  {availableSubServices.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>

              {/* Plant Capacity & Unit */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 flex items-center justify-between">
                  <span>Plant Capacity</span>
                  <span className="text-[10px] text-gray-400">Total System Size</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.1"
                    value={plantCapacity}
                    onChange={(e) => setPlantCapacity(e.target.value)}
                    placeholder="e.g. 18.6"
                    className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                  />
                  <select
                    value={capacityUnit}
                    onChange={(e) => setCapacityUnit(e.target.value as 'KW' | 'MW')}
                    className="w-20 text-xs font-bold py-2 px-2 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                  >
                    <option value="KW">kWp</option>
                    <option value="MW">MWp</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Status & Strict Designer Selection (DIRECTIVE 2) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                  Initial Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                >
                  <option value="Active">Active</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Approved">Approved</option>
                  <option value="In Revision">In Revision</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>

              {/* Strict Two-Group Designer Dropdown */}
              <div className="space-y-1.5">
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
                <select
                  value={selectedDesignerKey}
                  onChange={(e) => handleDesignerChange(e.target.value)}
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-[#1E1E1E] border border-gray-300 dark:border-neutral-700 rounded-xl focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 cursor-pointer"
                >
                  <option value="">-- Choose Technical Designer --</option>
                  <optgroup label="Company Partners (Executive & Technical Leads)">
                    {companyPartners.map((d) => (
                      <option key={d.email} value={d.email}>
                        ★ {d.name} ({d.employeeId} - {d.role})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Dedicated Solar PV Designers">
                    {dedicatedDesigners.map((d) => (
                      <option key={d.email} value={d.email}>
                        {d.name} ({d.employeeId} - {d.role})
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>
          </div>

          {/* SECTION 4: Live Price Engine & Commissions */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/5 via-amber-500/10 to-transparent dark:from-[#D4AF37]/5 dark:via-[#D4AF37]/10 dark:to-transparent border border-[#D4AF37]/30 space-y-4">
            <div className="flex items-center justify-between">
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

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Project Final Cost */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
                    Project Cost (Client Billing)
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
                  <span className="absolute left-3 top-2.5 text-xs text-gray-400 font-bold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={finalCost}
                    onChange={(e) => {
                      setIsManualCostOverride(true);
                      setFinalCost(parseFloat(e.target.value) || 0);
                    }}
                    className="w-full text-sm font-bold pl-7 pr-3 py-2 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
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
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-2">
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
                  <span className="absolute left-3 top-2.5 text-xs text-gray-400 font-bold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={designerCommission}
                    onChange={(e) => {
                      setIsManualDesCommOverride(true);
                      setDesignerCommission(parseFloat(e.target.value) || 0);
                    }}
                    className="w-full text-sm font-bold pl-7 pr-3 py-2 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                  />
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                  {desCommExplanation}
                </div>
              </div>

              {/* Sales Commission */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#181818] border border-gray-200 dark:border-neutral-700 space-y-2">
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
                  <span className="absolute left-3 top-2.5 text-xs text-gray-400 font-bold">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={salesCommission}
                    onChange={(e) => {
                      setIsManualSalesCommOverride(true);
                      setSalesCommission(parseFloat(e.target.value) || 0);
                    }}
                    className="w-full text-sm font-bold pl-7 pr-3 py-2 bg-gray-50 dark:bg-[#121212] border border-gray-300 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100"
                  />
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                  {salesCommExplanation}
                </div>
              </div>
            </div>

            {/* Bottom Net Margin Summary */}
            <div className="p-3 rounded-xl bg-white/70 dark:bg-[#121212]/70 border border-gray-200 dark:border-neutral-800 flex items-center justify-between text-xs">
              <span className="text-gray-600 dark:text-gray-400">
                Net Company Retained:
              </span>
              <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                ₹{Math.max(0, finalCost - (designerCommission + salesCommission)).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* Action Footer (DIRECTIVE 4: Single Clean Plus Icon) */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-200 dark:border-[#333333]">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-neutral-700 text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#c49f2c] text-black font-bold text-xs flex items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50"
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
