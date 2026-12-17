/**
 * Solarithm Universe - Firestore Sanitizer & Zero-Value Safety Engine
 * 
 * 1. isZeroOrPositive(val): Returns true for numeric 0 and positive numbers,
 *    preserving explicit ₹0 rates, base pay, and commissions without letting JavaScript falsy checks wipe them.
 * 2. sanitizeFirestorePayload(input): Recursively strips any key with an undefined value to prevent
 *    "FirebaseError: Function setDoc() called with invalid data. Unsupported field value: undefined".
 *    Retains Date, Timestamp, arrays, and numeric 0.
 */

/**
 * Validates whether a value is a valid numeric zero or positive number.
 * Ensures explicit ₹0 fees, retainers, slab rates, and commissions are never dropped as falsy.
 */
export function isZeroOrPositive(val: any): boolean {
  if (val === null || val === undefined || val === '') return false;
  const num = Number(val);
  return !isNaN(num) && num >= 0;
}

/**
 * Universal Recursive Firestore Payload Sanitizer
 * 
 * Recursively inspects and sanitizes objects before writing to Firestore:
 * - Strips any key whose value is strictly `undefined`
 * - Strictly preserves numeric `0` (₹0 base pay, fees, commissions)
 * - Retains native `Date` objects, Firestore `Timestamp` objects (with .toDate()), and arrays
 * - Returns clean payload ready for setDoc(), updateDoc(), or addDoc()
 */
export function sanitizeFirestorePayload<T>(input: T): T {
  if (input === null || input === undefined) {
    return input;
  }

  // Preserve primitive types (numbers including 0, booleans including false, strings)
  if (typeof input !== 'object') {
    return input;
  }

  // Preserve native Date instances
  if (input instanceof Date) {
    return input;
  }

  // Preserve Firestore Timestamp instances or custom Timestamp-like objects with toDate()
  if ('toDate' in (input as any) && typeof (input as any).toDate === 'function') {
    return input;
  }

  // Preserve Arrays while recursively sanitizing items
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => sanitizeFirestorePayload(item)) as unknown as T;
  }

  // Process plain objects
  const sanitizedObj: Record<string, any> = {};
  for (const [key, value] of Object.entries(input as Record<string, any>)) {
    if (value === undefined) {
      continue; // Strip out undefined values that trigger Firestore runtime errors
    }
    sanitizedObj[key] = sanitizeFirestorePayload(value);
  }

  return sanitizedObj as T;
}

export default sanitizeFirestorePayload;
