// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store, gate } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  gate: { key: null as string | null, release: null as (() => void) | null, wait: null as Promise<void> | null },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (gate.key === key && gate.wait) await gate.wait; // hold one write open
      store.set(key, value);
    },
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
    create() {}
    delete() {}
  }
  class File {
    uri: string;
    exists = true;
    extension = '.jpg';
    constructor(base: unknown, name?: string) {
      this.uri = name ? `${(base as Directory).uri}${name}` : String(base);
    }
    async copy() {}
    delete() {}
  }
  return { Directory, File, Paths: { document: 'file:///doc/' } };
});

const geo = vi.hoisted(() => ({
  permission: 'granted',
  code: 'FI' as string | null,
  calls: 0,
}));

vi.mock('expo-location', () => ({
  getForegroundPermissionsAsync: async () => ({ status: geo.permission }),
  requestForegroundPermissionsAsync: async () => {
    throw new Error('background work must never prompt');
  },
  reverseGeocodeAsync: async () => {
    geo.calls += 1;
    return [{ isoCountryCode: geo.code }];
  },
}));

vi.mock('@/src/api/encyclopedia', () => ({ getSpeciesByUid: vi.fn(async () => null) }));

import { useWildDex, WildDexProvider } from '../hooks/useWildDexState';

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(WildDexProvider, null, children);

const oak = {
  id: 'plantnet:quercus_robur',
  speciesId: 'plantnet:quercus_robur',
  scientificName: 'Quercus robur',
  commonName: 'English oak',
  date: '2026-03-01T00:00:00.000Z',
  source: 'plantnet',
};

async function mount() {
  const hook = renderHook(() => useWildDex(), { wrapper });
  await waitFor(() => expect(hook.result.current.hydrated).toBe(true));
  return hook;
}

beforeEach(() => {
  geo.permission = 'granted';
  geo.code = 'FI';
  geo.calls = 0;
  store.clear();
  gate.key = null;
  gate.wait = null;
  gate.release = null;
});

describe('hydration and migration', () => {
  it('migrates old data to canonical keys and stamps the schema version last', async () => {
    store.set('wilddex.discoveryRecords', JSON.stringify([oak]));
    store.set('wilddex.discoveries', JSON.stringify(['plantnet:quercus_robur', 'red-fox']));

    const { result } = await mount();

    const keys = result.current.discoveryRecords.map((r) => r.speciesId).sort();
    expect(keys).toEqual(['sp:quercus_robur', 'sp:vulpes_vulpes']);
    expect(store.get('wilddex.schemaVersion')).toBe('3');
    expect(store.has('wilddex.discoveries')).toBe(false);
    expect(store.has('wilddex.discoveryCategories')).toBe(false);
    expect(JSON.parse(store.get('wilddex.discoveryRecords')!)).toHaveLength(2);
  });

  it('keeps valid records when one stored record is malformed', async () => {
    store.set(
      'wilddex.discoveryRecords',
      JSON.stringify([oak, { speciesId: 'x', scientificName: 'Bad record' /* no date */ }]),
    );

    const { result } = await mount();

    expect(result.current.discoveryRecords.map((r) => r.speciesId)).toEqual(['sp:quercus_robur']);
  });

  it('does not migrate, overwrite or delete anything when stored records are unreadable', async () => {
    store.set('wilddex.discoveryRecords', 'not json{');
    store.set('wilddex.discoveries', JSON.stringify(['red-fox']));

    const { result } = await mount();

    expect(store.get('wilddex.discoveryRecords')).toBe('not json{');
    expect(store.get('wilddex.discoveries')).toBe(JSON.stringify(['red-fox']));
    expect(store.has('wilddex.schemaVersion')).toBe(false);

    await expect(
      result.current.saveDiscoveryRecord({ scientificName: 'Vulpes vulpes', source: 'encyclopedia' }),
    ).rejects.toThrow(/saving is paused/);
    expect(store.get('wilddex.discoveryRecords')).toBe('not json{');
  });
});

