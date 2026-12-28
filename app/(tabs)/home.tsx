/**
 * Home Dashboard: greeting, region card, personal statistics, recent
 * discoveries, live encyclopedia rows and the next achievement.
 * Everything shown is either the user's own data or live GBIF / iNaturalist
 * data; nothing here is placeholder content.
 */
import { REGION_IMAGES } from '@/constants/regionImages';
import CategoryCard from '@/components/CategoryCard';
import LiveSpeciesRow, { fetchLiveRow } from '@/components/LiveSpeciesRow';
import PrimaryButton from '@/components/PrimaryButton';
import ProgressBar from '@/components/ProgressBar';
import {
  ACHIEVEMENTS,
  CATEGORIES,
  DEFAULT_REGION_ID,
  getRegionById,
  regionIdForContinent,
} from '@/data/catalog';
import { CardShadow, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { useWildDex } from '@/hooks/useWildDexState';
import { countryByCode } from '@/src/api/countries';
import { getRecentSpecies, type RecentSpecies } from '@/src/api/encyclopedia';
import type { RegionContext } from '@/src/api/types';
import { calculateAchievementProgress, countByCategory } from '@/utils/achievements';
import { countDiscoveriesInContext, type DiscoveryContext } from '@/utils/regions';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { Link, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const RECENT_DISCOVERY_LIMIT = 6;

export default function HomeScreen() {
  const hour = new Date().getHours();
  const greeting = hour >= 18 || hour < 5 ? 'Good evening' : 'Good day';
  const router = useRouter();
  const {
    selectedRegionId,
    discoveryRecords,
    regionMode,
    selectedCountryCode,
    gpsPoint,
    radiusKm,
    profile,
  } = useWildDex();

  // Live region context (manual country or one-shot GPS nearby mode).
  const liveRegion: RegionContext | undefined =
    regionMode === 'gps' && gpsPoint
      ? { kind: 'nearby', lat: gpsPoint.lat, lon: gpsPoint.lon, radiusKm }
      : regionMode === 'manual' && selectedCountryCode
        ? { kind: 'country', countryCode: selectedCountryCode }
        : undefined;

  const [recents, setRecents] = useState<RecentSpecies[]>([]);
  useEffect(() => {
    let alive = true;
    getRecentSpecies().then((r) => alive && setRecents(r));
    return () => {
      alive = false;
    };
  }, []);

  const region = getRegionById(selectedRegionId);
  const selectedCountry = countryByCode(selectedCountryCode);

  const regionName =
    regionMode === 'gps' && gpsPoint
      ? 'Your nearby area'
      : regionMode === 'manual' && selectedCountry
        ? selectedCountry.name
        : region?.name ?? 'Unknown region';

  const regionDescription =
    regionMode === 'gps' && gpsPoint
      ? `Explore species recorded within ${radiusKm} km of your location.`
      : regionMode === 'manual' && selectedCountry
        ? `Explore the wildlife and biodiversity of ${selectedCountry.name}.`
        : region?.blurb ?? 'Discover the wildlife and biodiversity of your region.';

  // Personal statistics, all derived from the user's own records.
  const discoveredCount = discoveryRecords.length;
  const categoriesFound = countByCategory(discoveryRecords).size;
  const thisMonthCount = useMemo(() => {
    const now = new Date();
    return discoveryRecords.filter((record) => {
      const date = new Date(record.date);
      return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
    }).length;
  }, [discoveryRecords]);

  const discoveryContext: DiscoveryContext =
    regionMode === 'gps' && gpsPoint
      ? { kind: 'nearby', point: gpsPoint, radiusKm }
      : regionMode === 'manual' && selectedCountryCode
        ? { kind: 'country', countryCode: selectedCountryCode }
        : { kind: 'preset', regionId: selectedRegionId };
  const discoveriesHere = countDiscoveriesInContext(discoveryRecords, discoveryContext);

  const recentDiscoveries = useMemo(
    () =>
      [...discoveryRecords]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, RECENT_DISCOVERY_LIMIT),
    [discoveryRecords],
  );

  const nextAchievement = calculateAchievementProgress(ACHIEVEMENTS, discoveryRecords).find(
    (achievement) => !achievement.unlocked,
  );

  const imageRegionKey =
    (regionMode === 'manual' && selectedCountry
      ? regionIdForContinent(selectedCountry.continent)
      : undefined) ?? selectedRegionId;
  const regionImage =
    REGION_IMAGES[imageRegionKey] ?? REGION_IMAGES[DEFAULT_REGION_ID];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Greeting header */}
        <View style={styles.headerRow}>
          <Text style={styles.greeting}>
            {greeting}, {profile.nickname.trim() || 'explorer'}
          </Text>

          <Link href="/(tabs)/collections" asChild>
            <View style={styles.dexChip}>
              <Ionicons name="book" size={25} color={Colors.forestGreen} />
              <Text style={styles.dexChipText}>{discoveredCount}</Text>
            </View>
          </Link>
        </View>

        {/* Region card */}
        <View style={[styles.regionCard, CardShadow]}>
          <Image
            source={{ uri: regionImage.uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={400}
          />

          <View style={styles.regionCardOverlay} />

          <View style={styles.regionCardHeader}>
            <Text style={styles.overline}>YOUR NATURE REGION</Text>
            <View style={styles.regionIcon}>
              <Ionicons name="compass-outline" size={24} color={Colors.goldenAmber} />
            </View>
          </View>

          <View style={styles.regionInfo}>
            <Text style={styles.regionName}>{regionName}</Text>
            <Text style={styles.regionBlurb}>{regionDescription}</Text>
          </View>

          <View style={styles.regionProgress}>
            <View style={styles.regionProgressHeader}>
              <Text style={styles.regionProgressLabel}>Your discoveries here</Text>
              <Text style={styles.regionProgressValue}>{discoveriesHere}</Text>
            </View>
          </View>

          <PrimaryButton label="Change Region" onPress={() => router.push('/location')} />
        </View>

        {/* Personal statistics */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, CardShadow]}>
            <Text style={styles.statValue}>{discoveredCount}</Text>
            <Text style={styles.statLabel}>Discoveries</Text>
          </View>
          <View style={[styles.statCard, CardShadow]}>
            <Text style={styles.statValue}>
              {categoriesFound} / {CATEGORIES.length}
            </Text>
            <Text style={styles.statLabel}>Categories</Text>
          </View>
          <View style={[styles.statCard, CardShadow]}>
            <Text style={styles.statValue}>{thisMonthCount}</Text>
            <Text style={styles.statLabel}>This month</Text>
          </View>
        </View>

        {/* Recent discoveries */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent discoveries</Text>
            {recentDiscoveries.length > 0 ? (
              <Link href="/discoveries">
                <Text style={styles.seeAll}>See all</Text>
              </Link>
            ) : null}
          </View>
          {recentDiscoveries.length === 0 ? (
            <View style={[styles.emptyCard, CardShadow]}>
              <Text style={styles.emptyTitle}>Your field journal is empty</Text>
              <Text style={styles.emptyBody}>
                Photograph a plant to identify it, or save a species from the encyclopedia, and it will appear here.
              </Text>
              <PrimaryButton label="Identify a plant" onPress={() => router.push('/(tabs)/identify')} />
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.md }}>
              {recentDiscoveries.map((record) => (
                <MiniTile
                  key={record.speciesId}
                  title={record.commonName ?? record.scientificName}
                  subtitle={record.scientificName}
                  imageUrl={record.photoUri}
                  onPress={() =>
                    router.push({ pathname: '/discovery/[id]', params: { id: record.speciesId } })
                  }
                />
              ))}
            </ScrollView>
          )}
        </View>

        {/* Live biodiversity rows (GBIF / iNaturalist). Each row hides itself
            while loading or offline so the dashboard never shows blocking spinners. */}
        <LiveSpeciesRow
          title={liveRegion ? 'Observed in your region' : 'Explore your region'}
          subtitle={
            liveRegion
              ? 'Species recorded by GBIF & iNaturalist contributors here — historical records, not guaranteed presence.'
              : 'Pick a country or nearby mode to see locally recorded species.'
          }
          buildQuery={() => fetchLiveRow({ category: 'all', region: liveRegion })}
        />

        {recents.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Recently viewed</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: Spacing.md }}>
              {recents.slice(0, 6).map((r) => (
                <MiniTile
                  key={r.uid}
                  title={r.commonName}
                  subtitle={r.scientificName}
                  imageUrl={r.imageUrl}
                  onPress={() => router.push({ pathname: '/species/live', params: { uid: r.uid } })}
                />
              ))}
            </ScrollView>
          </View>
        )}

        <LiveSpeciesRow
          title="Discover birds worldwide"
          subtitle="Real observations from the iNaturalist community."
          buildQuery={() => fetchLiveRow({ category: 'birds' })}
        />

        <LiveSpeciesRow
          title="Plants & fungi spotlight"
          subtitle="Green records from the global encyclopedia."
          buildQuery={() => fetchLiveRow({ category: 'plants' })}
        />

        {/* Category shortcuts */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Browse by category</Text>
          <View style={styles.categoryGrid}>
            {CATEGORIES.map((c) => (
              <View key={c.id} style={styles.categoryCell}>
                <CategoryCard
                  category={c}
                  onPress={() => router.push(`/(tabs)/explore?category=${c.id}`)}
                />
              </View>
            ))}
          </View>
        </View>

        {/* Next achievement, computed from the user's own discoveries */}
        {nextAchievement ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Next achievement</Text>
            <View style={[styles.challengeCard, CardShadow]}>
              <View style={styles.challengeHeader}>
                <View style={styles.challengeEmoji}>
                  <Text style={{ fontSize: 28 }}>{nextAchievement.emoji}</Text>
                </View>
                <View style={styles.challengeTexts}>
                  <Text style={styles.challengeTitle}>{nextAchievement.title}</Text>
                  <Text style={styles.challengeDesc}>{nextAchievement.description}</Text>
                </View>
              </View>
              <ProgressBar
                progress={nextAchievement.progress / nextAchievement.goal}
                height={8}
                accessibleLabel={`${nextAchievement.progress} of ${nextAchievement.goal} toward ${nextAchievement.title}`}
              />
              <Text style={styles.challengeMeta}>
                {nextAchievement.progress} of {nextAchievement.goal} done
              </Text>
            </View>
          </View>
        ) : null}

        <PrimaryButton
          label="Explore Nature 🌿"
          size="lg"
          onPress={() => router.push('/(tabs)/explore')}
          style={styles.exploreCta}
          accessibilityLabel="Explore nature species"
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.warmCream },
  scroll: { padding: Spacing.md, paddingBottom: Spacing.xxl, gap: Spacing.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  logoMark: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoEmoji: { fontSize: 24 },
  logoText: { fontSize: 22, fontWeight: '800', color: Colors.forestGreen },
  greeting: {
    ...Typography.caption,
    fontFamily: 'DMSans_500Medium',
    fontSize: 22,
    color: '#173F32',
  },
  dexChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.leafTint,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: Radius.pill,
  },
  dexChipText: { fontWeight: '800', color: Colors.forestGreen },
    regionCard: {
  position: 'relative',
  overflow: 'hidden',
  backgroundColor: Colors.deepForest,
  borderRadius: 24,
  padding: Spacing.lg,
  gap: Spacing.lg,
  minHeight: 340,
},

