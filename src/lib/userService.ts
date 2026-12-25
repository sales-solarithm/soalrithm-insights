import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  deleteDoc,
  query,
  where,
  Firestore
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { COLLECTIONS } from '@/src/config/schema';
import { formatIndianName, isZeroOrPositive, parseSafeDate } from '@/src/lib/projectUtils';

import { sanitizeFirestorePayload } from './firestoreSanitizer';
export { sanitizeFirestorePayload };

const EMPTY_PLACEHOLDER_VALUES = new Set([
  'na',
  'n/a',
  'nil',
  'none',
  'null',
  'undefined',
  '—',
  '-',
  '--'
]);

/**
 * Safely converts an identifier or ID string (PAN, Aadhaar, Bank Acc, Phone, etc.)
 * without numeric truncation or scientific notation corruption.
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
 * Converts blank placeholders ('NA', 'N/A', '—', '-', 'null', etc.) into empty string ''.
 */
export function cleanSpreadsheetText(value: unknown): string {
  const str = safeStringIdentifier(value);
  if (!str) return '';
  if (EMPTY_PLACEHOLDER_VALUES.has(str.toLowerCase())) {
    return '';
  }
  return str;
}

/**
 * Normalizes employee system roles while preserving custom roles in lowercase/trimmed form.
 */
export function normalizeEmployeeRole(rawRole: unknown): string {
  const s = cleanSpreadsheetText(rawRole).toLowerCase();
  if (!s) return 'employee';
  if (s === 'owner' || s === 'executive owner') return 'owner';
  if (s === 'designer' || s === 'design engineer' || s === 'solar engineer') return 'designer';
  if (s === 'lead designer' || s === 'lead_designer') return 'lead_designer';
  if (
    s === 'sales' ||
    s === 'sales executive' ||
    s === 'sales rep' ||
    s === 'sales representative'
  ) {
    return 'sales';
  }
  return s;
}

function formatYmd(year: number, month: number, day: number): string {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1900 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return '';
  }
  const check = new Date(year, month - 1, day);
  if (
    isNaN(check.getTime()) ||
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return '';
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12
};

/**
 * Parses Excel serial dates, M/D/YYYY, DD/MM/YYYY, YYYY-MM-DD, DD-MMM-YYYY, Date, or Firestore Timestamps
 * into canonical 'YYYY-MM-DD' ISO date strings without swapping month/day or losing DOB.
 */
