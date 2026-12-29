// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateDiscoveries } from '../data/migration';
import type { DiscoveryRecord } from '../data/types';

const { store, deleted } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  deleted: [] as string[],
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => void store.set(key, value),
    removeItem: async (key: string) => void store.delete(key),
    multiSet: async (pairs: [string, string][]) => pairs.forEach(([k, v]) => store.set(k, v)),
    multiRemove: async (keys: string[]) => keys.forEach((k) => store.delete(k)),
    getAllKeys: async () => [...store.keys()],
  },
}));

vi.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    exists = false;
    constructor(base: unknown, name?: string) {
      this.uri = `${String(base)}${name ?? ''}/`;
    }
  }
  class File {
    exists = true;
    constructor(public uri: string) {}
    delete() {
      deleted.push(this.uri);
    }
  }
  return { Directory, File, Paths: { document: 'file:///doc/' } };
});

// Offline: the legacy encyclopedia id must stay queued.
vi.mock('@/src/api/encyclopedia', () => ({
  getSpeciesByUid: vi.fn(async () => {
    throw new Error('offline');
  }),
}));

import { useWildDex, WildDexProvider } from '../hooks/useWildDexState';

const NOW = '2026-12-22T10:00:00.000Z';

function record(overrides: Partial<DiscoveryRecord>): DiscoveryRecord {
  return {
    id: 'x',
    speciesId: 'x',
    scientificName: 'Quercus robur',
    commonName: null,
    date: '2026-01-01T00:00:00.000Z',
    source: 'plantnet',
    ...overrides,
  };
}

