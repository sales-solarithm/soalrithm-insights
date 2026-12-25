import { jsPDF } from 'jspdf';
import {
  CompanySettings,
  defaultCompanySettings,
  getInitialCompanySettings,
  COMPANY_STORAGE_KEYS
} from './useCompanySettings';
import { safeStringIdentifier, isZeroOrPositive, parseSafeDate } from './projectUtils';
import { safeHtml2Canvas } from './pdfColorSanitizer';

/* ════════════════════════════════════════════════════════════
   1. CONSTANTS & DEFAULTS
   ════════════════════════════════════════════════════════════ */
export const STORAGE_KEYS = {
  settings: 'solarithm_settings_v2',
  companySettings: COMPANY_STORAGE_KEYS.companySettings,
  clients: 'clients',
  invoices: 'invoices'
};

export const DEFAULT_TERMS = [
  'Payment to be made within 5 days from invoice date.',
  'Client must verify and approve all drawings/specifications before execution.',
  'Design service charges are non-refundable after final delivery.',
  'Late payments may attract additional charges and delay support/revisions.',
  'Invoice covers only agreed design scope; additional revisions/documentation will be chargeable.'
];

/**
 * Non-exhaustive engineering scope presets for quick suggestions and fallbacks.
 * Valid Admin Console scopes, custom deliverables, and compound scopes (e.g., "Pre-Design + PVsyst", "Pipe Calculation")
 * are first-class strings and fully supported across invoice rows, state persistence, and PDF rendering.
 */
export const SCOPE_OPTIONS = [
  'Pre-Design',
  'Post-Design',
  'Detailed Engineering',
  'Pre-Design + PVsyst',
  'Post-Design + PVsyst',
  'Pipe Calculation',
  'SLD',
  'GA Layout',
  'CEIG Layout',
  'IFP Process',
  'Staad Report'
];

export interface InvoiceBank {
  name: string;
  acc: string;
  accName?: string;
  ifsc: string;
  upi?: string;
  branch?: string;
}

export interface InvoiceGST {
  sgst: number;
  cgst: number;
  igst: number;
}

export interface InvoiceSettings {
  companyName: string;
  tagline: string;
  gstin: string;
  phone: string;
  email: string;
  address: string;
  logo: string | null;
  signature: string | null;
  bank: InvoiceBank;
  terms: string[];
  defaultGST: InvoiceGST;
  nextInvNo: string;
  nextGstInvNo?: string;
  nextNonGstInvNo?: string;
}

export interface InvoiceClient {
  id?: string;
  name: string;
  contactPerson?: string;
  phone: string;
  gstin: string;
  email?: string;
  quotFormat?: string;
  address: string;
  createdAt?: string;
  salesPersonEmail?: string;
  salesPerson?: string;
  salesPersonName?: string;
  state?: string;
  billingState?: string;
  stateName?: string;
  city?: string;
}

export interface InvoiceRow {
  id: string;
  desc: string;
  scope: string;
  kw: number;
  charge: number;
  _sr?: number;
  projectId?: string;
}

export interface InvoiceTotals {
  subtotal: number;
  totalKW: number;
  projectCount: number;
  sgst: number;
  cgst: number;
  igst: number;
  sgstAmount?: number;
  cgstAmount?: number;
  igstAmount?: number;
  totalGST: number;
  advance: number;
  payable: number;
  tds?: number;
  tdsAmount?: number;
}

export const CANONICAL_INVOICE_STATUS = {
  PAID: 'PAID',
  PARTIALLY_PAID: 'PARTIALLY_PAID',
  PENDING: 'PENDING',
  CANCELLED: 'CANCELLED'
} as const;

export type CanonicalInvoiceStatus = typeof CANONICAL_INVOICE_STATUS[keyof typeof CANONICAL_INVOICE_STATUS];

/**
 * Normalizes any raw invoice status string strictly to canonical uppercase set.
 */
export function canonicalInvoiceStatus(status: unknown): CanonicalInvoiceStatus {
  if (typeof status !== 'string') return CANONICAL_INVOICE_STATUS.PENDING;
  const clean = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (clean === 'PAID' || clean === 'SETTLED' || clean === 'FULL') return CANONICAL_INVOICE_STATUS.PAID;
  if (clean === 'PARTIALLY_PAID' || clean === 'PARTIAL' || clean === 'PARTIALLYPAID') return CANONICAL_INVOICE_STATUS.PARTIALLY_PAID;
  if (clean === 'CANCELLED' || clean === 'CANCELED' || clean === 'REFUNDED') return CANONICAL_INVOICE_STATUS.CANCELLED;
  return CANONICAL_INVOICE_STATUS.PENDING;
}

export interface InvoiceData {
  id: string;
  _isNew?: boolean;
  isGstInvoice?: boolean;
  invNo: string;
  invDate: string;
  invDue: string;
  quotNo: string;
  status: CanonicalInvoiceStatus | string;
  amountReceived?: number;
  paymentDate?: string;
  clientId: string | null;
  client: InvoiceClient;
  rows: InvoiceRow[];
  sgst: number;
  cgst: number;
  igst: number;
  advance: number;
  bank: InvoiceBank;
  terms: string[];
  totals?: InvoiceTotals;
  invoiceType?: 'PACKAGE_RETAINER' | 'PACKAGE_RENEWAL' | 'STANDARD_KW' | string;
  packageType?: string;
  salesPersonEmail?: string;
  salesIncentiveAmount?: number;
  salesIncentiveStatus?: 'ELIGIBLE' | 'PENDING' | string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Robustly determines whether an invoice belongs to the GST Tax stream or Non-GST Commercial stream.
 */
export function isInvoiceGST(inv?: Partial<InvoiceData> | null): boolean {
  if (!inv) return true;
  if (typeof inv.isGstInvoice === 'boolean') return inv.isGstInvoice;
  const sgst = safeNum(inv.sgst);
  const cgst = safeNum(inv.cgst);
  const igst = safeNum(inv.igst);
  const totalGST = safeNum(inv.totals?.totalGST);
  if (sgst > 0 || cgst > 0 || igst > 0 || totalGST > 0) return true;
  if (inv.invNo && (inv.invNo.startsWith('BILL') || inv.invNo.includes('-NG-'))) return false;
  return false;
}

/**
 * Extracts the trailing numeric sequence from an invoice number (e.g. IN-SRD-2026-38 -> 38).
 */
export function extractInvoiceSequenceNumber(invNo?: string): number {
  if (!invNo) return 0;
  const match = String(invNo).match(/(\d+)$/);
  return match ? parseInt(match[1], 10) : 0;
}

/**
 * Strict descending date comparator for invoices.
 * 1. Primary: Invoice Date (invDate || date || createdAt) descending by calendar day.
 * 2. Secondary: Trailing numeric sequence descending (e.g. 38 > 37 > 36 > 28).
 * 3. Fallback: Creation timestamp (createdAt) descending.
 * 4. Fallback: Natural alphanumeric string comparison.
 */
export function compareInvoicesDateDesc(a: InvoiceData, b: InvoiceData): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  // 1. Primary: Calendar day start descending
  const dateA = parseSafeDate(a.invDate || (a as any).date || a.createdAt);
  const dateB = parseSafeDate(b.invDate || (b as any).date || b.createdAt);
  const dayA = dateA ? new Date(dateA.getFullYear(), dateA.getMonth(), dateA.getDate()).getTime() : 0;
  const dayB = dateB ? new Date(dateB.getFullYear(), dateB.getMonth(), dateB.getDate()).getTime() : 0;
  if (dayB !== dayA) {
    return dayB - dayA;
  }