export function parseSpreadsheetDateToIso(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';

  // 1. Numeric Excel serial date (when read with cellDates: false, raw: true)
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return '';
    if (value > 1 && value < 200000) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return formatYmd(parsed.y, parsed.m, parsed.d);
      }
    }
    const tsDate = parseSafeDate(value);
    if (tsDate) {
      return formatYmd(tsDate.getFullYear(), tsDate.getMonth() + 1, tsDate.getDate());
    }
    return '';
  }

  // 2. Date instance or Firestore Timestamp
  if (
    value instanceof Date ||
    typeof (value as any)?.toDate === 'function' ||
    typeof (value as any)?.seconds === 'number' ||
    typeof (value as any)?._seconds === 'number'
  ) {
    const parsed = parseSafeDate(value);
    return parsed ? formatYmd(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate()) : '';
  }

  const str = cleanSpreadsheetText(value);
  if (!str) return '';

  // 3. Stringified Excel serial number (e.g. "45321")
  if (/^\d{4,6}(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (Number.isFinite(num) && num > 1000 && num < 200000) {
      const parsed = XLSX.SSF.parse_date_code(num);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return formatYmd(parsed.y, parsed.m, parsed.d);
      }
    }
  }

  // 4. Canonical YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD (with optional ISO time)
  const ymdMatch = str.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})(?:[\sT].*)?$/);
  if (ymdMatch) {
    return formatYmd(
      parseInt(ymdMatch[1], 10),
      parseInt(ymdMatch[2], 10),
      parseInt(ymdMatch[3], 10)
    );
  }

  // 5. Slash/dash/dot 4-digit-year dates: DD/MM/YYYY or M/D/YYYY
  const dmyOrMdyMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[\sT].*)?$/);
  if (dmyOrMdyMatch) {
    const a = parseInt(dmyOrMdyMatch[1], 10);
    const b = parseInt(dmyOrMdyMatch[2], 10);
    const y = parseInt(dmyOrMdyMatch[3], 10);
    if (a > 12 && b >= 1 && b <= 12) {
      // Unambiguous DD/MM/YYYY
      return formatYmd(y, b, a);
    }
    if (b > 12 && a >= 1 && a <= 12) {
      // Unambiguous M/D/YYYY
      return formatYmd(y, a, b);
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) {
      // Standard Indian DD/MM/YYYY when text date is ambiguous
      return formatYmd(y, b, a);
    }
    return '';
  }

  // 6. Named month formats: "15-Jan-2024", "15 Jan 1995", "Jan 15, 2024"
  const namedDmyMatch = str.match(/^(\d{1,2})[\s\-/.]([A-Za-z]+)[\s\-/.](\d{2,4})$/);
  if (namedDmyMatch) {
    const day = parseInt(namedDmyMatch[1], 10);
    const month = MONTH_NAME_MAP[namedDmyMatch[2].toLowerCase()];
    let year = parseInt(namedDmyMatch[3], 10);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    if (month) return formatYmd(year, month, day);
  }

  const namedMdyMatch = str.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (namedMdyMatch) {
    const month = MONTH_NAME_MAP[namedMdyMatch[1].toLowerCase()];
    const day = parseInt(namedMdyMatch[2], 10);
    let year = parseInt(namedMdyMatch[3], 10);
    if (year < 100) year += year < 50 ? 2000 : 1900;
    if (month) return formatYmd(year, month, day);
  }

  // 7. 2-digit year slash/dash dates (e.g. M/D/YY or DD/MM/YY)
  const shortYearMatch = str.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (shortYearMatch) {
    const a = parseInt(shortYearMatch[1], 10);
    const b = parseInt(shortYearMatch[2], 10);
    const yy = parseInt(shortYearMatch[3], 10);
    const y = yy < 50 ? 2000 + yy : 1900 + yy;
    if (a > 12 && b >= 1 && b <= 12) return formatYmd(y, b, a);
    if (b > 12 && a >= 1 && a <= 12) return formatYmd(y, a, b);
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12) return formatYmd(y, b, a);
  }

  const fallback = parseSafeDate(str);
  return fallback ? formatYmd(fallback.getFullYear(), fallback.getMonth() + 1, fallback.getDate()) : '';
}

/**
 * Normalizes date values, explicitly returning `null` if empty or missing (Audit ING-01)
 */
export function safeDateFallback(value: unknown): string | null {
  const iso = parseSpreadsheetDateToIso(value);
  return iso || null;
}

function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Maps raw spreadsheet rows (case-insensitive & punctuation-insensitive headers)
 * supporting both `employee details.xlsx` and `Solarithm_Workforce_Roster` schemas.
 */
