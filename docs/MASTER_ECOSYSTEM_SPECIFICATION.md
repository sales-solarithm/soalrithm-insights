# SOLARITHM UNIVERSE: MASTER ECOSYSTEM DATABASE & PRICING ENGINE SPECIFICATION
**Status:** OFFICIAL PRODUCTION STANDARD (SSOT)  
**Authority:** Enterprise Architecture & Data Engineering  
**Version:** 3.0.0  
**Effective Date:** 2026-12-14  

---

## 0. EXECUTIVE DECLARATION OF AUTHORITY

The legacy Nexus Admin Console is **officially DECOMMISSIONED and INACTIVE**.

**Solarithm Universe** (formerly Solarithm Insight) is the **SOLE AND EXCLUSIVE MASTER DATABASE (Single Source of Truth - SSOT)** for all operational, financial, and personnel records across the Solarithm ecosystem.

All satellite applications and workflows—including:
- **Solarithm Flow** (Project Entry & Sales Pipeline)
- **Designer Studio** (CAD Deliverables & Milestone Management)
- **Reach** (Outreach & Client Communications)
- **Satellite App Launcher** (Authorized Tool Directory)

**MUST read from and write directly to the Solarithm Universe Firestore database schema.** No satellite application may implement, fork, or maintain disconnected or conflicting business logic, hardcoded pricing rates, or private commission models.

```
                              SOLARITHM UNIVERSE
                       (Central Ecosystem Database Core)
                                      │
   ┌───────────────────┬──────────────┼───────────────────┬───────────────────┐
   ▼                   ▼              ▼                   ▼                   ▼
/pricingRules      /clients       /projects          /employees          /changeRequests
/commissionRules   (KYC, Tiers,   (Deliverables,     /users              /approvals
/packagePlans       Retainers)     Costs, Payouts)   (Staff Directory)   (Field Governance)
/scopes
```

---

## 1. COMMERCIAL CORE & PRICING ENGINE CONTRACTS

Satellite applications (such as Solarithm Flow / Project Entry) must strictly evaluate real-time pricing and internal commissions against these four core collections in Solarithm Universe.

### 1.1 Scope Catalog (`/scopes/{scopeId}`)
- **Collection:** `/scopes`
- **Document ID:** Sanitized slug of the scope name (e.g., `pre_design`, `pipe_calculation`, `cei_layouts`, `detailed_engineering`).
- **Schema:**
  ```typescript
  interface ScopeDocument {
    id: string;              // Sanitized slug (e.g. "pipe_calculation")
    name: string;            // Official Title: "Pre-Design", "Pipe Calculation", "Detailed Engineering"
    hasSubServices: boolean; // True if tiering exists
    subServices: string[];   // Array of sub-tiers (e.g. ["Standard", "Express"])
    createdAt: string;       // ISO timestamp
  }
  ```

### 1.2 Client Pricing Matrix (`/pricingRules/{ruleId}`)
Governs rates charged to clients based on plant capacity (kWp).
- **Collection:** `/pricingRules`
- **Document ID Format:** `${category}_${scope}_${subService}` normalized lowercase (e.g., `t7k_pipe_calculation_standard`, `t1_pre_design_standard`).
- **Schema:**
  ```typescript
  interface PricingRuleDocument {
    id: string;               // e.g. "t7k_pipe_calculation_standard"
    category: string;         // Active Tier: "T1", "T2", "T3", "T4", "T5", "T7k", "T0 Bhimani"
    scope: string;            // Normalized Scope Name
    subService?: string;      // Sub-tier name or "Standard" / "N/A"
    priceType?: 'Per KW' | 'Fixed' | 'Per MW';
    basePrice?: number;       // Base/Flat rate fallback
    capacityRows: {
      capacityRange: string;  // e.g. "0-50", "51-200", "ABOVE 200", "0-100000"
      unit: 'W' | 'KW' | 'MW';
      price: number;          // Numeric rate (e.g. 5 for ₹5/kW, 1500 for ₹1,500 fixed)
      priceType: 'Per KW' | 'Fixed' | 'Per MW';
    }[];
    updatedAt: string;
  }
  ```

