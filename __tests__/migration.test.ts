import { describe, expect, it } from 'vitest';
import { migrateDiscoveries } from '../data/migration';
import type { DiscoveryRecord } from '../data/types';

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