export function parseEmployeeSpreadsheetRows(rawJson: any[]): any[] {
  return (rawJson || [])
    .map((row, idx) => {
      if (!row || typeof row !== 'object') return null;

      const normMap = new Map<string, unknown>();
      Object.entries(row).forEach(([k, v]) => {
        const nk = normalizeHeaderKey(k);
        if (nk && !normMap.has(nk)) {
          normMap.set(nk, v);
        }
      });

      const pickRaw = (aliases: string[]): unknown => {
        for (const alias of aliases) {
          if (normMap.has(alias)) {
            const val = normMap.get(alias);
            if (val !== null && val !== undefined && String(val).trim() !== '') {
              return val;
            }
          }
        }
        return '';
      };

      const pickClean = (aliases: string[]): string => cleanSpreadsheetText(pickRaw(aliases));

      const rawEmpId = pickClean(['employeeid', 'empid', 'id', 'staffid']);
      const empId = (rawEmpId || `SDM-EMP-${String(idx + 100).padStart(3, '0')}`).toUpperCase();
      const name = pickClean(['fullname', 'name', 'employeename', 'staffname']) || 'New Staff';
      const email = pickClean([
        'officialworkemail',
        'workemail',
        'officialemail',
        'email',
        'companyemail'
      ]).toLowerCase();
      const personalEmail = pickClean([
        'personalemailaddress',
        'personalemail',
        'alternateemail'
      ]).toLowerCase();
      const mobile = pickClean(['mobile', 'phone', 'phonenumber', 'contact', 'contactnumber']);
      const department = pickClean(['department', 'dept']) || 'General';
      const designation = pickClean(['designation', 'title', 'jobtitle']) || '';
      const role = normalizeEmployeeRole(pickRaw(['systemrole', 'role']));

      const rawBasicCell = pickRaw([
        'basicmonthlypay',
        'basicpay',
        'basic',
        'basicpayinr',
        'basicsalary'
      ]);
      let basic = 0;
      const cleanedBasicStr = cleanSpreadsheetText(rawBasicCell).replace(/[₹,\s]/g, '');
      if (cleanedBasicStr !== '' && isZeroOrPositive(cleanedBasicStr)) {
        basic = Number(cleanedBasicStr);
      }

      const dateOfJoining = parseSpreadsheetDateToIso(
        pickRaw(['dateofjoiningyyyymmdd', 'dateofjoining', 'doj', 'joiningdate'])
      );
      const dateOfBirth = parseSpreadsheetDateToIso(
        pickRaw(['dateofbirthyyyymmdd', 'dateofbirth', 'dob', 'birthdate'])
      );

      const bankName = pickClean(['bankname', 'bank']);
      const accountNumber = pickClean(['accountnumber', 'bankaccno', 'accno', 'bankaccountnumber']);
      const ifscCode = pickClean(['ifsccode', 'ifsc']).toUpperCase();
      const pan = pickClean(['pancardnumber', 'pan', 'pannumber']).toUpperCase();
      const aadhaarCardNumber = pickClean([
        'aadhaarcardnumber',
        'aadhaarnumber',
        'aadhaar',
        'aadharcardnumber',
        'aadharnumber',
        'aadhar'
      ]).replace(/\s+/g, '');
      const houseAddress = pickClean([
        'houseaddress',
        'permanenthouseaddress',
        'permanentaddress',
        'address',
        'residentialaddress'
      ]);

      const rawStatus = pickClean(['status', 'accountstatus', 'employeestatus']).toLowerCase();
      const rawActive = pickClean(['active', 'isactive']).toLowerCase();
      const isExplicitlyDisabled =
        rawStatus === 'inactive' ||
        rawStatus === 'disabled' ||
        rawActive === 'false' ||
        rawActive === 'no' ||
        rawActive === '0';
      const status: 'active' | 'inactive' | 'on_leave' = isExplicitlyDisabled
        ? 'inactive'
        : rawStatus === 'on_leave' || rawStatus === 'on leave'
        ? 'on_leave'
        : 'active';

      // Skip completely empty trailing Excel rows
      if (!rawEmpId && !email && name === 'New Staff') {
        return null;
      }

      return {
        empId,
        employeeId: empId,
        name,
        email,
        personalEmail,
        personalEmailAddress: personalEmail,
        phone: mobile,
        mobile,
        department,
        designation,
        role,
        basic,
        basicPay: basic,
        dateOfJoining,
        doj: dateOfJoining,
        dateOfBirth,
        dob: dateOfBirth,
        bankName,
        bank: bankName,
        accountNumber,
        accNo: accountNumber,
        ifscCode,
        ifsc: ifscCode,
        pan,
        panCardNumber: pan,
        aadhaarCardNumber,
        houseAddress,
        status,
        active: !isExplicitlyDisabled && status !== 'inactive'
      };
    })
    .filter(Boolean);
}

/**
 * Forces specified columns in an XLSX worksheet to be stored strictly as text cells
 * so long numbers (Account Number, Aadhaar Card Number) never convert to scientific notation.
 */