describe('migrateDiscoveries', () => {
  it('re-keys a Pl@ntNet record to the canonical key', () => {
    const result = migrateDiscoveries({
      records: [record({ id: 'plantnet:quercus_robur', speciesId: 'plantnet:quercus_robur' })],
      legacyIds: ['plantnet:quercus_robur'],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toHaveLength(1);
    expect(result.records[0].speciesId).toBe('sp:quercus_robur');
    expect(result.records[0].id).toBe('sp:quercus_robur');
    expect(result.unresolvedIds).toEqual([]);
  });

  it('keeps the old encyclopedia uid as sourceUid', () => {
    const result = migrateDiscoveries({
      records: [
        record({
          id: 'inat:47126',
          speciesId: 'inat:47126',
          scientificName: 'Vulpes vulpes',
          source: 'encyclopedia',
        }),
      ],
      legacyIds: [],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records[0].speciesId).toBe('sp:vulpes_vulpes');
    expect(result.records[0].sourceUid).toBe('inat:47126');
  });

  it('merges the same species saved from different sources', () => {
    const result = migrateDiscoveries({
      records: [
        record({
          speciesId: 'plantnet:quercus_robur',
          date: '2026-03-01T00:00:00.000Z',
          photoUri: 'file:///discoveries/a.jpg',
          location: { lat: 60.1, lon: 24.9 },
          commonName: 'English oak',
          source: 'plantnet',
        }),
        record({
          speciesId: 'inat:12345',
          date: '2026-05-01T00:00:00.000Z',
          categoryId: 'plants',
          source: 'encyclopedia',
        }),
      ],
      legacyIds: [],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toHaveLength(1);
    const merged = result.records[0];
    expect(merged.date).toBe('2026-05-01T00:00:00.000Z'); // newest
    expect(merged.photoUri).toBe('file:///discoveries/a.jpg');
    expect(merged.location).toEqual({ lat: 60.1, lon: 24.9 });
    expect(merged.commonName).toBe('English oak');
    expect(merged.categoryId).toBe('plants');
    expect(merged.source).toBe('plantnet');
    expect(merged.sourceUid).toBe('inat:12345');
  });

  it('reports the photo of a merged-away record for cleanup', () => {
    const result = migrateDiscoveries({
      records: [
        record({ speciesId: 'plantnet:quercus_robur', date: '2026-01-01T00:00:00.000Z', photoUri: 'file:///old.jpg' }),
        record({ speciesId: 'inat:1', date: '2026-02-01T00:00:00.000Z', photoUri: 'file:///new.jpg' }),
      ],
      legacyIds: [],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records[0].photoUri).toBe('file:///new.jpg');
    expect(result.discardedPhotoUris).toEqual(['file:///old.jpg']);
  });

  it('fills a missing categoryId from the old categories map', () => {
    const result = migrateDiscoveries({
      records: [record({ speciesId: 'inat:9', scientificName: 'Amanita muscaria' })],
      legacyIds: [],
      categories: { 'inat:9': 'fungi' },
      nowIso: NOW,
    });

    expect(result.records[0].categoryId).toBe('fungi');
  });

  it('turns legacy preview slugs without records into records', () => {
    const result = migrateDiscoveries({
      records: [],
      legacyIds: ['red-fox'],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      speciesId: 'sp:vulpes_vulpes',
      scientificName: 'Vulpes vulpes',
      commonName: 'Red Fox',
      categoryId: 'mammals',
      date: NOW,
    });
  });

  it('does not duplicate a legacy slug that already has a record', () => {
    const result = migrateDiscoveries({
      records: [record({ speciesId: 'red-fox', scientificName: 'Vulpes vulpes', source: 'encyclopedia' })],
      legacyIds: ['red-fox'],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toHaveLength(1);
  });

  it('does not duplicate a legacy slug whose species was saved under another id', () => {
    const result = migrateDiscoveries({
      records: [record({ speciesId: 'inat:42055', scientificName: 'Vulpes vulpes', source: 'encyclopedia' })],
      legacyIds: ['red-fox'],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toHaveLength(1);
  });

  it('flags legacy encyclopedia ids that have no name yet', () => {
    const result = migrateDiscoveries({
      records: [],
      legacyIds: ['inat:777', 'gbif:888', 'something-unknown'],
      categories: {},
      nowIso: NOW,
    });

    expect(result.records).toEqual([]);
    expect(result.unresolvedIds).toEqual(['inat:777', 'gbif:888']);
  });

  it('is idempotent', () => {
    const first = migrateDiscoveries({
      records: [record({ speciesId: 'plantnet:quercus_robur' })],
      legacyIds: [],
      categories: {},
      nowIso: NOW,
    });
    const second = migrateDiscoveries({
      records: first.records,
      legacyIds: [],
      categories: {},
      nowIso: NOW,
    });

    expect(second.records).toEqual(first.records);
  });
});

describe('upgrade from an old install (end to end)', () => {
  const OLD_PHOTO = 'file:///doc/discoveries/oak-old.jpg';
  const NEW_PHOTO = 'file:///doc/discoveries/oak-new.jpg';

  const oldRecords = [
    // Duplicate pair: one oak, saved by Pl@ntNet and later by iNaturalist.
    {
      id: 'plantnet:quercus_robur',
      speciesId: 'plantnet:quercus_robur',
      scientificName: 'Quercus robur',
      commonName: 'English oak',
      categoryId: 'plants',
      regionId: 'western-europe',
      photoUri: OLD_PHOTO,
      date: '2026-03-01T00:00:00.000Z',
      source: 'plantnet',
    },
    {
      id: 'inat:56133',
      speciesId: 'inat:56133',
      scientificName: 'Quercus robur L.',
      commonName: null,
      photoUri: NEW_PHOTO,
      date: '2026-05-01T00:00:00.000Z',
      source: 'encyclopedia',
    },
    // No categoryId: it only exists in the old categories map.
    {
      id: 'inat:48715',
      speciesId: 'inat:48715',
      scientificName: 'Amanita muscaria',
      commonName: 'Fly agaric',
      date: '2026-04-01T00:00:00.000Z',
      source: 'encyclopedia',
    },
    // Malformed: no date.
    { id: 'broken', speciesId: 'broken', scientificName: 'Bellis perennis' },
  ];

  beforeEach(() => {
    store.clear();
    deleted.length = 0;
    store.set('wilddex.discoveryRecords', JSON.stringify(oldRecords));
    store.set(
      'wilddex.discoveries',
      JSON.stringify(['plantnet:quercus_robur', 'inat:56133', 'inat:48715', 'red-fox', 'inat:999']),
    );
    store.set('wilddex.discoveryCategories', JSON.stringify({ 'inat:48715': 'fungi' }));
    store.set('wilddex.onboarded', 'true');
  });

  async function launch() {
    const hook = renderHook(() => useWildDex(), {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(WildDexProvider, null, children),
    });
    await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
    await waitFor(() => expect(store.get('wilddex.schemaVersion')).toBe('2'));
    return hook;
  }

  it('leaves storage, state and photos in the expected shape, and stays that way', async () => {
    const first = await launch();

    const expected = [
      {
        id: 'sp:quercus_robur',
        speciesId: 'sp:quercus_robur',
        scientificName: 'Quercus robur L.',
        commonName: 'English oak',
        categoryId: 'plants',
        regionId: 'western-europe',
        photoUri: NEW_PHOTO,
        date: '2026-05-01T00:00:00.000Z',
        source: 'plantnet',
        sourceUid: 'inat:56133',
      },
      {
        id: 'sp:amanita_muscaria',
        speciesId: 'sp:amanita_muscaria',
        scientificName: 'Amanita muscaria',
        commonName: 'Fly agaric',
        categoryId: 'fungi',
        date: '2026-04-01T00:00:00.000Z',
        source: 'encyclopedia',
        sourceUid: 'inat:48715',
      },
      {
        id: 'sp:vulpes_vulpes',
        speciesId: 'sp:vulpes_vulpes',
        scientificName: 'Vulpes vulpes',
        commonName: 'Red Fox',
        categoryId: 'mammals',
        date: expect.any(String),
        source: 'encyclopedia',
      },
    ];
    const summary = expect.stringMatching(
      /^Upgraded \d{4}-\d{2}-\d{2}: 4 old records -> 3 species \(1 merged, 1 recovered, 1 unreadable removed, 1 sent to online lookup\)$/,
    );

    // Every WildDex key that exists afterwards, and nothing else.
    expect([...store.keys()].sort()).toEqual([
      'wilddex.discoveryRecords',
      'wilddex.migrationSummary',
      'wilddex.onboarded',
      'wilddex.pendingLegacyIds',
      'wilddex.schemaVersion',
    ]);
    expect(JSON.parse(store.get('wilddex.discoveryRecords')!)).toEqual(expected);
    expect(JSON.parse(store.get('wilddex.pendingLegacyIds')!)).toEqual(['inat:999']);
    expect(store.get('wilddex.migrationSummary')).toEqual(summary);
    expect(first.result.current.discoveryRecords).toEqual(expected);
    expect(first.result.current.migrationSummary).toEqual(summary);
    expect(first.result.current.onboarded).toBe(true);
    expect(deleted).toEqual([OLD_PHOTO]);

    // Second launch: nothing changes and the summary is still shown.
    const snapshot = new Map(store);
    first.unmount();
    const second = await launch();
    await waitFor(() => expect(second.result.current.migrationSummary).toEqual(summary));
    expect(store).toEqual(snapshot);
    expect(deleted).toEqual([OLD_PHOTO]);
  });
});
