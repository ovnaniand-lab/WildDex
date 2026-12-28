import { describe, expect, it } from 'vitest';
import { isSpeciesKey, speciesKeyFromName } from '../utils/speciesKey';

describe('speciesKeyFromName', () => {
  it('normalises a plain binomial', () => {
    expect(speciesKeyFromName('Quercus robur')).toBe('sp:quercus_robur');
  });

  it('ignores case, spacing and author citations', () => {
    expect(speciesKeyFromName('  quercus   ROBUR L. ')).toBe('sp:quercus_robur');
  });

  it('collapses subspecies and varieties to the species', () => {
    expect(speciesKeyFromName('Vulpes vulpes crucigera')).toBe('sp:vulpes_vulpes');
    expect(speciesKeyFromName('Dendrobates tinctorius “azureus”')).toBe('sp:dendrobates_tinctorius');
  });

  it('drops the hybrid marker', () => {
    expect(speciesKeyFromName('Mentha × piperita')).toBe('sp:mentha_piperita');
    expect(speciesKeyFromName('Mentha x piperita')).toBe('sp:mentha_piperita');
  });

  it('strips accents', () => {
    expect(speciesKeyFromName('Phyllostachys bambusoïdes')).toBe('sp:phyllostachys_bambusoides');
  });

  it('gives the same key regardless of which provider supplied the name', () => {
    expect(speciesKeyFromName('Taraxacum officinale F.H.Wigg.')).toBe(
      speciesKeyFromName('Taraxacum officinale'),
    );
  });
});

describe('isSpeciesKey', () => {
  it('recognises canonical keys only', () => {
    expect(isSpeciesKey('sp:quercus_robur')).toBe(true);
    expect(isSpeciesKey('sp:')).toBe(false);
    expect(isSpeciesKey('inat:123')).toBe(false);
    expect(isSpeciesKey('plantnet:quercus_robur')).toBe(false);
  });
});