regionCardOverlay: {
  ...StyleSheet.absoluteFill,
  backgroundColor: 'rgba(15, 35, 27, 0.68)',
},
  regionCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  regionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  regionInfo: {
    gap: Spacing.xs,
  },
  overline: {
    ...Typography.overline,
    color: Colors.goldenAmber,
    letterSpacing: 1.2,
  },
  regionName: {
    fontSize: 26,
    fontWeight: '800',
    color: Colors.textOnDark,
  },
  regionBlurb: {
    fontSize: 13,
    lineHeight: 20,
    color: Colors.textOnDarkSecondary,
  },
  regionProgress: {
    gap: Spacing.sm,
  },
  regionProgressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  regionProgressLabel: {
    fontSize: 12,
    color: Colors.textOnDarkSecondary,
    fontWeight: '600',
  },
  regionProgressValue: {
    fontSize: 13,
    color: Colors.textOnDark,
    fontWeight: '800',
  },
  statsRow: { flexDirection: 'row', gap: Spacing.sm },
  statCard: {
    flex: 1,
    backgroundColor: Colors.white,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    gap: 2,
  },
  statValue: { fontSize: 18, fontWeight: '800', color: Colors.forestGreen },
  statLabel: { fontSize: 11, fontWeight: '600', color: Colors.textSecondary },
  section: { gap: Spacing.sm },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { ...Typography.subtitle },
  seeAll: { color: Colors.leafGreen, fontWeight: '700' },
  categoryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  categoryCell: { flexGrow: 1, flexBasis: '29%', minWidth: 96 },
  challengeCard: { backgroundColor: Colors.white, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
  challengeHeader: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'center' },
  challengeEmoji: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.amberTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  challengeTexts: { flex: 1 },
  challengeTitle: { fontWeight: '800', fontSize: 16, color: Colors.textPrimary },
  challengeDesc: { fontSize: 13, color: Colors.textSecondary },
  challengeMeta: { fontSize: 12, color: Colors.textSecondary, fontWeight: '600' },
  emptyCard: { backgroundColor: Colors.white, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm, alignItems: 'center' },
  emptyTitle: { ...Typography.subtitle, textAlign: 'center' },
  emptyBody: { fontSize: 13, lineHeight: 19, color: Colors.textSecondary, textAlign: 'center' },
  exploreCta: { marginTop: Spacing.xs },
  previewNote: { textAlign: 'center', fontSize: 11, color: Colors.textSecondary, marginTop: Spacing.sm },
});


