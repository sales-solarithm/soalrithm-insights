export const COLLECTIONS = {
  USERS: 'users',
  EMPLOYEES: 'employees',
  APPROVALS: 'approvals',
  AUDIT_LOGS: 'auditLogs',
  APPS: 'registeredApps',
  APP_REGISTRY: 'registeredApps',
  REGISTERED_APPS: 'registeredApps',
  CLIENTS: 'clients',
  PROJECTS: 'projects',
  SCOPES: 'scopes',
  PRICING_RULES: 'pricingRules',
  PROPOSALS: 'proposals',
  CHANGE_REQUESTS: 'changeRequests',
  PACKAGE_PLANS: 'packagePlans',
  PRICING_CATEGORIES: 'pricingCategories',
  COMMISSION_RULES: 'commissionRules',
  INVOICES: 'invoices',
  INCOMES: 'incomes',
  EXPENSES: 'expenses',
  DEPARTMENTS: 'departments',
  SALARY_SLIPS: 'salarySlips',
  SALARY_HISTORY: 'salaryHistory',
  COUNTERS: 'counters',
  SALARY_SLIP_COUNTERS: 'salarySlipCounters'
} as const;

export const APPROVAL_TYPES = {
  PASSWORD_RESET_REQUEST: 'PASSWORD_RESET_REQUEST',
  PASSWORD_RESET: 'PASSWORD_RESET_REQUEST'
} as const;

export const APPROVAL_STATUS = {
  PENDING: 'pending',
  APPROVED: 'APPROVED',
  REJECTED: 'rejected'
} as const;

export const EMPLOYEE_FIELDS = {
  EMAIL: 'email',
  NAME: 'name',
  PHONE: 'phone',
  DEPARTMENT: 'department',
  DESIGNATION: 'designation',
  ROLE: 'role',
  EMPLOYEE_ID: 'employeeId',
  DATE_OF_JOINING: 'dateOfJoining',
  DATE_OF_BIRTH: 'dateOfBirth',
  BANK_NAME: 'bankName',
  ACCOUNT_NUMBER: 'accountNumber',
  IFSC_CODE: 'ifscCode',
  PAN_CARD_NUMBER: 'panCardNumber',
  AADHAAR_CARD_NUMBER: 'aadhaarCardNumber',
  HOUSE_ADDRESS: 'houseAddress',
  PERSONAL_EMAIL_ADDRESS: 'personalEmailAddress',
  CREATED_AT: 'createdAt',
  UPDATED_AT: 'updatedAt'
} as const;

export const REGISTERED_APP_FIELDS = {
  NAME: 'name',
  URL: 'url',
  DESCRIPTION: 'description',
  ICON: 'icon',
  CATEGORY: 'category',
  ACTIVE: 'active',
  ALLOWED_ROLES: 'allowedRoles',
  CREATED_AT: 'createdAt'
} as const;
export const CLIENT_STATUS = { PENDING: 'pending_approval', APPROVED: 'approved', REJECTED: 'rejected' } as const;
export const PROJECT_STATUS = { NOT_STARTED: 'not_started', IN_PROGRESS: 'in_progress', REQUIRED_DATA_PENDING: 'required_data_pending', IN_REVISION: 'in_revision', IN_VERIFICATION: 'in_verification', DELAYED: 'delayed', COMPLETED: 'completed' } as const;
export const CLIENT_FIELDS = { COMPANY_NAME: 'companyName', CONTACT_PERSON: 'contactPerson', EMAIL: 'email', PHONE: 'phone', CITY: 'city', GSTIN: 'gstin', PRICING_CATEGORY: 'pricingCategory', SALES_PERSON_EMAIL: 'salesPersonEmail', PROPOSAL_NUMBER: 'proposalNumber', STATUS: 'status', CREATED_AT: 'createdAt' } as const;
export const PROJECT_FIELDS = {
  PROJECT_NUMBER: 'projectNumber',
  SR_NUMBER: 'srNumber',
  PROJECT_NAME: 'projectName',
  CLIENT_ID: 'clientId',
  CLIENT_NAME: 'clientName',
  SCOPE_OF_WORK: 'scopeOfWork',
  SUB_SERVICE: 'subService',
  PLANT_CAPACITY: 'plantCapacity',
  CAPACITY_UNIT: 'capacityUnit',
  LOCATION: 'location',
  DESIGNER_EMAIL: 'designerEmail',
  DESIGNER_NAME: 'designerName',
  SALES_PERSON_EMAIL: 'salesPersonEmail',
  SALES_PERSON: 'salesPerson',
  SALES_PERSON_NAME: 'salesPersonName',
  PRICING_CATEGORY: 'pricingCategory',
  STATUS: 'status',
  DATE: 'date',
  PROJECT_DATE: 'projectDate',
  CREATED_AT: 'createdAt',
  UPDATED_AT: 'updatedAt',
  UPGRADE_HISTORY: 'upgradeHistory',
  ASSIGNED_SCOPES: 'assignedScopes',
  MODULES: 'modules',
  PAYMENT_STATUS: 'paymentStatus'
} as const;

