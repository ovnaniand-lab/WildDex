/**
 * One-time migration of locally stored discoveries to canonical species keys.
 *
 * Before schema 2 a species could be stored under several ids
 * ("plantnet:quercus_robur", "inat:12345", "red-fox"), spread across three
 * structures: `discoveries[]`, `discoveryCategories{}` and `discoveryRecords[]`.
 * After migration there are only records, one per species, keyed by
 * `speciesKeyFromName`.
 *
 * Schema 3 then gives every record a `countries` list (`utils/countryEntries`).
 *
 * This module is pure (no storage, no network) so it can be tested directly.
 */
import { combineCountries, countriesOf, withCountries } from '@/utils/countryEntries';
import { speciesKeyFromName } from '@/utils/speciesKey';
import type { DiscoveryRecord } from './types';

export const SCHEMA_VERSION = 3;

/**
 * Phase 1 preview species could be saved by slug. They have no record, only an
 * id in the legacy `discoveries[]` list, so their names are kept here purely
 * so those saves survive the migration.
 */
const LEGACY_PREVIEW_SPECIES: Record<
  string,
  { scientificName: string; commonName: string; categoryId: string }
> = {
  'red-fox': { scientificName: 'Vulpes vulpes', commonName: 'Red Fox', categoryId: 'mammals' },
  'european-hedgehog': { scientificName: 'Erinaceus europaeus', commonName: 'European Hedgehog', categoryId: 'mammals' },
  'gray-wolf': { scientificName: 'Canis lupus', commonName: 'Gray Wolf', categoryId: 'mammals' },
  'bald-eagle': { scientificName: 'Haliaeetus leucocephalus', commonName: 'Bald Eagle', categoryId: 'birds' },
  'atlantic-puffin': { scientificName: 'Fratercula arctica', commonName: 'Atlantic Puffin', categoryId: 'birds' },
  'ruby-throated-hummingbird': { scientificName: 'Archilochus colubris', commonName: 'Ruby-throated Hummingbird', categoryId: 'birds' },
  'leafcutter-ant': { scientificName: 'Atta cephalotes', commonName: 'Leafcutter Ant', categoryId: 'ants' },
  'carpenter-ant': { scientificName: 'Camponotus herculeanus', commonName: 'Black Carpenter Ant', categoryId: 'ants' },
  'monarch-butterfly': { scientificName: 'Danaus plexippus', commonName: 'Monarch Butterfly', categoryId: 'other-insects' },
  'common-ladybug': { scientificName: 'Coccinella septempunctata', commonName: 'Seven-spot Ladybird', categoryId: 'other-insects' },
  'emerald-tree-monitor': { scientificName: 'Varanus prasinus', commonName: 'Emerald Tree Monitor', categoryId: 'reptiles' },
  'green-sea-turtle': { scientificName: 'Chelonia mydas', commonName: 'Green Sea Turtle', categoryId: 'reptiles' },
  'poison-dart-frog': { scientificName: 'Dendrobates tinctorius', commonName: 'Blue Poison Dart Frog', categoryId: 'amphibians' },
  axolotl: { scientificName: 'Ambystoma mexicanum', commonName: 'Axolotl', categoryId: 'amphibians' },
  clownfish: { scientificName: 'Amphiprion ocellaris', commonName: 'Orange Clownfish', categoryId: 'fish' },
  'rainbow-trout': { scientificName: 'Oncorhynchus mykiss', commonName: 'Rainbow Trout', categoryId: 'fish' },
  'coast-redwood': { scientificName: 'Sequoia sempervirens', commonName: 'Coast Redwood', categoryId: 'plants' },
  sunflower: { scientificName: 'Helianthus annuus', commonName: 'Common Sunflower', categoryId: 'plants' },
  'fly-agaric': { scientificName: 'Amanita muscaria', commonName: 'Fly Agaric', categoryId: 'fungi' },
  'chestnut-mushroom': { scientificName: 'Pholiota adiposa', commonName: 'Chestnut Mushroom', categoryId: 'fungi' },
};

/** A record as stored before schema 3. */
export type StoredRecord = Omit<DiscoveryRecord, 'countries'> & Partial<Pick<DiscoveryRecord, 'countries'>>;

export interface MigrationInput {
  records: StoredRecord[];
  /** The old `discoveries[]` id list. */
  legacyIds: string[];
  /** The old `discoveryCategories{}` map, keyed by old species id. */
  categories: Record<string, string>;
  /** Used as the date for saves that never had one. */
  nowIso: string;
}

export interface MigrationResult {
  records: DiscoveryRecord[];
  /**
   * Legacy encyclopedia ids ("inat:…", "gbif:…") that have no record, so
   * their names are unknown offline. The app resolves them online later.
   */
  unresolvedIds: string[];
  /** Photos of records that were merged away; the caller may delete them. */
  discardedPhotoUris: string[];
  /** Records folded into another record of the same species. */
  mergedCount: number;
  /** Records created from legacy ids that had none. */
  addedFromLegacyCount: number;
}