/** Small photo tile used for recent discoveries and recently viewed species. */
function MiniTile({
  title,
  subtitle,
  imageUrl,
  onPress,
}: {
  title: string;
  subtitle: string;
  imageUrl?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [miniStyles.tile, pressed && { opacity: 0.8 }]}
    >
      {imageUrl ? (
        <Image source={{ uri: imageUrl }} style={miniStyles.img} contentFit="cover" recyclingKey={imageUrl} />
      ) : (
        <View style={miniStyles.imgFallback}>
          <Text style={{ fontSize: 26 }}>🌿</Text>
        </View>
      )}
      <Text style={miniStyles.name} numberOfLines={1}>{title}</Text>
      <Text style={miniStyles.sci} numberOfLines={1}>{subtitle}</Text>
    </Pressable>
  );
}

const miniStyles = StyleSheet.create({
  tile: { width: 130, backgroundColor: Colors.white, borderRadius: Radius.md, ...CardShadow, overflow: 'hidden', padding: Spacing.sm, gap: 2 },
  img: { width: '100%', height: 90, borderRadius: Radius.sm, backgroundColor: Colors.leafTint },
  imgFallback: { width: '100%', height: 90, borderRadius: Radius.sm, backgroundColor: Colors.leafTint, alignItems: 'center', justifyContent: 'center' },
  name: { ...Typography.caption, color: Colors.textPrimary, fontWeight: '700' },
  sci: { fontSize: 11, color: Colors.textSecondary, fontStyle: 'italic' },
});
