import type { DiscoveryRecord, GpsPoint } from '../data/types';

/** Where the user is currently exploring. */
export type DiscoveryContext =
  | { kind: 'nearby'; point: GpsPoint; radiusKm: number }
  | { kind: 'country'; countryCode: string }
  | { kind: 'preset'; regionId: string };

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance between two points (haversine), in kilometres. */
export function distanceKm(a: GpsPoint, b: GpsPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** How many of the user's own discoveries belong to the current context. */
export function countDiscoveriesInContext(
  records: Pick<DiscoveryRecord, 'countryCode' | 'regionId' | 'location'>[],
  context: DiscoveryContext,
): number {
  return records.filter((record) => {
    switch (context.kind) {
      case 'nearby':
        return (
          record.location !== undefined &&
          distanceKm(record.location, context.point) <= context.radiusKm
        );
      case 'country':
        return record.countryCode === context.countryCode;
      case 'preset':
        return record.regionId === context.regionId;
    }
  }).length;
}

/** Species count per country code. A species counts once in each of its countries. */
export function countByCountry(
  records: Pick<DiscoveryRecord, 'countries'>[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    for (const code of new Set(record.countries.map((entry) => entry.code))) {
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
  }
  return counts;
}

export function countWithoutCountry(records: Pick<DiscoveryRecord, 'countries'>[]): number {
  return records.filter((record) => record.countries.length === 0).length;
}
