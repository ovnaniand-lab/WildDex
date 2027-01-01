/**
 * Global client state for WildDex.
 *
 * Region settings, the profile and discovery records are persisted locally.
 * Discovery records are the single source of truth: one record per species,
 * keyed by the canonical species key (see utils/speciesKey.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { DEFAULT_REGION_ID } from '@/data/catalog';
import {
  formatCountrySummary,
  formatMigrationSummary,
  migrateDiscoveries,
  SCHEMA_VERSION,
  type StoredRecord,
} from '@/data/migration';
import type { CountryEntry, DiscoveryRecord, GpsPoint } from '@/data/types';
import { getSpeciesByUid } from '@/src/api/encyclopedia';
import { combineCountries, withCountries } from '@/utils/countryEntries';
import { countryFromLocation } from '@/utils/geocode';
import { isSpeciesKey, speciesKeyFromName } from '@/utils/speciesKey';

export type { DiscoveryRecord, GpsPoint } from '@/data/types';

/** Every AsyncStorage key owned by the app starts with this prefix. */
const STORAGE_PREFIX = 'wilddex.';
const SCHEMA_VERSION_KEY = 'wilddex.schemaVersion';
const DISCOVERY_RECORDS_KEY = 'wilddex.discoveryRecords';
/** Unresolved pre-schema-2 encyclopedia ids that still need a name lookup. */
const PENDING_LEGACY_KEY = 'wilddex.pendingLegacyIds';
const MIGRATION_SUMMARY_KEY = 'wilddex.migrationSummary';
/** Pre-schema-2 keys: read once by the migration, then removed. */
const LEGACY_DISCOVERIES_KEY = 'wilddex.discoveries';
const LEGACY_CATEGORIES_KEY = 'wilddex.discoveryCategories';

const REGION_KEY = 'wilddex.selectedRegionId';
const PROFILE_KEY = 'wilddex.profile';
const ONBOARDED_KEY = 'wilddex.onboarded';
const COUNTRY_KEY = 'wilddex.countryCode';
const GPS_KEY = 'wilddex.gpsPoint';
const RADIUS_KEY = 'wilddex.radiusKm';

const PROFILE_PHOTO_FOLDER = 'profile';
const DISCOVERY_PHOTO_FOLDER = 'discoveries';

export const DEFAULT_RADIUS_KM = 50;

export interface PersonalProfile {
  nickname: string;
  avatarUri?: string;
}

/** The species key is derived from `scientificName`; callers never supply it. */
export interface SaveDiscoveryRecordInput {
  scientificName: string;
  commonName?: string | null;
  photoUri?: string;
  date?: string;
  location?: GpsPoint;
  source: 'plantnet' | 'encyclopedia';
  categoryId?: string;
  /** Where it was found. Ignored for encyclopedia saves: browsing is not a sighting. */
  country?: { code: string; source: 'gps' | 'user' };
  /** @deprecated The screens stop sending these in the UI step. */
  countryCode?: string;
  /** @deprecated */
  regionId?: string;
  /** Encyclopedia uid ("inat:123" / "gbif:456") when the save came from one. */
  sourceUid?: string;
}

interface WildDexState {
  profile: PersonalProfile;
  updateProfile: (updates: Partial<PersonalProfile>) => Promise<void>;
  saveProfileAvatar: (sourceUri: string) => Promise<void>;
  hydrated: boolean;
  onboarded: boolean;
  /** Report of the one-time data upgrade; undefined if there was nothing to upgrade. */
  migrationSummary?: string;
  selectedRegionId: string;
  /** One record per species, in the order they were first saved. */
  discoveryRecords: DiscoveryRecord[];
  setRegion: (regionId: string) => Promise<void>;
  saveDiscoveryRecord: (input: SaveDiscoveryRecordInput) => Promise<DiscoveryRecord>;
  /** Replace a species' countries with the user's choice (add, remove, confirm). */
  setDiscoveryCountries: (speciesId: string, codes: string[]) => Promise<void>;
  /** True when this species is already in the collection (matched by name). */
  isDiscovered: (scientificName: string) => boolean;
  completeOnboarding: () => Promise<void>;
  /** Wipes every WildDex key and app-managed photo, and resets in-memory state. */
  resetLocalData: () => Promise<void>;

  regionMode: 'gps' | 'manual';
  selectedCountryCode?: string;
  gpsPoint?: GpsPoint;
  radiusKm: number;
  setSelectedCountry: (code: string, name?: string) => Promise<void>;
  setGpsPoint: (point: GpsPoint) => Promise<void>;
  clearGpsPoint: () => Promise<void>;
  setRadiusKm: (km: number) => Promise<void>;
}

