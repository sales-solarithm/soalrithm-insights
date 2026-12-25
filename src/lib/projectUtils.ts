/**
 * Solarithm Universe - Core Project & Financial Utilities
 * Production-grade utilities for canonical date resolution (PRJ-02),
 * 3-part Indian naming convention resolution, zero-value safety,
 * string type enforcement contracts (DAT-01), and cross-tool schema parity.
 *
 * Architectural Rule: Standalone and pure. NEVER import from app/page.tsx or UI modules.
 */

// ============================================================================
// 1. CANONICAL CONSTANTS & SCOPES (Audit ENG-01, SCH-01, SCH-04)
// ============================================================================

export const SCOPE_LABELS: Record<string, string> = {
  preDesign: 'Pre-Design',
  ceig: 'CEIG',
  ifp: 'IFP',
  pvsyst: 'PVsyst',
  detailedEngineering: 'Detailed Engineering',
  asBuilt: 'As-Built Drawings',
  statutoryApproval: 'Statutory Approvals',
  sld: 'Single Line Diagram',
  bom: 'Bill of Materials',
  peStamping: 'PE Stamping',
  interconnection: 'Interconnection Package',
  pipeCalculation: 'Pipe Calculation',
  gaLayout: 'GA Layout',
  ceiLayouts: 'CEI Layouts'
};

export { 
  resolveCompoundScope, 
  getCompoundScopeBreakdown,
  normalizeScopeForComparison,
  toCanonicalScopeDisplay
} from './taxonomyService';

/**
 * Case-insensitive and whitespace/hyphen-agnostic scope normalization key
 * e.g. "Pipe Calculation", "PIPE CALCULATION", "pipe_calculation", "pipe-calculation" -> "pipecalculation"
 */
export function normalizeScopeKey(str: any): string {
  return String(str || '')
    .toLowerCase()
    .replace(/[\s\-_]+/g, '')
    .trim();
}

/**
 * Standardized TitleCase scope formatter preserving standard acronyms (CEI, CEIG, PVsyst, SLD, GA, BOM, etc.)
 */
export function formatScopeTitleCase(str: any): string {
  const trimmed = String(str || '').trim();
  if (!trimmed) return '';

  const specialWords: Record<string, string> = {
    cei: 'CEI',
    ceig: 'CEIG',
    ifp: 'IFP',
    pvsyst: 'PVsyst',
    sld: 'SLD',
    bom: 'BOM',
    pe: 'PE',
    kw: 'kW',
    kwp: 'kWp',
    mw: 'MW',
    ga: 'GA'
  };

  const isAllUpper = trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed);

  const tokens = trimmed.split(/([\s\-_+]+)/);
  return tokens
    .map((token) => {
      if (/^[\s\-_+]+$/.test(token)) {
        return token === '_' ? ' ' : token;
      }
      const lower = token.toLowerCase();
      if (specialWords[lower]) {
        return specialWords[lower];
      }
      if (isAllUpper || token === token.toLowerCase()) {
        return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
      }
      return token.charAt(0).toUpperCase() + token.slice(1);
    })
    .join('');
}

export const MONTH_OPTIONS = [
  { value: 'all', label: 'All Months' },
  { value: '0', label: 'January' },
  { value: '1', label: 'February' },
  { value: '2', label: 'March' },
  { value: '3', label: 'April' },
  { value: '4', label: 'May' },
  { value: '5', label: 'June' },
  { value: '6', label: 'July' },
  { value: '7', label: 'August' },
  { value: '8', label: 'September' },
  { value: '9', label: 'October' },
  { value: '10', label: 'November' },
  { value: '11', label: 'December' },
] as const;

// ============================================================================
// 2. CANONICAL DATE RESOLUTION (Audit PRJ-02)
// ============================================================================

/**
 * Robust date parser supporting ISO strings, Firestore Timestamps (.toDate(), .seconds, ._seconds),
 * epoch timestamps (seconds or milliseconds), and standard Date objects without runtime exceptions.
 */
