import { collection, getDocs, doc, updateDoc, serverTimestamp, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { COLLECTIONS } from '../config/schema';

export interface DesignerProfile {
  id: string;
  employeeId: string;
  name: string;
  email: string;
  role: string;
  department: string;
  isPartner: boolean;
  formattedLabel: string;
}

export interface BoundDesignerMetadata {
  assignedDesigner: string;
  designerEmail: string;
  designerId: string;
  designerName: string;
  isPartnerDesigner: boolean;
}

/**
 * Legacy export kept empty to avoid breaking imports while ensuring zero hardcoded employee data.
 * All eligible designers are loaded dynamically from Firestore `/employees` and `/users`.
 */
export const CANONICAL_DESIGNERS: readonly DesignerProfile[] = [];

/**
 * Checks whether a Firestore employee/user record represents an executive partner or owner.
 */
export function isPartnerRecord(data: any): boolean {
  if (!data) return false;
  const role = String(data.role || '').toLowerCase().trim();
  const assignedRole = String(data.assignedRole || '').toLowerCase().trim();
  const systemRole = String(data.systemRole || '').toLowerCase().trim();
  const department = String(data.department || '').toLowerCase();
  const designation = String(data.designation || '').toLowerCase();

  return (
    Boolean(data.isPartner) ||
    role === 'owner' ||
    assignedRole === 'owner' ||
    systemRole === 'owner' ||
    designation.includes('owner') ||
    designation.includes('co-founder') ||
    designation.includes('partner') ||
    department.includes('executive')
  );
}

/**
 * @deprecated Kept only for backward compatibility; partner status should be checked via isPartnerRecord(data).
 */
export function isPartnerEmail(_email?: string | null): boolean {
  return false;
}

/**
 * Normalizes email strings for safe deduplication and comparison.
 */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Queries `/employees` and `/users` collections in Firestore, merging active partners
 * and technical design staff dynamically with `/employees` as the authoritative SSOT.
 */
export async function fetchEligibleDesigners(): Promise<DesignerProfile[]> {
  const designerMap = new Map<string, DesignerProfile>();

  try {
    const [empSnap, userSnap] = await Promise.all([
      getDocs(collection(db, COLLECTIONS.EMPLOYEES)),
      getDocs(collection(db, COLLECTIONS.USERS))
    ]);

    // 1. Authoritative HR/Staff records from `/employees`
    empSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const status = String(data.status || '').toLowerCase().trim();
      if (status === 'inactive' || data.active === false) return;

      const rawEmail =
        data.email ||
        data.officialWorkEmail ||
        data.workEmail ||
        data.officialEmail ||
        data.personalEmail ||
        data.personalEmailAddress ||
        '';
      if (!rawEmail) return;

      const normEmail = normalizeEmail(rawEmail);
      const name = (data.name || data.employeeName || data.displayName || '').trim() || rawEmail;
      const department = data.department || 'Engineering';
      const role = data.designation || data.role || 'Design Engineer';
      const employeeId = data.employeeId || data.empId || docSnap.id;
      const partner = isPartnerRecord(data);

      const deptLower = String(department).toLowerCase();
      const roleLower = `${String(data.role || '')} ${String(data.designation || '')}`.toLowerCase();

      // Exclude purely non-technical staff unless executive owner/partner
      const isNonTechnical =
        !partner &&
        (deptLower.includes('sales') ||
          deptLower.includes('marketing') ||
          deptLower.includes('business') ||
          deptLower.includes('accounts') ||
          deptLower.includes('hr') ||
          roleLower.includes('sales') ||
          roleLower.includes('marketing') ||
          roleLower.includes('accountant'));
      if (isNonTechnical) return;

      const isDesignRelevant =
        partner ||
        deptLower.includes('design') ||
        deptLower.includes('engineering') ||
        roleLower.includes('designer') ||
        roleLower.includes('design') ||
        roleLower.includes('engineer');

      if (isDesignRelevant) {
        const formattedLabel = partner
          ? `${name} (${role || 'Owner / Partner'})`
          : `${name} (${role || 'Design Engineer'})`;

        designerMap.set(normEmail, {
          id: docSnap.id,
          employeeId,
          name,
          email: normEmail,
          role,
          department,
          isPartner: partner,
          formattedLabel
        });
      }
    });

    // 2. Supplement from `/users` only for active accounts not already in `/employees`
    userSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const status = String(data.status || '').toLowerCase().trim();
      if (status === 'inactive' || data.active === false) return;

      const rawEmail =
        data.email ||
        data.officialWorkEmail ||
        data.workEmail ||
        data.officialEmail ||
        '';
      if (!rawEmail) return;

      const normEmail = normalizeEmail(rawEmail);
      if (designerMap.has(normEmail)) return;

      const name = (data.name || data.employeeName || data.displayName || '').trim() || rawEmail;
      const department = data.department || '';
      const role = data.designation || data.role || '';
      const partner = isPartnerRecord(data);

      const deptLower = String(department).toLowerCase();
      const roleLower = `${String(data.role || '')} ${String(data.designation || '')}`.toLowerCase();

      const isNonTechnical =
        !partner &&
        (deptLower.includes('sales') ||
          deptLower.includes('marketing') ||
          deptLower.includes('business') ||
          deptLower.includes('accounts') ||
          deptLower.includes('hr') ||
          roleLower.includes('sales') ||
          roleLower.includes('marketing') ||
          roleLower.includes('accountant'));
      if (isNonTechnical) return;

      const isDesigner =
        partner ||
        deptLower.includes('design') ||
        deptLower.includes('engineering') ||
        roleLower.includes('designer') ||
        roleLower.includes('design') ||
        roleLower.includes('engineer');

      if (isDesigner) {
        designerMap.set(normEmail, {
          id: docSnap.id,
          employeeId: data.employeeId || data.empId || docSnap.id,
          name,
          email: normEmail,
          role: role || (partner ? 'Executive Partner' : 'Solar PV Designer'),
          department: department || (partner ? 'Executive Leadership' : 'Engineering'),
          isPartner: partner,
          formattedLabel: partner ? `${name} (Owner / Partner)` : `${name} (${role || 'Design Engineer'})`
        });
      }
    });
  } catch (error) {
    console.warn('fetchEligibleDesigners: Error loading live Firestore staff:', error);
  }

  const allProfiles = Array.from(designerMap.values());
  const partners = allProfiles
    .filter((d) => d.isPartner)
    .sort((a, b) => a.name.localeCompare(b.name));
  const staff = allProfiles
    .filter((d) => !d.isPartner)
    .sort((a, b) => a.name.localeCompare(b.name));

  return [...partners, ...staff];
}