export interface CanonicalModulePhase {
  phaseKey: string;
  phaseName: string;
  status: 'not_started' | 'in_progress' | 'in_revision' | 'completed';
  assignedDesignerEmail: string;
  assignedDesignerName?: string;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface CanonicalProjectDocument {
  id?: string;
  projectNumber: string;
  srNumber: string;
  projectName: string;
  clientId: string;
  clientName: string;
  projectDate: string;
  date: string;
  createdAt: any;
  updatedAt?: any;
  scopeOfWork: string;
  subService?: string;
  plantCapacity: number | null;
  capacityUnit: 'KW' | 'MW';
  location: string;
  assignedScopes?: Record<string, string | undefined>;
  modules?: CanonicalModulePhase[];
  status: 'not_started' | 'in_progress' | 'in_revision' | 'completed';
  designerEmail?: string;
  designerName?: string;
  salesPersonEmail?: string;
  salesPerson?: string;
  salesPersonName?: string;
  pricingCategory?: 'T1' | 'T2' | 'T3' | 'T4';
  rate?: number | null;
  projectValue?: number | null;
  projectCost?: number | null;
  paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';
  upgradeHistory?: ProjectUpgradeRecord[];
}

/**
 * A single recorded modification to an already-created project (a scope or
 * capacity change requested after the project's original entry). This is
 * deliberately separate from the project's own `createdAt`/`date` fields --
 * those are never touched by an upgrade event; `upgradeDate` is the only
 * place "when this change happened" is recorded.
 *
 * `invoicedInPeriod` and `incentivePaidInSlip` start out null and are meant
 * to be filled in later, once billing/payroll logic actually consumes this
 * record -- they exist now so that future logic has an idempotency key to
 * check against (has this specific upgrade's delta already been billed or
 * paid?) rather than needing to infer it from invoice/slip contents.
 */
export interface ProjectUpgradeRecord {
  upgradeId: string;
  upgradeDate: string; // ISO date string -- when the modification occurred
  previousScope: string;
  newScope: string;
  previousCapacity: string | number;
  newCapacity: string | number;
  // Positive = cost increase, negative = cost decrease, 0 = no cost impact.
  costDifferential: number;
  reason?: string;
  // Period key (e.g. "2026-09") or invoice ID once the delta has been
  // billed to the client. Null until that happens.
  invoicedInPeriod?: string | null;
  // Salary slip number once the incentive delta has been paid to the
  // assigned designer(s). Null until that happens.
  incentivePaidInSlip?: string | null;
}

export interface PricingCategoryHistoryPeriod {
  tier: string;
  effectiveFrom: string; // ISO date YYYY-MM-DD or ISO string
  effectiveTo?: string | null; // ISO date YYYY-MM-DD or null for open-ended
}

export interface ClientSubscriptionPlan {
  planId?: string;
  planName?: string;
  scopeCovered: string; // e.g. 'Pre-Design', 'Detailed Engineering'
  totalAllowedProjects: number; // e.g. 10
  upfrontPrice: number; // Retainer invoice amount, e.g. 50000
  durationMonths?: number; // e.g. 3, 6, 12
  startDate: string; // ISO date YYYY-MM-DD
  endDate: string; // ISO date YYYY-MM-DD
  active?: boolean;
}

export type CommercialModel = 'PER_KW' | 'FIXED_PACKAGE';

export interface PackagePlanDocument {
  id: string;
  scope: string; // e.g. 'Pre-Design', 'Post-Design'
  projectsPerMonth: number; // e.g. 100, 200, 300
  durationMonths: number; // e.g. 1, 3, 6
  upfrontPrice: number; // Retainer invoice amount in INR
  bonusProjects: number; // Extra free project quota
  totalAllowedProjects: number; // (projectsPerMonth * durationMonths) + bonusProjects
  status: 'active' | 'inactive';
  createdAt?: any;
  updatedAt?: any;
}

export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ChangeRequestDocument {
  id: string;
  projectId: string;
  projectNumber: string;
  requestedBy: string; // Email or name of requester
  fieldToChange: string; // Field identifier e.g. 'scopeOfWork', 'plantCapacity', 'designerEmail', 'pricingCategory'
  currentValue: any;
  requestedValue: any;
  reason?: string;
  status: ChangeRequestStatus;
  rejectionReason?: string | null;
  rejectedBy?: string | null;
  approvedBy?: string | null;
  createdAt: any;
  updatedAt?: any;
  resolvedAt?: any | null;
}

export interface ScopeDocument {
  id: string;
  name: string;
  hasSubServices: boolean;
  subServices: string[];
  createdAt?: any;
  updatedAt?: any;
}

export interface CapacityRow {
  capacityRange: string;
  unit: 'W' | 'KW' | 'MW';
  price: number;
  priceType: 'Fixed' | 'Per KW' | 'Per MW' | 'Per W';
}

export interface PricingRuleDocument {
  id: string;
  category: string;         // Active Tier: "T1", "T2", "T3", "T4", "T5", "T7k", "T0 Bhimani"
  scope: string;            // Normalized Scope Name
  subService?: string;      // Sub-tier name or "Standard" / "N/A"
  priceType?: 'Per KW' | 'Fixed' | 'Per MW' | string;
  basePrice?: number;       // Base/Flat rate fallback
  capacityRows: CapacityRow[];
  updatedAt?: any;
  createdAt?: any;
}

export interface PricingCategoryDocument {
  id: string;
  name: string;             // Canonical Tier Name e.g. "T0 Bhimani", "T1", "T7k"
  createdAt?: any;
  updatedAt?: any;
}

export interface SheetDiagnosticInfo {
  sheetName: string;
  detectedHeaderRow: number | null;
  sampleHeaders: string[][];
}

export interface ImportSlabDiff {
  category: string;
  scope: string;
  subService: string;
  capacityRange: string;
  unit: 'W' | 'KW' | 'MW';
  priceType: 'Fixed' | 'Per KW' | 'Per MW' | 'Per W';
  oldPrice?: number;
  newPrice: number;
  type: 'new' | 'modified' | 'identical';
  role?: 'Designer' | 'Sales';
  maxCommission?: number;
}

export interface ImportIntegrityWarning {
  type: 'overlap' | 'gap';
  ruleLabel: string;
  message: string;
}

export interface ImportInspectionReport {
  totalRowsParsed: number;
  newCategories: string[];
  newScopes: { name: string; subServices: string[] }[];
  newSlabs: ImportSlabDiff[];
  modifiedSlabs: ImportSlabDiff[];
  identicalCount: number;
  targetRulesCount: number;
  mode?: 'pricing' | 'commission';
  sheetNames?: string[];
  diagnostics?: SheetDiagnosticInfo[];
  integrityWarnings?: ImportIntegrityWarning[];
}

export interface CommissionRuleDocument {
  id: string;
  role: 'designer' | 'sales' | 'Designer' | 'Sales';
  scope: string;
  subService?: string;
  maxCommission: number;    // Absolute payout ceiling per project in ₹ (e.g., 50000)
  minCommission?: number;   // Floor payout for micro-projects
  capacityRows: CapacityRow[];
  updatedAt?: any;
  createdAt?: any;
}

export interface ProposalDocument {
  id: string;
  proposalNumber: string;
  pricingCategory: string;
  createdAt?: any;
  updatedAt?: any;
  clientName?: string;
  clientId?: string;
  status?: string;
}

export interface DepartmentDocument {
  id: string;
  name: string; // e.g. "Sales & Business Development", "Solar Engineering & Design"
  code: string; // e.g. "SALES", "ENG", "OPS"
  description: string;
  headOfDepartment: string;
  availableRoles: string[]; // e.g. ['designer', 'lead_designer', 'manager', 'admin']
  createdAt: string;
  updatedAt: string;
}

export interface AppDocument {
  id: string;
  appName: string;
  appId: string;
  url: string;
  description: string;
  status: 'active' | 'inactive';
  allowedRoles: string[];
  allowedEmployees: string[]; // array of employee IDs or emails authorized to launch this tool
  createdAt: string;
  icon?: string;
  category?: string;
  updatedAt?: string;
}

export interface ClientDocument {
  id: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone?: string;
  mobile?: string;
  city?: string;
  gstin?: string;
  pricingCategory?: string;
  salesPersonEmail?: string;
  salesPersonName?: string;
  proposalNumber?: string;
  status: 'pending_approval' | 'approved' | 'rejected' | string;
  commercialModel?: CommercialModel;
  subscriptionPlan?: ClientSubscriptionPlan;
  createdAt?: any;
  updatedAt?: any;
  approvedAt?: any;
  [key: string]: any;
}

export interface EmployeeDocument {
  id: string;
  name: string;
  email: string;
  department: string;
  designation: string;
  role: string;
  employeeId?: string;
  empId?: string;
  phone?: string;
  mobile?: string;
  status?: 'active' | 'inactive' | 'on_leave';
  dateOfJoining?: string;
  dateOfBirth?: string;
  basicPay?: number;
  basic?: number;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  panCardNumber?: string;
  aadhaarCardNumber?: string;
  houseAddress?: string;
  personalEmailAddress?: string;
  uan?: string;
  pfNo?: string;
  esicNo?: string;
  createdAt?: any;
  updatedAt?: any;
  [key: string]: any;
}

export interface InvoiceTotals {
  subtotal: number;
  discount?: number;
  taxableAmount?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  totalTax?: number;
  payable: number;
}

export interface InvoiceLineItem {
  id: string;
  description: string;
  quantity: number;
  rate: number;
  amount: number;
  hsnSac?: string;
}

export interface InvoiceDocument {
  id: string;
  invoiceNumber: string;
  invDate: string; // ISO date YYYY-MM-DD
  dueDate?: string;
  clientId: string;
  clientName: string;
  clientGstin?: string;
  clientAddress?: string;
  status: 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  lineItems: InvoiceLineItem[];
  totals: InvoiceTotals;
  amountReceived?: number;
  balanceDue?: number;
  paymentDate?: string | null;
  paymentMode?: string;
  notes?: string;
  isRetainer?: boolean;
  packagePlanId?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface SalarySlipDocument {
  id: string;
  slipNumber: string;
  employeeId: string;
  employeeName: string;
  month: number;
  year: number;
  paymentDate: string;
  baseSalary: number;
  commissions: number;
  incentives?: number;
  deductions?: number;
  netSalary: number;
  status: 'DRAFT' | 'GENERATED' | 'PAID';
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  panCardNumber?: string;
  uan?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ApprovalDocument {
  id: string;
  type: 'PASSWORD_RESET_REQUEST' | 'CLIENT_APPROVAL' | 'DESIGN_VERIFICATION' | 'FIELD_CHANGE_REQUEST' | string;
  status: 'pending' | 'APPROVED' | 'rejected' | string;
  requestedBy: string;
  targetId?: string;
  details?: Record<string, any>;
  createdAt: any;
  resolvedAt?: any | null;
  resolvedBy?: string | null;
  rejectionReason?: string | null;
}

// ============================================================================
// MASTER ECOSYSTEM SCHEMA SPECIFICATION (SSOT)
// ============================================================================

/**
 * 2. Master Client Document Contract (/clients/{clientId})
 */
export interface MasterClientDocument {
  id: string;                      // Firestore Doc ID (or sanitized GSTIN / slug)
  companyName: string;             // Legal Business Name
  contactPerson: string;
  email: string;
  phone: string;
  city: string;
  address: string;                 // Full registered street/billing address
  billingAddress: string;
  gstin: string;                   // 15-character statutory GSTIN (State code derived from first 2 digits)
  state?: string;                  // Full state name (e.g., "Gujarat", "Maharashtra")
  pricingCategory: string;         // Current Active Tier (e.g. "T1", "T7k", "T0 Bhimani")
  commercialModel: 'PER_KW' | 'FIXED_PACKAGE';
  
  // Package Retainer Specification (if commercialModel == 'FIXED_PACKAGE')
  subscriptionPlan?: {
    planId: string;
    scopeCovered: string;
    projectsPerMonth: number;
    durationMonths: number;
    upfrontPrice: number;
    bonusProjects: number;
    totalAllowedProjects: number;
    startDate: string;             // ISO date
    endDate: string;               // ISO date
    status: 'active' | 'expired' | 'cancelled';
  };

  // Audit Trail of Rate Transitions (Prevents breaking past billing when rates change)
  pricingCategoryHistory?: {
    category: string;              // Tier assigned
    effectiveFrom: string;         // ISO date (start of validity)
    effectiveTo: string | null;    // ISO date (null for current open-ended tier)
    reason?: string;
    updatedBy?: string;
  }[];

  salesPerson: string;             // Clean Name (e.g. "Savani Hasti", "Jay Shah (Owner)")
  salesPersonEmail: string;        // Official work email (@solarithmdesign.com)
  proposalNumber?: string;         // Linked commercial proposal
  status: 'approved' | 'pending_approval' | 'rejected' | string;
  createdAt: string | any;
  updatedAt: string | any;
  [key: string]: any;
}

/**
 * 3. Master Project Deliverable Contract (/projects/{projectId})
 */
export interface MasterProjectDocument {
  id: string;                      // Firestore Doc ID
  projectNumber: string;           // Canonical reference (e.g., "PRJ-2026-001")
  srNumber?: string;
  projectName: string;
  clientId: string;                // References /clients/{clientId}
  clientName: string;
  plantCapacity: number;           // Capacity in kWp (pure number, zero-preserved)
  capacityUnit: 'KW' | 'MW';
  scopeOfWork: string;             // Exact canonical scope (e.g. "Pipe Calculation", "Pre-Design")
  subService?: string;             // Default "Standard"

  // Dates (PRJ-02 Canonical Date Resolution: projectDate -> date -> createdAt)
  projectDate: string;             // ISO string or YYYY-MM-DD
  date: string;
  createdAt: string | any;
  updatedAt: string | any;

  // Staff Attribution (Both Partner & Staff Eligible)
  designerName: string;            // Clean 2-part name (e.g. "Jay Shah", "Deep Davara", "Parmar Kaushil")
  designerEmail: string;           // Official corporate email (@solarithmdesign.com)
  designerId?: string;             // Canonical Employee ID (e.g. "SDM-JS-001", "SOL-EMP-003")
  isPartnerDesigner?: boolean;     // True if technical partner

  salesPerson: string;             // Clean 2-part name (e.g. "Savani Hasti", "Solarithm Owner")
  salesPersonEmail: string;

  // Commercial Values (Computed via Price Engine SSOT)
  pricingCategory: string;         // Tier at execution time (e.g. "T7k")
  calculatedCost: number;          // Evaluated project value in ₹
  finalCost: number;               // Invoiced value (written unconditionally on manual lock)
  cost: number;
  amount: number;
  totalCost: number;

  designerCommission: number;      // Earned designer incentive in ₹
  designerFee?: number;
  salesCommission: number;         // Earned sales commission in ₹ (₹0 for quota-covered deliverables)
  commission: number;
  totalCommission: number;

  // Payment Status (Synchronized with Invoicing Engine)
  paymentStatus: 'pending' | 'sent' | 'partially_paid' | 'paid' | 'cancelled' | string;
  invoiceStatus?: 'PENDING' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  invoiceId?: string;              // Linked invoice document ID
  invoiceNo?: string;              // e.g. "IN-SRD-2026-038"

  status: 'not_started' | 'in_progress' | 'in_revision' | 'in_verification' | 'completed' | 'approved' | string;
  [key: string]: any;
}

/**
 * 4. Master Change Request Contract (/changeRequests/{requestId})
 */
export interface MasterChangeRequestDocument {
  id?: string;
  projectId: string;               // Target /projects/{id}
  projectNumber: string;
  requestedBy: string;             // Email of requester
  fieldToChange: string;           // e.g., "plantCapacity", "scopeOfWork"
  currentValue: any;
  requestedValue: any;
  reason: string;
  status: 'pending' | 'APPROVED' | 'REJECTED' | 'approved' | 'rejected';
  rejectionReason?: string | null;
  approvedBy?: string | null;
  createdAt: any;
  updatedAt?: any;
  resolvedAt?: any;
  pricingRecalculationTriggered?: boolean;
}

/**
 * 5. Master App Registry Contract (/registeredApps/{appId})
 */
export interface MasterAppRegistryDocument {
  id: string;                      // Tool Slug (e.g. "flow-entry", "designer-studio")
  appId: string;
  appName: string;                 // Display Name: "Solarithm Flow", "Designer Studio"
  url: string;                     // Production deployment route or custom domain
  description: string;
  status: 'active' | 'inactive';
  allowedRoles: string[];          // Authorized RBAC roles
  allowedEmployees: string[];      // Array of authorized employee IDs or work emails
  createdAt: string;
  icon?: string;
  category?: string;
  updatedAt?: string;
}

// ============================================================================
// 6. DATA INTEGRITY & ZERO-VALUE PRESERVATION RULES
// ============================================================================

/**
 * Rule 6.1: Zero-Value Preservation
 * Numeric 0 (e.g. finalCost: 0, salesCommission: 0, basicPay: 0) is valid commercial data
 * and must NEVER be treated as falsy or replaced with a fallback default.
 */
export function isZeroOrPositiveValue(val: unknown): boolean {
  if (val === null || val === undefined || val === '') return false;
  const num = Number(val);
  return !isNaN(num) && num >= 0;
}

export function preserveZeroValue(val: unknown, fallback: number = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  return !isNaN(num) ? num : fallback;
}

/**
 * Rule 6.3: Write Throttling Circuit Breaker
 * Enforces a 15-second cooldown per document ID to prevent quota-exhaustion feedback loops.
 */
const writeThrottleRegistry = new Map<string, number>();

export function checkWriteThrottle(
  docId: string,
  cooldownMs: number = 15000
): { allowed: boolean; remainingMs: number } {
  if (!docId) return { allowed: true, remainingMs: 0 };
  const now = Date.now();
  const lastWrite = writeThrottleRegistry.get(docId) || 0;
  const elapsed = now - lastWrite;
  if (elapsed < cooldownMs) {
    return { allowed: false, remainingMs: cooldownMs - elapsed };
  }
  writeThrottleRegistry.set(docId, now);
  return { allowed: true, remainingMs: 0 };
}

export function resetWriteThrottle(docId?: string): void {
  if (docId) {
    writeThrottleRegistry.delete(docId);
  } else {
    writeThrottleRegistry.clear();
  }
}