#### Project Pricing Algorithm for Satellites:
1. **Determine Client Tier:** Retrieve the client's active tier at the project date from `client.pricingCategory` or by checking `client.pricingCategoryHistory` where `projectDate >= effectiveFrom && (effectiveTo == null || projectDate <= effectiveTo)`.
2. **Query Pricing Rule:** Query `/pricingRules` where `category == clientTier` AND `scope == projectScope`.
3. **Capacity Slab Matching:** Iterate through `capacityRows`:
   - Parse `capacityRange` (e.g., `0-50` means `min: 0, max: 50`; `ABOVE 200` means `min: 200, max: Infinity`).
   - Find matching slab where `plantCapacity >= slab.min && plantCapacity <= slab.max`.
4. **Evaluate Value:**
   - If `priceType == 'Per KW'`, `calculatedCost = plantCapacity * slab.price`.
   - If `priceType == 'Fixed'`, `calculatedCost = slab.price`.
   - If `priceType == 'Per MW'`, `calculatedCost = (plantCapacity / 1000) * slab.price`.
5. **Zero Preservation:** If `price == 0`, record `calculatedCost = 0` (never fall back to default when 0 is explicitly configured).

---

### 1.3 Employee Commission Matrix (`/commissionRules/{ruleId}`)
Governs internal remuneration for Designers and Sales Representatives per deliverable.
- **Collection:** `/commissionRules`
- **Document ID Format:** `${role}_${scope}_${subService}` normalized lowercase (e.g., `designer_pipe_calculation_standard`, `sales_pre_design_standard`).
- **Schema:**
  ```typescript
  interface CommissionRuleDocument {
    id: string;               // e.g. "designer_pipe_calculation_standard"
    role: 'designer' | 'sales';
    scope: string;            // Canonical scope name
    subService: string;       // Sub-tier name or "Standard"
    maxCommission: number;    // Absolute payout ceiling per project in ₹ (e.g., 50000)
    minCommission?: number;   // Floor payout for micro-projects (e.g. ₹300 for <10kW)
    capacityRows: {
      capacityRange: string;  // e.g. "0-50", "51-200", "ABOVE 200"
      unit: 'W' | 'KW' | 'MW';
      price: number;
      priceType: 'Per KW' | 'Fixed' | 'Per MW';
    }[];
    updatedAt: string;
  }
  ```

#### Commission Algorithm for Satellites:
1. **Query Rule:** Query `/commissionRules` for the target role (`designer` or `sales`) and deliverable `scope`.
2. **Match Slab:** Match capacity slab from `capacityRows`. Compute `rawCommission = priceType === 'Per KW' ? plantCapacity * price : price`.
3. **Apply Floor:** If `minCommission > 0` and `rawCommission > 0 && rawCommission < minCommission`, set `rawCommission = minCommission`.
4. **Apply Ceiling:** Clamp payout: `finalCommission = Math.min(rawCommission, maxCommission)`.

---

### 1.4 Subscription & Retainer Plans (`/packagePlans/{planId}`)
Governs upfront monthly retainer commitments for enterprise clients.
- **Collection:** `/packagePlans`
- **Document ID Format:** `${cleanScope}_${ppm}_${durationMonths}m` (e.g., `pre_design_100_3m`).
- **Schema:**
  ```typescript
  interface PackagePlanDocument {
    id: string;                    // e.g. "pre_design_100_3m"
    scope: string;                 // e.g. "Pre Design", "Post Design"
    projectsPerMonth: number;      // e.g. 100, 200, 300
    durationMonths: number;        // e.g. 1, 3, 6
    upfrontPrice: number;          // 100% upfront fee in ₹
    bonusProjects: number;         // Promotional free quota
    totalAllowedProjects: number;  // (PPM * Duration) + Bonus
    status: 'active' | 'inactive';
  }
  ```

---

## 2. CLIENT MANAGEMENT & CONTRACTUAL CONTRACTS (`/clients/{clientId}`)

All satellite client onboarding, CRM, and proposal generators must write directly to `/clients`:
```typescript
interface MasterClientDocument {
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
  status: 'approved' | 'pending_approval' | 'rejected';
  createdAt: string;
  updatedAt: string;
}
```