const WildDexContext = createContext<WildDexState | null>(null);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every((item) => typeof item === 'string')
  );
}

/** One malformed record must not take the whole collection down with it. */
function isDiscoveryRecord(item: unknown): item is StoredRecord {
  return (
    !!item &&
    typeof item === 'object' &&
    typeof (item as DiscoveryRecord).speciesId === 'string' &&
    typeof (item as DiscoveryRecord).scientificName === 'string' &&
    typeof (item as DiscoveryRecord).date === 'string'
  );
}

/** Parse JSON from storage, returning undefined for missing or corrupt data. */
function parseJson(raw: string | null): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function isManagedPhoto(uri?: string): boolean {
  if (!uri) return false;
  const directory = new Directory(Paths.document, DISCOVERY_PHOTO_FOLDER);
  return uri.startsWith(directory.uri);
}

function deleteManagedPhoto(uri?: string): void {
  if (!uri || !isManagedPhoto(uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // An unused photo is preferable to failing the operation that triggered this.
  }
}

async function copyDiscoveryPhoto(sourceUri: string, speciesId: string): Promise<string> {
  const source = new File(sourceUri);

  if (!source.exists) {
    throw new Error('The selected photo is no longer available. Please choose it again.');
  }

  const directory = new Directory(Paths.document, DISCOVERY_PHOTO_FOLDER);
  directory.create({ intermediates: true, idempotent: true });

  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp'];
  const extension = allowedExtensions.includes(source.extension.toLowerCase())
    ? source.extension.toLowerCase()
    : '.jpg';

  const safeSpeciesId = speciesId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const destination = new File(directory, `${safeSpeciesId}-${Date.now()}${extension}`);

  await source.copy(destination);
  return destination.uri;
}

export function WildDexProvider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [onboarded, setOnboarded] = useState(true);
  const [selectedRegionId, setSelectedRegionId] = useState(DEFAULT_REGION_ID);
  const [discoveryRecords, setDiscoveryRecords] = useState<DiscoveryRecord[]>([]);
  const [selectedCountryCode, setSelectedCountryCode] = useState<string | undefined>();
  const [gpsPoint, setGpsPointState] = useState<GpsPoint | undefined>();
  const [radiusKm, setRadiusKmState] = useState<number>(DEFAULT_RADIUS_KM);
  const [profile, setProfile] = useState<PersonalProfile>({ nickname: 'Nature Explorer' });

  const [migrationSummary, setMigrationSummary] = useState<string | undefined>();

  const recordsRef = useRef<DiscoveryRecord[]>([]);
  const pendingLegacyRef = useRef<string[]>([]);
  /** Serialises saves and resets so they can never interleave. */
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  /**
   * Set when stored data could not be read. Saving is then refused, because a
   * save writes the whole record list and would overwrite what is on disk.
   */
  const hydrateFailedRef = useRef(false);
  /** Bumped by a reset so the background resolver can tell its work is stale. */
  const resetGenerationRef = useRef(0);
  /** Locations already looked up this launch, so failures wait for the next. */
  const geocodedRef = useRef(new Set<string>());

  useEffect(() => {
    (async () => {
      try {
        const [
          region,
          rawRecords,
          rawVersion,
          rawPending,
          rawLegacyIds,
          rawLegacyCategories,
          ob,
          country,
          gps,
          radius,
          savedProfile,
        ] = await Promise.all([
          AsyncStorage.getItem(REGION_KEY),
          AsyncStorage.getItem(DISCOVERY_RECORDS_KEY),
          AsyncStorage.getItem(SCHEMA_VERSION_KEY),
          AsyncStorage.getItem(PENDING_LEGACY_KEY),
          AsyncStorage.getItem(LEGACY_DISCOVERIES_KEY),
          AsyncStorage.getItem(LEGACY_CATEGORIES_KEY),
          AsyncStorage.getItem(ONBOARDED_KEY),
          AsyncStorage.getItem(COUNTRY_KEY),
          AsyncStorage.getItem(GPS_KEY),
          AsyncStorage.getItem(RADIUS_KEY),
          AsyncStorage.getItem(PROFILE_KEY),
        ]);

        if (region) setSelectedRegionId(region);

        const parsedRecords = parseJson(rawRecords);
        // Records exist but cannot be parsed as a list: leave storage untouched.
        const recordsUnreadable = rawRecords !== null && !Array.isArray(parsedRecords);
        const storedRecords = Array.isArray(parsedRecords)
          ? parsedRecords.filter(isDiscoveryRecord)
          : [];

        let records: DiscoveryRecord[] = [];
        let pending: string[] = [];

        if (recordsUnreadable) {
          hydrateFailedRef.current = true;
          setMigrationSummary('Data upgrade paused: saved discoveries could not be read (nothing was changed).');
        } else {
          const version = Number(rawVersion) || 0;
          const parsedPending = parseJson(rawPending);
          pending = isStringArray(parsedPending) ? parsedPending : [];
          let summary = (await AsyncStorage.getItem(MIGRATION_SUMMARY_KEY)) ?? undefined;
          let stored = storedRecords;
          let discardedPhotoUris: string[] = [];

          // Below 2: move old data onto canonical species keys.
          if (version < 2) {
            const parsedIds = parseJson(rawLegacyIds);
            const parsedCategories = parseJson(rawLegacyCategories);
            const result = migrateDiscoveries({
              records: storedRecords,
              legacyIds: isStringArray(parsedIds) ? parsedIds : [],
              categories: isStringRecord(parsedCategories) ? parsedCategories : {},
              nowIso: new Date().toISOString(),
            });
            stored = result.records;
            discardedPhotoUris = result.discardedPhotoUris;
            // An interrupted earlier run may already have queued ids and then
            // removed the legacy list, so add to the queue, never replace it.
            pending = [...new Set([...pending, ...result.unresolvedIds])];

            // Fresh installs have nothing to report. A summary from an earlier,
            // interrupted run is kept: it saw the original data.
            if (!summary && (rawRecords !== null || rawLegacyIds !== null)) {
              const oldRecords = Array.isArray(parsedRecords) ? parsedRecords.length : 0;
              summary = formatMigrationSummary({
                date: new Date().toISOString(),
                oldRecords,
                species: stored.length,
                merged: result.mergedCount,
                addedFromLegacy: result.addedFromLegacyCount,
                unreadable: oldRecords - storedRecords.length,
                lookups: pending.length,
              });
            }
          }

          // Below 3: every record gets a `countries` list. Applied on every load,
          // which also repairs records rewritten by an older build.
          records = stored.map(withCountries);

          if (version < SCHEMA_VERSION && summary && !summary.includes('Countries added')) {
            summary = `${summary}\n${formatCountrySummary(records)}`;
          }
          setMigrationSummary(summary);

          if (version < SCHEMA_VERSION) {
            try {
              await AsyncStorage.multiSet([
                [DISCOVERY_RECORDS_KEY, JSON.stringify(records)],
                // Schema 2 owns the pending queue; the 2 to 3 step leaves it alone.
                ...(version < 2 ? [[PENDING_LEGACY_KEY, JSON.stringify(pending)] as [string, string]] : []),
                ...(summary ? [[MIGRATION_SUMMARY_KEY, summary] as [string, string]] : []),
              ]);
              if (version < 2) {
                await AsyncStorage.multiRemove([LEGACY_DISCOVERIES_KEY, LEGACY_CATEGORIES_KEY]);
                // Only after the new data is safely stored.
                discardedPhotoUris.forEach(deleteManagedPhoto);
              }
              // Last, so an interrupted migration simply runs again (it is idempotent).
              await AsyncStorage.setItem(SCHEMA_VERSION_KEY, String(SCHEMA_VERSION));
            } catch {
              // Not fully persisted: the migration runs again next launch.
            }
          }
        }

        recordsRef.current = records;
        pendingLegacyRef.current = pending;
        setDiscoveryRecords(records);

        setOnboarded(ob === 'true');
        if (country) setSelectedCountryCode(country);
        if (gps) {
          const parsedGps = parseJson(gps) as GpsPoint | undefined;
          if (parsedGps) setGpsPointState(parsedGps);
        }
        if (radius) setRadiusKmState(Number(radius) || DEFAULT_RADIUS_KM);

        const parsedProfile = parseJson(savedProfile);
        if (
          parsedProfile &&
          typeof parsedProfile === 'object' &&
          'nickname' in parsedProfile &&
          typeof parsedProfile.nickname === 'string'
        ) {
          setProfile(parsedProfile as PersonalProfile);
        }
      } catch {
        // Storage could not be read: show defaults rather than crash, but never
        // write them back over whatever is on disk.
        hydrateFailedRef.current = true;
      } finally {
        setHydrated(true);
      }
    })();
  }, []);

  const updateProfile = useCallback(
    async (updates: Partial<PersonalProfile>) => {
      const nextProfile = { ...profile, ...updates };
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(nextProfile));
      setProfile(nextProfile);
    },
    [profile],
  );

  const saveProfileAvatar = useCallback(
    async (sourceUri: string) => {
      const source = new File(sourceUri);

      if (!source.exists) {
        throw new Error('The selected photo is no longer available.');
      }

      const directory = new Directory(Paths.document, PROFILE_PHOTO_FOLDER);
      directory.create({ intermediates: true, idempotent: true });

      const extension = ['.jpg', '.jpeg', '.png', '.webp'].includes(source.extension.toLowerCase())
        ? source.extension.toLowerCase()
        : '.jpg';

      const destination = new File(directory, `avatar-${Date.now()}${extension}`);
      await source.copy(destination);

      try {
        await updateProfile({ avatarUri: destination.uri });

        if (profile.avatarUri?.startsWith(directory.uri)) {
          const oldAvatar = new File(profile.avatarUri);
          if (oldAvatar.exists) oldAvatar.delete();
        }
      } catch (error) {
        if (destination.exists) destination.delete();
        throw error;
      }
    },
    [profile.avatarUri, updateProfile],
  );

  const setRegion = useCallback(async (regionId: string) => {
    setSelectedRegionId(regionId);
    await AsyncStorage.setItem(REGION_KEY, regionId);
  }, []);

  const persistSave = useCallback(
    async (input: SaveDiscoveryRecordInput): Promise<DiscoveryRecord> => {
      if (hydrateFailedRef.current) {
        throw new Error(
          'Your saved discoveries could not be read, so saving is paused to protect them. Restart the app, or reset local data in Settings.',
        );
      }
      const speciesId = speciesKeyFromName(input.scientificName);
      if (!isSpeciesKey(speciesId)) {
        throw new Error('A scientific name is required to save a discovery.');
      }

      const previousRecords = recordsRef.current;
      const previous = previousRecords.find((record) => record.speciesId === speciesId);

      let newPhotoUri: string | undefined;

      try {
        if (input.photoUri) {
          newPhotoUri = await copyDiscoveryPhoto(input.photoUri, speciesId);
        }

        const date = input.date ?? new Date().toISOString();
        const isSighting = input.source === 'plantnet';
        const added: CountryEntry[] =
          isSighting && input.country
            ? [{ code: input.country.code, source: input.country.source, date }]
            : [];
        // A new location without a geocoded country is queued for the backfill.
        const geocodePending =
          isSighting && input.location
            ? input.country?.source !== 'gps'
            : previous?.geocodePending;

        const record: DiscoveryRecord = {
          id: speciesId,
          speciesId,
          scientificName: input.scientificName,
          commonName: input.commonName ?? previous?.commonName ?? null,
          photoUri: newPhotoUri ?? previous?.photoUri,
          date,
          location: input.location ?? previous?.location,
          countries: combineCountries(previous?.countries, added),
          ...(geocodePending ? { geocodePending: true } : {}),
          // A plain encyclopedia save never downgrades an identified discovery.
          source:
            previous && input.source === 'encyclopedia' ? previous.source : input.source,
          categoryId: input.categoryId ?? previous?.categoryId,
          countryCode: input.countryCode ?? previous?.countryCode,
          // Screens fall back to the default region when there is no country, so
          // a region only counts when a country came with it.
          regionId: (input.countryCode ? input.regionId : undefined) ?? previous?.regionId,
          sourceUid: input.sourceUid ?? previous?.sourceUid,
        };

        const nextRecords = previous
          ? previousRecords.map((item) => (item.speciesId === speciesId ? record : item))
          : [...previousRecords, record];

        await AsyncStorage.setItem(DISCOVERY_RECORDS_KEY, JSON.stringify(nextRecords));

        recordsRef.current = nextRecords;
        setDiscoveryRecords(nextRecords);

        // Remove the previous app-managed photo only after the new record is saved.
        if (newPhotoUri && previous?.photoUri && previous.photoUri !== newPhotoUri) {
          deleteManagedPhoto(previous.photoUri);
        }

        return record;
      } catch (error) {
        // Clean up a newly copied photo if saving its record failed.
        deleteManagedPhoto(newPhotoUri);
        throw error;
      }
    },
    [],
  );

  const saveDiscoveryRecord = useCallback(
    (input: SaveDiscoveryRecordInput): Promise<DiscoveryRecord> => {
      const run = saveQueueRef.current.then(() => persistSave(input));
      saveQueueRef.current = run.catch(() => undefined);
      return run;
    },
    [persistSave],
  );

  /** Change one stored record, in the same queue as saves and resets. */
  const updateRecord = useCallback(
    (speciesId: string, change: (record: DiscoveryRecord) => DiscoveryRecord | undefined) => {
      const run = saveQueueRef.current.then(async () => {
        if (hydrateFailedRef.current) throw new Error('Saved discoveries could not be read.');
        const current = recordsRef.current.find((record) => record.speciesId === speciesId);
        const next = current && change(current);
        if (!next) return;
        const nextRecords = recordsRef.current.map((record) =>
          record.speciesId === speciesId ? next : record,
        );
        await AsyncStorage.setItem(DISCOVERY_RECORDS_KEY, JSON.stringify(nextRecords));
        recordsRef.current = nextRecords;
        setDiscoveryRecords(nextRecords);
      });
      saveQueueRef.current = run.catch(() => undefined);
      return run;
    },
    [],
  );

  const setDiscoveryCountries = useCallback(
    (speciesId: string, codes: string[]) =>
      updateRecord(speciesId, (record) => {
        const now = new Date().toISOString();
        const countries = combineCountries(
          codes.map((code) => ({
            code,
            source: 'user' as const,
            date: record.countries.find((entry) => entry.code === code)?.date ?? now,
          })),
        );
        // The user has decided; a queued lookup must not add to their list.
        const { geocodePending: _done, ...rest } = record;
        return { ...rest, countries };
      }),
    [updateRecord],
  );

  // Give located records their country, in the background. Candidates are
  // records with no country yet, or a newer location still waiting for one.
  useEffect(() => {
    if (!hydrated || hydrateFailedRef.current) return;
    const generation = resetGenerationRef.current;

    for (const { speciesId, location, countries, geocodePending, source } of discoveryRecords) {
      if (!location || source !== 'plantnet') continue;
      if (countries.length > 0 && !geocodePending) continue;

      const attempt = `${speciesId}|${location.lat}|${location.lon}`;
      if (geocodedRef.current.has(attempt)) continue;
      geocodedRef.current.add(attempt);

      void (async () => {
        const lookup = await countryFromLocation(location);
        if (lookup.status === 'unavailable') return;

        await updateRecord(speciesId, (record) => {
          // A reset, a newer location or the user's own edit makes this stale.
          if (generation !== resetGenerationRef.current) return undefined;
          if (record.location?.lat !== location.lat || record.location?.lon !== location.lon) return undefined;
          if (record.countries.length > 0 && !record.geocodePending) return undefined;

          const { geocodePending: _done, ...rest } = record;
          return lookup.status === 'ok'
            ? {
                ...rest,
                countries: combineCountries(record.countries, [
                  { code: lookup.code, source: 'gps', date: record.date },
                ]),
              }
            : rest;
        });
      })().catch(() => {
        // Not stored: the record is still a candidate on the next launch.
      });
    }
  }, [hydrated, discoveryRecords, updateRecord]);

  // Name any encyclopedia saves from older versions that had no record. Runs
  // once per launch, in the background; failures stay queued for next time.
  useEffect(() => {
    if (!hydrated || pendingLegacyRef.current.length === 0) return;
    let cancelled = false;
    const generation = resetGenerationRef.current;
    const stale = () => cancelled || generation !== resetGenerationRef.current;

    (async () => {
      for (const uid of [...pendingLegacyRef.current]) {
        if (stale()) return;
        try {
          const species = await getSpeciesByUid(uid);
          if (stale() || !pendingLegacyRef.current.includes(uid)) return;

          if (species) {
            const key = speciesKeyFromName(species.scientificName);
            if (!recordsRef.current.some((record) => record.speciesId === key)) {
              await saveDiscoveryRecord({
                scientificName: species.scientificName,
                commonName: species.commonName,
                categoryId: species.categoryId,
                source: 'encyclopedia',
                sourceUid: uid,
              });
            }
          }
          // `null` means the provider no longer has this taxon, so it can never
          // be recovered; either way it leaves the queue. Network errors throw
          // and are kept for the next launch.

          if (stale()) return; // a reset happened while the save was in flight
          pendingLegacyRef.current = pendingLegacyRef.current.filter((id) => id !== uid);
          await AsyncStorage.setItem(PENDING_LEGACY_KEY, JSON.stringify(pendingLegacyRef.current));
        } catch {
          // Offline or unavailable: try again on the next launch.
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, saveDiscoveryRecord]);

  const discoveredKeys = useMemo(
    () => new Set(discoveryRecords.map((record) => record.speciesId)),
    [discoveryRecords],
  );

  const isDiscovered = useCallback(
    (scientificName: string) => discoveredKeys.has(speciesKeyFromName(scientificName)),
    [discoveredKeys],
  );

  const completeOnboarding = useCallback(async () => {
    setOnboarded(true);
    await AsyncStorage.setItem(ONBOARDED_KEY, 'true');
  }, []);

  const performReset = useCallback(async () => {
    resetGenerationRef.current += 1;

    // 1. Every persisted WildDex key (includes recently viewed species).
    const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(STORAGE_PREFIX));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);

    // 2. App-managed photos. A leftover file is harmless, so failures here
    //    must not block the reset.
    for (const folder of [DISCOVERY_PHOTO_FOLDER, PROFILE_PHOTO_FOLDER]) {
      try {
        const directory = new Directory(Paths.document, folder);
        if (directory.exists) directory.delete();
      } catch {
        // Ignore: the data keys are already gone.
      }
    }

    // 3. In-memory state, so the UI matches storage without an app restart.
    recordsRef.current = [];
    pendingLegacyRef.current = [];
    hydrateFailedRef.current = false; // storage is now empty and safe to write
    geocodedRef.current.clear();
    setDiscoveryRecords([]);
    setMigrationSummary(undefined);
    setProfile({ nickname: 'Nature Explorer' });
    setSelectedRegionId(DEFAULT_REGION_ID);
    setSelectedCountryCode(undefined);
    setGpsPointState(undefined);
    setRadiusKmState(DEFAULT_RADIUS_KM);
    setOnboarded(false);
  }, []);

  // Queued behind any save already in flight, so a reset can never be undone
  // by a save that finishes afterwards.
  const resetLocalData = useCallback((): Promise<void> => {
    const run = saveQueueRef.current.then(() => performReset());
    saveQueueRef.current = run.catch(() => undefined);
    return run;
  }, [performReset]);

  const setSelectedCountry = useCallback(async (code: string) => {
    setSelectedCountryCode(code);
    setGpsPointState(undefined);
    await AsyncStorage.removeItem(GPS_KEY);
    await AsyncStorage.setItem(COUNTRY_KEY, code);
  }, []);

  const setGpsPoint = useCallback(async (point: GpsPoint) => {
    setGpsPointState(point);
    await AsyncStorage.setItem(GPS_KEY, JSON.stringify(point));
  }, []);

  const clearGpsPoint = useCallback(async () => {
    setGpsPointState(undefined);
    await AsyncStorage.removeItem(GPS_KEY);
  }, []);

  const setRadiusKm = useCallback(async (km: number) => {
    const clamped = Math.min(Math.max(Math.round(km), 5), 500);
    setRadiusKmState(clamped);
    await AsyncStorage.setItem(RADIUS_KEY, String(clamped));
  }, []);

  const regionMode: 'gps' | 'manual' = gpsPoint ? 'gps' : 'manual';

  const value = useMemo<WildDexState>(
    () => ({
      profile,
      updateProfile,
      saveProfileAvatar,
      hydrated,
      onboarded,
      migrationSummary,
      selectedRegionId,
      discoveryRecords,
      setRegion,
      saveDiscoveryRecord,
      setDiscoveryCountries,
      isDiscovered,
      completeOnboarding,
      resetLocalData,
      regionMode,
      selectedCountryCode,
      gpsPoint,
      radiusKm,
      setSelectedCountry,
      setGpsPoint,
      clearGpsPoint,
      setRadiusKm,
    }),
    [
      migrationSummary,
      profile,
      updateProfile,
      saveProfileAvatar,
      hydrated,
      onboarded,
      selectedRegionId,
      discoveryRecords,
      setRegion,
      saveDiscoveryRecord,
      setDiscoveryCountries,
      isDiscovered,
      completeOnboarding,
      resetLocalData,
      regionMode,
      selectedCountryCode,
      gpsPoint,
      radiusKm,
      setSelectedCountry,
      setGpsPoint,
      clearGpsPoint,
      setRadiusKm,
    ],
  );

  return <WildDexContext.Provider value={value}>{children}</WildDexContext.Provider>;
}

export function useWildDex(): WildDexState {
  const ctx = useContext(WildDexContext);
  if (!ctx) throw new Error('useWildDex must be used inside <WildDexProvider>');
  return ctx;
}