export function formatExcelStringColumns(ws: XLSX.WorkSheet, headerNames: string[]): void {
  if (!ws || !ws['!ref']) return;
  const range = XLSX.utils.decode_range(ws['!ref']);
  const targetHeaders = new Set(headerNames.map((h) => h.trim().toLowerCase()));
  const colIndices: number[] = [];

  for (let c = range.s.c; c <= range.e.c; c++) {
    const headerAddr = XLSX.utils.encode_cell({ r: range.s.r, c });
    const headerCell = ws[headerAddr];
    const headerVal = String(headerCell?.v || '').trim().toLowerCase();
    if (targetHeaders.has(headerVal)) {
      colIndices.push(c);
    }
  }

  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    for (const c of colIndices) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = ws[addr];
      if (cell && cell.v !== undefined && cell.v !== null && cell.v !== '') {
        cell.t = 's';
        cell.v = safeStringIdentifier(cell.v);
        cell.z = '@';
        delete cell.w;
      }
    }
  }
}

export interface NormalizedEmployeePayload {
  email: string;
  officialEmail: string;
  officialWorkEmail: string;
  workEmail: string;
  name: string;
  phone: string;
  mobile: string;
  department: string;
  designation: string;
  role: string;
  employeeId: string;
  empId: string;
  dateOfJoining: string | null;
  doj: string | null;
  dateOfBirth: string | null;
  dob: string | null;
  bankName: string;
  bank: string;
  accountNumber: string;
  accNo: string;
  ifscCode: string;
  ifsc: string;
  panCardNumber: string;
  pan: string;
  aadhaarCardNumber: string;
  houseAddress: string;
  personalEmail: string;
  personalEmailAddress: string;
  uan: string;
  pfNo: string;
  esicNo: string;
  basic: number;
  basicPay: number;
  status: 'active' | 'inactive' | 'on_leave';
  active: boolean;
  createdAt: string;
  updatedAt: string;
  authUid?: string;
  uid?: string;
  [key: string]: any;
}

/**
 * Normalizes raw employee form data with safe fallbacks and zero preservation.
 */
