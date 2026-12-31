/**
 * WildDex domain types shared by the UI, the local store and the API layer.
 */

export type SpeciesCategoryId =
  | 'mammals'
  | 'birds'
  | 'ants'
  | 'other-insects'
  | 'reptiles'
  | 'amphibians'
  | 'fish'
  | 'plants'
  | 'fungi';

export interface SpeciesCategory {
  id: SpeciesCategoryId;
  name: string;
  emoji: string;
  description: string;
}

/** A broad "nature region" used for collections and Home imagery. */
export interface Region {
  id: string;
  name: string;
  country: string;
  continent: string;
  emoji: string;
  blurb: string;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  emoji: string;
  unlocked: boolean;
}

export interface GpsPoint {
  lat: number;
  lon: number;
}

/**
 * How a country got onto a record: geocoded from its location, chosen by the
 * user, or carried over from the pre-schema-3 `countryCode` (which only said
 * which country was being browsed).
 */
export type CountrySource = 'gps' | 'user' | 'assumed';

export interface CountryEntry {
  /** ISO 3166-1 alpha-2, upper case (plus XK). */
  code: string;
  source: CountrySource;
  date: string;
}

/**
 * One saved discovery. There is exactly one record per species.
 *
 * `speciesId` is the canonical key from `speciesKeyFromName` ("sp:quercus_robur"),
 * so the same species saved from Pl@ntNet, iNaturalist or GBIF is one record.
 */
export interface DiscoveryRecord {
  id: string;
  speciesId: string;
  scientificName: string;
  commonName: string | null;
  categoryId?: string;
  /** Countries this species was found in. Authoritative from schema 3. */
  countries: CountryEntry[];
  /** A newer location still needs geocoding (no permission or offline). */
  geocodePending?: boolean;
  /** @deprecated Kept in storage; replaced by `countries`. */
  countryCode?: string;
  /** @deprecated Kept in storage; regions are being removed. */
  regionId?: string;
  photoUri?: string;
  date: string;
  location?: GpsPoint;
  source: 'plantnet' | 'encyclopedia';
  /** Encyclopedia uid ("inat:123" / "gbif:456") when known, for deep links. */
  sourceUid?: string;
}