---

## 3. PROJECT DELIVERABLE CONTRACTS (`/projects/{projectId}`)

All satellite project management, CAD workflow, and design entry apps must conform to this exact document structure when creating or updating project deliverables:
```typescript
interface MasterProjectDocument {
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
  paymentStatus: 'pending' | 'sent' | 'partially_paid' | 'paid' | 'cancelled';
  invoiceStatus?: 'PENDING' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  invoiceId?: string;              // Linked invoice document ID
  invoiceNo?: string;              // e.g. "IN-SRD-2026-038"

  status: 'not_started' | 'in_progress' | 'in_revision' | 'in_verification' | 'completed' | 'approved';
}
```

---

## 4. FIELD CHANGE REQUESTS & GOVERNANCE (`/changeRequests/{requestId}`)

When an engineer or sales representative in a satellite tool requests an in-flight modification to an active deliverable (e.g., upgrading capacity from 50 kWp to 77 kWp, or changing scope from Pre-Design to Detailed Engineering), the satellite tool must **NOT directly overwrite the project document**. Instead, it must submit an auditable request to `/changeRequests`:
```typescript
interface MasterChangeRequestDocument {
  id?: string;
  projectId: string;               // Target /projects/{id}
  projectNumber: string;
  requestedBy: string;             // Official work email of requester
  fieldToChange: string;           // e.g., "plantCapacity", "scopeOfWork"
  currentValue: any;
  requestedValue: any;
  reason: string;
  status: 'pending' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string;
  approvedBy?: string;
  createdAt: any;
  updatedAt?: any;
  resolvedAt?: any;
  pricingRecalculationTriggered?: boolean;
}
```

*Solarithm Universe's Approvals Hub executes atomic batch writes to approve or reject these requests and automatically re-evaluates project billing and commission deltas.*

---

## 5. APP LAUNCHER & SATELLITE TOOL REGISTRY (`/registeredApps/{appId}`)

Universe centrally manages which satellite tools exist and governs user role access:
```typescript
interface MasterAppRegistryDocument {
  id: string;                      // Tool Slug (e.g. "flow-entry", "designer-studio")
  appId: string;
  appName: string;                 // Display Name: "Solarithm Flow", "Designer Studio"
  url: string;                     // Production deployment route or custom domain
  description: string;
  status: 'active' | 'inactive';
  allowedRoles: string[];          // Authorized RBAC roles (e.g. ["owner", "admin", "designer", "sales"])
  allowedEmployees: string[];      // Array of authorized employee IDs or work emails
  createdAt: string;
}
```

---

## 6. DATA INTEGRITY & ZERO-VALUE PRESERVATION RULES

All satellite applications reading from or writing to Solarithm Universe must enforce these three mandatory data integrity protocols:

### 6.1 Zero-Value Preservation
Numeric `0` (e.g., `finalCost: 0`, `salesCommission: 0`, `basicPay: 0`, `plantCapacity: 0`) is **valid commercial data** (e.g., quota-covered projects, fixed-retainer projects, or pro-bono revisions).
- **Rule:** Never check `if (!val)` or `val || fallback` for commercial numbers.
- **Implementation:** Always use `isZeroOrPositive(val)` or `preserveZeroValue(val, fallback)`.

### 6.2 Recursive Undefined Stripping
Firestore throws runtime exceptions when writing payloads containing `undefined`:
```
FirebaseError: Function setDoc() called with invalid data. Unsupported field value: undefined
```
- **Rule:** Satellite applications must pass all objects through a recursive payload sanitizer before calling `setDoc` or `updateDoc`.
- **Implementation:** Use `sanitizeFirestorePayload(payload)` from `@/src/lib/firestoreSanitizer`.

### 6.3 Write Throttling Circuit Breaker
Automated background sync routines and satellite real-time listeners must enforce a **15-second cooldown per document ID** to prevent rapid recursive write loops and quota exhaustion.
- **Rule:** Deny repeat writes to the same document ID within 15 seconds unless explicitly triggered by an authenticated manual user action.
- **Implementation:** Use `checkWriteThrottle(docId)` from `@/src/config/schema`.
