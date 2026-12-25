import { useState, useEffect, useCallback, useRef } from 'react';
import {
  collection,
  onSnapshot,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  updateDoc,
  runTransaction
} from 'firebase/firestore';
import { db } from './firebase';
import { COLLECTIONS } from '@/src/config/schema';
import { sanitizeFirestorePayload } from './firestoreSanitizer';
import {
  InvoiceData,
  InvoiceSettings,
  InvoiceRow,
  defaultSettings,
  STORAGE_KEYS,
  todayISO,
  addDaysISO,
  uid,
  calculateInvoiceTotals,
  generateNextInvoiceNumber,
  extractInvoiceSequenceNumber,
  compareInvoicesDateDesc,
  isInvoiceGST
} from './invoicePdfEngine';
import {
  CompanySettings,
  getInitialCompanySettings,
  defaultCompanySettings
} from './useCompanySettings';
import { syncInvoiceProjectsToFirestore } from './projectSync';

export function blankInvoice(
  settings: InvoiceSettings,
  companyOverride?: CompanySettings,
  isGst: boolean = true
): InvoiceData {
  const company = companyOverride || (typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings());
  const targetBank = isGst ? (company.gstBank || company.bank) : (company.nonGstBank || company.bank);
  const effectiveBank = {
    name: (targetBank?.name || (isGst ? settings.bank?.name : '') || '').trim(),
    acc: (targetBank?.acc || (isGst ? settings.bank?.acc : '') || '').trim(),
    accName: (targetBank?.accName || (isGst ? settings.bank?.accName : '') || '').trim(),
    ifsc: (targetBank?.ifsc || (isGst ? settings.bank?.ifsc : '') || '').toUpperCase().trim(),
    upi: (targetBank?.upi || (isGst ? settings.bank?.upi : '') || '').trim(),
    branch: (targetBank?.branch || (isGst ? settings.bank?.branch : '') || '').trim()
  };

  const invNo = isGst
    ? (settings.nextGstInvNo || settings.nextInvNo || 'IN-SRD-2026-38')
    : (settings.nextNonGstInvNo || 'BILL-SRD-2026-01');

  return {
    id: uid('inv'),
    _isNew: true,
    isGstInvoice: isGst,
    invNo,
    invDate: todayISO(),
    invDue: addDaysISO(todayISO(), 7),
    quotNo: '',
    status: 'PENDING',
    amountReceived: 0,
    clientId: null,
    client: { name: '', phone: '', gstin: '', address: '' },
    rows: [
      { id: uid('row'), desc: '', scope: 'Pre Design', kw: 0, charge: 0 },
      { id: uid('row'), desc: '', scope: 'Pre Design', kw: 0, charge: 0 },
      { id: uid('row'), desc: '', scope: 'Pre Design', kw: 0, charge: 0 }
    ],
    sgst: isGst ? settings.defaultGST.sgst : 0,
    cgst: isGst ? settings.defaultGST.cgst : 0,
    igst: isGst ? settings.defaultGST.igst : 0,
    advance: 0,
    bank: effectiveBank,
    terms: settings.terms.slice(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

export function blankLineItem(): InvoiceRow {
  return { id: uid('row'), desc: '', scope: 'Pre Design', kw: 0, charge: 0 };
}

function getInitialSettings(): InvoiceSettings {
  const company = typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings();
  const def = defaultSettings();
  if (typeof window === 'undefined') return def;
  try {
    const rawSettings = localStorage.getItem(STORAGE_KEYS.settings);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (parsed) {
        return {
          companyName: company.companyName,
          tagline: company.tagline,
          gstin: company.gstin,
          phone: company.phone,
          email: company.email,
          address: company.address,
          logo: company.logo,
          bank: {
            name: company.bank.name,
            acc: company.bank.acc,
            accName: company.bank.accName,
            ifsc: company.bank.ifsc,
            upi: company.bank.upi,
            branch: company.bank.branch
          },
          signature: parsed.signature !== undefined ? parsed.signature : def.signature,
          defaultGST: parsed.defaultGST ? { ...def.defaultGST, ...parsed.defaultGST } : def.defaultGST,
          terms: Array.isArray(parsed.terms) && parsed.terms.length ? parsed.terms : def.terms,
          nextInvNo: parsed.nextGstInvNo || parsed.nextInvNo || def.nextInvNo,
          nextGstInvNo: parsed.nextGstInvNo || parsed.nextInvNo || def.nextGstInvNo,
          nextNonGstInvNo: parsed.nextNonGstInvNo || def.nextNonGstInvNo
        };
      }
    }
  } catch (e) {
    console.error('Error reading settings from localStorage:', e);
  }
  return def;
}

function getInitialInvoices(): InvoiceData[] {
  if (typeof window === 'undefined') return [];
  try {
    const rawInvoices = localStorage.getItem(STORAGE_KEYS.invoices) || localStorage.getItem('invoices') || localStorage.getItem('billing');
    if (rawInvoices) {
      const parsedI = JSON.parse(rawInvoices);
      if (Array.isArray(parsedI)) return [...parsedI].sort(compareInvoicesDateDesc);
    }
  } catch (e) {
    console.error('Error reading invoices from localStorage:', e);
  }
  return [];
}

function computeMaxSequenceNext(
  invoicesList: InvoiceData[],
  isGstStream: boolean,
  fallbackNextInvNo: string
): string {
  const candidates = invoicesList
    .filter((inv) => isInvoiceGST(inv) === isGstStream && typeof inv.invNo === 'string' && inv.invNo.trim().length > 0)
    .map((inv) => ({
      invNo: inv.invNo.trim(),
      seq: extractInvoiceSequenceNumber(inv.invNo)
    }))
    .filter((x) => x.seq > 0);

  let highestNext = fallbackNextInvNo;
  let highestSeq = extractInvoiceSequenceNumber(fallbackNextInvNo);

  for (const item of candidates) {
    const nextFromInv = generateNextInvoiceNumber(item.invNo);
    const nextSeq = extractInvoiceSequenceNumber(nextFromInv);
    if (nextSeq > highestSeq) {
      highestSeq = nextSeq;
      highestNext = nextFromInv;
    }
  }

  return highestNext;
}

export function useBillingState() {
  const [settings, setSettingsState] = useState<InvoiceSettings>(getInitialSettings);
  const [invoices, setInvoicesState] = useState<InvoiceData[]>(getInitialInvoices);
  const [currentInvoice, setCurrentInvoice] = useState<InvoiceData>(() => blankInvoice(getInitialSettings()));
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);

  const invoicesRef = useRef<InvoiceData[]>(invoices);
  useEffect(() => {
    invoicesRef.current = invoices;
  }, [invoices]);

  const settingsRef = useRef<InvoiceSettings>(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const billingSettingsExistsRef = useRef<boolean | null>(null);
  const invoicesLoadedFromFirestoreRef = useRef<boolean>(false);
  const hasAttemptedSeedRef = useRef<boolean>(false);

  const trySeedBillingSettingsOnce = useCallback(async (firestoreInvoices: InvoiceData[]) => {
    if (!db) return;
    if (hasAttemptedSeedRef.current) return;
    if (billingSettingsExistsRef.current !== false) return;
    if (!invoicesLoadedFromFirestoreRef.current) return;

    hasAttemptedSeedRef.current = true;
    const billingSettingsRef = doc(db, 'metadata', 'billingSettings');
    const cur = settingsRef.current;

    const seededNextGst = computeMaxSequenceNext(
      firestoreInvoices,
      true,
      cur.nextGstInvNo || cur.nextInvNo || 'IN-SRD-2026-38'
    );
    const seededNextNonGst = computeMaxSequenceNext(
      firestoreInvoices,
      false,
      cur.nextNonGstInvNo || 'BILL-SRD-2026-01'
    );

    try {
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(billingSettingsRef);
        if (snap.exists()) return;
        const seedPayload = sanitizeFirestorePayload({
          nextGstInvNo: seededNextGst,
          nextInvNo: seededNextGst,
          nextNonGstInvNo: seededNextNonGst,
          terms: Array.isArray(cur.terms) && cur.terms.length ? cur.terms : defaultSettings().terms,
          defaultGST: cur.defaultGST || defaultSettings().defaultGST,
          updatedAt: new Date().toISOString()
        });
        tx.set(billingSettingsRef, seedPayload, { merge: true });
      });
    } catch (err) {
      console.warn('[useBillingState] Failed seeding /metadata/billingSettings:', err);
      hasAttemptedSeedRef.current = false;
    }
  }, []);

  // Firestore real-time subscription for shared /metadata/billingSettings across all owners
  useEffect(() => {
    if (!db) return;
    const billingSettingsRef = doc(db, 'metadata', 'billingSettings');
    const unsubscribe = onSnapshot(
      billingSettingsRef,
      (snap) => {
        if (snap.exists()) {
          billingSettingsExistsRef.current = true;
          const remote = snap.data() as Partial<InvoiceSettings>;
          setSettingsState((prev) => {
            const nextGst = remote.nextGstInvNo || remote.nextInvNo || prev.nextGstInvNo || prev.nextInvNo;
            const nextNonGst = remote.nextNonGstInvNo || prev.nextNonGstInvNo;
            const merged: InvoiceSettings = {
              ...prev,
              terms: Array.isArray(remote.terms) && remote.terms.length ? remote.terms : prev.terms,
              defaultGST: remote.defaultGST ? { ...prev.defaultGST, ...remote.defaultGST } : prev.defaultGST,
              nextInvNo: nextGst,
              nextGstInvNo: nextGst,
              nextNonGstInvNo: nextNonGst
            };
            settingsRef.current = merged;
            try {
              localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(merged));
            } catch (e) {
              console.error('Error caching billingSettings to localStorage:', e);
            }
            return merged;
          });
        } else {
          billingSettingsExistsRef.current = false;
          if (invoicesLoadedFromFirestoreRef.current) {
            void trySeedBillingSettingsOnce(invoicesRef.current);
          }
        }
      },
      (err) => {
        console.warn('[useBillingState] Error subscribing to /metadata/billingSettings:', err);
      }
    );
    return () => unsubscribe();
  }, [trySeedBillingSettingsOnce]);

  // Firestore subscription for invoices collection
  useEffect(() => {
    if (!db) {
      setIsLoaded(true);
      return;
    }
    const invoicesCollRef = collection(db, COLLECTIONS.INVOICES);
    const unsubscribe = onSnapshot(
      invoicesCollRef,
      (snapshot) => {
        const firestoreInvoices = snapshot.docs.map((d) => {
          const raw = d.data() as InvoiceData;
          return {
            ...raw,
            id: d.id || raw.id
          };
        });

        const sortedInvoices = [...firestoreInvoices].sort(compareInvoicesDateDesc);
        invoicesRef.current = sortedInvoices;
        invoicesLoadedFromFirestoreRef.current = true;
        setInvoicesState(sortedInvoices);
        try {
          localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(sortedInvoices));
        } catch (e) {
          console.error('Error caching Firestore invoices to localStorage:', e);
        }
        setIsLoaded(true);

        if (billingSettingsExistsRef.current === false) {
          void trySeedBillingSettingsOnce(sortedInvoices);
        }
      },
      (err) => {
        console.error('Error subscribing to invoices collection:', err);
        setIsLoaded(true);
      }
    );
    return () => unsubscribe();
  }, [trySeedBillingSettingsOnce]);

  // Auto-refresh untouched new drafts when another owner advances nextGstInvNo / nextNonGstInvNo
  useEffect(() => {
    setCurrentInvoice((prev) => {
      if (!prev._isNew || isDirty) return prev;
      const isGst = typeof prev.isGstInvoice === 'boolean' ? prev.isGstInvoice : isInvoiceGST(prev);
      const latestInvNo = isGst
        ? (settings.nextGstInvNo || settings.nextInvNo || prev.invNo)
        : (settings.nextNonGstInvNo || prev.invNo);
      if (!latestInvNo || prev.invNo === latestInvNo) return prev;
      return {
        ...prev,
        invNo: latestInvNo
      };
    });
  }, [settings.nextGstInvNo, settings.nextNonGstInvNo, settings.nextInvNo, isDirty]);

  // Sync with global company settings updates
  useEffect(() => {
    const handleCompanyUpdate = (e: any) => {
      if (e.detail) {
        const updatedComp: CompanySettings = e.detail;
        setSettingsState((prev) => ({
          ...prev,
          companyName: updatedComp.companyName,
          tagline: updatedComp.tagline,
          gstin: updatedComp.gstin,
          phone: updatedComp.phone,
          email: updatedComp.email,
          address: updatedComp.address,
          logo: updatedComp.logo,
          bank: {
            name: updatedComp.bank.name,
            acc: updatedComp.bank.acc,
            accName: updatedComp.bank.accName,
            ifsc: updatedComp.bank.ifsc,
            upi: updatedComp.bank.upi,
            branch: updatedComp.bank.branch
          }
        }));
      }
    };
    window.addEventListener('solarithm_company_settings_changed', handleCompanyUpdate);
    return () => window.removeEventListener('solarithm_company_settings_changed', handleCompanyUpdate);
  }, []);

  const saveSettings = useCallback(async (newSettings: InvoiceSettings) => {
    const normalizedSettings: InvoiceSettings = {
      ...newSettings,
      nextInvNo: newSettings.nextGstInvNo || newSettings.nextInvNo,
      nextGstInvNo: newSettings.nextGstInvNo || newSettings.nextInvNo
    };

    if (db) {
      await setDoc(
        doc(db, 'metadata', 'billingSettings'),
        sanitizeFirestorePayload({
          ...normalizedSettings,
          updatedAt: new Date().toISOString()
        }),
        { merge: true }
      );
    }

    settingsRef.current = normalizedSettings;
    setSettingsState(normalizedSettings);
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(normalizedSettings));
    } catch (e) {
      console.error('Error saving settings to localStorage:', e);
    }
  }, []);

  const saveInvoices = useCallback(
    (newInvoices: InvoiceData[]) => {
      const sorted = [...newInvoices].sort(compareInvoicesDateDesc);
      invoicesRef.current = sorted;
      setInvoicesState(sorted);
      try {
        localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(sorted));
      } catch (e) {
        console.error('Error mirroring invoices to localStorage:', e);
      }
      // Note: Targeted Firestore updates are executed by saveCurrentDraft, updateInvoiceStatus,
      // and deleteInvoice. Full-collection batch overwrites have been permanently removed.
    },
    []
  );

  const startNewInvoice = useCallback((isGst: boolean = true) => {
    const company = typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings();
    const fresh = blankInvoice(settingsRef.current, company, isGst);
    setCurrentInvoice(fresh);
    setIsDirty(false);
    return fresh;
  }, []);

  const loadInvoice = useCallback((id: string) => {
    const found = invoices.find((x) => x.id === id);
    if (!found) return null;
    const copy: InvoiceData = JSON.parse(JSON.stringify(found));
    copy._isNew = false;
    const isGst = isInvoiceGST(copy);
    copy.isGstInvoice = isGst;
    const company = typeof window !== 'undefined' ? getInitialCompanySettings() : defaultCompanySettings();
    const targetBank = isGst ? (company.gstBank || company.bank) : (company.nonGstBank || company.bank);
    if (targetBank) {
      copy.bank = {
        name: (targetBank.name || copy.bank?.name || '').trim(),
        acc: (targetBank.acc || copy.bank?.acc || '').trim(),
        accName: (targetBank.accName || copy.bank?.accName || '').trim(),
        ifsc: (targetBank.ifsc || copy.bank?.ifsc || '').toUpperCase().trim(),
        upi: (targetBank.upi || copy.bank?.upi || '').trim(),
        branch: (targetBank.branch || copy.bank?.branch || '').trim()
      };
    }
    setCurrentInvoice(copy);
    setIsDirty(false);
    return copy;
  }, [invoices]);

  const duplicateInvoice = useCallback(() => {
    if (currentInvoice._isNew) return null;
    const isGst = isInvoiceGST(currentInvoice);
    const curSettings = settingsRef.current;
    const copy: InvoiceData = JSON.parse(JSON.stringify(currentInvoice));
    copy.id = uid('inv');
    copy._isNew = true;
    copy.isGstInvoice = isGst;
    copy.invNo = isGst
      ? (curSettings.nextGstInvNo || curSettings.nextInvNo || 'IN-SRD-2026-38')
      : (curSettings.nextNonGstInvNo || 'BILL-SRD-2026-01');
    copy.status = 'PENDING';
    copy.amountReceived = 0;
    copy.invDate = todayISO();
    copy.invDue = addDaysISO(todayISO(), 7);
    copy.rows = copy.rows.map((r) => ({ ...r, id: uid('row') }));
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = new Date().toISOString();
    setCurrentInvoice(copy);
    setIsDirty(true);
    return copy;
  }, [currentInvoice]);

  const saveCurrentDraft = useCallback(
    async (invoiceToSave: InvoiceData) => {
      const totals = calculateInvoiceTotals(
        invoiceToSave.rows,
        invoiceToSave.sgst,
        invoiceToSave.cgst,
        invoiceToSave.igst,
        invoiceToSave.advance
      );

      const currentList = invoicesRef.current;
      const isNewDraft = Boolean(invoiceToSave._isNew);
      const isExistingInvoice =
        !isNewDraft &&
        Boolean(invoiceToSave.id) &&
        currentList.some((inv) => inv.id === invoiceToSave.id);

      const effectiveId = isExistingInvoice ? invoiceToSave.id : (invoiceToSave.id || uid('inv'));
      const isGst =
        typeof invoiceToSave.isGstInvoice === 'boolean'
          ? invoiceToSave.isGstInvoice
          : isInvoiceGST(invoiceToSave);

      const nowIso = new Date().toISOString();
      const baseData: InvoiceData = {
        ...invoiceToSave,
        id: effectiveId,
        isGstInvoice: isGst,
        totals,
        updatedAt: nowIso
      };

      let finalSavedData: InvoiceData;
      let updatedSettingsSnapshot: InvoiceSettings | null = null;

      if (db) {
        if (isNewDraft) {
          const billingSettingsRef = doc(db, 'metadata', 'billingSettings');
          const invoiceDocRef = doc(db, COLLECTIONS.INVOICES, effectiveId);

          // Fetch all existing invoice numbers from Firestore to detect collisions before and across concurrent saves
          const existingSnap = await getDocs(collection(db, COLLECTIONS.INVOICES));
          const takenInvNos = new Set<string>();
          existingSnap.forEach((d) => {
            if (d.id === effectiveId) return;
            const raw = d.data() as Partial<InvoiceData>;
            if (raw?.invNo && typeof raw.invNo === 'string') {
              takenInvNos.add(raw.invNo.trim().toUpperCase());
            }
          });
          currentList.forEach((inv) => {
            if (inv.id !== effectiveId && inv.invNo) {
              takenInvNos.add(inv.invNo.trim().toUpperCase());
            }
          });

          const curSettings = settingsRef.current;
          const localCounterAtStart = isGst
            ? String(curSettings.nextGstInvNo || curSettings.nextInvNo || 'IN-SRD-2026-38').trim()
            : String(curSettings.nextNonGstInvNo || 'BILL-SRD-2026-01').trim();

          const txResult = await runTransaction(db, async (tx) => {
            const [settingsSnap, existingInvDoc] = await Promise.all([
              tx.get(billingSettingsRef),
              tx.get(invoiceDocRef)
            ]);

            const remoteSettings = settingsSnap.exists() ? (settingsSnap.data() as Partial<InvoiceSettings>) : {};
            const liveCounter = isGst
              ? String(remoteSettings.nextGstInvNo || remoteSettings.nextInvNo || localCounterAtStart).trim()
              : String(remoteSettings.nextNonGstInvNo || localCounterAtStart).trim();

            const norm = (val: string) => String(val || '').trim().toUpperCase();
            const submittedNo = String(baseData.invNo || '').trim();
            const submittedMatchedLocal = norm(submittedNo) === norm(localCounterAtStart);
            const submittedMatchedLive = norm(submittedNo) === norm(liveCounter);
            const isSubmittedTaken = !submittedNo || takenInvNos.has(norm(submittedNo));

            let assignedInvNo = submittedNo || liveCounter;
            if (
              isSubmittedTaken ||
              (submittedMatchedLocal && norm(liveCounter) !== norm(localCounterAtStart))
            ) {
              assignedInvNo = liveCounter;
            }

            let guard = 0;
            while (takenInvNos.has(norm(assignedInvNo)) && guard < 200) {
              assignedInvNo = generateNextInvoiceNumber(assignedInvNo);
              guard++;
            }

            const txNow = new Date().toISOString();
            const invoicePayload = sanitizeFirestorePayload({
              ...baseData,
              invNo: assignedInvNo,
              createdAt: existingInvDoc.exists()
                ? (existingInvDoc.data()?.createdAt || baseData.createdAt || txNow)
                : (baseData.createdAt || txNow),
              updatedAt: txNow
            }) as InvoiceData;
            delete invoicePayload._isNew;

            tx.set(invoiceDocRef, invoicePayload, { merge: true });

            const nextCounterValue = generateNextInvoiceNumber(assignedInvNo);
            const shouldIncrementCounter =
              norm(assignedInvNo) === norm(liveCounter) ||
              submittedMatchedLive ||
              submittedMatchedLocal ||
              isSubmittedTaken;

            let nextMergedSettings: InvoiceSettings = {
              ...curSettings,
              terms: Array.isArray(remoteSettings.terms) && remoteSettings.terms.length
                ? remoteSettings.terms
                : curSettings.terms,
              defaultGST: remoteSettings.defaultGST
                ? { ...curSettings.defaultGST, ...remoteSettings.defaultGST }
                : curSettings.defaultGST,
              nextGstInvNo: remoteSettings.nextGstInvNo || remoteSettings.nextInvNo || curSettings.nextGstInvNo,
              nextInvNo: remoteSettings.nextGstInvNo || remoteSettings.nextInvNo || curSettings.nextInvNo,
              nextNonGstInvNo: remoteSettings.nextNonGstInvNo || curSettings.nextNonGstInvNo
            };

            if (shouldIncrementCounter) {
              const settingsPatch: Record<string, any> = {
                updatedAt: txNow
              };
              if (!settingsSnap.exists()) {
                settingsPatch.terms = nextMergedSettings.terms;
                settingsPatch.defaultGST = nextMergedSettings.defaultGST;
              }
              if (isGst) {
                settingsPatch.nextGstInvNo = nextCounterValue;
                settingsPatch.nextInvNo = nextCounterValue;
                if (!settingsSnap.exists()) {
                  settingsPatch.nextNonGstInvNo = nextMergedSettings.nextNonGstInvNo || 'BILL-SRD-2026-01';
                }
                nextMergedSettings = {
                  ...nextMergedSettings,
                  nextGstInvNo: nextCounterValue,
                  nextInvNo: nextCounterValue
                };
              } else {
                settingsPatch.nextNonGstInvNo = nextCounterValue;
                if (!settingsSnap.exists()) {
                  const gstCurr = nextMergedSettings.nextGstInvNo || nextMergedSettings.nextInvNo || 'IN-SRD-2026-38';
                  settingsPatch.nextGstInvNo = gstCurr;
                  settingsPatch.nextInvNo = gstCurr;
                }
                nextMergedSettings = {
                  ...nextMergedSettings,
                  nextNonGstInvNo: nextCounterValue
                };
              }
              tx.set(billingSettingsRef, sanitizeFirestorePayload(settingsPatch), { merge: true });
            }

            return {
              savedInvoice: invoicePayload,
              updatedSettings: nextMergedSettings
            };
          });

          finalSavedData = txResult.savedInvoice;
          updatedSettingsSnapshot = txResult.updatedSettings;
        } else {
          // Existing invoice edit: persist directly to /invoices/{data.id} so all owners see changes immediately
          const cleanPayload = sanitizeFirestorePayload({ ...baseData }) as InvoiceData;
          delete cleanPayload._isNew;
          await setDoc(doc(db, COLLECTIONS.INVOICES, effectiveId), cleanPayload, { merge: true });
          finalSavedData = cleanPayload;
        }
      } else {
        // Offline / no-db fallback
        const localPayload = sanitizeFirestorePayload({ ...baseData }) as InvoiceData;
        if (isNewDraft) {
          const curSettings = settingsRef.current;
          if (isGst) {
            const currentGstCounter = curSettings.nextGstInvNo || curSettings.nextInvNo;
            if (localPayload.invNo === currentGstCounter) {
              const nextGst = generateNextInvoiceNumber(localPayload.invNo);
              updatedSettingsSnapshot = { ...curSettings, nextGstInvNo: nextGst, nextInvNo: nextGst };
            }
          } else if (localPayload.invNo === curSettings.nextNonGstInvNo) {
            const nextNonGst = generateNextInvoiceNumber(localPayload.invNo);
            updatedSettingsSnapshot = { ...curSettings, nextNonGstInvNo: nextNonGst };
          }
        }
        delete localPayload._isNew;
        finalSavedData = localPayload;
      }

      if (updatedSettingsSnapshot) {
        settingsRef.current = updatedSettingsSnapshot;
        setSettingsState(updatedSettingsSnapshot);
        try {
          localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(updatedSettingsSnapshot));
        } catch (e) {
          console.error('Error updating settings in localStorage:', e);
        }
      }

      const updatedInvoices = [...currentList];
      const idx = updatedInvoices.findIndex((inv) => inv.id === finalSavedData.id);
      if (idx >= 0) {
        updatedInvoices[idx] = finalSavedData;
      } else {
        updatedInvoices.push(finalSavedData);
      }
      updatedInvoices.sort(compareInvoicesDateDesc);
      invoicesRef.current = updatedInvoices;
      setInvoicesState(updatedInvoices);
      try {
        localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(updatedInvoices));
      } catch (e) {
        console.error('Error mirroring invoices to localStorage:', e);
      }

      setCurrentInvoice(finalSavedData);
      setIsDirty(false);
      return finalSavedData;
    },
    []
  );

  const deleteInvoice = useCallback(
    async (id: string) => {
      // Mutate ONLY the single deleted document in Firestore first
      if (db && id) {
        try {
          await deleteDoc(doc(db, COLLECTIONS.INVOICES, id));
        } catch (err) {
          console.error('[useBillingState] Error deleting invoice doc:', err);
          throw err;
        }
      }

      const updated = invoicesRef.current.filter((x) => x.id !== id).sort(compareInvoicesDateDesc);
      invoicesRef.current = updated;
      setInvoicesState(updated);

      try {
        localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(updated));
      } catch (e) {
        console.error('Error updating local storage on delete:', e);
      }

      if (currentInvoice.id === id) {
        setCurrentInvoice(blankInvoice(settingsRef.current));
        setIsDirty(false);
      }
    },
    [currentInvoice.id]
  );

  const updateInvoiceStatus = useCallback(
    (id: string, newStatus: string, amountReceived?: number, knownProjects: any[] = []) => {
      setInvoicesState((prev) => {
        const updatedInvoices = prev.map((inv) => {
          if (inv.id === id) {
            const updated: InvoiceData = {
              ...inv,
              status: newStatus,
              updatedAt: new Date().toISOString()
            };
            if (amountReceived !== undefined && !isNaN(amountReceived)) {
              updated.amountReceived = amountReceived;
            }
            return updated;
          }
          return inv;
        });
        updatedInvoices.sort(compareInvoicesDateDesc);

        try {
          localStorage.setItem(STORAGE_KEYS.invoices, JSON.stringify(updatedInvoices));
        } catch (e) {
          console.error('Error mirroring invoice status locally:', e);
        }

        return updatedInvoices;
      });

      const nowIsoStr = new Date().toISOString();
      const firestoreUpdate: Record<string, any> = { status: newStatus, updatedAt: nowIsoStr };
      if (amountReceived !== undefined && !isNaN(amountReceived)) {
        firestoreUpdate.amountReceived = amountReceived;
      }
      if (newStatus === 'PAID') {
        firestoreUpdate.paymentDate = nowIsoStr;
        firestoreUpdate.salesIncentiveStatus = 'ELIGIBLE';
      } else {
        firestoreUpdate.salesIncentiveStatus = 'PENDING';
      }

      if (db) {
        updateDoc(doc(db, COLLECTIONS.INVOICES, id), firestoreUpdate).catch((e) =>
          console.error('Error updating invoice status in Firestore:', e)
        );
      }

      const matchingInv = invoicesRef.current.find((x) => x.id === id);
      if (matchingInv && knownProjects.length > 0) {
        syncInvoiceProjectsToFirestore({ ...matchingInv, status: newStatus }, newStatus, knownProjects).catch((e) =>
          console.warn('Error syncing projects in updateInvoiceStatus:', e)
        );
      }

      setCurrentInvoice((curr) => {
        if (curr.id === id) {
          const copy = { ...curr, status: newStatus };
          if (amountReceived !== undefined && !isNaN(amountReceived)) {
            copy.amountReceived = amountReceived;
          }
          return copy;
        }
        return curr;
      });
    },
    []
  );

  /**
   * Atomic two-way sync: logs a payment against an invoice and updates that
   * invoice's status/amountReceived in a single Firestore transaction.
   */
  const logRevenueForInvoice = useCallback(
    async (
      invoiceId: string,
      newAmountReceivedTotal: number,
      meta?: { note?: string; loggedBy?: string },
      knownProjects: any[] = []
    ) => {
      if (!invoiceId || isNaN(newAmountReceivedTotal) || newAmountReceivedTotal < 0) {
        throw new Error('A valid invoice and a non-negative amount received are required to log revenue.');
      }

      const invoiceRef = doc(db, COLLECTIONS.INVOICES, invoiceId);
      const incomeRef = doc(collection(db, COLLECTIONS.INCOMES));

      const result = await runTransaction(db, async (tx) => {
        const invoiceSnap = await tx.get(invoiceRef);
        if (!invoiceSnap.exists()) {
          throw new Error("Invoice not found in Firestore yet -- it may still be syncing. Please try again shortly.");
        }
        const invoiceData = invoiceSnap.data() as InvoiceData;
        const payable = Number(invoiceData.totals?.payable || 0);
        const previouslyReceived = Number(invoiceData.amountReceived || 0);
        const delta = Math.max(0, newAmountReceivedTotal - previouslyReceived);
        const newStatus = payable > 0 && newAmountReceivedTotal >= payable ? 'PAID' : 'PARTIALLY_PAID';
        const nowIso = new Date().toISOString();

        const invoiceUpdates: Record<string, any> = {
          amountReceived: newAmountReceivedTotal,
          status: newStatus,
          updatedAt: nowIso
        };
        if (newStatus === 'PAID') {
          invoiceUpdates.paymentDate = nowIso;
          if (invoiceData.salesPersonEmail && (invoiceData.invoiceType === 'PACKAGE_RETAINER' || invoiceData.invoiceType === 'PACKAGE_RENEWAL' || invoiceData.salesIncentiveAmount)) {
            invoiceUpdates.salesIncentiveStatus = 'ELIGIBLE';
          }
        } else {
          if (invoiceData.salesIncentiveAmount) {
            invoiceUpdates.salesIncentiveStatus = 'PENDING';
          }
        }
        tx.update(invoiceRef, invoiceUpdates);

        tx.set(incomeRef, {
          id: incomeRef.id,
          invoiceId,
          invoiceNo: invoiceData.invNo || null,
          clientName: invoiceData.client?.name || null,
          amount: delta,
          runningAmountReceived: newAmountReceivedTotal,
          loggedAt: nowIso,
          note: meta?.note || '',
          loggedBy: meta?.loggedBy || null
        });

        return { newStatus, newAmountReceived: newAmountReceivedTotal };
      });

      // Optimistic local mirror
      setInvoicesState((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? { ...inv, status: result.newStatus, amountReceived: result.newAmountReceived }
            : inv
        )
      );
      setCurrentInvoice((curr) =>
        curr.id === invoiceId ? { ...curr, status: result.newStatus, amountReceived: result.newAmountReceived } : curr
      );

      const invToSync = invoicesRef.current.find((x) => x.id === invoiceId);
      if (invToSync && knownProjects.length > 0) {
        syncInvoiceProjectsToFirestore({ ...invToSync, status: result.newStatus }, result.newStatus, knownProjects).catch((e) =>
          console.warn('Error syncing projects in logRevenueForInvoice:', e)
        );
      }

      return result;
    },
    []
  );

  return {
    isLoaded,
    settings,
    invoices,
    currentInvoice,
    isDirty,
    setCurrentInvoice,
    setIsDirty,
    saveSettings,
    saveInvoices,
    saveCurrentDraft,
    deleteInvoice,
    startNewInvoice,
    loadInvoice,
    duplicateInvoice,
    updateInvoiceStatus,
    logRevenueForInvoice
  };
}