/**
 * Binds clean canonical metadata to project documents when assigning a designer.
 */
export function bindProjectDesignerMetadata(designer: DesignerProfile): BoundDesignerMetadata {
  return {
    assignedDesigner: designer.email,
    designerEmail: designer.email,
    designerId: designer.id,
    designerName: designer.name,
    isPartnerDesigner: Boolean(designer.isPartner)
  };
}

/**
 * Updates a project document in Firestore with canonical designer metadata.
 */
export async function assignDesignerToProject(
  projectId: string,
  designer: DesignerProfile
): Promise<{ success: boolean; error?: string }> {
  if (!projectId) {
    return { success: false, error: 'Project ID is required for assignment' };
  }

  try {
    const projectRef = doc(db, COLLECTIONS.PROJECTS, projectId);
    const metadata = bindProjectDesignerMetadata(designer);

    await updateDoc(projectRef, {
      ...metadata,
      updatedAt: serverTimestamp()
    });

    return { success: true };
  } catch (err: any) {
    console.error('assignDesignerToProject error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to update designer assignment on project document'
    };
  }
}

/**
 * Finds a matching designer profile from email, name, or employee ID against a live pool.
 */
export function findDesignerByMatch(
  identifier?: string | null,
  pool: DesignerProfile[] = []
): DesignerProfile | undefined {
  if (!identifier) return undefined;
  const target = identifier.trim().toLowerCase();

  return pool.find((d) => {
    const designerEmail = String(d.email || '').trim().toLowerCase();
    const designerId = String(d.id || '').trim().toLowerCase();
    const empId = String(d.employeeId || '').trim().toLowerCase();
    const name = String(d.name || '').trim().toLowerCase();

    return (
      (designerEmail && designerEmail === target) ||
      (designerId && designerId === target) ||
      (empId && empId === target) ||
      (name && name === target)
    );
  });
}
