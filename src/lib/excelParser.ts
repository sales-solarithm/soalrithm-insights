/**
 * Solarithm Universe - Universal Excel & CSV Workbook Parser
 * Supports:
 * - Modern File.arrayBuffer() + XLSX.read(buf, { type: 'array' })
 * - Multi-sheet scanning across all wb.SheetNames (skipping empty sheets)
 * - Smart header row auto-detection within the first 15 rows
 * - Flexible header alias normalization
 * - Tabular row-based sheets AND Matrix / Cross-Tab sheets (Tier columns or Capacity Bracket columns)
 * - Diagnostic reporting when 0 rows match
 */

import * as XLSX from 'xlsx';
import { writeBatch, DocumentReference } from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { sanitizeFirestorePayload, isZeroOrPositive } from '@/src/lib/firestoreSanitizer';
import { normalizeCategoryKey, resolveCanonicalCategory, normalizeScopeForComparison, toCanonicalScopeDisplay } from '@/src/lib/taxonomyService';
import { SheetDiagnosticInfo, ScopeDocument } from '@/src/config/schema';

export interface ParsedSlabRecord {
  category: string;
  scope: string;
  subService: string;
  capacityRange: string;
  unit: 'W' | 'KW' | 'MW';
  priceType: 'Fixed' | 'Per KW' | 'Per MW' | 'Per W';
  price: number;
  role?: 'Designer' | 'Sales';
  maxCommission?: number;
}

export interface WorkbookParseResult<T> {
  rows: T[];
  sheetNames: string[];
  diagnostics: SheetDiagnosticInfo[];
}

export interface DetectedSheetTable {
  sheetName: string;
  headerRowIndex: number;
  headers: string[];
  dataRows: any[][];
  sampleHeaders: string[][];
}

/**
 * Normalize header string for alias matching
 */
