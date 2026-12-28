/**
 * Static app configuration: the species categories, the broad "nature
 * regions" and the achievement definitions. This is configuration, not
 * content. Species data comes from the live encyclopedia APIs.
 */
import type { Achievement, Region, SpeciesCategory } from './types';

export const CATEGORIES: SpeciesCategory[] = [
  { id: 'mammals', name: 'Mammals', emoji: '🦊', description: 'Furry neighbours of forest and plain' },
  { id: 'birds', name: 'Birds', emoji: '🦅', description: 'Feathered singers and sky hunters' },
  { id: 'ants', name: 'Ants', emoji: '🐜', description: 'Tiny engineers of the undergrowth' },
  { id: 'other-insects', name: 'Other Insects', emoji: '🦋', description: 'Beetles, bees, butterflies and more' },
  { id: 'reptiles', name: 'Reptiles', emoji: '🦎', description: 'Sun-basking scaled wanderers' },
  { id: 'amphibians', name: 'Amphibians', emoji: '🐸', description: 'Pond and rainforest dwellers' },
  { id: 'fish', name: 'Fish', emoji: '🐟', description: 'Rivers, reefs and open water' },
  { id: 'plants', name: 'Plants', emoji: '🌿', description: 'Flowers, trees and ferns' },
  { id: 'fungi', name: 'Fungi', emoji: '🍄', description: 'Mushrooms and the wood-wide web' },
];

export const REGIONS: Region[] = [
  { id: 'western-europe', name: 'Western Europe', country: 'Germany', continent: 'Europe', emoji: '🌍', blurb: 'Temperate forests, rivers and alpine meadows.' },
  { id: 'amazon-basin', name: 'Amazon Basin', country: 'Brazil', continent: 'South America', emoji: '🌎', blurb: 'The largest rainforest on Earth.' },
  { id: 'east-african-savanna', name: 'East African Savanna', country: 'Kenya', continent: 'Africa', emoji: '🌍', blurb: 'Golden grasslands and great migrations.' },
  { id: 'boreal-canada', name: 'Boreal Canada', country: 'Canada', continent: 'North America', emoji: '🌎', blurb: 'Spruce taiga, lakes and northern lights.' },
  { id: 'southeast-asia', name: 'Southeast Asia', country: 'Indonesia', continent: 'Asia', emoji: '🌏', blurb: 'Island jungles and coral seas.' },
  { id: 'australian-bush', name: 'Australian Bush', country: 'Australia', continent: 'Oceania', emoji: '🌏', blurb: 'Eucalypt woodlands and red deserts.' },
];

export const DEFAULT_REGION_ID = 'western-europe';

/** Each country is filed under the nearest nature region by continent. */
const REGION_BY_CONTINENT: Record<string, string> = {
  Europe: 'western-europe',
  'Europe/Asia': 'western-europe',
  'South America': 'amazon-basin',
  'Central America': 'amazon-basin',
  Africa: 'east-african-savanna',
  'North America': 'boreal-canada',
  Asia: 'southeast-asia',
  Oceania: 'australian-bush',
};

export function regionIdForContinent(continent: string | undefined): string | undefined {
  return continent ? REGION_BY_CONTINENT[continent] : undefined;
}

export function getRegionById(id: string): Region | undefined {
  return REGIONS.find((region) => region.id === id);
}

export function getCategoryById(id: string): SpeciesCategory | undefined {
  return CATEGORIES.find((category) => category.id === id);
}

/** Achievement definitions. Progress is computed from discoveries. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-steps', title: 'First Steps', description: 'Record your first discovery', emoji: '🌱', unlocked: false },
  { id: 'keen-eye', title: 'Keen Eye', description: 'Identify 10 species', emoji: '🔍', unlocked: false },
  { id: 'forest-friend', title: 'Forest Friend', description: 'Discover 5 mammals', emoji: '🌲', unlocked: false },
  { id: 'mycelium-hunter', title: 'Mycelium Hunter', description: 'Find 3 fungi', emoji: '🍄', unlocked: false },
];