export function parseSafeDate(dateVal: any): Date | null {
  if (dateVal === null || dateVal === undefined || dateVal === '') return null;

  try {
    if (dateVal instanceof Date) {
      return isNaN(dateVal.getTime()) ? null : dateVal;
    }

    // Firestore Timestamp instance (.toDate() method)
    if (typeof dateVal?.toDate === 'function') {
      const d = dateVal.toDate();
      return isNaN(d.getTime()) ? null : d;
    }

    // Firestore Timestamp serialized representation (seconds + nanoseconds)
    if (typeof dateVal?.seconds === 'number') {
      const millis =
        dateVal.seconds * 1000 +
        (typeof dateVal.nanoseconds === 'number' ? Math.round(dateVal.nanoseconds / 1e6) : 0);
      const d = new Date(millis);
      return isNaN(d.getTime()) ? null : d;
    }

    // Internal Firestore Timestamp property (_seconds + _nanoseconds)
    if (typeof dateVal?._seconds === 'number') {
      const millis =
        dateVal._seconds * 1000 +
        (typeof dateVal._nanoseconds === 'number' ? Math.round(dateVal._nanoseconds / 1e6) : 0);
      const d = new Date(millis);
      return isNaN(d.getTime()) ? null : d;
    }

    // Numeric timestamps: second-based (< 1e11) vs millisecond-based (>= 1e11)
    if (typeof dateVal === 'number') {
      if (!Number.isFinite(dateVal)) return null;
      const d = dateVal < 1e11 ? new Date(dateVal * 1000) : new Date(dateVal);
      return isNaN(d.getTime()) ? null : d;
    }

    // String inputs (ISO strings, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, etc.)
    if (typeof dateVal === 'string') {
      const trimmed = dateVal.trim();
      if (!trimmed) return null;

      // Explicitly support DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY (with optional time)
      const dmyMatch = trimmed.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[\sT](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/);
      if (dmyMatch) {
        const day = parseInt(dmyMatch[1], 10);
        const month = parseInt(dmyMatch[2], 10) - 1;
        const year = parseInt(dmyMatch[3], 10);
        const hours = dmyMatch[4] ? parseInt(dmyMatch[4], 10) : 0;
        const mins = dmyMatch[5] ? parseInt(dmyMatch[5], 10) : 0;
        const secs = dmyMatch[6] ? parseInt(dmyMatch[6], 10) : 0;
        const d = new Date(year, month, day, hours, mins, secs);
        return isNaN(d.getTime()) ? null : d;
      }

      // Explicitly support YYYY-MM-DD, YYYY/MM/DD, or YYYY.MM.DD (with optional time)
      const ymdMatch = trimmed.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[\sT](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
      if (ymdMatch) {
        const year = parseInt(ymdMatch[1], 10);
        const month = parseInt(ymdMatch[2], 10) - 1;
        const day = parseInt(ymdMatch[3], 10);
        const hours = ymdMatch[4] ? parseInt(ymdMatch[4], 10) : 0;
        const mins = ymdMatch[5] ? parseInt(ymdMatch[5], 10) : 0;
        const secs = ymdMatch[6] ? parseInt(ymdMatch[6], 10) : 0;
        const d = new Date(year, month, day, hours, mins, secs);
        return isNaN(d.getTime()) ? null : d;
      }

      const d = new Date(trimmed);
      return isNaN(d.getTime()) ? null : d;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Standardizes project date resolution across the ecosystem per Audit PRJ-02.
 * Precedence Hierarchy:
 * 1. project.projectDate
 * 2. project.date
 * 3. project.completedDate
 * 4. project.createdAt
 * 5. Fallback to current Date
 *
 * Guaranteed to return a valid Date object.
 */
export function resolveProjectDate(project: any): Date {
  if (!project || typeof project !== 'object') {
    return new Date();
  }

  const rawCandidate =
    project.projectDate ||
    project.date ||
    project.completedDate ||
    project.createdAt ||
    project.dateCreated ||
    project.created_at ||
    project.timestamp;

  const parsed = parseSafeDate(rawCandidate);
  return parsed ?? new Date();
}

/**
 * Backward-compatible alias for resolveProjectDate returning Date | null when missing.
 * Strictly preserves existing project date: project.projectDate || project.date || project.createdAt
 */
export function getProjectDate(project: any): Date | null {
  if (!project || typeof project !== 'object') return null;
  const rawCandidate =
    project.projectDate ||
    project.date ||
    project.createdAt ||
    project.dateCreated ||
    project.created_at ||
    project.timestamp;

  return parseSafeDate(rawCandidate);
}

/**
 * Strict ISO YYYY-MM-DD formatter that safely handles Firestore Timestamps
 * (.toDate(), .seconds, ._seconds), Date objects, and strings without ever
 * leaking "[object Object]".
 */
export function formatSafeIsoDate(val: any): string {
  if (val === null || val === undefined || val === '') return '';
  try {
    if (typeof val?.toDate === 'function') {
      const d = val.toDate();
      return d instanceof Date && !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
    }
    if (typeof val?.seconds === 'number') {
      const d = new Date(val.seconds * 1000);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
    }
    if (typeof val?._seconds === 'number') {
      const d = new Date(val._seconds * 1000);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
    }
    if (val instanceof Date) {
      return !isNaN(val.getTime()) ? val.toISOString().split('T')[0] : '';
    }
    if (typeof val === 'string') {
      if (val.includes('[object Object]')) return '';
      const trimmed = val.trim();
      if (!trimmed) return '';
      if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.split('T')[0];
      const parsed = new Date(trimmed);
      return !isNaN(parsed.getTime()) ? parsed.toISOString().split('T')[0] : trimmed.split('T')[0];
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      const d = val < 1e11 ? new Date(val * 1000) : new Date(val);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * Formats dates safely for HTML inputs or tabular presentation.
 * Supports 'input' (YYYY-MM-DD), 'slash' (DD/MM/YYYY), and 'display' (DD MMM YYYY).
 */
export function formatSafeDate(
  dateVal: any,
  formatType: 'input' | 'display' | 'slash' | string = 'display'
): string {
  const d = parseSafeDate(dateVal);
  if (!d) return '';
  try {
    if (formatType === 'input' || formatType === 'YYYY-MM-DD' || formatType === 'iso-date') {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
    if (formatType === 'slash' || formatType === 'DD/MM/YYYY') {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      return `${day}/${month}/${d.getFullYear()}`;
    }
    if (formatType === 'month-year' || formatType === 'YYYY-MM') {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      return `${year}-${month}`;
    }
    // Default executive display: e.g. "12 May 2025"
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

// ============================================================================
// 3. 3-PART INDIAN NAME NORMALIZATION
// ============================================================================

/**
 * Common Indian surnames used to distinguish "Surname Firstname Fathername"
 * vs "Firstname Middle Surname" ordering in corporate rosters.
 */
const COMMON_INDIAN_SURNAMES = new Set([
  'patel', 'shah', 'mehta', 'sharma', 'verma', 'joshi', 'desai', 'trivedi',
  'parmar', 'solanki', 'solanke', 'dave', 'pandya', 'rathod', 'chauhan', 'jadeja', 'panchal',
  'modi', 'bhatt', 'gupta', 'singh', 'kumar', 'reddy', 'nair', 'iyer', 'rao',
  'agarwal', 'agrawal', 'choudhary', 'choudhury', 'jain', 'goyal', 'mishra', 'tiwari',
  'pandey', 'yadav', 'mali', 'soni', 'kulkarni', 'deshmukh', 'shinde', 'pawar',
  'jadhav', 'more', 'gaikwad', 'chavan', 'bhosale'
]);

/**
 * Patronymic suffixes commonly affixed to father's names in Gujarat, Maharashtra, and North India.
 */
const PATRONYMIC_SUFFIXES = [
  'bhai', 'kumar', 'sinh', 'lal', 'ben', 'chand', 'das', 'prasad', 'ram', 'kant', 'singh', 'rao'
];

/**
 * Preserves canonical strings from Firestore without destructive client-side reformatting.
 * Eliminates naive casing functions that corrupt technical acronyms (e.g. CEIG, IFP, PVsyst, SLD, BOM).
 * Admin Console / Firestore is the authoritative source of truth.
 */
export function toTitleCase(str: any): string {
  if (str === null || str === undefined) return '';
  if (typeof str !== 'string') {
    if (typeof str === 'number') return String(str);
    if (typeof str === 'object') {
      if (str.name) return toTitleCase(String(str.name));
      if (str.label) return toTitleCase(String(str.label));
      if (str.title) return toTitleCase(String(str.title));
      if (str.companyName) return toTitleCase(String(str.companyName));
      return '';
    }
    return String(str);
  }

  const trimmed = str.trim();
  if (!trimmed) return '';

  // If the string contains uppercase acronyms or mixed casing (e.g. CEIG, IFP, PVsyst, SLD, PE Stamping, T0 Bhimani),
  // respect the canonical string exactly as stored in Firestore without destructive reformatting.
  const hasAcronymOrMixedCase = /[A-Z]{2,}|[a-z][A-Z]/.test(trimmed);
  if (hasAcronymOrMixedCase) {
    return trimmed;
  }

  // If entirely lowercase words, capitalize initial letters without corrupting the rest
  if (trimmed === trimmed.toLowerCase()) {
    return trimmed
      .split(/\s+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  // Respect the canonical string stored in Firestore
  return trimmed;
}

/**
 * Formats full Indian name with proper title-casing and whitespace trimming.
 */
export function formatIndianName(rawName: string | undefined | null): string {
  if (!rawName) return '';
  return toTitleCase(String(rawName).trim());
}

/**
 * Strict Employee Lookup by Email / ID / UID:
 * Resolves user from live `users` / `employees` records matching email, officialWorkEmail,
 * workEmail, officialEmail, personalEmail, personalEmailAddress, authEmail, employeeId/empId, uid/authUid, or id.
 * Returns the exact stored Firestore name without email-handle guessing or hardcoded fallbacks.
 */
export function getEmployeeNameEnhanced(
  email: string | undefined | null,
  users: any[] = []
): string {
  if (!email || !String(email).trim()) return 'Unassigned';
  const rawIdentifier = String(email).trim();
  const cleanIdentifier = rawIdentifier.toLowerCase();

  const user = (users || []).find((u) => {
    if (!u) return false;
    const candidates = [
      u.email,
      u.officialWorkEmail,
      u.workEmail,
      u.officialEmail,
      u.personalEmail,
      u.personalEmailAddress,
      u.authEmail,
      u.employeeId,
      u.empId,
      u.uid,
      u.authUid,
      u.id
    ];
    return candidates.some((val) => val && String(val).trim().toLowerCase() === cleanIdentifier);
  });

  const resolvedName = user?.name || user?.displayName || user?.employeeName || user?.fullName || '';
  if (resolvedName && String(resolvedName).trim()) {
    return String(resolvedName).trim();
  }

  return rawIdentifier;
}

/**
 * 2-Part Name Formatter:
 * Takes a full Indian name and returns only Surname and Firstname (2 words),
 * stripping the patronymic third word (father's name), while preserving (Owner) tags.
 * E.g.:
 * - 'Solanke Pratham Chandrakantbhai' -> 'Solanke Pratham'
 * - 'Parmar Kaushil Chimanbhai' -> 'Parmar Kaushil'
 * - 'Davara Deep Arvindbhai' -> 'Davara Deep'
 * - 'Savani Hasti Vijaybhai' -> 'Savani Hasti'
 * - 'Jay Shah (Owner)' -> 'Jay Shah (Owner)'
 * - 'Jay Shah' -> 'Jay Shah'
 */
export function formatTwoPartName(fullName: string | undefined | null): string {
  if (!fullName) return '';
  const isOwner = /\(\s*owner\s*\)/i.test(String(fullName));
  const clean = String(fullName).replace(/\s*\(\s*owner\s*\)/gi, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  let baseName = '';
  if (parts.length <= 2) {
    baseName = toTitleCase(clean);
  } else {
    // [Surname] [Firstname] [Fathername] -> Return "Surname Firstname"
    baseName = `${toTitleCase(parts[0])} ${toTitleCase(parts[1])}`;
  }
  return isOwner ? `${baseName} (Owner)` : baseName;
}

/**
 * Indian Naming Convention Parser:
 * Resolves 3-part Indian naming formats:
 * - Format A: "Surname Firstname Fathername" -> Extracts "Firstname"
 *   (e.g., "Patel Rajesh Mukeshbhai" -> returns "Rajesh")
 * - Format B: "Firstname Fathername Surname" -> Extracts "Firstname"
 *   (e.g., "Rajesh Mukeshbhai Patel" -> returns "Rajesh")
 * Includes robust fallbacks for standard 2-part and single-part strings.
 */
export function getFirstName(fullName: string | undefined | null): string {
  if (!fullName || typeof fullName !== 'string') return '';
  const trimmed = fullName.replace(/\s*\(\s*owner\s*\)/gi, '').trim();
  if (!trimmed || trimmed === '—' || trimmed === 'N/A' || trimmed.toLowerCase() === 'unassigned') return '';

  if (trimmed.includes('@')) {
    const handle = trimmed.split('@')[0];
    const firstPart = handle.split(/[._-]/)[0];
    const clean = firstPart.replace(/\d+$/, '');
    return toTitleCase(clean || handle);
  }

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return toTitleCase(parts[0]);

  // 3-Part Name Analysis
  if (parts.length === 3) {
    const firstWord = parts[0].toLowerCase();
    const thirdWord = parts[2].toLowerCase();

    const thirdHasPatronymic = PATRONYMIC_SUFFIXES.some((sfx) => thirdWord.endsWith(sfx));
    const firstIsSurname = COMMON_INDIAN_SURNAMES.has(firstWord);

    // If 1st word is a known surname OR 3rd word has a patronymic suffix (Father's name):
    // Format is "Surname Firstname Fathername" -> Return 2nd part (Firstname)
    if (firstIsSurname || thirdHasPatronymic) {
      return toTitleCase(parts[1]);
    }

    // Default to first element for "Firstname Middle Surname"
    return toTitleCase(parts[0]);
  }

  // 2-Part Name Analysis: Check if "Surname Firstname"
  if (parts.length === 2) {
    const firstWord = parts[0].toLowerCase();
    if (COMMON_INDIAN_SURNAMES.has(firstWord)) {
      return toTitleCase(parts[1]);
    }
    return toTitleCase(parts[0]);
  }

  // Multi-part fallback (>3 parts): return first token
  return toTitleCase(parts[0]);
}

/**
 * Universal Indian name permutation matcher.
 * Matches "Sheladiya Om Mukeshbhai" <-> "Om Sheladiya" <-> "Sheladiya Om".
 * Checks exact equality, first name equality, or common token overlap.
 */
export function areIndianNamesMatching(
  nameA: string | undefined | null,
  nameB: string | undefined | null
): boolean {
  if (!nameA || !nameB) return false;
  const cleanA = String(nameA).replace(/\s*\(\s*owner\s*\)/gi, '').trim().toLowerCase();
  const cleanB = String(nameB).replace(/\s*\(\s*owner\s*\)/gi, '').trim().toLowerCase();
  if (cleanA === cleanB) return true;

  // Stripped alphanumeric
  const normA = cleanA.replace(/[^a-z0-9\s]/g, '').trim();
  const normB = cleanB.replace(/[^a-z0-9\s]/g, '').trim();
  if (normA === normB) return true;

  const tokensA = normA.split(/\s+/).filter(Boolean);
  const tokensB = normB.split(/\s+/).filter(Boolean);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  // Joined normalized comparison
  if (tokensA.join(' ') === tokensB.join(' ')) return true;

  // Extract first names using intelligent Indian naming heuristics
  const firstA = getFirstName(cleanA).toLowerCase();
  const firstB = getFirstName(cleanB).toLowerCase();

  // If first names match and both have common tokens (e.g. Om with Sheladiya)
  if (firstA && firstB && firstA === firstB) {
    const hasTokenOverlap = tokensA.some((t) => tokensB.includes(t));
    if (hasTokenOverlap) return true;
  }

  // Token intersection count
  const common = tokensA.filter((t) => tokensB.includes(t));
  if (common.length >= 2) return true;
  if ((tokensA.length === 1 || tokensB.length === 1) && common.length >= 1) return true;

  // Cross-order check: First token in A matches last token in B or vice versa
  if (
    tokensA[0] === tokensB[0] ||
    tokensA[0] === tokensB[tokensB.length - 1] ||
    tokensA[tokensA.length - 1] === tokensB[0]
  ) {
    if (common.length >= 1) return true;
  }

  return false;
}

/**
 * Detect generic, system, unassigned, or company broadcast email addresses
 * that must not appear as individual sales representatives.
 * Executive owner addresses (e.g. connect@solarithmdesign.com) are explicitly NOT generic.
 */
export function isGenericSalesEmail(emailStr: string | undefined | null): boolean {
  if (!emailStr) return true;
  const e = String(emailStr).toLowerCase().trim();
  // Executive owner emails are explicitly recognized and eligible
  if (
    e === 'connect@solarithmdesign.com' ||
    e === 'owner@solarithmdesign.com' ||
    e.startsWith('owner@') ||
    e.includes('solarithm owner')
  ) {
    return false;
  }
  if (
    e.startsWith('admin@') ||
    e.startsWith('info@') ||
    e.startsWith('support@') ||
    e.startsWith('billing@') ||
    e.startsWith('contact@') ||
    e.startsWith('noreply@') ||
    e.startsWith('no-reply@') ||
    (e.startsWith('sales@') && e.endsWith('@solarithmdesign.com'))
  ) {
    return true;
  }
  if (e === 'unassigned' || e === 'n/a' || e === 'none' || e === '—' || e === '-' || e === 'unknown') {
    return true;
  }
  return false;
}

/**
 * Detect generic or placeholder names that should not be used as sales person labels.
 */
export function isGenericSalesName(nameStr: string | undefined | null): boolean {
  if (!nameStr) return true;
  const n = String(nameStr).toLowerCase().trim();
  if (n === 'unassigned' || n === 'n/a' || n === 'none' || n === '—' || n === '-' || n === 'unknown') {
    return true;
  }
  if (n.includes('solarithm owner') || n.includes('owner')) {
    return false;
  }
  if (
    n.includes('connect') ||
    n.includes('admin') ||
    n.includes('solarithm') ||
    n.includes('support')
  ) {
    return true;
  }
  return false;
}

/**
 * Robust timestamp extraction for clients supporting createdAt (Firestore timestamp / string / Date),
 * date, timestamp, or registration epoch.
 */
export function getClientSafeTimestamp(client: any): number {
  if (!client) return 0;
  const p = parseSafeDate(client.createdAt) || parseSafeDate(client.date) || parseSafeDate(client.timestamp);
  if (p) return p.getTime();
  if (client.createdAt) {
    const t = new Date(client.createdAt).getTime();
    if (!isNaN(t)) return t;
  }
  if (client.date) {
    const t = new Date(client.date).getTime();
    if (!isNaN(t)) return t;
  }
  if (client.timestamp) {
    const t = new Date(client.timestamp).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

/**
 * Resolves a client's sales person raw string into a clean 2-part name (e.g. "Savani Hasti").
 * Returns "—" if unassigned or generic.
 */
export function resolveClientSalesName(
  rawSales: string | undefined | null,
  users: any[] = []
): string {
  if (!rawSales || isGenericSalesEmail(rawSales)) return '—';
  const resolved = formatTwoPartName(getEmployeeNameEnhanced(rawSales, users));
  if (!resolved || resolved === 'Unassigned' || resolved === 'N/A' || isGenericSalesName(resolved)) {
    return '—';
  }
  return resolved;
}

/**
 * Checks whether a client matches a sales representative's identity across all associated emails
 * (work email, personal email, auth email) and resolved Indian names.
 */
export function doesClientMatchSalesRep(
  client: any,
  repName: string,
  repEmails: string[] | Set<string>,
  users: any[] = []
): boolean {
  const rawSales = (client?.salesPersonEmail || client?.salesEmail || client?.assignedSales || client?.salesPersonName || '').trim();
  if (!rawSales || isGenericSalesEmail(rawSales)) return false;

  const rawLower = rawSales.toLowerCase();
  const emailsArr = Array.from(repEmails).map((e) => e.toLowerCase().trim());

  // 1. Direct match with associated emails (work, personal, auth email)
  if (rawLower.includes('@') && emailsArr.includes(rawLower)) {
    return true;
  }

  // 2. Resolved 2-part name comparison
  const clientSalesResolved = formatTwoPartName(getEmployeeNameEnhanced(rawSales, users));
  if (clientSalesResolved) {
    if (clientSalesResolved.toLowerCase() === repName.toLowerCase()) {
      return true;
    }
    if (areIndianNamesMatching(clientSalesResolved, repName)) {
      return true;
    }
  }

  return false;
}

export interface SalesRepSummary {
  name: string;
  emails: string[];
  clientCount: number;
}

/**
 * Compiles a deduplicated, clean list of sales representatives from registered users
 * and client assignments, resolving 2-part names, excluding generic emails, and calculating client counts.
 */
export function buildClientSalesOptions(
  clients: any[] = [],
  users: any[] = []
): SalesRepSummary[] {
  const repMap = new Map<string, { name: string; emails: Set<string>; userMatched: boolean }>();

  // 1. Scan active registered users for Sales department/role OR executive owner/partner role
  (users || []).forEach((u) => {
    if (!u) return;
    const status = String(u.status || '').toLowerCase().trim();
    if (status === 'inactive' || u.active === false) return;

    const dept = String(u.department || u.dept || '').toLowerCase();
    const role = String(u.role || u.assignedRole || '').toLowerCase();
    const desig = String(u.designation || '').toLowerCase();
    const isOwner =
      role === 'owner' ||
      desig.includes('owner') ||
      desig.includes('co-founder') ||
      desig.includes('partner');
    const isSales = dept.includes('sales') || dept.includes('business') || role.includes('sales') || desig.includes('sales') || isOwner;

    const candidateEmails: string[] = [
      u.email,
      u.officialWorkEmail,
      u.workEmail,
      u.officialEmail,
      u.personalEmail,
      u.personalEmailAddress,
      u.authEmail
    ].filter(Boolean).map((e: string) => String(e).toLowerCase().trim());

    const nonGenericEmails = candidateEmails.filter((e) => !isGenericSalesEmail(e));

    if (isSales && nonGenericEmails.length > 0) {
      const rawName = u.name || u.displayName || u.employeeName || u.fullName || getEmployeeNameEnhanced(nonGenericEmails[0], users);
      const cleanName = formatTwoPartName(rawName);

      if (cleanName && !isGenericSalesName(cleanName)) {
        const key = cleanName.toLowerCase();
        const entry = repMap.get(key) || {
          name: cleanName,
          emails: new Set<string>(),
          userMatched: true
        };
        nonGenericEmails.forEach((e) => entry.emails.add(e));
        repMap.set(key, entry);
      }
    }
  });

  // 2. Scan clients to discover assigned sales representatives
  (clients || []).forEach((c) => {
    if (!c) return;
    const rawSales = (c.salesPersonEmail || c.salesEmail || c.assignedSales || c.salesPersonName || '').trim();
    if (!rawSales || isGenericSalesEmail(rawSales)) return;

    // Resolve name from live users
    const resolvedFull = getEmployeeNameEnhanced(rawSales, users);
    const cleanName = formatTwoPartName(resolvedFull);
    if (!cleanName || isGenericSalesName(cleanName)) return;

    const key = cleanName.toLowerCase();
    const entry = repMap.get(key) || {
      name: cleanName,
      emails: new Set<string>(),
      userMatched: false
    };

    if (rawSales.includes('@') && !isGenericSalesEmail(rawSales)) {
      entry.emails.add(rawSales.toLowerCase().trim());
    }

    // Match with user in `users` to attach all associated personal/work emails
    const matchedUser = (users || []).find((u) => {
      const uEmails = [
        u.email,
        u.officialWorkEmail,
        u.workEmail,
        u.officialEmail,
        u.personalEmail,
        u.personalEmailAddress,
        u.authEmail
      ]
        .filter(Boolean)
        .map((e: string) => String(e).toLowerCase().trim());
      if (rawSales.includes('@') && uEmails.includes(rawSales.toLowerCase().trim())) {
        return true;
      }
      const uClean = formatTwoPartName(u.name || u.displayName || u.employeeName || u.fullName);
      return uClean.toLowerCase() === key || areIndianNamesMatching(uClean, cleanName);
    });

    if (matchedUser) {
      entry.userMatched = true;
      [
        matchedUser.email,
        matchedUser.officialWorkEmail,
        matchedUser.workEmail,
        matchedUser.officialEmail,
        matchedUser.personalEmail,
        matchedUser.personalEmailAddress,
        matchedUser.authEmail
      ]
        .filter(Boolean)
        .forEach((e: string) => {
          const eClean = String(e).toLowerCase().trim();
          if (!isGenericSalesEmail(eClean)) entry.emails.add(eClean);
        });
    }

    repMap.set(key, entry);
  });

  // Deduplicate entries that match via areIndianNamesMatching
  const mergedReps: { name: string; emails: Set<string>; userMatched: boolean }[] = [];
  for (const entry of repMap.values()) {
    const existing = mergedReps.find((r) =>
      r.name.toLowerCase() === entry.name.toLowerCase() ||
      areIndianNamesMatching(r.name, entry.name)
    );
    if (existing) {
      entry.emails.forEach((e) => existing.emails.add(e));
      if (entry.userMatched) existing.userMatched = true;
    } else {
      mergedReps.push(entry);
    }
  }

  // Calculate client counts and sort alphabetically
  return mergedReps
    .map((rep) => {
      const count = (clients || []).filter((c) =>
        doesClientMatchSalesRep(c, rep.name, rep.emails, users)
      ).length;
      return {
        name: rep.name,
        emails: Array.from(rep.emails),
        clientCount: count
      };
    })
    // Include all sales representatives that have clients OR are active sales dept members OR executive owners
    .filter((rep) => rep.clientCount > 0 || (users || []).some((u) => {
      const status = String(u.status || '').toLowerCase().trim();
      if (status === 'inactive' || u.active === false) return false;
      const dept = String(u.department || u.dept || '').toLowerCase();
      const role = String(u.role || u.assignedRole || '').toLowerCase();
      const desig = String(u.designation || '').toLowerCase();
      const isSales =
        dept.includes('sales') ||
        dept.includes('business') ||
        role.includes('sales') ||
        role === 'owner' ||
        desig.includes('owner') ||
        desig.includes('co-founder');
      const uName = formatTwoPartName(u.name || u.displayName || u.employeeName || u.fullName);
      return isSales && (uName.toLowerCase() === rep.name.toLowerCase() || areIndianNamesMatching(uName, rep.name));
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ============================================================================
// 4. STRING TYPE ENFORCEMENT CONTRACTS & TYPE GUARDS (Audit DAT-01)
// ============================================================================

/**
 * Sanitizes and converts numeric and arbitrary values into safe, full-width strings.
 * Prevents scientific notation (e.g., 2.32522E+11) and precision truncation on
 * 12-digit Aadhaar and 16-to-18-digit bank account numbers per Audit DAT-01.
 */
export function safeStringIdentifier(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? value.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 0 })
      : '';
  }
  return String(value).trim();
}

/**
 * Type guard verifying that a value is a non-empty string.
 */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Type guard for Permanent Account Number (PAN).
 * Strictly 10 characters: 5 uppercase letters, 4 digits, 1 uppercase letter.
 */
export function isPAN(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const clean = value.trim().toUpperCase();
  return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(clean);
}

/**
 * Type guard for Goods and Services Tax Identification Number (GSTIN).
 * Strictly 15 characters: 2 state digits, 10 PAN characters, 1 entity code, 'Z', 1 checksum character.
 */
export function isGSTIN(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const clean = value.trim().toUpperCase();
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(clean);
}

/**
 * Type guard for Indian Financial System Code (IFSC).
 * Strictly 11 characters: 4 letters, 0, 6 alphanumeric characters.
 */
export function isIFSC(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const clean = value.trim().toUpperCase();
  return /^[A-Z]{4}0[A-Z0-9]{6}$/.test(clean);
}

/**
 * Type guard for phone / mobile numbers.
 * Validates 10-to-15 digit telecommunication strings.
 */
export function isPhoneNumber(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const digitsOnly = value.replace(/[^0-9]/g, '');
  return digitsOnly.length >= 10 && digitsOnly.length <= 15;
}

/**
 * Type guard for Bank Account Numbers.
 * Validates 9-to-18 digit account numbers without scientific notation.
 */
export function isBankAccount(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const clean = value.trim();
  return /^[0-9]{9,18}$/.test(clean);
}

/**
 * Type guard for 12-digit Indian Aadhaar numbers.
 */
export function isAadhaarNumber(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const clean = value.replace(/\s+/g, '').trim();
  return /^[0-9]{12}$/.test(clean);
}

/**
 * Sanitizes PAN to uppercase alphanumeric string.
 */
export function sanitizePAN(value: unknown): string {
  return safeStringIdentifier(value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
}

/**
 * Sanitizes GSTIN to uppercase alphanumeric string.
 */
export function sanitizeGSTIN(value: unknown): string {
  return safeStringIdentifier(value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
}

/**
 * Sanitizes IFSC code to uppercase alphanumeric string.
 */
export function sanitizeIFSC(value: unknown): string {
  return safeStringIdentifier(value).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
}

/**
 * Sanitizes phone numbers, keeping leading + and digits.
 */
export function sanitizePhone(value: unknown): string {
  const str = safeStringIdentifier(value);
  const hasPlus = str.startsWith('+');
  const digits = str.replace(/[^0-9]/g, '');
  return hasPlus ? `+${digits}` : digits;
}

/**
 * Sanitizes Bank Account Numbers strictly as digit strings.
 */
export function sanitizeBankAccount(value: unknown): string {
  return safeStringIdentifier(value).replace(/[^0-9]/g, '');
}

/**
 * Sanitizes 12-digit Aadhaar Number.
 */
export function sanitizeAadhaar(value: unknown): string {
  return safeStringIdentifier(value).replace(/[^0-9]/g, '').slice(0, 12);
}

// ============================================================================
// 5. MATHEMATICAL & ZERO-VALUE SAFETY HELPERS (Audit FIN-02)
// ============================================================================

/**
 * Validates whether a value is a genuine number (including 0),
 * preventing explicit ₹0 fees, retainers, and commissions from being rejected as falsy.
 */
export function isZeroOrPositive(val: any): boolean {
  if (val === null || val === undefined || val === '') return false;
  const num = Number(val);
  return !isNaN(num) && num >= 0;
}

/**
 * Converts value to safe finite number with customizable fallback.
 */
export function safeNumber(val: any, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return isNaN(num) || !isFinite(num) ? fallback : num;
}

/**
 * Formats currency to standard Indian Rupee notation (₹).
 * Guaranteed to display ₹0 correctly when value is 0.
 */
export function formatCurrency(val: number | null | undefined): string {
  const amount = safeNumber(val, 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export const formatINR = formatCurrency;

// ============================================================================
// 6. SCOPE, PRICING & CROSS-APP SCHEMA BRIDGES (Audits SCH-01, SCH-04, ENG-02, ENG-03)
// ============================================================================

/**
 * Standardizes scope key normalization into canonical camelCase across all tools.
 * Resolves triangular mismatch (detailedEngineering vs. detailed_engineering) per Audit SCH-01/04.
 */
export function toCanonicalScopeKey(scopeName: string): string {
  if (!scopeName) return 'scope';
  const lower = scopeName.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

  const hasCeig = /\bceig\b/.test(lower);
  const hasCeiLayouts = !hasCeig && /\bcei(\s+layouts?)?\b/.test(lower);
  const hasIfp = /\bifp\b/.test(lower);
  const hasPre = /\bpre\s*design\b/.test(lower) || /\bpredesign\b/.test(lower);
  const hasPost = /\bpost\s*design\b/.test(lower) || /\bpostdesign\b/.test(lower);
  const hasPvsyst = /\bpv\s*syst\b/.test(lower);

  // 1. Explicit Compound Scopes FIRST
  if (lower.includes('+')) {
    if (hasPre && hasPvsyst && hasCeig) return 'preDesignPvsystCeigIfp';
    if (hasPost && hasPvsyst && hasCeig) return 'postDesignPvsystCeigIfp';
    if (hasPre && hasCeiLayouts && hasIfp) return 'preDesignCeiLayoutsIfpProcess';
    if (hasPre && hasCeig) return 'preDesignCeigIfp';
    if (hasPost && hasCeig) return 'postDesignCeigIfp';
    if (hasCeiLayouts && hasIfp) return 'ceiLayoutsIfpProcess';
    if (hasCeig && hasIfp) return 'ceigIfp';
    if (hasPre && hasPvsyst) return 'preDesignPvsyst';
    if (hasPost && hasPvsyst) return 'postDesignPvsyst';

    const segmentKeys = lower
      .split('+')
      .map((part) => toCanonicalScopeKey(part.trim()))
      .filter(Boolean);
    if (segmentKeys.length > 0) {
      return segmentKeys[0] + segmentKeys.slice(1).map((k) => k.charAt(0).toUpperCase() + k.slice(1)).join('');
    }
  }

  // 2. Specific Multi-word / Variant Singular Scopes
  if (hasPre && lower.includes('apartment')) return 'preDesignApartment';
  if (lower.includes('detail design package 1')) return 'detailDesignPackage1';
  if (lower.includes('detail design package 2')) return 'detailDesignPackage2Staad';

  // 3. Individual Singular Scopes
  if (hasPre) return 'preDesign';
  if (hasPost) return 'postDesign';
  if (hasPvsyst) return 'pvsyst';
  if (hasCeig) return 'ceig';
  if (hasCeiLayouts) return 'ceiLayouts';
  if (hasIfp) return 'ifp';
  if (
    lower.includes('detail design') ||
    lower.includes('detailed') ||
    lower.includes('detail engineering') ||
    lower.includes('detailed engineering') ||
    lower === 'detail'
  ) return 'detailedEngineering';
  if (lower.includes('permit')) return 'permitPackage';
  if (lower.includes('sld') || lower.includes('single line')) return 'sld';
  if (lower.includes('bom') || lower.includes('bill of materials')) return 'bom';
  if (lower.includes('stamp')) return 'peStamping';
  if (lower.includes('as built') || lower.includes('asbuilt')) return 'asBuilt';
  if (lower.includes('interconnection')) return 'interconnection';
  if (lower.includes('pipe')) return 'pipeCalculation';
  if (lower.includes('ga layout') || lower === 'ga' || lower.includes('ga drawing') || lower.includes('ga drawings')) return 'gaLayout';

  const clean = lower.replace(/[^a-z0-9\s]/g, '');
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'scope';
  if (parts.length === 1) return parts[0];
  return parts[0] + parts.slice(1).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}

/**
 * Normalizes sub-service values before evaluation, treating null, undefined, and 'N/A' as equivalent.
 * Prevents base rate dropouts to ₹0 per Audits ENG-02 & ENG-03.
 */
export function normalizeSubService(val?: string | null): string {
  const clean = String(val || '').toLowerCase().trim();
  return !clean || clean === 'n/a' || clean === 'standard' ? 'standard' : clean;
}

/**
 * Canonical Invoice Status Dictionary per Audit FLW-02.
 */
export const CANONICAL_INVOICE_STATUS = {
  PENDING: 'PENDING',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
  CANCELLED: 'CANCELLED'
} as const;

export type CanonicalInvoiceStatus =
  (typeof CANONICAL_INVOICE_STATUS)[keyof typeof CANONICAL_INVOICE_STATUS];

/**
 * Normalizes any raw invoice status string strictly to uppercase canonical representation.
 */
export function normalizeInvoiceStatus(status: string | null | undefined): CanonicalInvoiceStatus {
  if (!status) return CANONICAL_INVOICE_STATUS.PENDING;
  const clean = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (clean === 'PAID' || clean === 'SETTLED' || clean === 'FULL') return CANONICAL_INVOICE_STATUS.PAID;
  if (clean === 'PARTIAL' || clean === 'PARTIALLY_PAID') return CANONICAL_INVOICE_STATUS.PARTIAL;
  if (clean === 'CANCELLED' || clean === 'REFUNDED') return CANONICAL_INVOICE_STATUS.CANCELLED;
  return CANONICAL_INVOICE_STATUS.PENDING;
}

/**
 * Generates client initials for sequence generation (Audit SCH-02 / SCH-05).
 */
export function generateClientInitials(clientName: string | undefined | null): string {
  const clean = (clientName || 'SOL')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .substring(0, 3)
    .toUpperCase();
  return clean || 'SOL';
}

/**
 * Generates canonical project sequence number: e.g. "SOL-2025-05-042".
 */
export function generateCanonicalProjectNumber(
  clientName: string,
  dateStr?: string,
  totalProjectsCount: number = 0
): string {
  const sequence = (totalProjectsCount + 1).toString().padStart(3, '0');
  const initials = generateClientInitials(clientName);
  const targetDate = dateStr ? parseSafeDate(dateStr) || new Date() : new Date();
  const year = targetDate.getFullYear();
  const month = (targetDate.getMonth() + 1).toString().padStart(2, '0');
  return `${initials}-${year}-${month}-${sequence}`;
}

// ============================================================================
// 7. AUDIT TRAIL & SCOPE UPGRADE BUILDER
// ============================================================================

/**
 * Builds upgrade record for scope, capacity, or cost modifications
 * without touching original project creation dates.
 */
export function buildUpgradeRecordIfChanged(
  originalProject: any,
  editedProject: any,
  reason?: string
) {
  const previousScope = String(originalProject?.scopeOfWork || '');
  const newScope = String(editedProject?.scopeOfWork || '');

  const previousCapacity =
    originalProject?.plantCapacity ||
    originalProject?.systemCapacity ||
    originalProject?.capacity ||
    '';
  const newCapacity =
    editedProject?.plantCapacity ||
    editedProject?.systemCapacity ||
    editedProject?.capacity ||
    '';

  const previousCost = safeNumber(originalProject?.calculatedCost ?? originalProject?.cost);
  const newCost = safeNumber(editedProject?.calculatedCost ?? editedProject?.cost);
  const costDifferential = newCost - previousCost;

  const scopeChanged = previousScope !== newScope;
  const capacityChanged = String(previousCapacity) !== String(newCapacity);
  const costChanged = costDifferential !== 0;

  if (!scopeChanged && !capacityChanged && !costChanged) {
    return null;
  }

  return {
    upgradeId: `UPG_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    upgradeDate: new Date().toISOString(),
    previousScope,
    newScope,
    previousCapacity,
    newCapacity,
    costDifferential,
    reason: reason || 'Scope/Capacity/Pricing revision',
    invoicedInPeriod: null,
    incentivePaidInSlip: null,
  };
}

// ============================================================================
// 8. ROBUST PRICING SLAB ENGINE & FRACTIONAL CAPACITY RESOLUTION (Audit REQ-04)
// ============================================================================

/**
 * Parses numeric capacity bounds (in kW) and open-ended `ABOVE` / `>` flag from a capacity slab label.
 */
export function parseCapacityRangeBounds(
  capacityRange: string,
  unit?: string
): { minKw: number; maxKw: number; isAbove: boolean; isFlat: boolean } {
  const range = String(capacityRange || '').toUpperCase().trim();
  const unitUpper = String(unit || 'KW').toUpperCase().trim();

  const hasExplicitMw = /\bMWP?\b/.test(range);
  const hasExplicitW = /\bWATTS?\b|\bWP?\b/.test(range) && !/\bKWP?\b/.test(range) && !hasExplicitMw;
  const multiplier = hasExplicitMw || (!/\bKWP?\b/.test(range) && unitUpper === 'MW')
    ? 1000
    : hasExplicitW || (!/\bKWP?\b/.test(range) && unitUpper === 'W')
      ? 0.001
      : 1;

  if (!range || range === 'ALL CAPACITIES' || range === 'FIXED' || range === 'ALL') {
    return { minKw: 0, maxKw: Infinity, isAbove: false, isFlat: true };
  }

  if (range.includes('ABOVE') || range.includes('>') || /\d+\s*\+$/.test(range)) {
    const num = parseFloat(range.replace(/[^\d.]/g, ''));
    const minVal = !isNaN(num) ? num * multiplier : 0;
    return { minKw: minVal, maxKw: Infinity, isAbove: true, isFlat: false };
  }

  if (/[-–—]/.test(range) || /\bTO\b/.test(range)) {
    const parts = range.split(/[-–—]|\bTO\b/i);
    const pMin = parseFloat((parts[0] || '').replace(/[^\d.]/g, ''));
    const pMax = parseFloat((parts[1] || '').replace(/[^\d.]/g, ''));
    const minVal = !isNaN(pMin) ? pMin * multiplier : 0;
    const maxVal = !isNaN(pMax) ? pMax * multiplier : Infinity;
    return { minKw: minVal, maxKw: maxVal, isAbove: false, isFlat: false };
  }

  if (range.includes('UP TO') || range.includes('UPTO') || range.includes('<')) {
    const num = parseFloat(range.replace(/[^\d.]/g, ''));
    return { minKw: 0, maxKw: !isNaN(num) ? num * multiplier : Infinity, isAbove: false, isFlat: false };
  }

  const single = parseFloat(range.replace(/[^\d.]/g, ''));
  if (!isNaN(single)) {
    return { minKw: 0, maxKw: single * multiplier, isAbove: false, isFlat: false };
  }

  return { minKw: 0, maxKw: Infinity, isAbove: false, isFlat: true };
}

/**
 * Sorts capacity slab rows numerically by lower bound (`minKw`) ascending,
 * with `ABOVE ...` / `>` slabs always placed last.
 */
export function sortCapacitySlabs<T extends { capacityRange?: string; range?: string; slab?: string; unit?: string }>(
  slabs: T[]
): T[] {
  if (!Array.isArray(slabs)) return [];
  return [...slabs].sort((a, b) => {
    const labelA = String(a?.capacityRange || a?.range || a?.slab || '');
    const labelB = String(b?.capacityRange || b?.range || b?.slab || '');
    const boundsA = parseCapacityRangeBounds(labelA, a?.unit);
    const boundsB = parseCapacityRangeBounds(labelB, b?.unit);

    if (boundsA.isAbove !== boundsB.isAbove) {
      return boundsA.isAbove ? 1 : -1;
    }
    if (boundsA.minKw !== boundsB.minKw) {
      return boundsA.minKw - boundsB.minKw;
    }
    return boundsA.maxKw - boundsB.maxKw;
  });
}

/**
 * Robust Capacity Slab Matcher with Fractional Boundary Support (Audit REQ-04).
 * Handles fractional capacities (e.g. 50.36 kW) falling between integer boundaries (50 kW and 51 kW).
 * Evaluates range using `<=` and `>=` bracket matching.
 * If capacity falls between discrete integer slabs, falls back to the lower base price slab rate.
 * Explicitly prevents returning fallback null / 0 when valid rows exist.
 */
export function findMatchingCapacityRow(capacityRows: any[], capacity: number): any | null {
  if (!Array.isArray(capacityRows) || capacityRows.length === 0) {
    return null;
  }

  const safeCap = Math.max(0, safeNumber(capacity));

  interface ParsedSlab {
    min: number;
    max: number;
    isAbove: boolean;
    row: any;
  }

  const parsedSlabs: ParsedSlab[] = [];

  for (const row of capacityRows) {
    if (!row) continue;
    const range = String(row.capacityRange || '').toUpperCase().trim();
    let min = 0;
    let max = Infinity;
    let isAbove = false;

    if (range.includes('-')) {
      const parts = range.split('-');
      const pMin = parseFloat(parts[0].replace(/[^\d.]/g, ''));
      const pMax = parseFloat(parts[1].replace(/[^\d.]/g, ''));
      min = !isNaN(pMin) ? pMin : 0;
      max = !isNaN(pMax) ? pMax : Infinity;
    } else if (range.includes('ABOVE') || range.includes('>')) {
      const num = parseFloat(range.replace('ABOVE', '').replace('>', '').replace(/[^\d.]/g, ''));
      min = !isNaN(num) ? num : 0;
      max = Infinity;
      isAbove = true;
    } else if (range.includes('UP TO') || range.includes('<=')) {
      const num = parseFloat(range.replace('UP TO', '').replace('<=', '').replace(/[^\d.]/g, ''));
      min = 0;
      max = !isNaN(num) ? num : Infinity;
    } else if (range.includes('<')) {
      const num = parseFloat(range.replace('<', '').replace(/[^\d.]/g, ''));
      min = 0;
      max = !isNaN(num) ? num : Infinity;
    } else {
      const num = parseFloat(range.replace(/[^\d.]/g, ''));
      if (!isNaN(num)) {
        min = 0;
        max = num;
      }
    }

    parsedSlabs.push({ min, max, isAbove, row });
  }

  if (parsedSlabs.length === 0) {
    return capacityRows[0] || null;
  }

  // 1. Direct range matching with <= and >=
  for (const slab of parsedSlabs) {
    if (slab.isAbove) {
      if (safeCap > slab.min) {
        return slab.row;
      }
    } else {
      if (safeCap >= slab.min && safeCap <= slab.max) {
        return slab.row;
      }
    }
  }

  // 2. Fractional Gap Matching: Fall back to lower base price slab
  // (e.g. for 50.36 kW between slab 0-50 and 51-200, apply 0-50 slab)
  const lowerSlabs = parsedSlabs.filter((s) => !s.isAbove && s.max <= safeCap);
  if (lowerSlabs.length > 0) {
    // Sort descending by max to pick the closest lower slab
    lowerSlabs.sort((a, b) => b.max - a.max);
    return lowerSlabs[0].row;
  }

  // Also check if safeCap is >= slab.min for any non-above slab
  const floorSlabs = parsedSlabs.filter((s) => !s.isAbove && s.min <= safeCap);
  if (floorSlabs.length > 0) {
    floorSlabs.sort((a, b) => b.min - a.min);
    return floorSlabs[0].row;
  }

  // 3. If above all defined non-above slabs, check if an 'ABOVE' slab exists
  const aboveSlab = parsedSlabs.find((s) => s.isAbove);
  if (aboveSlab) {
    return aboveSlab.row;
  }

  // 4. Default: Return the highest available slab if above, or lowest if below
  parsedSlabs.sort((a, b) => a.min - b.min);
  if (safeCap > parsedSlabs[parsedSlabs.length - 1].min) {
    return parsedSlabs[parsedSlabs.length - 1].row;
  }
  return parsedSlabs[0].row;
}

/**
 * Calculates project cost for a matched capacity row and capacity
 */
export function calculateSlabCost(row: any, capacity: number): number {
  if (!row) return 0;
  const price = Number(row.price || row.basePrice || 0);
  const type = String(row.priceType || '').toLowerCase();
  if (type.includes('kw')) {
    return price * capacity;
  }
  return price;
}

/**
 * Calculates commission for a matched capacity row and capacity with optional max cap
 */
export function calculateSlabCommission(row: any, capacity: number, maxCommission?: number, minCommission?: number): number {
  if (!row) return 0;
  const price = Number(row.price || row.basePrice || 0);
  const type = String(row.priceType || '').toLowerCase();
  let rawCommission = type.includes('kw') ? price * capacity : price;
  
  // Floor check: If small project (e.g. 3 or 8 kW) and minCommission provided, apply floor
  if (minCommission && minCommission > 0 && rawCommission < minCommission && rawCommission > 0) {
    rawCommission = minCommission;
  }

  if (maxCommission && maxCommission > 0) {
    return Math.min(rawCommission, maxCommission);
  }
  return rawCommission;
}

/**
 * Evaluates proposal compound package pricing for any scope (including multi-part packages like Pre-Design + CEIG + IFP).
 * If an exact compound rule exists in pricingRules for the client's proposal tier, it uses that rate.
 * If not, it splits the scope by '+', calculates the capacity slab price for each individual constituent scope
 * under the client's proposal tier, and sums them together.
 */
export function calculateCompoundPackagePrice(
  scopeName: string | undefined | null,
  capacity: number,
  tier: string = 'T1',
  subService: string = 'Standard',
  pricingRules: any[] = []
): number {
  if (!scopeName || !Array.isArray(pricingRules) || pricingRules.length === 0) {
    return 0;
  }

  const rawScope = String(scopeName).trim();
  const normalizedTier = String(tier || 'T1').toUpperCase().trim();
  const normalizedSub = normalizeSubService(subService);
  const canonKey = toCanonicalScopeKey(rawScope);

  // Helper to evaluate a single rule or sub-rule for given scope and capacity
  const evaluateRuleForScope = (targetScope: string): number => {
    const targetKey = toCanonicalScopeKey(targetScope);
    const targetLower = targetScope.toLowerCase().trim();

    // 1. Direct match on Tier + Canonical Key + SubService
    let matchedRule = pricingRules.find((r) => {
      const rTier = String(r.category || r.tier || 'T1').toUpperCase().trim();
      const rKey = toCanonicalScopeKey(r.scope || r.scopeOfWork || '');
      const rLower = String(r.scope || r.scopeOfWork || '').toLowerCase().trim();
      const rSub = normalizeSubService(r.subService);

      return (
        rTier === normalizedTier &&
        (rKey === targetKey || rLower === targetLower) &&
        (rSub === normalizedSub || rSub === 'standard')
      );
    });

    // 2. Direct match on Tier + Scope without subService restriction
    if (!matchedRule) {
      matchedRule = pricingRules.find((r) => {
        const rTier = String(r.category || r.tier || 'T1').toUpperCase().trim();
        const rKey = toCanonicalScopeKey(r.scope || r.scopeOfWork || '');
        const rLower = String(r.scope || r.scopeOfWork || '').toLowerCase().trim();
        return rTier === normalizedTier && (rKey === targetKey || rLower === targetLower);
      });
    }

    if (matchedRule) {
      if (Array.isArray(matchedRule.capacityRows) && matchedRule.capacityRows.length > 0) {
        const matchedRow = findMatchingCapacityRow(matchedRule.capacityRows, capacity);
        if (matchedRow) {
          return calculateSlabCost(matchedRow, capacity);
        }
      } else {
        const baseRate = safeNumber(
          matchedRule.ratePerKw ?? matchedRule.rate ?? matchedRule.pricePerKw ?? matchedRule.basePrice ?? matchedRule.price ?? 0
        );
        const priceType = String(matchedRule.priceType || '').toLowerCase();
        const isPerKw = priceType.includes('kw') || priceType === 'per kw' || priceType === 'per_kw' || matchedRule.ratePerKw !== undefined || matchedRule.pricePerKw !== undefined;
        return isPerKw ? baseRate * capacity : baseRate;
      }
    }
    return 0;
  };

  // Step 1: Check for exact composite rule
  const directPrice = evaluateRuleForScope(rawScope);
  if (directPrice > 0) {
    return directPrice;
  }

  // Step 2: If composite contains '+' and no exact rule exists, split and sum individual sub-scopes
  if (rawScope.includes('+')) {
    const subParts = rawScope.split('+').map((s) => s.trim()).filter(Boolean);
    let compositeSum = 0;
    for (const part of subParts) {
      compositeSum += evaluateRuleForScope(part);
    }
    if (compositeSum > 0) {
      return compositeSum;
    }
  }

  return 0;
}

// ============================================================================
// 12. INVOICE-PROJECT BIDIRECTIONAL SYNC & STATUS RESOLUTION (Audit REQ-05)
// ============================================================================

/**
 * Dynamically finds matching invoice(s) for a given project record.
 * Cross-references by:
 * - Direct project.invoiceId or project.invoiceNo
 * - invoice.projectId or invoice.projectIds array
 * - invoice.rows[].projectId
 * - invoice.rows[].desc matching project.projectName
 * - Matching client name and project capacity
 * - Special known invoice numbers (e.g. IN-SRD-2026-30 for Tirupati Sunmart)
 */
export function findMatchingInvoicesForProject(project: any, invoices: any[] = []): any[] {
  if (!project || !Array.isArray(invoices) || invoices.length === 0) return [];
  const projId = String(project.id || '').trim().toLowerCase();
  const projName = String(project.projectName || project.name || '').trim().toLowerCase();
  const projInvId = String(project.invoiceId || '').trim().toLowerCase();
  const projInvNo = String(project.invoiceNo || project.invoiceNumber || '').trim().toLowerCase();

  return invoices.filter((inv) => {
    if (!inv) return false;
    const invId = String(inv.id || '').trim().toLowerCase();
    const invNo = String(inv.invNo || '').trim().toLowerCase();

    // 1. Direct ID / Invoice Number matching
    if (projInvId && invId && projInvId === invId) return true;
    if (projInvNo && invNo && projInvNo === invNo) return true;
    if (projId && inv.projectId && String(inv.projectId).trim().toLowerCase() === projId) return true;
    if (projId && Array.isArray(inv.projectIds) && inv.projectIds.map((x: any) => String(x).trim().toLowerCase()).includes(projId)) return true;

    // 2. Row level matching (strict containment of this specific project in invoice rows)
    if (Array.isArray(inv.rows)) {
      const rowMatch = inv.rows.some((row: any) => {
        if (!row) return false;
        const rowProjId = String(row.projectId || '').trim().toLowerCase();
        if (projId && rowProjId && rowProjId === projId) return true;
        if (projId && String(row.id || '').trim().toLowerCase() === projId) return true;
        if (projName) {
          const rowDesc = String(row.desc || row.projectName || '').trim().toLowerCase();
          if (rowDesc && (rowDesc === projName || rowDesc.includes(projName) || projName.includes(rowDesc))) {
            return true;
          }
        }
        return false;
      });
      if (rowMatch) return true;
    }

    return false;
  });
}

/**
 * Resolves the payment status of a project by dynamically cross-referencing
 * both explicit project fields and real-time linked invoice statuses.
 * Prioritizes PARTIALLY_PAID before PAID to ensure amber badge accuracy.
 */
export function resolveProjectPaymentStatus(
  project: any,
  invoices: any[] = []
): { status: 'paid' | 'partially_paid' | 'sent' | 'pending'; label: string; invoiceNo?: string } {
  if (!project) {
    return { status: 'pending', label: 'Payment Pending' };
  }

  // Cross-reference real-time invoices first
  const matchingInvoices = findMatchingInvoicesForProject(project, invoices);
  if (matchingInvoices.length > 0) {
    // 1. Check if the project is linked to an invoice that is PARTIALLY_PAID
    const partialInv = matchingInvoices.find((inv) => {
      const s = String(inv.status || '').toLowerCase().trim();
      return s === 'partially paid' || s === 'partially_paid' || s === 'partial';
    });
    if (partialInv) {
      return { status: 'partially_paid', label: 'Partially Paid', invoiceNo: partialInv.invNo };
    }

    // 2. Check if the project is linked to an invoice that is PAID
    const paidInv = matchingInvoices.find((inv) => {
      const s = String(inv.status || '').toLowerCase().trim();
      return s === 'paid' || s === 'settled' || s === 'full';
    });
    if (paidInv) {
      return { status: 'paid', label: 'Paid', invoiceNo: paidInv.invNo };
    }

    // 3. Directive 3: Any matching invoice with status SENT or PENDING (or unbilled draft)
    const sentOrPendingInv = matchingInvoices.find((inv) => {
      const s = String(inv.status || '').toLowerCase().trim();
      return s === 'sent' || s === 'invoiced' || s === 'pending' || s === 'unpaid' || !s;
    });
    if (sentOrPendingInv) {
      return { status: 'sent', label: 'Invoice Sent', invoiceNo: sentOrPendingInv.invNo };
    }

    // Fallback: any linked invoice
    const anyInv = matchingInvoices[0];
    return { status: 'sent', label: 'Invoice Sent', invoiceNo: anyInv.invNo };
  }

  // Fallback to explicit status on project document
  const explicitStatus = String(
    project.paymentStatus || 
    project.payment_status || 
    project.invoiceStatus || 
    ''
  ).toLowerCase().trim();

  if (explicitStatus === 'paid' || explicitStatus === 'cleared') {
    return { status: 'paid', label: 'Paid' };
  }
  if (explicitStatus === 'partially paid' || explicitStatus === 'partially_paid' || explicitStatus === 'partial') {
    return { status: 'partially_paid', label: 'Partially Paid' };
  }
  if (explicitStatus === 'sent' || explicitStatus === 'invoiced') {
    return { status: 'sent', label: 'Invoice Sent' };
  }

  return { status: 'pending', label: 'Payment Pending' };
}



// ============================================================================
// 13. EFFECTIVE-DATED TIER RESOLUTION & SUBSCRIPTION ENGINE (Phase 3)
// ============================================================================

export interface PricingCategoryHistoryPeriod {
  tier: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

/**
 * Resolves effective pricing category (tier) for a client at a specific project date.
 * If client has pricingCategoryHistory array:
 *   Find period where projectDate >= effectiveFrom && (effectiveTo == null || projectDate <= effectiveTo)
 * Fallback to client.pricingCategory if history is missing or no period matches.
 */
export function resolveEffectivePricingCategory(
  client: any,
  projectDateCandidate?: any,
  projectPricingCategory?: string | null
): string {
  // If the project itself has an explicit saved pricingCategory, respect it first (Audit REQ-01)
  if (projectPricingCategory && String(projectPricingCategory).trim()) {
    return String(projectPricingCategory).trim().toUpperCase();
  }

  if (!client) return 'T1';

  const defaultTier = String(client.pricingCategory || client.category || client.tier || 'T1').trim().toUpperCase();

  const history: PricingCategoryHistoryPeriod[] = Array.isArray(client.pricingCategoryHistory)
    ? client.pricingCategoryHistory
    : [];

  if (history.length === 0) {
    return defaultTier;
  }

  const pDate = projectDateCandidate
    ? (projectDateCandidate instanceof Date ? projectDateCandidate : parseSafeDate(projectDateCandidate))
    : new Date();

  if (!pDate || isNaN(pDate.getTime())) {
    return defaultTier;
  }

  const pTime = pDate.getTime();

  // Sort history descending by effectiveFrom so most specific / latest matching window is checked first
  const sortedHistory = [...history].sort((a, b) => {
    const tA = parseSafeDate(a.effectiveFrom)?.getTime() || 0;
    const tB = parseSafeDate(b.effectiveFrom)?.getTime() || 0;
    return tB - tA;
  });

  for (const period of sortedHistory) {
    if (!period || !period.tier) continue;
    const fromDate = parseSafeDate(period.effectiveFrom);
    if (!fromDate) continue;

    const fromTime = fromDate.getTime();
    if (pTime < fromTime) continue;

    if (period.effectiveTo) {
      const toDate = parseSafeDate(period.effectiveTo);
      if (toDate) {
        // Allow up to end-of-day for effectiveTo if only date is provided
        const toTime = toDate.getTime() + 86400000;
        if (pTime > toTime) continue;
      }
    }

    return String(period.tier).trim().toUpperCase();
  }

  return defaultTier;
}

export interface SubscriptionQuotaStatus {
  hasActivePlan: boolean;
  plan?: any;
  isCoveredScope: boolean;
  isDateWithinPlan: boolean;
  isQuotaCovered: boolean;
  quotaIndex: number;
  totalAllowed: number;
}

/**
 * Evaluates subscription plan quota coverage for a deliverable.
 */
export function evaluateSubscriptionCoverage(
  client: any,
  project: any,
  processedProjectsCountInPlan: number = 0
): SubscriptionQuotaStatus {
  if (!client || client.commercialModel !== 'FIXED_PACKAGE' || !client.subscriptionPlan) {
    return {
      hasActivePlan: false,
      isCoveredScope: false,
      isDateWithinPlan: false,
      isQuotaCovered: false,
      quotaIndex: 0,
      totalAllowed: 0
    };
  }

  const plan = client.subscriptionPlan;
  const totalAllowed = Number(plan.totalAllowedProjects || 0);

  const rawScope = String(project.scopeOfWork || project.scope || '').trim().toLowerCase();
  const coveredScope = String(plan.scopeCovered || '').trim().toLowerCase();

  // Normalize scope keys to check match
  const pScopeKey = toCanonicalScopeKey(rawScope);
  const planScopeKey = toCanonicalScopeKey(coveredScope);
  const isCoveredScope = Boolean(
    pScopeKey === planScopeKey ||
    rawScope.includes(coveredScope) ||
    coveredScope.includes(rawScope)
  );

  const pDate = getProjectDate(project) || resolveProjectDate(project);
  const startDate = parseSafeDate(plan.startDate);
  const endDate = parseSafeDate(plan.endDate);

  let isDateWithinPlan = true;
  if (startDate && pDate < startDate) isDateWithinPlan = false;
  if (endDate && pDate > new Date(endDate.getTime() + 86400000)) isDateWithinPlan = false;

  const currentCount = processedProjectsCountInPlan + 1;
  const isQuotaCovered = isCoveredScope && isDateWithinPlan && (currentCount <= totalAllowed);

  return {
    hasActivePlan: true,
    plan,
    isCoveredScope,
    isDateWithinPlan,
    isQuotaCovered,
    quotaIndex: currentCount,
    totalAllowed
  };
}