export function buildNormalizedEmployeePayload(
  formData: any,
  existingData?: any
): NormalizedEmployeePayload {
  const cleanEmail = cleanSpreadsheetText(formData.email ?? existingData?.email ?? '').toLowerCase();
  const cleanEmpId = cleanSpreadsheetText(
    formData.empId ?? formData.employeeId ?? existingData?.empId ?? existingData?.employeeId ?? ''
  ).toUpperCase();
  const cleanName = formatIndianName(
    cleanSpreadsheetText(formData.name ?? existingData?.name ?? '') || 'Unnamed Employee'
  );

  // Safe phone fallback to ""
  const cleanPhone = cleanSpreadsheetText(
    formData.phone ??
      formData.mobile ??
      formData.phoneNumber ??
      formData.contact ??
      existingData?.phone ??
      existingData?.mobile ??
      existingData?.phoneNumber ??
      ''
  );

  // Safe personal email
  const personalEmail = cleanSpreadsheetText(
    formData.personalEmail ??
      formData.personalEmailAddress ??
      existingData?.personalEmail ??
      existingData?.personalEmailAddress ??
      ''
  ).toLowerCase();

  // Safe dates normalized to YYYY-MM-DD falling back to null
  const dateOfJoining = safeDateFallback(
    formData.dateOfJoining !== undefined
      ? formData.dateOfJoining
      : formData.doj !== undefined
      ? formData.doj
      : existingData?.dateOfJoining ?? existingData?.doj
  );
  const dateOfBirth = safeDateFallback(
    formData.dateOfBirth !== undefined
      ? formData.dateOfBirth
      : formData.dob !== undefined
      ? formData.dob
      : existingData?.dateOfBirth ?? existingData?.dob
  );

  // Zero-safe salary calculation (0 stays 0)
  const rawBasic = formData.basic ?? formData.basicPay ?? existingData?.basic ?? existingData?.basicPay;
  const basicSalary = isZeroOrPositive(rawBasic) ? Number(rawBasic) : 0;

  // Banking & Identifiers (strip NA / placeholder markers)
  const bankName = cleanSpreadsheetText(
    formData.bankName !== undefined
      ? formData.bankName
      : formData.bank !== undefined
      ? formData.bank
      : existingData?.bankName ?? existingData?.bank ?? ''
  );
  const accountNumber = cleanSpreadsheetText(
    formData.accountNumber !== undefined
      ? formData.accountNumber
      : formData.accNo !== undefined
      ? formData.accNo
      : existingData?.accountNumber ?? existingData?.accNo ?? ''
  );
  const ifscCode = cleanSpreadsheetText(
    formData.ifscCode !== undefined
      ? formData.ifscCode
      : formData.ifsc !== undefined
      ? formData.ifsc
      : existingData?.ifscCode ?? existingData?.ifsc ?? ''
  ).toUpperCase();
  const panCardNumber = cleanSpreadsheetText(
    formData.panCardNumber !== undefined
      ? formData.panCardNumber
      : formData.pan !== undefined
      ? formData.pan
      : existingData?.panCardNumber ?? existingData?.pan ?? ''
  ).toUpperCase();
  const aadhaarCardNumber = cleanSpreadsheetText(
    formData.aadhaarCardNumber !== undefined
      ? formData.aadhaarCardNumber
      : existingData?.aadhaarCardNumber ?? ''
  ).replace(/\s+/g, '');
  const houseAddress = cleanSpreadsheetText(
    formData.houseAddress !== undefined ? formData.houseAddress : existingData?.houseAddress ?? ''
  );
  const uan = cleanSpreadsheetText(formData.uan ?? existingData?.uan ?? '');
  const pfNo = cleanSpreadsheetText(formData.pfNo ?? existingData?.pfNo ?? '');
  const esicNo = cleanSpreadsheetText(formData.esicNo ?? existingData?.esicNo ?? '');

  const rawNormalizedStatus = cleanSpreadsheetText(
    formData.status ?? existingData?.status ?? 'active'
  ).toLowerCase();
  const status: 'active' | 'inactive' | 'on_leave' =
    rawNormalizedStatus === 'inactive' || rawNormalizedStatus === 'disabled'
      ? 'inactive'
      : rawNormalizedStatus === 'on_leave' || rawNormalizedStatus === 'on leave'
      ? 'on_leave'
      : 'active';
  const active = status !== 'inactive';

  const now = new Date().toISOString();
  const createdAt = existingData?.createdAt || formData.createdAt || now;

  const department =
    cleanSpreadsheetText(formData.department ?? existingData?.department ?? '') ||
    'Solar Design & Engineering';
  const designation =
    cleanSpreadsheetText(formData.designation ?? existingData?.designation ?? '') || 'Associate';
  const role = normalizeEmployeeRole(formData.role ?? existingData?.role ?? 'employee');

  const payload: NormalizedEmployeePayload = {
    email: cleanEmail,
    officialEmail: cleanEmail,
    officialWorkEmail: cleanEmail,
    workEmail: cleanEmail,
    name: cleanName,
    phone: cleanPhone,
    mobile: cleanPhone,
    department,
    designation,
    role,
    employeeId: cleanEmpId,
    empId: cleanEmpId,
    dateOfJoining,
    doj: dateOfJoining,
    dateOfBirth,
    dob: dateOfBirth,
    bankName,
    bank: bankName,
    accountNumber,
    accNo: accountNumber,
    ifscCode,
    ifsc: ifscCode,
    panCardNumber,
    pan: panCardNumber,
    aadhaarCardNumber,
    houseAddress,
    personalEmail,
    personalEmailAddress: personalEmail,
    uan,
    pfNo,
    esicNo,
    basic: basicSalary,
    basicPay: basicSalary,
    status,
    active,
    createdAt,
    updatedAt: now
  };

  if (formData.authUid || existingData?.authUid || formData.uid || existingData?.uid) {
    const canonicalUid = formData.authUid || existingData?.authUid || formData.uid || existingData?.uid;
    payload.authUid = canonicalUid;
    payload.uid = canonicalUid;
  }

  return payload;
}

/**
 * Resolves or discovers the canonical Auth UID for a given email address.
 * Searches `/users` by email. If none exists, generates a canonical Firestore UID reference.
 */