/** The one-line report shown in Settings after the upgrade. */
export function formatMigrationSummary(counts: {
  date: string;
  oldRecords: number;
  species: number;
  merged: number;
  addedFromLegacy: number;
  unreadable: number;
  lookups: number;
}): string {
  return (
    `Upgraded ${counts.date.slice(0, 10)}: ${counts.oldRecords} old records -> ${counts.species} species ` +
    `(${counts.merged} merged, ${counts.addedFromLegacy} recovered, ` +
    `${counts.unreadable} unreadable removed, ${counts.lookups} sent to online lookup)`
  );
}

function timeOf(record: DiscoveryRecord): number {
  const t = new Date(record.date).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function firstDefined<T>(values: Array<T | undefined | null>): T | undefined {
  for (const value of values) {
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

/** Merge several records of the same species into one, newest data first. */
export function mergeRecords(group: DiscoveryRecord[]): {
  record: DiscoveryRecord;
  discardedPhotoUris: string[];
} {
  const sorted = [...group].sort((a, b) => timeOf(b) - timeOf(a));
  const latest = sorted[0];
  const key = speciesKeyFromName(latest.scientificName);
  const photoUri = firstDefined(sorted.map((r) => r.photoUri));

  const record: DiscoveryRecord = {
    id: key,
    speciesId: key,
    scientificName: latest.scientificName,
    commonName: firstDefined(sorted.map((r) => r.commonName)) ?? null,
    categoryId: firstDefined(sorted.map((r) => r.categoryId)),
    countryCode: firstDefined(sorted.map((r) => r.countryCode)),
    // Every duplicate contributes its country, not only the newest one.
    countries: combineCountries(...sorted.map(countriesOf)),
    ...(sorted.some((r) => r.geocodePending) ? { geocodePending: true } : {}),
    regionId: firstDefined(sorted.map((r) => r.regionId)),
    photoUri,
    date: latest.date,
    location: firstDefined(sorted.map((r) => r.location)),
    // A Pl@ntNet identification is the stronger provenance, keep it.
    source: sorted.some((r) => r.source === 'plantnet') ? 'plantnet' : latest.source,
    sourceUid: firstDefined(sorted.map((r) => r.sourceUid)),
  };

  const discardedPhotoUris = sorted
    .map((r) => r.photoUri)
    .filter((uri): uri is string => Boolean(uri) && uri !== photoUri);

  return { record, discardedPhotoUris: [...new Set(discardedPhotoUris)] };
}

function isEncyclopediaUid(id: string): boolean {
  return id.startsWith('inat:') || id.startsWith('gbif:');
}

export function migrateDiscoveries(input: MigrationInput): MigrationResult {
  const { records, legacyIds, categories, nowIso } = input;

  // 1. Re-key every existing record, keeping the old encyclopedia uid.
  const rekeyed: StoredRecord[] = records.map((record) => {
    const key = speciesKeyFromName(record.scientificName);
    return {
      ...record,
      id: key,
      speciesId: key,
      categoryId: record.categoryId ?? categories[record.speciesId],
      sourceUid:
        record.sourceUid ?? (isEncyclopediaUid(record.speciesId) ? record.speciesId : undefined),
    };
  });

  // 2. Legacy ids that never had a record.
  const oldRecordIds = new Set(records.map((record) => record.speciesId));
  const knownKeys = new Set(rekeyed.map((record) => record.speciesId));
  const synthesized: Omit<DiscoveryRecord, 'countries'>[] = [];
  const unresolvedIds: string[] = [];

  for (const id of new Set(legacyIds)) {
    if (oldRecordIds.has(id)) continue;

    const preview = LEGACY_PREVIEW_SPECIES[id];
    if (preview) {
      const key = speciesKeyFromName(preview.scientificName);
      if (knownKeys.has(key)) continue; // already discovered under another id
      knownKeys.add(key);
      synthesized.push({
        id: key,
        speciesId: key,
        scientificName: preview.scientificName,
        commonName: preview.commonName,
        categoryId: categories[id] ?? preview.categoryId,
        date: nowIso,
        source: 'encyclopedia',
      });
      continue;
    }

    if (isEncyclopediaUid(id)) {
      unresolvedIds.push(id);
    }
    // Anything else is an unknown id with no name: nothing to recover.
  }

  // 3. Group by canonical key and merge duplicates.
  const groups = new Map<string, DiscoveryRecord[]>();
  for (const record of [...rekeyed, ...synthesized].map(withCountries)) {
    const group = groups.get(record.speciesId);
    if (group) group.push(record);
    else groups.set(record.speciesId, [record]);
  }

  const merged: DiscoveryRecord[] = [];
  const discardedPhotoUris: string[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    const result = mergeRecords(group);
    merged.push(result.record);
    discardedPhotoUris.push(...result.discardedPhotoUris);
  }

  return {
    records: merged,
    unresolvedIds,
    discardedPhotoUris,
    mergedCount: rekeyed.length + synthesized.length - merged.length,
    addedFromLegacyCount: synthesized.length,
  };
}

/** The line added to the upgrade summary by the schema 3 step. */
export function formatCountrySummary(records: DiscoveryRecord[]): string {
  const assigned = records.filter((record) => record.countries.length > 0).length;
  return `Countries added: ${assigned} species with a country, ${records.length - assigned} not set`;
}
