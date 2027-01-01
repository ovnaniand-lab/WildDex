/**
 * Pure helpers for the list of countries a species has been found in.
 * One entry per country code.
 */
import type { CountryEntry, CountrySource, DiscoveryRecord } from '../data/types';

/** Higher wins when the same country is recorded twice. */
const STRENGTH: Record<CountrySource, number> = { assumed: 0, gps: 1, user: 2 };

export function normalizeCountryCode(code: unknown): string | undefined {
  if (typeof code !== 'string') return undefined;
  const upper = code.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : undefined;
}

/**
 * Combine country lists. Each country appears once, keeping the strongest
 * source and the earliest date. Order of first appearance is kept.
 */
export function combineCountries(
  ...lists: Array<CountryEntry[] | undefined>
): CountryEntry[] {
  const byCode = new Map<string, CountryEntry>();
  for (const entry of lists.flatMap((list) => list ?? [])) {
    const code = normalizeCountryCode(entry?.code);
    if (!code || !(entry.source in STRENGTH)) continue;
    const current = byCode.get(code);
    if (!current) {
      byCode.set(code, { code, source: entry.source, date: entry.date });
      continue;
    }
    byCode.set(code, {
      code,
      source: STRENGTH[entry.source] > STRENGTH[current.source] ? entry.source : current.source,
      date: entry.date < current.date ? entry.date : current.date,
    });
  }
  return [...byCode.values()];
}

/**
 * The countries of a stored record. A record without a list (schema 2, or one
 * rewritten by an older build) gets one `assumed` entry from its old
 * `countryCode`. An existing list, even an empty one, is respected.
 */
export function countriesOf(
  record: Pick<DiscoveryRecord, 'countryCode' | 'date'> & { countries?: CountryEntry[] },
): CountryEntry[] {
  if (Array.isArray(record.countries)) return combineCountries(record.countries);
  const code = normalizeCountryCode(record.countryCode);
  return code ? [{ code, source: 'assumed', date: record.date }] : [];
}

export function withCountries<T extends Omit<DiscoveryRecord, 'countries'>>(
  record: T & { countries?: CountryEntry[] },
): T & { countries: CountryEntry[] } {
  return { ...record, countries: countriesOf(record) };
}