export function normalizeHeaderText(raw: any): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[()[\]{}:*]/g, ' ')
    .replace(/[_/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripHeaderKey(raw: any): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Parse numeric cell values cleanly (strips ₹, INR, Rs., commas, whitespace)
 */
export function parseNumericCell(val: any): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const str = String(val).trim();
  if (!str) return null;
  // Ignore non-rate dashes (hyphen, en-dash, em-dash), N/A, NA, nil, none, tbd
  if (/^([-–—]+|n\/?a|nil|none|tbd)$/i.test(str)) return null;
  const cleaned = str.replace(/[₹,\s]/g, '').replace(/^(inr|rs\.?)/i, '').trim();
  if (!cleaned || /^[-–—]+$/.test(cleaned) || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Check if a column header looks like a Pricing Tier (e.g., T1, T2, T7k, T0 Bhimani, TO Bhimani)
 */
export function isTierHeader(rawHeader: string): boolean {
  const trimmed = String(rawHeader || '').trim();
  if (!trimmed) return false;
  const norm = normalizeCategoryKey(trimmed);
  if (/^t\d+k?$/i.test(norm)) return true;
  if (norm === 't0 bhimani' || norm === 't7k') return true;
  if (/^t[0o]\s+[a-z0-9]+$/i.test(trimmed)) return true;
  if (/^tier\s*\d+[a-z0-9]*$/i.test(trimmed)) return true;
  return false;
}

/**
 * Check if a column header looks like a Capacity Bracket (e.g., "0-50 kW", "11-25 kW", "ABOVE 5 MW", "> 5 MW")
 */
export function isCapacityBracketHeader(rawHeader: string): boolean {
  const trimmed = String(rawHeader || '').trim();
  if (!trimmed) return false;
  // Must contain a digit
  if (!/\d/.test(trimmed)) return false;
  // Avoid matching S.No, Date, Year, Price (INR)
  if (/^(s\.?no|sr\.?|date|year|month|id|price|rate|inr|total|amount)/i.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (/\d+\s*(-|to|–|—)\s*\d+\s*(kw|mw|w|kwp|mwp)?/i.test(lower)) return true;
  if (/^(above|over|below|under|upto|up\s*to|>|>=|<|<=)\s*\d+(\.\d+)?\s*(kw|mw|w|kwp|mwp)?$/i.test(lower)) return true;
  if (/^\d+(\.\d+)?\s*\+\s*(kw|mw|w|kwp|mwp)?$/i.test(lower)) return true;
  if (/^\d+(\.\d+)?\s*(kw|mw|kwp|mwp)$/i.test(lower)) return true;
  return false;
}

const HEADER_KEYWORDS = new Set([
  'scope', 'scopeofwork', 'workscope', 'service', 'deliverable', 'package',
  'category', 'tier', 'pricingcategory', 'clienttier', 'pricingtier', 'clientcategory',
  'subservice', 'tiertype', 'variant', 'subtier',
  'capacity', 'capacityrange', 'slab', 'range', 'kwrange', 'systemsize', 'plantcapacity', 'capacityslab',
  'unit', 'capacityunit',
  'price', 'priceinr', 'rate', 'rateinr', 'charge', 'charges', 'amount', 'baseprice', 'inr', 'cost', 'commission', 'commissionrate',
  'pricetype', 'ratetype', 'billingtype', 'model', 'type',
  'role', 'targetrole', 'maxcap', 'maxcapinr', 'maxcommission',
  'proposal', 'proposalnumber', 'client', 'clientname', 'clientpartner', 'status',
  'monthlyquota', 'monthlyquotappm', 'ppm', 'projectspermonth', 'duration', 'durationmonths', 'upfrontprice', 'upfrontpriceinr', 'bonusprojects', 'bonus'
]);

function scoreCandidateHeaderRow(cells: any[]): number {
  let score = 0;
  let nonEmpty = 0;
  for (const c of cells) {
    const raw = String(c ?? '').trim();
    if (!raw) continue;
    nonEmpty++;
    const stripped = stripHeaderKey(raw);
    const norm = normalizeHeaderText(raw);
    if (HEADER_KEYWORDS.has(stripped)) {
      score += 3;
    } else if (
      norm.includes('scope') ||
      norm.includes('category') ||
      norm.includes('tier') ||
      norm.includes('capacity') ||
      norm.includes('slab') ||
      norm.includes('range') ||
      norm.includes('price') ||
      norm.includes('rate') ||
      norm.includes('charge') ||
      norm.includes('amount') ||
      norm.includes('proposal') ||
      norm.includes('quota') ||
      norm.includes('ppm') ||
      norm.includes('duration')
    ) {
      score += 2;
    } else if (isTierHeader(raw) || isCapacityBracketHeader(raw)) {
      score += 2;
    }
  }
  return nonEmpty >= 2 ? score : 0;
}

/**
 * Inspect all worksheets in an ArrayBuffer workbook, skip empty sheets,
 * and auto-detect header rows within the first 15 rows of each sheet.
 */
export async function readWorkbookTables(file: File): Promise<{
  sheetNames: string[];
  tables: DetectedSheetTable[];
  diagnostics: SheetDiagnosticInfo[];
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });

  const sheetNames = [...wb.SheetNames];
  const tables: DetectedSheetTable[] = [];
  const diagnostics: SheetDiagnosticInfo[] = [];

  for (const sheetName of sheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const rawRows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
    // Filter completely empty rows only for checking if sheet is blank
    const nonEmptyRows = rawRows.filter(
      (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim() !== '')
    );

    if (nonEmptyRows.length === 0) {
      continue; // Ignore completely empty sheets
    }

    const sampleHeaders = nonEmptyRows
      .slice(0, 3)
      .map((r) => r.map((c) => String(c ?? '').trim()).filter((v) => v !== ''));

    // Auto-detect header row within the first 15 rows
    let bestRowIdx = -1;
    let bestScore = 0;
    const scanLimit = Math.min(15, rawRows.length);

    for (let i = 0; i < scanLimit; i++) {
      const row = rawRows[i];
      if (!Array.isArray(row)) continue;
      const score = scoreCandidateHeaderRow(row);
      if (score > bestScore) {
        bestScore = score;
        bestRowIdx = i;
      }
    }

    // Fallback to first non-empty row if no clear keyword score >= 2
    if (bestRowIdx === -1 || bestScore < 2) {
      const firstIdx = rawRows.findIndex(
        (r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')
      );
      diagnostics.push({
        sheetName,
        detectedHeaderRow: bestRowIdx >= 0 ? bestRowIdx + 1 : null,
        sampleHeaders
      });
      if (firstIdx >= 0 && bestScore > 0) {
        bestRowIdx = firstIdx;
      } else {
        // Still attempt parsing with first non-empty row if it has >= 2 columns
        if (firstIdx >= 0 && rawRows[firstIdx].filter((c) => String(c ?? '').trim() !== '').length >= 2) {
          bestRowIdx = firstIdx;
        } else {
          continue;
        }
      }
    } else {
      diagnostics.push({
        sheetName,
        detectedHeaderRow: bestRowIdx + 1,
        sampleHeaders
      });
    }

    const headerRow = rawRows[bestRowIdx].map((c) => String(c ?? '').trim());
    const dataRows = rawRows.slice(bestRowIdx + 1).filter(
      (r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== '')
    );

    if (dataRows.length > 0) {
      tables.push({
        sheetName,
        headerRowIndex: bestRowIdx,
        headers: headerRow,
        dataRows,
        sampleHeaders
      });
    }
  }

  return { sheetNames, tables, diagnostics };
}

/**
 * Helper to infer unit & priceType cleanly
 */
function inferUnitAndPriceType(
  rawUnit: string,
  rawPriceType: string,
  capacityRange: string
): { unit: 'W' | 'KW' | 'MW'; priceType: 'Fixed' | 'Per KW' | 'Per MW' | 'Per W' } {
  const uStr = rawUnit.trim().toUpperCase();
  const capLower = capacityRange.toLowerCase();

  let unit: 'W' | 'KW' | 'MW' = 'KW';
  if (uStr === 'MW' || uStr.includes('MEGA')) {
    unit = 'MW';
  } else if (uStr === 'W' || uStr === 'WATT' || uStr === 'WATTS') {
    unit = 'W';
  } else if (uStr === 'KW' || uStr === 'KWP') {
    unit = 'KW';
  } else {
    // Infer from capacityRange text
    if (/\bmw\b|mwp/i.test(capLower)) unit = 'MW';
    else if (/\bwatt\b|\bwp\b/i.test(capLower) && !/\bkw/i.test(capLower)) unit = 'W';
    else unit = 'KW';
  }

  const ptLower = rawPriceType.trim().toLowerCase();
  let priceType: 'Fixed' | 'Per KW' | 'Per MW' | 'Per W' =
    unit === 'MW' ? 'Per MW' : unit === 'W' ? 'Per W' : 'Per KW';

  if (ptLower) {
    if (ptLower.includes('fix') || ptLower.includes('lump') || ptLower.includes('flat') || ptLower.includes('total')) {
      priceType = 'Fixed';
    } else if (ptLower.includes('mw')) {
      priceType = 'Per MW';
    } else if (ptLower.includes('watt') || ptLower === 'per w' || ptLower.includes('/w')) {
      priceType = 'Per W';
    } else if (ptLower.includes('kw')) {
      priceType = 'Per KW';
    }
  }

  return { unit, priceType };
}

/**
 * Column finder helper with exact match first, then substring match
 */
function findColumnIndex(headers: string[], exactAliases: string[], partialAliases: string[] = []): number {
  const strippedHeaders = headers.map((h) => stripHeaderKey(h));
  const normHeaders = headers.map((h) => normalizeHeaderText(h));

  // 1. Exact stripped match
  for (const alias of exactAliases) {
    const idx = strippedHeaders.findIndex((sh) => sh === alias);
    if (idx !== -1) return idx;
  }

  // 2. Partial normalized word match
  for (const partial of partialAliases) {
    const idx = normHeaders.findIndex((nh) => nh.includes(partial));
    if (idx !== -1) return idx;
  }

  return -1;
}

const GENERIC_SHEET_NAMES = new Set([
  'sheet1', 'sheet2', 'sheet3', 'pricing', 'pricingmatrix', 'matrix',
  'slabs', 'capacityslabs', 'rates', 'data', 'commission', 'commissionmatrix',
  'packageplans', 'proposals', 'master'
]);

/**
 * Parse Pricing / Commission Workbook across ALL worksheets, supporting:
 * - Tabular sheets
 * - Cross-Tab Matrix sheets with Tier columns (T1, T2, T3, T7k, T0 Bhimani...)
 * - Cross-Tab Matrix sheets with Capacity Bracket columns (1-10 kW, 11-25 kW, ABOVE 5 MW...)
 */
export async function parsePricingOrCommissionWorkbook(
  file: File,
  options: {
    mode: 'pricing' | 'commission';
    knownCategories: string[];
    knownScopes: ScopeDocument[];
    fallbackCategory: string;
    fallbackScope: string;
    fallbackRole?: 'Designer' | 'Sales';
  }
): Promise<WorkbookParseResult<ParsedSlabRecord>> {
  const { sheetNames, tables, diagnostics } = await readWorkbookTables(file);
  const parsedRows: ParsedSlabRecord[] = [];

  for (const table of tables) {
    const { sheetName, headers, dataRows } = table;

    // Identify standard metadata columns
    const catCol = findColumnIndex(
      headers,
      ['category', 'tier', 'pricingcategory', 'clienttier', 'pricingtier', 'clientcategory', 'tiername'],
      ['pricing category', 'client tier', 'pricing tier', 'category']
    );
    const scopeCol = findColumnIndex(
      headers,
      ['scope', 'scopeofwork', 'workscope', 'service', 'deliverable', 'package', 'worktype'],
      ['scope of work', 'work scope', 'deliverable']
    );
    const subCol = findColumnIndex(
      headers,
      ['subservice', 'tiertype', 'variant', 'subtier', 'subcategory', 'servicevariant'],
      ['sub service', 'sub-service', 'tier type', 'variant']
    );
    const capCol = findColumnIndex(
      headers,
      ['capacityrange', 'capacity', 'slab', 'range', 'kwrange', 'systemsize', 'plantcapacity', 'capacityslab'],
      ['capacity range', 'kw range', 'system size', 'plant capacity']
    );
    const unitCol = findColumnIndex(headers, ['unit', 'capacityunit', 'uom']);
    const priceTypeCol = findColumnIndex(
      headers,
      ['pricetype', 'ratetype', 'billingtype', 'model', 'type', 'pricingmodel'],
      ['price type', 'rate type', 'billing type']
    );
    const priceCol = findColumnIndex(
      headers,
      ['price', 'priceinr', 'rate', 'rateinr', 'charge', 'charges', 'amount', 'baseprice', 'inr', 'cost', 'commissionrate', 'commission'],
      ['price (inr)', 'rate (inr)', 'base price', 'commission rate']
    );
    const roleCol = findColumnIndex(headers, ['role', 'targetrole', 'employeerole', 'designation']);
    const maxCapCol = findColumnIndex(headers, ['maxcap', 'maxcapinr', 'maxcommission', 'payoutcap', 'cap']);

    // Identify Matrix / Cross-Tab columns
    const tierColumns: { index: number; tierName: string }[] = [];
    const bracketColumns: { index: number; bracketName: string }[] = [];

    headers.forEach((h, idx) => {
      if (idx === catCol || idx === scopeCol || idx === subCol || idx === capCol || idx === unitCol || idx === priceTypeCol || idx === priceCol || idx === roleCol || idx === maxCapCol) {
        return;
      }
      if (isTierHeader(h)) {
        tierColumns.push({ index: idx, tierName: resolveCanonicalCategory(h, options.knownCategories) });
      } else if (isCapacityBracketHeader(h)) {
        bracketColumns.push({ index: idx, bracketName: h.trim() });
      }
    });

    // Determine fallback category & scope from sheet name if informative
    const sheetStripped = stripHeaderKey(sheetName);
    const sheetIsTier = isTierHeader(sheetName) || options.knownCategories.some(
      (c) => normalizeCategoryKey(c) === normalizeCategoryKey(sheetName)
    );
    const sheetFallbackCat = sheetIsTier
      ? resolveCanonicalCategory(sheetName, options.knownCategories)
      : options.fallbackCategory;

    const sheetIsGeneric = GENERIC_SHEET_NAMES.has(sheetStripped) || sheetIsTier;
    const sheetExistingScope = options.knownScopes.find(
      (s) => normalizeScopeForComparison(s.name) === normalizeScopeForComparison(sheetName)
    );
    const sheetFallbackScope = sheetExistingScope
      ? toCanonicalScopeDisplay(sheetExistingScope.name, options.knownScopes)
      : !sheetIsGeneric
      ? toCanonicalScopeDisplay(sheetName, options.knownScopes)
      : toCanonicalScopeDisplay(options.fallbackScope, options.knownScopes);

    // Carry-forward state for merged/grouped blocks within this sheet
    let carryCategory = sheetFallbackCat;
    let carryScope = sheetFallbackScope;
    let carrySubService = 'Standard';
    let carryRole: 'Designer' | 'Sales' = options.fallbackRole || 'Designer';

    // Helper to resolve scope casing cleanly with canonical hyphenation
    const resolveScopeName = (raw: string): string => {
      const trimmed = raw.trim();
      if (!trimmed) return carryScope;
      return toCanonicalScopeDisplay(trimmed, options.knownScopes);
    };

    // CASE 1: Matrix / Cross-Tab with Tier columns (e.g., T1, T2, T3, T7k, T0 Bhimani)
    if (options.mode === 'pricing' && priceCol === -1 && tierColumns.length >= 2) {
      for (const row of dataRows) {
        const rawScope = scopeCol >= 0 ? String(row[scopeCol] ?? '').trim() : '';
        if (rawScope) {
          const nextScope = resolveScopeName(rawScope);
          if (nextScope.toLowerCase() !== carryScope.toLowerCase()) {
            carrySubService = 'Standard';
          }
          carryScope = nextScope;
        }
        const rawSub = subCol >= 0 ? String(row[subCol] ?? '').trim() : '';
        if (rawSub) carrySubService = rawSub;
        const subService = (!carrySubService || carrySubService.toLowerCase() === 'standard / none') ? 'Standard' : carrySubService;

        const capacityRange = capCol >= 0 ? String(row[capCol] ?? '').trim() : '';
        if (!capacityRange) continue;

        const rawUnit = unitCol >= 0 ? String(row[unitCol] ?? '') : '';
        const rawType = priceTypeCol >= 0 ? String(row[priceTypeCol] ?? '') : '';
        const { unit, priceType } = inferUnitAndPriceType(rawUnit, rawType, capacityRange);

        for (const tc of tierColumns) {
          const price = parseNumericCell(row[tc.index]);
          if (price === null || !isZeroOrPositive(price)) continue;

          parsedRows.push({
            category: tc.tierName,
            scope: carryScope,
            subService,
            capacityRange,
            unit,
            priceType,
            price
          });
        }
      }
      continue;
    }

    // CASE 2: Matrix / Cross-Tab with Capacity Bracket columns (e.g., 1-10 kW, 11-25 kW, ABOVE 5 MW)
    if (capCol === -1 && bracketColumns.length >= 2) {
      for (const row of dataRows) {
        if (catCol >= 0) {
          const rawCat = String(row[catCol] ?? '').trim();
          if (rawCat) carryCategory = resolveCanonicalCategory(rawCat, options.knownCategories);
        }
        if (scopeCol >= 0) {
          const rawScope = String(row[scopeCol] ?? '').trim();
          if (rawScope) {
            const nextScope = resolveScopeName(rawScope);
            if (nextScope.toLowerCase() !== carryScope.toLowerCase()) {
              carrySubService = 'Standard';
            }
            carryScope = nextScope;
          }
        }
        if (subCol >= 0) {
          const rawSub = String(row[subCol] ?? '').trim();
          if (rawSub) carrySubService = rawSub;
        }
        const subService = (!carrySubService || carrySubService.toLowerCase() === 'standard / none') ? 'Standard' : carrySubService;

        if (roleCol >= 0) {
          const rawRole = String(row[roleCol] ?? '').trim().toLowerCase();
          if (rawRole.includes('sale')) carryRole = 'Sales';
          else if (rawRole.includes('design')) carryRole = 'Designer';
        }
        const maxCommission = maxCapCol >= 0 ? parseNumericCell(row[maxCapCol]) ?? undefined : undefined;
        const rawUnit = unitCol >= 0 ? String(row[unitCol] ?? '') : '';
        const rawType = priceTypeCol >= 0 ? String(row[priceTypeCol] ?? '') : '';

        for (const bc of bracketColumns) {
          const price = parseNumericCell(row[bc.index]);
          if (price === null || !isZeroOrPositive(price)) continue;

          const { unit, priceType } = inferUnitAndPriceType(rawUnit, rawType, bc.bracketName);
          parsedRows.push({
            category: carryCategory,
            scope: carryScope,
            subService,
            capacityRange: bc.bracketName,
            unit,
            priceType,
            price,
            ...(options.mode === 'commission' ? { role: carryRole, maxCommission } : {})
          });
        }
      }
      continue;
    }

    // CASE 3: Standard Tabular Layout
    if (capCol >= 0 && priceCol >= 0) {
      for (const row of dataRows) {
        const capacityRange = String(row[capCol] ?? '').trim();
        const price = parseNumericCell(row[priceCol]);
        if (!capacityRange || price === null || !isZeroOrPositive(price)) continue;

        if (catCol >= 0) {
          const rawCat = String(row[catCol] ?? '').trim();
          if (rawCat) carryCategory = resolveCanonicalCategory(rawCat, options.knownCategories);
        }
        if (scopeCol >= 0) {
          const rawScope = String(row[scopeCol] ?? '').trim();
          if (rawScope) {
            const nextScope = resolveScopeName(rawScope);
            if (nextScope.toLowerCase() !== carryScope.toLowerCase()) {
              carrySubService = 'Standard';
            }
            carryScope = nextScope;
          }
        }
        if (subCol >= 0) {
          const rawSub = String(row[subCol] ?? '').trim();
          if (rawSub) carrySubService = rawSub;
          else if (scopeCol >= 0 && String(row[scopeCol] ?? '').trim()) carrySubService = 'Standard';
        }
        const subService = (!carrySubService || carrySubService.toLowerCase() === 'standard / none') ? 'Standard' : carrySubService;

        if (roleCol >= 0) {
          const rawRole = String(row[roleCol] ?? '').trim().toLowerCase();
          if (rawRole.includes('sale')) carryRole = 'Sales';
          else if (rawRole.includes('design')) carryRole = 'Designer';
        }
        const maxCommission = maxCapCol >= 0 ? parseNumericCell(row[maxCapCol]) ?? undefined : undefined;

        const rawUnit = unitCol >= 0 ? String(row[unitCol] ?? '') : '';
        const rawType = priceTypeCol >= 0 ? String(row[priceTypeCol] ?? '') : '';
        const { unit, priceType } = inferUnitAndPriceType(rawUnit, rawType, capacityRange);

        parsedRows.push({
          category: carryCategory,
          scope: carryScope,
          subService,
          capacityRange,
          unit,
          priceType,
          price,
          ...(options.mode === 'commission' ? { role: carryRole, maxCommission } : {})
        });
      }
    }
  }

  return {
    rows: parsedRows,
    sheetNames,
    diagnostics
  };
}

/**
 * Parse Package Plans workbook across all worksheets with auto header detection
 */
export interface ParsedPackagePlanRow {
  id?: string;
  scope: string;
  projectsPerMonth: number;
  durationMonths: number;
  upfrontPrice: number;
  bonusProjects: number;
  status: 'active' | 'inactive';
}

export async function parsePackagePlansWorkbook(
  file: File
): Promise<WorkbookParseResult<ParsedPackagePlanRow>> {
  const { sheetNames, tables, diagnostics } = await readWorkbookTables(file);
  const rows: ParsedPackagePlanRow[] = [];

  for (const table of tables) {
    const { headers, dataRows } = table;
    const idCol = findColumnIndex(headers, ['planid', 'id', 'docid']);
    const scopeCol = findColumnIndex(headers, ['scope', 'scopeofwork', 'package', 'service'], ['scope']);
    const ppmCol = findColumnIndex(
      headers,
      ['monthlyquotappm', 'ppm', 'projectspermonth', 'monthlyquota', 'quota'],
      ['ppm', 'quota']
    );
    const durCol = findColumnIndex(
      headers,
      ['durationmonths', 'duration', 'months', 'term'],
      ['duration', 'month']
    );
    const priceCol = findColumnIndex(
      headers,
      ['upfrontpriceinr', 'upfrontprice', 'priceinr', 'price', 'amount', 'cost'],
      ['upfront', 'price', 'amount']
    );
    const bonusCol = findColumnIndex(headers, ['bonusprojects', 'bonus'], ['bonus']);
    const statusCol = findColumnIndex(headers, ['status', 'state']);

    if (ppmCol === -1 && priceCol === -1) continue;

    for (const row of dataRows) {
      const ppm = ppmCol >= 0 ? parseNumericCell(row[ppmCol]) : null;
      const price = priceCol >= 0 ? parseNumericCell(row[priceCol]) : null;
      if (ppm === null && price === null) continue;

      const scope = scopeCol >= 0 && String(row[scopeCol] ?? '').trim()
        ? String(row[scopeCol]).trim()
        : 'Pre-Design';
      const dur = durCol >= 0 ? parseNumericCell(row[durCol]) ?? 1 : 1;
      const bonus = bonusCol >= 0 ? parseNumericCell(row[bonusCol]) ?? 0 : 0;
      const rawStatus = statusCol >= 0 ? String(row[statusCol] ?? '').trim().toLowerCase() : 'active';
      const id = idCol >= 0 ? String(row[idCol] ?? '').trim() : undefined;

      rows.push({
        id: id || undefined,
        scope,
        projectsPerMonth: ppm ?? 100,
        durationMonths: dur,
        upfrontPrice: price ?? 0,
        bonusProjects: bonus,
        status: rawStatus === 'inactive' ? 'inactive' : 'active'
      });
    }
  }

  return { rows, sheetNames, diagnostics };
}

/**
 * Parse Proposals workbook across all worksheets with auto header detection
 */
export interface ParsedProposalRow {
  proposalNumber: string;
  pricingCategory: string;
  clientName: string;
  status: 'approved' | 'active' | 'pending' | 'draft';
}

export async function parseProposalsWorkbook(
  file: File,
  knownCategories: string[]
): Promise<WorkbookParseResult<ParsedProposalRow>> {
  const { sheetNames, tables, diagnostics } = await readWorkbookTables(file);
  const rows: ParsedProposalRow[] = [];

  for (const table of tables) {
    const { headers, dataRows } = table;
    const numCol = findColumnIndex(
      headers,
      ['proposalnumber', 'proposalref', 'proposalreference', 'proposalno', 'proposal', 'refno'],
      ['proposal']
    );
    const tierCol = findColumnIndex(
      headers,
      ['pricingcategorytier', 'pricingcategory', 'linkedpricingcategory', 'category', 'tier', 'clienttier'],
      ['category', 'tier']
    );
    const clientCol = findColumnIndex(
      headers,
      ['clientpartner', 'clientname', 'clientaccount', 'client', 'partner', 'account', 'companyname'],
      ['client', 'partner', 'account']
    );
    const statusCol = findColumnIndex(headers, ['status', 'state']);

    if (numCol === -1) continue;

    for (const row of dataRows) {
      const pNum = String(row[numCol] ?? '').trim().toUpperCase();
      if (!pNum) continue;

      const rawTier = tierCol >= 0 ? String(row[tierCol] ?? '').trim() : 'T1';
      const tier = resolveCanonicalCategory(rawTier || 'T1', knownCategories) || 'T1';
      const client = clientCol >= 0 ? String(row[clientCol] ?? '').trim() : '';
      const rawStatus = statusCol >= 0 ? String(row[statusCol] ?? '').trim().toLowerCase() : 'approved';
      const status = (['approved', 'active', 'pending', 'draft'].includes(rawStatus)
        ? rawStatus
        : 'approved') as 'approved' | 'active' | 'pending' | 'draft';

      rows.push({
        proposalNumber: pNum,
        pricingCategory: tier,
        clientName: client,
        status
      });
    }
  }

  return { rows, sheetNames, diagnostics };
}

/**
 * Chunked Firestore writeBatch commit (<= 450 operations per batch)
 */
export interface BatchWriteOperation {
  ref: DocumentReference;
  data: Record<string, any>;
}

export async function commitChunkedFirestoreWrites(
  operations: BatchWriteOperation[],
  chunkSize: number = 450
): Promise<number> {
  if (operations.length === 0) return 0;
  const limit = Math.min(450, Math.max(1, chunkSize));
  let committed = 0;

  for (let i = 0; i < operations.length; i += limit) {
    const chunk = operations.slice(i, i + limit);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.set(op.ref, sanitizeFirestorePayload(op.data), { merge: true });
    }
    await batch.commit();
    committed += chunk.length;
  }

  return committed;
}
