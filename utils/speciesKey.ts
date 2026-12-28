/**
 * Canonical species identity.
 *
 * Pl@ntNet, iNaturalist and GBIF all return a scientific name, but each uses
 * its own numeric or slug id. WildDex keys every discovery by the normalised
 * binomial so one species is always one record, whichever source found it:
 *
 *   "Quercus robur L."            -> "sp:quercus_robur"
 *   "Vulpes vulpes crucigera"     -> "sp:vulpes_vulpes"   (subspecies collapse)
 *   "Mentha × piperita"           -> "sp:mentha_piperita"
 *
 * Only genus + species are kept, so subspecies, varieties and author
 * citations never split one species into several entries.
 */

export const SPECIES_KEY_PREFIX = 'sp:';

export function speciesKeyFromName(scientificName: string): string {
  const tokens = scientificName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ') // drops ×, quotes, brackets, digits
    .split(/\s+/)
    .filter((token) => token && token !== 'x'); // "x" is the hybrid marker

  return SPECIES_KEY_PREFIX + tokens.slice(0, 2).join('_');
}

export function isSpeciesKey(id: string): boolean {
  return id.startsWith(SPECIES_KEY_PREFIX) && id.length > SPECIES_KEY_PREFIX.length;
}
