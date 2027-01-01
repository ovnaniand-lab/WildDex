import { describe, expect, it } from 'vitest';
import { COUNTRIES, countryByCode } from '../src/api/countries';

const codes = COUNTRIES.map((c) => c.code);

describe('country list', () => {
  it('has the 249 ISO codes plus XK, all unique', () => {
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes.filter((c) => c !== 'XK')).toHaveLength(249);
    expect(countryByCode('XK')?.name).toBe('Kosovo');
    expect(codes).toHaveLength(250);
  });

  it('has a well-formed entry for every code', () => {
    const continents = ['Africa', 'Antarctica', 'Asia', 'Central America', 'Europe', 'Europe/Asia', 'North America', 'Oceania', 'South America'];
    for (const country of COUNTRIES) {
      expect(country.code).toMatch(/^[A-Z]{2}$/);
      expect(country.name.length).toBeGreaterThan(1);
      expect(continents).toContain(country.continent);
      // The flag must be the one spelled by the code.
      const spelled = [...country.emoji].map((ch) => String.fromCharCode(ch.codePointAt(0)! - 0x1f1e6 + 65)).join('');
      expect(spelled).toBe(country.code);
    }
  });

  it('excludes reserved codes that are not countries', () => {
    for (const code of ['AC', 'TA', 'EU', 'UK', 'ZZ']) expect(countryByCode(code)).toBeUndefined();
  });
});
