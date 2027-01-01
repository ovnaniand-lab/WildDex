import { describe, expect, it } from 'vitest';
import { countByCountry, countDiscoveriesInContext, countWithoutCountry, distanceKm } from '../utils/regions';
import { nextMilestone } from '../utils/milestones';
import { regionIdForContinent } from '../data/catalog';

describe('distanceKm', () => {
  it('is zero for identical points', () => {
    expect(distanceKm({ lat: 60, lon: 25 }, { lat: 60, lon: 25 })).toBeCloseTo(0, 5);
  });

  it('matches a known distance (Helsinki to Tallinn is about 80 km)', () => {
    const d = distanceKm({ lat: 60.1699, lon: 24.9384 }, { lat: 59.437, lon: 24.7536 });
    expect(d).toBeGreaterThan(75);
    expect(d).toBeLessThan(90);
  });
});

describe('countDiscoveriesInContext', () => {
  const records = [
    { countryCode: 'FI', regionId: 'western-europe', location: { lat: 60.17, lon: 24.94 } },
    { countryCode: 'FI', regionId: 'western-europe', location: undefined },
    { countryCode: 'BR', regionId: 'amazon-basin', location: { lat: -3.1, lon: -60 } },
    { countryCode: undefined, regionId: undefined, location: undefined },
  ];

  it('counts by country', () => {
    expect(countDiscoveriesInContext(records, { kind: 'country', countryCode: 'FI' })).toBe(2);
  });

  it('counts by preset region', () => {
    expect(countDiscoveriesInContext(records, { kind: 'preset', regionId: 'amazon-basin' })).toBe(1);
  });

  it('counts only located records inside the radius', () => {
    const near = { kind: 'nearby' as const, point: { lat: 60.2, lon: 24.9 }, radiusKm: 20 };
    expect(countDiscoveriesInContext(records, near)).toBe(1);
    expect(countDiscoveriesInContext(records, { ...near, radiusKm: 1 })).toBe(0);
  });
});

describe('nextMilestone', () => {
  it('returns the next goal above the current count', () => {
    expect(nextMilestone(0)).toBe(5);
    expect(nextMilestone(4)).toBe(5);
    expect(nextMilestone(5)).toBe(10);
    expect(nextMilestone(99)).toBe(100);
    expect(nextMilestone(1000)).toBe(1500);
  });
});

describe('regionIdForContinent', () => {
  it('maps every continent used by the country list', () => {
    for (const continent of ['Europe', 'Europe/Asia', 'Asia', 'Africa', 'North America', 'Central America', 'South America', 'Oceania']) {
      expect(regionIdForContinent(continent)).toBeTruthy();
    }
    expect(regionIdForContinent(undefined)).toBeUndefined();
  });
});

describe('countByCountry', () => {
  const entry = (code: string) => ({ code, source: 'gps' as const, date: '2026-01-01T00:00:00.000Z' });
  const records = [
    { countries: [entry('FI'), entry('EE')] },
    { countries: [entry('FI')] },
    { countries: [] },
  ];

  it('counts a species once in each of its countries', () => {
    expect(Object.fromEntries(countByCountry(records))).toEqual({ FI: 2, EE: 1 });
  });

  it('counts species with no country', () => {
    expect(countWithoutCountry(records)).toBe(1);
  });
});
