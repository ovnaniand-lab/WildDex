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
  countryCode?: string;
  regionId?: string;
  photoUri?: string;
  date: string;
  location?: GpsPoint;
  source: 'plantnet' | 'encyclopedia';
  /** Encyclopedia uid ("inat:123" / "gbif:456") when known, for deep links. */
  sourceUid?: string;
}
