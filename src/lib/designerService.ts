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
 * Canonical core designers and executive partners for Solarithm Universe.
 * Serves as guaranteed baseline profiles with verified corporate work emails.
 */
export const CANONICAL_DESIGNERS: readonly DesignerProfile[] = [
  // Partners (Executive & Technical Leads)
  {
    id: 'partner-js-001',
    employeeId: 'SDM-JS-001',
    name: 'Jay Shah',
    email: 'connect@solarithmdesign.com',
    role: 'Executive Partner & Technical Lead',
    department: 'Executive Leadership',
    isPartner: true,
    formattedLabel: 'Jay Shah (Owner / Executive Lead)'
  },
  {
    id: 'partner-dd-002',
    employeeId: 'SDM-DD-002',
    name: 'Deep Davara',
    email: 'deepdavara.23@solarithmdesign.com',
    role: 'Managing Partner & Technical Director',
    department: 'Executive Leadership',
    isPartner: true,
    formattedLabel: 'Deep Davara (Owner / Technical Director)'
  },

  // Dedicated Solar PV Design Engineers
  {
    id: 'des-kp-003',
    employeeId: 'SOL-EMP-003',
    name: 'Kaushil Parmar',
    email: 'kaushilparmar.04@solarithmdesign.com',
    role: 'Senior Solar PV Design Engineer',
    department: 'Engineering',
    isPartner: false,
    formattedLabel: 'Kaushil Parmar (Design Engineer)'
  },
  {
    id: 'des-os-004',
    employeeId: 'SOL-EMP-004',
    name: 'Om Sheladiya',
    email: 'sheladiyaom.08@solarithmdesign.com',
    role: 'Solar PV Design Engineer',
    department: 'Engineering',
    isPartner: false,
    formattedLabel: 'Om Sheladiya (Design Engineer)'
  },
  {
    id: 'des-ps-005',
    employeeId: 'SOL-EMP-005',
    name: 'Pratham Solanke',
    email: 'prathamsolanke.05@solarithmdesign.com',
    role: 'Solar PV Design Engineer',
    department: 'Engineering',
    isPartner: false,
    formattedLabel: 'Pratham Solanke (Design Engineer)'
  },
  {
    id: 'des-hs-006',
    employeeId: 'SOL-EMP-006',
    name: 'Hasti Savani',
    email: 'hastisavani.07@solarithmdesign.com',
    role: 'Solar PV Design & Estimation Specialist',
    department: 'Engineering',
    isPartner: false,
    formattedLabel: 'Hasti Savani (Design Engineer)'
  }
];

/**
 * Checks whether an email belongs to an executive partner or technical lead.
 */
export function isPartnerEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (
    normalized === 'connect@solarithmdesign.com' ||
    normalized.includes('jayshah') ||
    normalized.includes('jayjalpa') ||
    normalized.includes('deepdavara') ||
    normalized === 'owner@solarithmdesign.com'
  );
}

/**
 * Normalizes email strings for safe deduplication and comparison.
 */
function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Queries `/users` and `/employees` collections in Firestore, merging partners
 * and active technical design staff dynamically with CANONICAL_DESIGNERS.
 */
