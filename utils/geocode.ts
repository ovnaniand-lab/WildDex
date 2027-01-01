/**
 * Location to country code, using the phone platform's geocoder.
 *
 * Never asks for permission: Android needs it before geocoding, so without it
 * the lookup reports `unavailable` and can be retried later. Lookups run one at
 * a time because too many at once can fail.
 */
import * as Location from 'expo-location';

import { countryByCode } from '@/src/api/countries';
import type { GpsPoint } from '@/data/types';

export type CountryLookup =
  | { status: 'ok'; code: string }
  /** The geocoder answered but named no country we know (open sea, say). */
  | { status: 'none' }
  /** No permission, offline or geocoder failure: try again another time. */
  | { status: 'unavailable' };

let queue: Promise<unknown> = Promise.resolve();

async function lookUp(point: GpsPoint): Promise<CountryLookup> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') return { status: 'unavailable' };

    const results = await Location.reverseGeocodeAsync({
      latitude: point.lat,
      longitude: point.lon,
    });
    for (const result of results) {
      const country = countryByCode(result.isoCountryCode?.toUpperCase());
      if (country) return { status: 'ok', code: country.code };
    }
    return { status: 'none' };
  } catch {
    return { status: 'unavailable' };
  }
}

export function countryFromLocation(point: GpsPoint): Promise<CountryLookup> {
  const run = queue.then(() => lookUp(point));
  queue = run;
  return run;
}
