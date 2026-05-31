import type { Deal } from '../types/deal';
import type { Person } from '../types/person';

export function pickFirstTrimmedString(...vals: unknown[]): string {
  for (const v of vals) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s.length > 0) return s;
  }
  return '';
}

/** Deal row or legacy/snake_case API aliases — anything non-empty counts as “has contact”. */
export function resolveDealContactPhone(deal: Deal): string {
  const r = deal as unknown as Record<string, unknown>;
  return pickFirstTrimmedString(
    deal.phoneNumber,
    r.phone_number,
    r.contact_number,
    r.contactNumber,
    r.mobile,
    r.mobile_number,
    r.mobileNumber,
    r.contact_phone,
    r.contactPhone,
    r.primary_phone,
    r.primaryPhone,
  );
}

/** Linked person from bundled `/api/deals` persons[] — tolerate snake_case. */
export function resolvePersonContactPhone(person: Person | null | undefined): string {
  if (!person) return '';
  const r = person as unknown as Record<string, unknown>;
  return pickFirstTrimmedString(
    person.phone,
    r.phone_number,
    r.mobile,
    r.mobile_number,
    r.contact_number,
    r.contactNumber,
    r.contact_phone,
    r.contactPhone,
  );
}

/** First CRM stage naming variants → Lead In */
export function isLeadInStageName(stageName: string | null | undefined): boolean {
  if (!stageName?.trim()) return false;
  const t = stageName.trim().toLowerCase().replace(/_/g, '-');
  const compact = t.replace(/[\s-]+/g, '');
  return compact === 'leadin';
}