describe('saving', () => {
  it('stores one record per species whichever source saves it', async () => {
    const { result } = await mount();

    await act(async () => {
      await result.current.saveDiscoveryRecord({ scientificName: 'Quercus robur', source: 'plantnet' });
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur L.',
        source: 'encyclopedia',
        sourceUid: 'inat:12345',
      });
    });

    expect(result.current.discoveryRecords).toHaveLength(1);
    expect(result.current.discoveryRecords[0]).toMatchObject({
      speciesId: 'sp:quercus_robur',
      source: 'plantnet', // an identification is not downgraded
      sourceUid: 'inat:12345',
    });
    expect(result.current.isDiscovered('quercus robur')).toBe(true);
  });

  it('does not file a save without a country under the default region', async () => {
    const { result } = await mount();

    // What the screens send with GPS mode on, or with no country selected.
    await act(async () => {
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        countryCode: undefined,
        regionId: 'western-europe',
      });
    });

    expect(result.current.discoveryRecords[0].regionId).toBeUndefined();
    expect(JSON.parse(store.get('wilddex.discoveryRecords')!)[0]).not.toHaveProperty('regionId');
  });

  it('keeps the region of a save that has a country, including on a later save without one', async () => {
    const { result } = await mount();

    await act(async () => {
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        countryCode: 'BR',
        regionId: 'amazon-basin',
      });
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        regionId: 'western-europe',
      });
    });

    expect(result.current.discoveryRecords[0]).toMatchObject({
      countryCode: 'BR',
      regionId: 'amazon-basin',
    });
  });

  it('collects countries across saves of one species and persists them', async () => {
    const { result } = await mount();
    const save = (code: string, source: 'gps' | 'user', date: string) =>
      result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        country: { code, source },
        date,
      });

    await act(async () => {
      await save('FI', 'gps', '2026-01-01T00:00:00.000Z');
      await save('EE', 'gps', '2026-02-01T00:00:00.000Z');
      await save('FI', 'user', '2026-03-01T00:00:00.000Z');
    });

    const expected = [
      { code: 'FI', source: 'user', date: '2026-01-01T00:00:00.000Z' },
      { code: 'EE', source: 'gps', date: '2026-02-01T00:00:00.000Z' },
    ];
    expect(result.current.discoveryRecords[0].countries).toEqual(expected);
    expect(JSON.parse(store.get('wilddex.discoveryRecords')!)[0].countries).toEqual(expected);
  });

  it('gives an encyclopedia save no country', async () => {
    const { result } = await mount();

    await act(async () => {
      await result.current.saveDiscoveryRecord({
        scientificName: 'Vulpes vulpes',
        source: 'encyclopedia',
        country: { code: 'FI', source: 'user' },
      });
    });

    expect(result.current.discoveryRecords[0].countries).toEqual([]);
  });

  it('lets the user replace the countries of a species', async () => {
    const { result } = await mount();

    await act(async () => {
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        country: { code: 'FI', source: 'gps' },
      });
      await result.current.setDiscoveryCountries('sp:quercus_robur', ['ee']);
    });

    expect(result.current.discoveryRecords[0].countries).toMatchObject([{ code: 'EE', source: 'user' }]);
  });

  it('does not lose a save when two are started at once', async () => {
    const { result } = await mount();

    await act(async () => {
      await Promise.all([
        result.current.saveDiscoveryRecord({ scientificName: 'Quercus robur', source: 'plantnet' }),
        result.current.saveDiscoveryRecord({ scientificName: 'Vulpes vulpes', source: 'encyclopedia' }),
      ]);
    });

    expect(result.current.discoveryRecords).toHaveLength(2);
    expect(JSON.parse(store.get('wilddex.discoveryRecords')!)).toHaveLength(2);
  });

  it('rejects a save with no usable scientific name', async () => {
    const { result } = await mount();
    await expect(
      result.current.saveDiscoveryRecord({ scientificName: '   ', source: 'plantnet' }),
    ).rejects.toThrow(/scientific name/);
  });
});

describe('reset', () => {
  it('waits for an in-flight save, so the save cannot bring wiped data back', async () => {
    const { result } = await mount();

    gate.key = 'wilddex.discoveryRecords';
    gate.wait = new Promise<void>((resolve) => (gate.release = resolve));

    let save!: Promise<unknown>;
    let reset!: Promise<void>;
    act(() => {
      save = result.current.saveDiscoveryRecord({ scientificName: 'Quercus robur', source: 'plantnet' });
      reset = result.current.resetLocalData();
    });

    gate.release!();
    await act(async () => {
      await Promise.all([save, reset]);
    });

    expect([...store.keys()].filter((k) => k.startsWith('wilddex.'))).toEqual([]);
    expect(result.current.discoveryRecords).toEqual([]);
    expect(result.current.onboarded).toBe(false);
  });

  it('re-enables saving after a failed hydrate', async () => {
    store.set('wilddex.discoveryRecords', 'not json{');
    const { result } = await mount();

    await act(async () => {
      await result.current.resetLocalData();
    });
    await act(async () => {
      await result.current.saveDiscoveryRecord({ scientificName: 'Quercus robur', source: 'plantnet' });
    });

    expect(result.current.discoveryRecords).toHaveLength(1);
  });
});

describe('country backfill', () => {
  const located = {
    ...oak,
    id: 'sp:quercus_robur',
    speciesId: 'sp:quercus_robur',
    location: { lat: 60.17, lon: 24.94 },
  };
  const seed = (extra: object = {}) => {
    store.set('wilddex.schemaVersion', '2');
    store.set('wilddex.discoveryRecords', JSON.stringify([{ ...located, ...extra }]));
  };
  const saved = () => JSON.parse(store.get('wilddex.discoveryRecords')!)[0];
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

  it('geocodes a located record that has no country', async () => {
    seed();
    await mount();

    await waitFor(() => expect(saved().countries).toMatchObject([{ code: 'FI', source: 'gps' }]));
  });

  it('does nothing without permission, and finishes on a later launch', async () => {
    seed();
    geo.permission = 'undetermined';
    const first = await mount();
    await settle();
    expect(geo.calls).toBe(0);
    expect(saved().countries).toEqual([]);
    first.unmount();

    geo.permission = 'granted';
    await mount();
    await waitFor(() => expect(saved().countries).toMatchObject([{ code: 'FI' }]));
  });

  it('leaves an assumed country alone', async () => {
    seed({ countryCode: 'EE' });
    await mount();
    await settle();

    expect(geo.calls).toBe(0);
    expect(saved().countries).toMatchObject([{ code: 'EE', source: 'assumed' }]);
  });

  it('adds the country of a new location to a species that already has one', async () => {
    const { result } = await mount();
    await act(async () => {
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        country: { code: 'EE', source: 'user' },
      });
      // Geocoding failed at save time: only the location is known.
      await result.current.saveDiscoveryRecord({
        scientificName: 'Quercus robur',
        source: 'plantnet',
        location: { lat: 60.17, lon: 24.94 },
      });
    });

    await waitFor(() => expect(saved().countries.map((c: { code: string }) => c.code)).toEqual(['EE', 'FI']));
    expect(saved()).not.toHaveProperty('geocodePending');
  });

  it('does not bring a record back after a reset', async () => {
    seed();
    const { result } = await mount();
    await act(async () => {
      await result.current.resetLocalData();
    });
    await settle();

    expect(store.has('wilddex.discoveryRecords')).toBe(false);
  });
});