export async function resolveCanonicalAuthUid(
  dbInstance: Firestore,
  email: string,
  hintUid?: string
): Promise<string> {
  if (hintUid && hintUid.trim() && !hintUid.includes('@')) {
    return hintUid.trim();
  }

  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail && dbInstance) {
    try {
      const q = query(collection(dbInstance, COLLECTIONS.USERS), where('email', '==', cleanEmail));
      const snap = await getDocs(q);
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        if (data.authUid && !String(data.authUid).includes('@')) return String(data.authUid);
        if (data.uid && !String(data.uid).includes('@')) return String(data.uid);
        if (docSnap.id && !docSnap.id.includes('@') && !docSnap.id.includes('_')) {
          return docSnap.id;
        }
      }
    } catch (err) {
      console.warn('[userService] Failed to query existing user by email:', err);
    }
  }

  // Generate canonical document UID directly via Firestore
  return doc(collection(dbInstance, COLLECTIONS.USERS)).id;
}

/**
 * Provisions or synchronizes employee data to both /employees/{empId} and /users/{uid} (Audit DAT-01).
 * Automatically migrates/deletes duplicate /employees and /users documents sharing the same email or empId
 * under an older doc ID (e.g. SDM-JS-001 -> SOL-JS-003, SOL-SGM-001 -> SGM-OW-001, des-*).
 */