  // 2. Secondary: Trailing numeric sequence descending (e.g. 38 sits strictly above 37, 36, 28)
  const seqA = extractInvoiceSequenceNumber(a.invNo);
  const seqB = extractInvoiceSequenceNumber(b.invNo);
  if (seqB !== seqA) {
    return seqB - seqA;
  }

  // 3. Fallback: Exact creation timestamp descending
  const createdA = parseSafeDate(a.createdAt)?.getTime() || 0;
  const createdB = parseSafeDate(b.createdAt)?.getTime() || 0;
  if (createdB !== createdA) {
    return createdB - createdA;
  }

  // 4. Fallback: Natural alphanumeric string comparison
  const noA = String(a.invNo || '').trim();
  const noB = String(b.invNo || '').trim();
  return noB.localeCompare(noA, undefined, { numeric: true, sensitivity: 'base' });
}

export function defaultSettings(): InvoiceSettings {
  const company = typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings();
  const defaultBank = company.gstBank || company.bank;
  return {
    companyName: (company.companyName || '').trim(),
    tagline: (company.tagline || '').trim(),
    gstin: safeStringIdentifier(company.gstin).toUpperCase().trim(),
    phone: (company.phone || '').trim(),
    email: (company.email || '').trim(),
    address: (company.address || '').trim(),
    logo: company.logo,
    signature: null,
    bank: {
      name: (defaultBank.name || '').trim(),
      acc: safeStringIdentifier(defaultBank.acc).trim(),
      accName: (defaultBank.accName || '').trim(),
      ifsc: safeStringIdentifier(defaultBank.ifsc).toUpperCase().trim(),
      upi: (defaultBank.upi || '').trim(),
      branch: (defaultBank.branch || '').trim()
    },
    terms: DEFAULT_TERMS.slice(),
    defaultGST: { sgst: 9, cgst: 9, igst: 0 },
    nextInvNo: 'IN-SRD-2026-38',
    nextGstInvNo: 'IN-SRD-2026-38',
    nextNonGstInvNo: 'BILL-SRD-2026-01'
  };
}

/* ════════════════════════════════════════════════════════════
   2. FORMATTING & PRECISION UTILITIES (Mandate 2 & DAT-01)
   ════════════════════════════════════════════════════════════ */

/**
 * Standard monetary rounding using currency epsilon precision.
 * Prevents floating-point rounding drift across taxable, tax, and net payable amounts.
 */