export async function fetchEligibleDesigners(): Promise<DesignerProfile[]> {
  const designerMap = new Map<string, DesignerProfile>();

  // 1. Seed with canonical designers
  CANONICAL_DESIGNERS.forEach((designer) => {
    designerMap.set(normalizeEmail(designer.email), { ...designer });
  });

  try {
    // 2. Fetch from employees collection
    const employeesRef = collection(db, COLLECTIONS.EMPLOYEES);
    const empSnap = await getDocs(employeesRef);

    empSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const rawEmail = data.email || data.workEmail || data.personalEmailAddress;
      if (!rawEmail) return;

      const normEmail = normalizeEmail(rawEmail);
      const name = data.name || data.employeeName || 'Unknown Employee';
      const department = data.department || 'Engineering';
      const role = data.designation || data.role || 'Design Engineer';
      const employeeId = data.employeeId || docSnap.id;
      const partner = isPartnerEmail(normEmail) || department.toLowerCase().includes('executive') || role.toLowerCase().includes('partner');

      // Check if employee is in design or executive partner role
      const isDesignRelevant =
        partner ||
        department.toLowerCase().includes('design') ||
        department.toLowerCase().includes('engineering') ||
        role.toLowerCase().includes('design') ||
        role.toLowerCase().includes('engineer');

      if (isDesignRelevant) {
        const existing = designerMap.get(normEmail);
        const formattedLabel = partner
          ? `${name} (Owner / ${role.includes('Technical') ? 'Technical Lead' : 'Partner'})`
          : `${name} (Design Engineer)`;

        designerMap.set(normEmail, {
          id: existing?.id || docSnap.id,
          employeeId: existing?.employeeId || employeeId,
          name: existing?.name || name,
          email: rawEmail,
          role: existing?.role || role,
          department: existing?.department || department,
          isPartner: partner,
          formattedLabel: existing?.formattedLabel || formattedLabel
        });
      }
    });

    // 3. Fetch from users collection to catch any newly registered designer accounts
    const usersRef = collection(db, COLLECTIONS.USERS);
    const userSnap = await getDocs(usersRef);

    userSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const rawEmail = data.email;
      if (!rawEmail) return;

      const normEmail = normalizeEmail(rawEmail);
      const name = data.displayName || data.name || rawEmail.split('@')[0];
      const department = data.department || '';
      const role = data.role || '';
      const partner = isPartnerEmail(normEmail) || role.toLowerCase() === 'owner' || role.toLowerCase() === 'admin';

      const isDesigner =
        partner ||
        role.toLowerCase().includes('designer') ||
        department.toLowerCase().includes('design');

      if (isDesigner && !designerMap.has(normEmail)) {
        designerMap.set(normEmail, {
          id: docSnap.id,
          employeeId: data.employeeId || `USER-${docSnap.id.slice(0, 6).toUpperCase()}`,
          name,
          email: rawEmail,
          role: partner ? 'Executive Partner' : 'Solar PV Designer',
          department: partner ? 'Executive Leadership' : 'Engineering',
          isPartner: partner,
          formattedLabel: partner ? `${name} (Owner / Executive Lead)` : `${name} (Solar PV Designer)`
        });
      }
    });
  } catch (error) {
    console.warn('fetchEligibleDesigners: Error loading live Firestore staff, falling back to canonical defaults', error);
  }

  // Separate into partners and staff, sort alphabetically, and concatenate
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
 * Finds a matching designer profile from email, name, or employee ID against a pool.
 */
export function findDesignerByMatch(
  identifier?: string | null,
  pool: DesignerProfile[] = Array.from(CANONICAL_DESIGNERS)
): DesignerProfile | undefined {
  if (!identifier) return undefined;
  const target = identifier.trim().toLowerCase();
  const normalizedTargetPrefix = target.split('@')[0].replace(/[0-9_.]/g, '');

  return pool.find((d) => {
    const designerEmail = d.email.toLowerCase();
    const designerPrefix = designerEmail.split('@')[0].replace(/[0-9_.]/g, '');
    const isPrathamAlias = 
      (target.includes('prathamsolanke') || target.includes('prathamsolanki') || normalizedTargetPrefix.startsWith('prathamsolank')) &&
      (d.name.toLowerCase().includes('solanke') || d.name.toLowerCase().includes('solanki') || d.id === 'des-ps-005');

    return (
      designerEmail === target ||
      d.id.toLowerCase() === target ||
      d.employeeId.toLowerCase() === target ||
      d.name.toLowerCase() === target ||
      target.includes(designerEmail) ||
      isPrathamAlias ||
      (normalizedTargetPrefix && normalizedTargetPrefix === designerPrefix)
    );
  });
}