export async function provisionUserAndEmployee(
  dbInstance: Firestore,
  formData: any,
  options?: {
    existingEmployee?: any;
    authUid?: string;
  }
): Promise<{
  uid: string;
  empId: string;
  payload: NormalizedEmployeePayload;
}> {
  const normalized = buildNormalizedEmployeePayload(formData, options?.existingEmployee);
  const empDocId = normalized.empId || options?.existingEmployee?.id || `emp_${Date.now()}`;

  // Collect all email aliases for duplicate discovery
  const lookupEmails = Array.from(
    new Set(
      [
        normalized.email,
        normalized.personalEmail,
        normalized.personalEmailAddress,
        cleanSpreadsheetText(formData?.officialEmail).toLowerCase(),
        cleanSpreadsheetText(formData?.officialWorkEmail).toLowerCase()
      ].filter(Boolean)
    )
  );

  const duplicateEmpIdsToDelete = new Set<string>();
  const duplicateUserIdsToDelete = new Set<string>();
  let discoveredAuthUid = options?.authUid || normalized.authUid || normalized.uid || '';
  let preservedCreatedAt = '';
  let preservedPasswordActivatedAt = '';
  let preservedLastLoginAt = '';

  const inspectMatchedDoc = (docId: string, data: any, coll: 'employees' | 'users') => {
    const candidateUid = data?.authUid || data?.uid || (coll === 'users' && !docId.includes('_') && !docId.includes('@') ? docId : '');
    if (candidateUid && !discoveredAuthUid) {
      discoveredAuthUid = String(candidateUid).trim();
    }
    if (!preservedCreatedAt && data?.createdAt) preservedCreatedAt = data.createdAt;
    if (!preservedPasswordActivatedAt && data?.passwordActivatedAt) {
      preservedPasswordActivatedAt = data.passwordActivatedAt;
    }
    if (!preservedLastLoginAt && data?.lastLoginAt) {
      preservedLastLoginAt = data.lastLoginAt;
    }
    if (coll === 'employees' && docId !== empDocId) {
      duplicateEmpIdsToDelete.add(docId);
    }
  };

  if (dbInstance) {
    const emailFields = [
      'email',
      'officialEmail',
      'officialWorkEmail',
      'workEmail',
      'personalEmail',
      'personalEmailAddress',
      'authEmail'
    ];

    const lookupTasks: Promise<void>[] = [];

    lookupEmails.forEach((em) => {
      emailFields.forEach((field) => {
        lookupTasks.push(
          getDocs(query(collection(dbInstance, COLLECTIONS.EMPLOYEES), where(field, '==', em)))
            .then((snap) => {
              snap.forEach((d) => inspectMatchedDoc(d.id, d.data(), 'employees'));
            })
            .catch(() => {})
        );
        lookupTasks.push(
          getDocs(query(collection(dbInstance, COLLECTIONS.USERS), where(field, '==', em)))
            .then((snap) => {
              snap.forEach((d) => {
                inspectMatchedDoc(d.id, d.data(), 'users');
                duplicateUserIdsToDelete.add(d.id);
              });
            })
            .catch(() => {})
        );
      });
    });

    if (normalized.empId) {
      ['empId', 'employeeId'].forEach((field) => {
        lookupTasks.push(
          getDocs(query(collection(dbInstance, COLLECTIONS.EMPLOYEES), where(field, '==', normalized.empId)))
            .then((snap) => {
              snap.forEach((d) => inspectMatchedDoc(d.id, d.data(), 'employees'));
            })
            .catch(() => {})
        );
        lookupTasks.push(
          getDocs(query(collection(dbInstance, COLLECTIONS.USERS), where(field, '==', normalized.empId)))
            .then((snap) => {
              snap.forEach((d) => {
                inspectMatchedDoc(d.id, d.data(), 'users');
                duplicateUserIdsToDelete.add(d.id);
              });
            })
            .catch(() => {})
        );
      });
    }

    await Promise.all(lookupTasks);
  }

  if (options?.existingEmployee?.id && options.existingEmployee.id !== empDocId) {
    duplicateEmpIdsToDelete.add(options.existingEmployee.id);
  }

  // Resolve canonical Auth UID (prefer existing real Auth UID over generating a new ID)
  const canonicalUid = await resolveCanonicalAuthUid(
    dbInstance,
    normalized.email,
    discoveredAuthUid
  );

  normalized.authUid = canonicalUid;
  normalized.uid = canonicalUid;
  if (preservedCreatedAt && !formData.createdAt && !options?.existingEmployee?.createdAt) {
    normalized.createdAt = preservedCreatedAt;
  }
  if (preservedPasswordActivatedAt) {
    normalized.passwordActivatedAt = preservedPasswordActivatedAt;
  }
  if (preservedLastLoginAt) {
    normalized.lastLoginAt = preservedLastLoginAt;
  }

  const sanitizedPayload = sanitizeFirestorePayload(normalized);

  // 1. Write canonical /employees/{empId}
  try {
    await setDoc(
      doc(dbInstance, COLLECTIONS.EMPLOYEES, empDocId),
      {
        ...sanitizedPayload,
        id: empDocId
      },
      { merge: true }
    );
  } catch (empErr) {
    console.warn('[userService] /employees setDoc warning:', empErr);
  }

  // 2. Write canonical /users/{uid}
  try {
    await setDoc(
      doc(dbInstance, COLLECTIONS.USERS, canonicalUid),
      {
        ...sanitizedPayload,
        id: canonicalUid,
        uid: canonicalUid,
        authUid: canonicalUid
      },
      { merge: true }
    );
  } catch (userErr) {
    console.warn('[userService] /users setDoc warning:', userErr);
  }

  // 3. Migrate/delete old duplicate /employees/{oldId} and /users/{oldId} docs
  duplicateUserIdsToDelete.delete(canonicalUid);
  const cleanupDeletes: Promise<void>[] = [];
  duplicateEmpIdsToDelete.forEach((oldEmpId) => {
    cleanupDeletes.push(
      deleteDoc(doc(dbInstance, COLLECTIONS.EMPLOYEES, oldEmpId)).catch((err) => {
        console.warn(`[userService] Failed cleaning duplicate /employees/${oldEmpId}:`, err);
      })
    );
  });
  duplicateUserIdsToDelete.forEach((oldUserId) => {
    cleanupDeletes.push(
      deleteDoc(doc(dbInstance, COLLECTIONS.USERS, oldUserId)).catch((err) => {
        console.warn(`[userService] Failed cleaning duplicate /users/${oldUserId}:`, err);
      })
    );
  });
  if (cleanupDeletes.length > 0) {
    await Promise.all(cleanupDeletes);
  }

  return {
    uid: canonicalUid,
    empId: empDocId,
    payload: sanitizedPayload
  };
}

/**
 * Permanently deletes an employee and ALL linked records across BOTH /employees and /users
 * matching doc ID, empId/employeeId, uid/authUid, or any work/personal/auth email alias.
 */