export function roundCurrency(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function safeNum(v: any): number {
  const n = parseFloat(v);
  return isNaN(n) || !isFinite(n) ? 0 : n;
}

export function fmtINR(n: number | string): string {
  const rounded = roundCurrency(safeNum(n));
  return '₹' + rounded.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtNum(n: number | string, dp = 2): string {
  return safeNum(n).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function fmtDateDisplay(isoStr?: string | null): string {
  if (!isoStr) return '—';
  const d = new Date(isoStr + 'T00:00:00');
  if (isNaN(d.getTime())) return isoStr;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getDate()).padStart(2, '0')}-${months[d.getMonth()]}-${d.getFullYear()}`;
}

export function todayISO(): string {
  const d = new Date();
  return d.toISOString().split('T')[0];
}

export function addDaysISO(isoStr: string, days: number): string {
  const d = new Date(isoStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

export function uid(prefix = 'id'): string {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
}

export function escapeHtml(str: any): string {
  if (typeof str === 'object' && str !== null) {
    str = Object.values(str).filter(Boolean).join(', ');
  }
  return String(str === undefined || str === null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeAttr(str: any): string {
  return escapeHtml(str).replace(/\n/g, '&#10;');
}

export function generateNextInvoiceNumber(current: string): string {
  const m = String(current || '').match(/^(.*?)(\d+)$/);
  if (!m) return current + '-1';
  const prefix = m[1];
  const numStr = m[2];
  const next = (parseInt(numStr, 10) + 1).toString().padStart(numStr.length, '0');
  return prefix + next;
}

export interface ClientGSTRule {
  isGujarat: boolean;
  stateCode: string;
  stateName: string;
  cgst: number;
  sgst: number;
  igst: number;
  ruleLabel: string;
}

/**
 * Directive 4: Location-Based GST Rule Engine
 * 1. Checks GSTIN first two digits (State Code 24 = Gujarat -> CGST 9% + SGST 9%, IGST 0%)
 * 2. Checks billing state / address (Gujarat -> CGST 9% + SGST 9%, Outside Gujarat -> IGST 18%)
 */
export const INDIAN_GST_STATE_MAP: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh'
};

const CITY_KEYWORD_STATE_MAP: Record<string, { stateName: string; stateCode: string }> = {
  // Gujarat
  surat: { stateName: 'Gujarat', stateCode: '24' },
  ahmedabad: { stateName: 'Gujarat', stateCode: '24' },
  vadodara: { stateName: 'Gujarat', stateCode: '24' },
  baroda: { stateName: 'Gujarat', stateCode: '24' },
  rajkot: { stateName: 'Gujarat', stateCode: '24' },
  gandhinagar: { stateName: 'Gujarat', stateCode: '24' },
  bhavnagar: { stateName: 'Gujarat', stateCode: '24' },
  jamnagar: { stateName: 'Gujarat', stateCode: '24' },
  anand: { stateName: 'Gujarat', stateCode: '24' },
  bharuch: { stateName: 'Gujarat', stateCode: '24' },
  navsari: { stateName: 'Gujarat', stateCode: '24' },
  vapi: { stateName: 'Gujarat', stateCode: '24' },
  valsad: { stateName: 'Gujarat', stateCode: '24' },
  morbi: { stateName: 'Gujarat', stateCode: '24' },
  junagadh: { stateName: 'Gujarat', stateCode: '24' },
  mehsana: { stateName: 'Gujarat', stateCode: '24' },
  gujarat: { stateName: 'Gujarat', stateCode: '24' },
  
  // Maharashtra
  mumbai: { stateName: 'Maharashtra', stateCode: '27' },
  thane: { stateName: 'Maharashtra', stateCode: '27' },
  pune: { stateName: 'Maharashtra', stateCode: '27' },
  nagpur: { stateName: 'Maharashtra', stateCode: '27' },
  nashik: { stateName: 'Maharashtra', stateCode: '27' },
  aurangabad: { stateName: 'Maharashtra', stateCode: '27' },
  sambhajinagar: { stateName: 'Maharashtra', stateCode: '27' },
  kolhapur: { stateName: 'Maharashtra', stateCode: '27' },
  solapur: { stateName: 'Maharashtra', stateCode: '27' },
  amravati: { stateName: 'Maharashtra', stateCode: '27' },
  maharashtra: { stateName: 'Maharashtra', stateCode: '27' },

  // Rajasthan
  jaipur: { stateName: 'Rajasthan', stateCode: '08' },
  jodhpur: { stateName: 'Rajasthan', stateCode: '08' },
  udaipur: { stateName: 'Rajasthan', stateCode: '08' },
  kota: { stateName: 'Rajasthan', stateCode: '08' },
  bikaner: { stateName: 'Rajasthan', stateCode: '08' },
  ajmer: { stateName: 'Rajasthan', stateCode: '08' },
  rajasthan: { stateName: 'Rajasthan', stateCode: '08' },

  // Madhya Pradesh
  indore: { stateName: 'Madhya Pradesh', stateCode: '23' },
  bhopal: { stateName: 'Madhya Pradesh', stateCode: '23' },
  gwalior: { stateName: 'Madhya Pradesh', stateCode: '23' },
  jabalpur: { stateName: 'Madhya Pradesh', stateCode: '23' },
  ujjain: { stateName: 'Madhya Pradesh', stateCode: '23' },
  madhya: { stateName: 'Madhya Pradesh', stateCode: '23' },

  // Andhra Pradesh
  vijayawada: { stateName: 'Andhra Pradesh', stateCode: '37' },
  visakhapatnam: { stateName: 'Andhra Pradesh', stateCode: '37' },
  vizag: { stateName: 'Andhra Pradesh', stateCode: '37' },
  guntur: { stateName: 'Andhra Pradesh', stateCode: '37' },
  nellore: { stateName: 'Andhra Pradesh', stateCode: '37' },
  tirupati: { stateName: 'Andhra Pradesh', stateCode: '37' },
  kurnool: { stateName: 'Andhra Pradesh', stateCode: '37' },
  kakinada: { stateName: 'Andhra Pradesh', stateCode: '37' },
  andhra: { stateName: 'Andhra Pradesh', stateCode: '37' },

  // Telangana
  hyderabad: { stateName: 'Telangana', stateCode: '36' },
  secunderabad: { stateName: 'Telangana', stateCode: '36' },
  warangal: { stateName: 'Telangana', stateCode: '36' },
  telangana: { stateName: 'Telangana', stateCode: '36' },

  // Karnataka
  bengaluru: { stateName: 'Karnataka', stateCode: '29' },
  bangalore: { stateName: 'Karnataka', stateCode: '29' },
  mysuru: { stateName: 'Karnataka', stateCode: '29' },
  mysore: { stateName: 'Karnataka', stateCode: '29' },
  hubballi: { stateName: 'Karnataka', stateCode: '29' },
  mangaluru: { stateName: 'Karnataka', stateCode: '29' },
  karnataka: { stateName: 'Karnataka', stateCode: '29' },

  // Tamil Nadu
  chennai: { stateName: 'Tamil Nadu', stateCode: '33' },
  coimbatore: { stateName: 'Tamil Nadu', stateCode: '33' },
  madurai: { stateName: 'Tamil Nadu', stateCode: '33' },
  salem: { stateName: 'Tamil Nadu', stateCode: '33' },
  tiruppur: { stateName: 'Tamil Nadu', stateCode: '33' },
  tamil: { stateName: 'Tamil Nadu', stateCode: '33' },

  // Delhi
  delhi: { stateName: 'Delhi', stateCode: '07' },

  // Haryana
  gurugram: { stateName: 'Haryana', stateCode: '06' },
  gurgaon: { stateName: 'Haryana', stateCode: '06' },
  faridabad: { stateName: 'Haryana', stateCode: '06' },
  panipat: { stateName: 'Haryana', stateCode: '06' },
  haryana: { stateName: 'Haryana', stateCode: '06' },

  // Uttar Pradesh
  noida: { stateName: 'Uttar Pradesh', stateCode: '09' },
  lucknow: { stateName: 'Uttar Pradesh', stateCode: '09' },
  kanpur: { stateName: 'Uttar Pradesh', stateCode: '09' },
  ghaziabad: { stateName: 'Uttar Pradesh', stateCode: '09' },
  varanasi: { stateName: 'Uttar Pradesh', stateCode: '09' },
  agra: { stateName: 'Uttar Pradesh', stateCode: '09' },
  prayagraj: { stateName: 'Uttar Pradesh', stateCode: '09' },
  uttar: { stateName: 'Uttar Pradesh', stateCode: '09' },

  // Punjab
  chandigarh: { stateName: 'Punjab', stateCode: '03' },
  ludhiana: { stateName: 'Punjab', stateCode: '03' },
  amritsar: { stateName: 'Punjab', stateCode: '03' },
  punjab: { stateName: 'Punjab', stateCode: '03' },

  // West Bengal
  kolkata: { stateName: 'West Bengal', stateCode: '19' },
  howrah: { stateName: 'West Bengal', stateCode: '19' },
  bengal: { stateName: 'West Bengal', stateCode: '19' },

  // Kerala
  kochi: { stateName: 'Kerala', stateCode: '32' },
  trivandrum: { stateName: 'Kerala', stateCode: '32' },
  thiruvananthapuram: { stateName: 'Kerala', stateCode: '32' },
  kerala: { stateName: 'Kerala', stateCode: '32' },

  // Goa
  goa: { stateName: 'Goa', stateCode: '30' },
  panaji: { stateName: 'Goa', stateCode: '30' }
};

/**
 * Directive 4: Location-Based GST Rule Engine with Full 37-State Code Dictionary
 * 1. Checks GSTIN first two digits (e.g. 24 = Gujarat, 27 = Maharashtra, etc.)
 * 2. Checks city / address keywords (Surat/Ahmedabad -> Gujarat, Mumbai/Pune -> Maharashtra, etc.)
 */
export function determineClientGSTRule(client: any): ClientGSTRule {
  if (!client) {
    return {
      isGujarat: true,
      stateCode: '24',
      stateName: 'Gujarat',
      cgst: 9,
      sgst: 9,
      igst: 0,
      ruleLabel: 'Gujarat (State Code 24) • Intra-State (CGST 9% + SGST 9%)'
    };
  }

  // 1. Check GSTIN first two digits against 37 Indian State Codes
  const rawGstin = String(client.gstin || client.gstNumber || client.gst || '').trim();
  const gstinMatch = rawGstin.match(/^(\d{2})/);
  if (gstinMatch) {
    const code = gstinMatch[1];
    const resolvedName = INDIAN_GST_STATE_MAP[code] || (code === '24' ? 'Gujarat' : `State Code ${code}`);
    if (code === '24') {
      return {
        isGujarat: true,
        stateCode: '24',
        stateName: 'Gujarat',
        cgst: 9,
        sgst: 9,
        igst: 0,
        ruleLabel: 'Gujarat (State Code 24) • Intra-State (CGST 9% + SGST 9%)'
      };
    } else {
      return {
        isGujarat: false,
        stateCode: code,
        stateName: resolvedName,
        cgst: 0,
        sgst: 0,
        igst: 18,
        ruleLabel: `${resolvedName} (State Code ${code}) • Inter-State (IGST 18%)`
      };
    }
  }

  // 2. Check billing state or explicit state fields
  const stateCandidate = String(
    client.state ||
    client.billingState ||
    (typeof client.billingAddress === 'object' && client.billingAddress?.state) ||
    (typeof client.address === 'object' && client.address?.state) ||
    ''
  ).trim();

  if (stateCandidate) {
    const lowerState = stateCandidate.toLowerCase();
    // Check if stateCandidate matches an Indian state name
    for (const [code, sName] of Object.entries(INDIAN_GST_STATE_MAP)) {
      if (lowerState === sName.toLowerCase() || lowerState.includes(sName.toLowerCase())) {
        const isGj = code === '24';
        return {
          isGujarat: isGj,
          stateCode: code,
          stateName: sName,
          cgst: isGj ? 9 : 0,
          sgst: isGj ? 9 : 0,
          igst: isGj ? 0 : 18,
          ruleLabel: isGj
            ? 'Gujarat (State Code 24) • Intra-State (CGST 9% + SGST 9%)'
            : `${sName} (State Code ${code}) • Inter-State (IGST 18%)`
        };
      }
    }
  }

  // 3. Fallback: scan city and address strings
  const searchScope = [
    String(client.city || ''),
    typeof client.billingAddress === 'string' ? client.billingAddress : '',
    typeof client.address === 'string' ? client.address : '',
    typeof client.fullAddress === 'string' ? client.fullAddress : '',
    typeof client.billingAddress === 'object' && client.billingAddress !== null ? Object.values(client.billingAddress).join(' ') : '',
    typeof client.address === 'object' && client.address !== null ? Object.values(client.address).join(' ') : ''
  ].join(' ').toLowerCase();

  for (const [kw, info] of Object.entries(CITY_KEYWORD_STATE_MAP)) {
    if (searchScope.includes(kw)) {
      const isGj = info.stateCode === '24';
      return {
        isGujarat: isGj,
        stateCode: info.stateCode,
        stateName: info.stateName,
        cgst: isGj ? 9 : 0,
        sgst: isGj ? 9 : 0,
        igst: isGj ? 0 : 18,
        ruleLabel: isGj
          ? 'Gujarat (State Code 24) • Intra-State (CGST 9% + SGST 9%)'
          : `${info.stateName} (State Code ${info.stateCode}) • Inter-State (IGST 18%)`
      };
    }
  }

  // 4. Default to Gujarat (Solarithm headquarters base location)
  return {
    isGujarat: true,
    stateCode: '24',
    stateName: 'Gujarat',
    cgst: 9,
    sgst: 9,
    igst: 0,
    ruleLabel: 'Gujarat (State Code 24) • Intra-State (CGST 9% + SGST 9%)'
  };
}

/**
 * Calculates invoice totals with precision currency rounding across all components.
 * Preserves explicit ₹0 advance and ₹0 charges without fallback dropping.
 */
export function calculateInvoiceTotals(
  rows: InvoiceRow[],
  sgstPct: number,
  cgstPct: number,
  igstPct: number,
  advanceAmt: number
): InvoiceTotals {
  let subtotal = 0;
  let totalKW = 0;
  let projectCount = 0;

  rows.forEach((row) => {
    const charge = isZeroOrPositive(row.charge) ? Number(row.charge) : safeNum(row.charge);
    const kw = isZeroOrPositive(row.kw) ? Number(row.kw) : safeNum(row.kw);
    subtotal += charge;
    totalKW += kw;
    if (kw > 0 || charge > 0 || (row.desc && row.desc.trim())) {
      projectCount++;
    }
  });

  subtotal = roundCurrency(subtotal);
  totalKW = roundCurrency(totalKW);

  const sgst = isZeroOrPositive(sgstPct) ? Number(sgstPct) : safeNum(sgstPct);
  const cgst = isZeroOrPositive(cgstPct) ? Number(cgstPct) : safeNum(cgstPct);
  const igst = isZeroOrPositive(igstPct) ? Number(igstPct) : safeNum(igstPct);

  const sgstAmount = roundCurrency((subtotal * sgst) / 100);
  const cgstAmount = roundCurrency((subtotal * cgst) / 100);
  const igstAmount = roundCurrency((subtotal * igst) / 100);
  const totalGST = roundCurrency(sgstAmount + cgstAmount + igstAmount);

  const advance = isZeroOrPositive(advanceAmt) ? Number(advanceAmt) : 0;
  const payable = roundCurrency(Math.max(0, subtotal + totalGST - advance));

  return {
    subtotal,
    totalKW,
    projectCount,
    sgst,
    cgst,
    igst,
    sgstAmount,
    cgstAmount,
    igstAmount,
    totalGST,
    advance,
    payable
  };
}

/* ════════════════════════════════════════════════════════════
   3. PREVIEW / PDF — SECTION RENDERERS (EXACT SOURCE PRESERVATION)
   ════════════════════════════════════════════════════════════ */
export function iconPhone(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.36 1.9.7 2.81a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0122 16.92z"/></svg>`;
}

export function iconMail(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v16H4z" opacity="0"/><path d="M22 6 12 13 2 6"/><rect x="2" y="4" width="20" height="16" rx="2"/></svg>`;
}

export function iconPin(): string {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>`;
}

export function logoFallbackSVG(): string {
  return `<svg class="pv-logo" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
    <g transform="translate(50,50)">
      <g stroke="#D4A017" stroke-width="1.5" fill="none">
        <polygon points="0,-38 8,-20 -8,-20" fill="rgba(212,160,23,0.15)" stroke="#D4A017"/>
        <polygon points="36,10 18,22 10,2" fill="rgba(212,160,23,0.15)" stroke="#D4A017" transform="rotate(45)"/>
        <polygon points="36,10 18,22 10,2" fill="rgba(212,160,23,0.12)" stroke="#C49010" transform="rotate(100)"/>
        <polygon points="0,-38 8,-20 -8,-20" fill="rgba(212,160,23,0.12)" stroke="#C49010" transform="rotate(130)"/>
        <polygon points="36,10 18,22 10,2" fill="rgba(212,160,23,0.15)" stroke="#D4A017" transform="rotate(190)"/>
        <polygon points="0,-38 8,-20 -8,-20" fill="rgba(212,160,23,0.12)" stroke="#C49010" transform="rotate(250)"/>
        <polygon points="36,10 18,22 10,2" fill="rgba(212,160,23,0.15)" stroke="#D4A017" transform="rotate(310)"/>
      </g>
      <path d="M-12,0 Q-6,-12 0,-6 Q6,0 12,6 Q6,12 0,6 Q-6,0 -12,0Z" fill="none" stroke="#F0C842" stroke-width="1.2"/>
      <circle cx="0" cy="0" r="6" fill="none" stroke="#F0C842" stroke-width="1.5"/>
    </g>
  </svg>`;
}

export function renderHeaderBand(
  data: InvoiceData,
  settings: InvoiceSettings,
  companySettingsOverride?: CompanySettings
): string {
  const company = companySettingsOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());

  const logoHtml = company.logo || settings.logo
    ? `<img class="pv-logo" src="${company.logo || settings.logo}" alt="Company logo">`
    : logoFallbackSVG();

  const companyName = (company.companyName || settings.companyName || 'Solarithm Design And Engineering').replace(/solarithhm/gi, 'Solarithm').trim();
  const tagline = (company.tagline || settings.tagline || '').trim();
  const gstinStr = safeStringIdentifier(company.gstin || settings.gstin).toUpperCase().trim();
  const panStr = safeStringIdentifier((company as any).pan || (company as any).panNumber || (settings as any).pan).toUpperCase().trim();
  const phone = (company.phone || settings.phone || '').trim();
  const email = (company.email || settings.email || '').trim();
  const address = (company.address || settings.address || '').trim();

  return `<div class="pv-header-band">
    <div class="pv-company-area">
      ${logoHtml}
      <div class="pv-company-info">
        <div class="pv-company-name">${escapeHtml(companyName)}</div>
        ${tagline ? `<div class="pv-company-tagline">${escapeHtml(tagline)}</div>` : ''}
        ${gstinStr ? `<div class="pv-company-gstin">GSTIN : ${escapeHtml(gstinStr)}</div>` : ''}
        ${panStr ? `<div class="pv-company-gstin">PAN : ${escapeHtml(panStr)}</div>` : ''}
      </div>
    </div>
    <div class="pv-contact-block">
      ${phone ? `<div class="pv-contact-line">${iconPhone()}<span>${escapeHtml(safeStringIdentifier(phone))}</span></div>` : ''}
      ${email ? `<div class="pv-contact-line">${iconMail()}<span>${escapeHtml(email)}</span></div>` : ''}
      ${address ? `<div class="pv-contact-line">${iconPin()}<span>${escapeHtml(address)}</span></div>` : ''}
    </div>
  </div>`;
}

export function renderMetaStrip(data: InvoiceData): string {
  const isGst = isInvoiceGST(data);
  const docTitle = isGst ? 'TAX INVOICE' : 'COMMERCIAL BILL';
  return `<div class="pv-meta-strip">
    <div class="pv-meta-title">${docTitle}</div>
    <div class="pv-meta-fields">
      <div class="pv-meta-field">
        <div class="pv-meta-field-label">${isGst ? 'Invoice No.' : 'Bill No.'}</div>
        <div class="pv-meta-field-value">${escapeHtml(data.invNo || '—')}</div>
      </div>
      <div class="pv-meta-field">
        <div class="pv-meta-field-label">${isGst ? 'Invoice Date' : 'Bill Date'}</div>
        <div class="pv-meta-field-value">${fmtDateDisplay(data.invDate)}</div>
      </div>
      <div class="pv-meta-field">
        <div class="pv-meta-field-label">Due Date</div>
        <div class="pv-meta-field-value">${fmtDateDisplay(data.invDue)}</div>
      </div>
    </div>
  </div>`;
}

export function renderClientProjectGrid(data: InvoiceData): string {
  const t = data.totals || { projectCount: 0, totalKW: 0 };
  const rawAddress = data.client?.address || '';
  const addressHtml = escapeHtml(rawAddress).replace(/\n/g, '<br/>') || '—';
  const clientGstin = safeStringIdentifier(data.client?.gstin).toUpperCase().trim();
  const clientPan = safeStringIdentifier((data.client as any)?.pan).toUpperCase().trim();
  const clientPhone = safeStringIdentifier(data.client?.phone);

  return `<div class="pv-info-grid">
    <div>
      <div class="pv-block-title">Client Details</div>
      <div class="pv-info-row"><span class="pv-label">Company Name</span><span class="pv-value">${escapeHtml(data.client?.name || '—')}</span></div>
      ${clientGstin ? `<div class="pv-info-row"><span class="pv-label">GSTIN</span><span class="pv-value">${escapeHtml(clientGstin)}</span></div>` : ''}
      ${clientPan ? `<div class="pv-info-row"><span class="pv-label">PAN</span><span class="pv-value">${escapeHtml(clientPan)}</span></div>` : ''}
      <div class="pv-address-block">
        <div class="pv-label">Billing Address</div>
        <div class="pv-value pv-address-value">${addressHtml}</div>
      </div>
      <div class="pv-info-row"><span class="pv-label">Contact No.</span><span class="pv-value">${escapeHtml(clientPhone || '—')}</span></div>
    </div>
    <div>
      <div class="pv-block-title">Project Summary</div>
      <div class="pv-summary-row">
        <div class="pv-summary-stat">
          <div class="pv-summary-stat-label">Total Projects</div>
          <div class="pv-summary-stat-value">${t.projectCount || 0}</div>
        </div>
        <div class="pv-summary-stat">
          <div class="pv-summary-stat-label">Total Capacity (kW)</div>
          <div class="pv-summary-stat-value">${fmtNum(t.totalKW || 0, 2)}</div>
        </div>
      </div>
      ${data.quotNo ? `<div class="pv-info-row" style="margin-top:1mm;"><span class="pv-label">Quotation No.</span><span class="pv-value">${escapeHtml(data.quotNo)}</span></div>` : ''}
    </div>
  </div>`;
}

export function renderTableHead(): string {
  return `<thead><tr><th>Sr.</th><th>Project Description</th><th>Scope of Work</th><th>Capacity (kW)</th><th>Charges (₹)</th></tr></thead>`;
}

export function renderTableRow(row: InvoiceRow, sr: number): string {
  return `<tr><td>${sr}</td><td>${escapeHtml(row.desc)}</td><td>${escapeHtml(row.scope)}</td><td>${fmtNum(row.kw, 2)}</td><td>${fmtINR(row.charge)}</td></tr>`;
}

export function renderContinuedNote(): string {
  return `<div class="pv-continued-note">Continued on Next Page →</div>`;
}

export function renderFooter(pageNum: number, totalPages: number, companyName?: string): string {
  const cleanComp = (companyName || '').replace(/solarithhm/gi, 'Solarithm').trim();
  const brandName = cleanComp ? escapeHtml(cleanComp.toUpperCase()) : 'SOLARITHM DESIGN AND ENGINEERING';
  const displayComp = cleanComp ? escapeHtml(cleanComp) : 'Solarithm Design And Engineering';
  return `<div class="pv-footer">
    <div class="pv-footer-text">Thank you for your trust in ${displayComp}.</div>
    <div class="pv-footer-page">Page ${pageNum} of ${totalPages}</div>
    <div class="pv-footer-brand">${brandName}</div>
  </div>`;
}

export function renderBottomSection(
  data: InvoiceData,
  settings: InvoiceSettings,
  companySettingsOverride?: CompanySettings
): string {
  const isGst = isInvoiceGST(data);
  const t = data.totals || {
    subtotal: 0,
    sgst: 0,
    cgst: 0,
    igst: 0,
    totalGST: 0,
    advance: 0,
    payable: 0,
    totalKW: 0,
    projectCount: 0
  };
  const company = companySettingsOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());

  // INVERT FALLBACK PRIORITY: Global Company Settings is authoritative Single Source of Truth
  // Select target bank according to GST / Non-GST commercial stream
  const targetCompBank = isGst
    ? (company.gstBank || company.bank)
    : (company.nonGstBank || company.bank);
  const compBank = targetCompBank || settings.bank || ({} as any);
  const dataBank = data.bank || ({} as any);
  const rawIfsc = compBank.ifsc || dataBank.ifsc || settings.bank?.ifsc || '';

  const bank = {
    name: (compBank.name || dataBank.name || settings.bank?.name || '').trim(),
    acc: safeStringIdentifier(compBank.acc || dataBank.acc || settings.bank?.acc || '').trim(),
    accName: (compBank.accName || dataBank.accName || settings.bank?.accName || '').trim(),
    ifsc: safeStringIdentifier(rawIfsc).toUpperCase().trim(),
    upi: (compBank.upi || dataBank.upi || settings.bank?.upi || '').trim(),
    branch: (compBank.branch || dataBank.branch || settings.bank?.branch || '').trim()
  };

  const companyName = (company.companyName || settings.companyName || 'Solarithm Design And Engineering').replace(/solarithhm/gi, 'Solarithm').trim();
  const subtotal = roundCurrency(t.subtotal || 0);
  const sgstAmt = roundCurrency(t.sgstAmount ?? ((subtotal * (t.sgst || 0)) / 100));
  const cgstAmt = roundCurrency(t.cgstAmount ?? ((subtotal * (t.cgst || 0)) / 100));
  const igstAmt = roundCurrency(t.igstAmount ?? ((subtotal * (t.igst || 0)) / 100));
  const totalGSTAmt = roundCurrency(t.totalGST ?? (sgstAmt + cgstAmt + igstAmt));
  const advanceAmt = roundCurrency(t.advance || 0);
  const payableAmt = roundCurrency(t.payable || 0);

  const totalsBlockTitle = isGst ? 'Tax &amp; Totals' : 'Payment Summary';

  return `<div class="pv-bottom-wrap">
    <div class="pv-bottom-grid">
      <div>
        <div class="pv-block-title">Bank Details</div>
        <div class="pv-bank-row"><span class="pv-label">Bank Name</span><span>${escapeHtml(bank.name || '—')}</span></div>
        <div class="pv-bank-row"><span class="pv-label">Account No.</span><span>${escapeHtml(bank.acc || '—')}</span></div>
        <div class="pv-bank-row"><span class="pv-label">Account Name</span><span>${escapeHtml(bank.accName || '—')}</span></div>
        <div class="pv-bank-row"><span class="pv-label">IFSC Code</span><span>${escapeHtml(bank.ifsc || '—')}</span></div>
        ${bank.upi ? `<div class="pv-bank-row"><span class="pv-label">UPI ID</span><span>${escapeHtml(bank.upi)}</span></div>` : ''}
        ${bank.branch ? `<div class="pv-bank-row"><span class="pv-label">Branch</span><span>${escapeHtml(bank.branch)}</span></div>` : ''}
      </div>
      <div>
        <div class="pv-block-title">${totalsBlockTitle}</div>
        <table class="pv-totals-table">
          <tr><td>Subtotal</td><td>${fmtINR(subtotal)}</td></tr>
          ${isGst ? `
            ${(t.cgst > 0 || t.sgst > 0) ? `
              <tr><td>CGST (${fmtNum(t.cgst || 0, 1)}%)</td><td>${fmtINR(cgstAmt)}</td></tr>
              <tr><td>SGST (${fmtNum(t.sgst || 0, 1)}%)</td><td>${fmtINR(sgstAmt)}</td></tr>
            ` : ''}
            ${t.igst > 0 ? `
              <tr><td>IGST (${fmtNum(t.igst || 0, 1)}%)</td><td>${fmtINR(igstAmt)}</td></tr>
            ` : ''}
            ${(t.cgst === 0 && t.sgst === 0 && t.igst === 0) ? `
              <tr><td>Total GST (0%)</td><td>${fmtINR(0)}</td></tr>
            ` : `
              <tr><td>Total GST (₹)</td><td>${fmtINR(totalGSTAmt)}</td></tr>
            `}
          ` : ''}
          <tr><td colspan="2"><div class="pv-totals-divider"></div></td></tr>
          <tr><td>Advance Payment</td><td>${fmtINR(advanceAmt)}</td></tr>
        </table>
        <div class="pv-grand-total"><div class="gl">Payable Amount</div><div class="ga">${fmtINR(payableAmt)}</div></div>
      </div>
    </div>
    <div class="pv-terms-sig-grid">
      <div>
        <div class="pv-block-title">Terms &amp; Conditions</div>
        <ul class="pv-terms-list">${(data.terms || settings.terms || []).filter((x) => x && x.trim()).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>
      </div>
      <div class="pv-sig-block">
        <div class="pv-sig-company">${escapeHtml(companyName)}</div>
        <div class="pv-sig-img-wrap" style="position:relative; display:flex; align-items:center; justify-content:center;">
          ${(company.stamp) ? `<img src="${company.stamp}" alt="Company Stamp" style="position:absolute; right:10px; max-height:48px; opacity:0.65; pointer-events:none;">` : ''}
          ${(company.signature || settings.signature) ? `<img src="${company.signature || settings.signature}" alt="Authorized signature" style="position:relative; z-index:2; max-height:40px;">` : ''}
        </div>
        <div class="pv-sig-label">${escapeHtml(company.signatoryName || 'Authorised Signatory')}</div>
        ${company.signatoryDesignation ? `<div style="font-size:7pt; color:#666; font-family:sans-serif; text-align:center;">${escapeHtml(company.signatoryDesignation)}</div>` : ''}
      </div>
    </div>
  </div>`;
}

/* ════════════════════════════════════════════════════════════
   4. PAGINATION ENGINE (EXACT SOURCE PRESERVATION)
   ════════════════════════════════════════════════════════════ */
export const PAGE_W_MM = 210;
export const PAGE_H_MM = 297;
export const PAD_LR_MM = 12;
export const PAD_TOP_MM = 10;
export const PAD_BOTTOM_MM = 4;
export const GAP_MM = 5;
export const SAFETY_MM = 4;
export const CONTENT_W_MM = PAGE_W_MM - PAD_LR_MM * 2;

export interface InvoicePageDescriptor {
  pageNum?: number;
  totalPages?: number;
  rows: InvoiceRow[];
  isFirst: boolean;
  hasBottom: boolean;
  isLastRowsPage: boolean;
  isLast?: boolean;
}

export function getMmToPx(): number {
  if (typeof document === 'undefined') return 3.7795;
  let root = document.getElementById('measure-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'measure-root';
    document.body.appendChild(root);
  }
  const probe = document.createElement('div');
  probe.style.width = '100mm';
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  root.appendChild(probe);
  const ratio = probe.getBoundingClientRect().width / 100;
  probe.remove();
  return ratio || 3.7795;
}

export function buildInvoicePages(
  data: InvoiceData,
  settings: InvoiceSettings,
  companySettingsOverride?: CompanySettings
): InvoicePageDescriptor[] {
  const globalCompany = companySettingsOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());

  if (typeof document === 'undefined') {
    return [{ rows: data.rows, isFirst: true, hasBottom: true, isLastRowsPage: true, pageNum: 1, totalPages: 1, isLast: true }];
  }

  let root = document.getElementById('measure-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'measure-root';
    document.body.appendChild(root);
  }
  root.innerHTML = '';
  const MMPX = getMmToPx();
  const mm = (v: number) => v * MMPX;

  const measDiv = document.createElement('div');
  measDiv.className = 'a4-measure';
  measDiv.style.width = CONTENT_W_MM + 'mm';
  root.appendChild(measDiv);

  function measure(html: string): number {
    measDiv.innerHTML = html;
    const h = measDiv.firstElementChild ? measDiv.firstElementChild.getBoundingClientRect().height : 0;
    measDiv.innerHTML = '';
    return h;
  }

  const headerH = measure(renderHeaderBand(data, settings, globalCompany));
  const metaH = measure(renderMetaStrip(data));
  const clientH = measure(renderClientProjectGrid(data));
  const labelH = measure(`<div class="pv-table-cont-label">Line Items</div>`);
  const contLblH = measure(`<div class="pv-table-cont-label">Line Items (Continued)</div>`);
  const theadH = measure(`<table class="pv-table">${renderTableHead()}</table>`);
  const continuedH = measure(renderContinuedNote());
  const bottomH = measure(renderBottomSection(data, settings, globalCompany));
  const footerH = measure(renderFooter(1, 1, globalCompany.companyName));

  let rowHeights: number[] = [];
  if (data.rows.length) {
    const rowsHtml = data.rows.map((r, i) => renderTableRow(r, i + 1)).join('');
    measDiv.innerHTML = `<table class="pv-table"><tbody>${rowsHtml}</tbody></table>`;
    const trs = measDiv.querySelectorAll('tbody tr');
    rowHeights = Array.from(trs).map((tr) => tr.getBoundingClientRect().height);
    measDiv.innerHTML = '';
  }

  root.removeChild(measDiv);

  const pageHpx = mm(PAGE_H_MM);
  const padTop = mm(PAD_TOP_MM);
  const padBottom = mm(PAD_BOTTOM_MM);
  const gap = mm(GAP_MM);
  const safety = mm(SAFETY_MM);

  const contentAvailable = pageHpx - footerH - padTop - padBottom - safety;
  const reserveContinued = continuedH + gap;
  const n = data.rows.length;

  const pages: InvoicePageDescriptor[] = [];
  let rowIdx = 0;

  do {
    const isFirst = pages.length === 0;
    let used = headerH + gap + metaH + gap;
    if (isFirst) used += clientH + gap;
    used += (isFirst ? labelH : contLblH) + gap;
    used += theadH;

    const pageRows: InvoiceRow[] = [];
    let pageHeight = used;

    while (rowIdx < n) {
      const rh = rowHeights[rowIdx] || 25;
      const isGlobalLastRow = rowIdx === n - 1;
      const reserve = isGlobalLastRow ? 0 : reserveContinued;
      const projected = pageHeight + rh + reserve;
      if (pageRows.length > 0 && projected > contentAvailable) break;
      pageRows.push(Object.assign({}, data.rows[rowIdx], { _sr: rowIdx + 1 }));
      pageHeight += rh;
      rowIdx++;
    }

    const isLastRowsPage = rowIdx >= n;
    let hasBottom = false;
    if (isLastRowsPage && pageHeight + bottomH + gap <= contentAvailable) {
      hasBottom = true;
    }

    pages.push({ rows: pageRows, isFirst, hasBottom, isLastRowsPage });
  } while (rowIdx < n);

  const lastPage = pages[pages.length - 1];
  if (lastPage && !lastPage.hasBottom) {
    pages.push({ rows: [], isFirst: false, hasBottom: true, isLastRowsPage: true });
  }

  const total = pages.length;
  pages.forEach((p, i) => {
    p.pageNum = i + 1;
    p.totalPages = total;
    p.isLast = i === total - 1;
  });

  return pages;
}

export function renderPageHTML(
  pageData: InvoicePageDescriptor,
  data: InvoiceData,
  settings: InvoiceSettings,
  companySettingsOverride?: CompanySettings
): string {
  const effectiveCompany = companySettingsOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());

  let inner = '';
  inner += renderHeaderBand(data, settings, effectiveCompany);
  inner += renderMetaStrip(data);
  if (pageData.isFirst) inner += renderClientProjectGrid(data);

  inner += `<div class="table-section">`;
  inner += `<div class="pv-table-cont-label">${pageData.isFirst ? 'Line Items' : 'Line Items (Continued)'}</div>`;
  inner += `<table class="pv-table">${renderTableHead()}<tbody>`;
  inner += pageData.rows.map((r) => renderTableRow(r, r._sr || 1)).join('');
  inner += `</tbody></table></div>`;

  if (!pageData.isLast) inner += renderContinuedNote();
  if (pageData.hasBottom) inner += renderBottomSection(data, settings, effectiveCompany);

  return `<div class="a4-content">${inner}</div>` + renderFooter(pageData.pageNum || 1, pageData.totalPages || 1, effectiveCompany.companyName);
}

/* ════════════════════════════════════════════════════════════
   5. PDF EXPORT ENGINE (EXACT MULTI-PAGE RASTERIZATION PRESERVATION)
   ════════════════════════════════════════════════════════════ */
export async function exportInvoicePDF(
  data: InvoiceData,
  settings: InvoiceSettings,
  onProgress?: (msg: string) => void,
  companySettingsOverride?: CompanySettings
): Promise<void> {
  if (typeof document === 'undefined') return;

  const effectiveCompany = companySettingsOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());

  const isGst = isInvoiceGST(data);
  const targetCompanyBank = isGst
    ? (effectiveCompany.gstBank || effectiveCompany.bank)
    : (effectiveCompany.nonGstBank || effectiveCompany.bank);

  const effectiveBank = {
    name: (targetCompanyBank?.name || (isGst ? settings.bank?.name : '') || data.bank?.name || '').trim(),
    acc: safeStringIdentifier(targetCompanyBank?.acc || (isGst ? settings.bank?.acc : '') || data.bank?.acc || '').trim(),
    accName: (targetCompanyBank?.accName || (isGst ? settings.bank?.accName : '') || data.bank?.accName || '').trim(),
    ifsc: safeStringIdentifier(targetCompanyBank?.ifsc || (isGst ? settings.bank?.ifsc : '') || data.bank?.ifsc || '').toUpperCase().trim(),
    upi: (targetCompanyBank?.upi || (isGst ? settings.bank?.upi : '') || data.bank?.upi || '').trim(),
    branch: (targetCompanyBank?.branch || (isGst ? settings.bank?.branch : '') || data.bank?.branch || '').trim()
  };

  const refreshedData: InvoiceData = {
    ...data,
    bank: effectiveBank
  };

  const mergedSettings: InvoiceSettings = {
    ...settings,
    companyName: (effectiveCompany.companyName || settings.companyName || '').trim(),
    tagline: (effectiveCompany.tagline || settings.tagline || '').trim(),
    gstin: safeStringIdentifier(effectiveCompany.gstin || settings.gstin).toUpperCase().trim(),
    phone: (effectiveCompany.phone || settings.phone || '').trim(),
    email: (effectiveCompany.email || settings.email || '').trim(),
    address: (effectiveCompany.address || settings.address || '').trim(),
    logo: effectiveCompany.logo || settings.logo,
    signature: effectiveCompany.signature || settings.signature,
    bank: effectiveBank
  };

  let root = document.getElementById('pdf-render-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'pdf-render-root';
    document.body.appendChild(root);
  }
  root.innerHTML = '';

  try {
    onProgress?.('Preparing pages…');
    const pageDescs = buildInvoicePages(refreshedData, mergedSettings, effectiveCompany);
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

    for (let i = 0; i < pageDescs.length; i++) {
      onProgress?.(`Rendering page ${i + 1} of ${pageDescs.length}…`);
      const p = pageDescs[i];
      const pageHtml = renderPageHTML(p, refreshedData, mergedSettings, effectiveCompany);

      const pageEl = document.createElement('div');
      pageEl.className = 'a4-page';
      pageEl.style.width = PAGE_W_MM + 'mm';
      pageEl.style.height = PAGE_H_MM + 'mm';
      pageEl.style.position = 'relative';
      pageEl.innerHTML = pageHtml;
      root.appendChild(pageEl);

      await new Promise((r) => setTimeout(r, 60));

      const canvas = await safeHtml2Canvas(pageEl, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: pageEl.scrollWidth,
        windowHeight: pageEl.scrollHeight
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, 0, PAGE_W_MM, PAGE_H_MM);

      root.removeChild(pageEl);
    }

    const invNo = data.invNo || 'Invoice';
    const client = data.client?.name || 'Client';
    const filename = `Invoice_${invNo}_${client}.pdf`.replace(/[^a-zA-Z0-9._-]+/g, '_');
    pdf.save(filename);
  } catch (err: any) {
    console.error('PDF export error:', err);
    throw err;
  } finally {
    if (root) root.innerHTML = '';
  }
}