export async function deleteUserAndEmployeeRecord(
  dbInstance: Firestore,
  employeeId: string,
  linkedUid?: string,
  email?: string,
  extra?: {
    empId?: string;
    personalEmail?: string;
    officialEmail?: string;
  }
): Promise<void> {
  if (!dbInstance) return;

  const docRefsToDelete = new Map<string, ReturnType<typeof doc>>();
  const addRef = (coll: string, docId: string) => {
    const clean = String(docId || '').trim();
    if (!clean) return;
    docRefsToDelete.set(`${coll}/${clean}`, doc(dbInstance, coll, clean));
  };

  const uidCandidates = new Set<string>();
  const empIdCandidates = new Set<string>();
  const emailCandidates = new Set<string>();

  if (linkedUid && linkedUid.trim()) uidCandidates.add(linkedUid.trim());
  if (extra?.empId && extra.empId.trim()) empIdCandidates.add(extra.empId.trim());
  [email, extra?.personalEmail, extra?.officialEmail].forEach((e) => {
    if (e && e.trim()) emailCandidates.add(e.trim().toLowerCase());
  });

  // Read target /employees doc first (if present) so all linked UIDs, empIds, and emails are discovered
  if (employeeId && employeeId.trim()) {
    const cleanEmpDocId = employeeId.trim();
    addRef(COLLECTIONS.EMPLOYEES, cleanEmpDocId);
    empIdCandidates.add(cleanEmpDocId);

    try {
      const empSnap = await getDoc(doc(dbInstance, COLLECTIONS.EMPLOYEES, cleanEmpDocId));
      if (empSnap.exists()) {
        const d = empSnap.data();
        if (d.uid) uidCandidates.add(String(d.uid).trim());
        if (d.authUid) uidCandidates.add(String(d.authUid).trim());
        if (d.empId) empIdCandidates.add(String(d.empId).trim());
        if (d.employeeId) empIdCandidates.add(String(d.employeeId).trim());
        [
          d.email,
          d.officialWorkEmail,
          d.workEmail,
          d.officialEmail,
          d.personalEmail,
          d.personalEmailAddress,
          d.authEmail
        ].forEach((e) => {
          if (e && String(e).trim()) emailCandidates.add(String(e).trim().toLowerCase());
        });
      }
    } catch (err) {
      console.warn('[userService] Could not pre-read employee doc before deletion:', err);
    }
  }

  uidCandidates.forEach((uid) => {
    addRef(COLLECTIONS.USERS, uid);
  });

  const queryCollectionMatches = async (collName: string, field: string, value: string) => {
    try {
      const q = query(collection(dbInstance, collName), where(field, '==', value));
      const snap = await getDocs(q);
      snap.forEach((docSnap) => {
        addRef(collName, docSnap.id);
      });
    } catch (err) {
      console.warn(`[userService] Deletion lookup ${collName}.${field} warning:`, err);
    }
  };

  const lookupTasks: Promise<void>[] = [];

  empIdCandidates.forEach((eid) => {
    const upperEid = eid.toUpperCase();
    [eid, upperEid].forEach((val) => {
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.EMPLOYEES, 'empId', val));
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.EMPLOYEES, 'employeeId', val));
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.USERS, 'empId', val));
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.USERS, 'employeeId', val));
    });
  });

  uidCandidates.forEach((uid) => {
    lookupTasks.push(queryCollectionMatches(COLLECTIONS.EMPLOYEES, 'uid', uid));
    lookupTasks.push(queryCollectionMatches(COLLECTIONS.EMPLOYEES, 'authUid', uid));
    lookupTasks.push(queryCollectionMatches(COLLECTIONS.USERS, 'uid', uid));
    lookupTasks.push(queryCollectionMatches(COLLECTIONS.USERS, 'authUid', uid));
  });

  const emailFields = [
    'email',
    'officialWorkEmail',
    'workEmail',
    'officialEmail',
    'personalEmail',
    'personalEmailAddress',
    'authEmail'
  ];
  emailCandidates.forEach((em) => {
    emailFields.forEach((field) => {
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.EMPLOYEES, field, em));
      lookupTasks.push(queryCollectionMatches(COLLECTIONS.USERS, field, em));
    });
  });

  await Promise.all(lookupTasks);

  await Promise.all(
    Array.from(docRefsToDelete.values()).map(async (ref) => {
      try {
        await deleteDoc(ref);
      } catch (err) {
        console.warn(`[userService] Failed deleting ${ref.path}:`, err);
      }
    })
  );
}
