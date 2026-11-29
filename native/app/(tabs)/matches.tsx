import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { activeFilterCount, formatLabel, matchFaces, searchMatches, type Face, type MatchCard as Match, type MatchFilters } from "../../src/lib/matches";
import { cities as loadCities, type City } from "../../src/lib/reference";
import { st } from "../../src/lib/texts";
import { Glass } from "../../src/ui/glass";
import { GlassButton, TabHeader, useTabBarSpace } from "../../src/ui/header";
import { Icon, type IconName } from "../../src/ui/icons";
import { Notice, T } from "../../src/ui/kit";
import { MatchCard } from "../../src/ui/match-card";
import { dayRange, FORMATS, MatchFiltersSheet } from "../../src/ui/match-filters";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { Select } from "../../src/ui/select";
import { SkeletonList } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";

type Day = "today" | "tomorrow" | "week" | "weekend";
const DAYS: { id: Day; label: string }[] = [
  { id: "today", label: "اليوم" },
  { id: "tomorrow", label: "غداً" },
  { id: "weekend", label: "الجمعة والسبت" },
  { id: "week", label: "هذا الأسبوع" },
];

/**
 * Finding a match: a search, quick chips (the day, near me, places left, the
 * format), the city, and every other filter of the site in a sheet. Results
 * arrive one after another and load more at the end.
 */
export default function Matches() {
  const colors = useColors();
  const router = useRouter();
  const { profile } = useAuth();
  const [filters, setFilters] = useState<MatchFilters>({ city: profile?.city_id ?? null });
  const [day, setDay] = useState<Day | null>(null);
  const [items, setItems] = useState<Match[] | null>(null);
  const [faces, setFaces] = useState<Map<string, Face[]>>(new Map());
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [locating, setLocating] = useState(false);
  const [cityList, setCityList] = useState<City[]>([]);
  const loading = useRef(false);
  const tabSpace = useTabBarSpace();

  useEffect(() => {
    void loadCities().then(setCityList);
  }, []);

  const load = useCallback(async (next: number, f: MatchFilters) => {
    if (loading.current && next > 0) return;
    loading.current = true;
    try {
      const res = await searchMatches(next, f);
      const got = await matchFaces(res.items.map((m) => m.id));
      setFaces((prev) => (next === 0 ? got : new Map([...prev, ...got])));
      setItems((prev) => (next === 0 ? res.items : [...(prev ?? []), ...res.items]));
      setMore(res.more);
      setPage(next);
      setError(null);
    } catch (e) {
      setError(errorText(dbCode(e as { message?: string; code?: string })) || st("discovery.loadError"));
      if (next === 0) setItems([]);
    } finally {
      loading.current = false;
    }
  }, []);

  // A search waits for the typing to pause.
  useEffect(() => {
    const t = setTimeout(() => void load(0, filters), filters.query ? 350 : 0);
    return () => clearTimeout(t);
  }, [filters, load]);

  const update = (patch: Partial<MatchFilters>) => setFilters((prev) => ({ ...prev, ...patch }));

  const pickDay = (id: Day) => {
    if (day === id) {
      setDay(null);
      update({ dateFrom: undefined, dateTo: undefined });
    } else {
      setDay(id);
      update(dayRange(id));
    }
  };

  const nearMe = async () => {
    if (filters.near) return update({ near: undefined, sort: undefined });
    setLocating(true);
    try {
      const { granted } = await Location.requestForegroundPermissionsAsync();
      if (!granted) return setError(st("discovery.locationDenied"));
      const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      haptic.success();
      update({ near: { lat: here.coords.latitude, lng: here.coords.longitude, radiusKm: 10 }, sort: "distance" });
    } catch {
      setError(st("discovery.locationUnsupported"));
    } finally {
      setLocating(false);
    }
  };

  const filterCount = activeFilterCount(filters);
  const cityName = cityList.find((c) => c.id === filters.city)?.name_ar ?? "كل المدن";

  const header = (
    <View style={{ gap: 12, paddingBottom: 8 }}>
      <TabHeader title="المباريات" subtitle={filters.near ? `قريبة منك · ${filters.near.radiusKm} كم` : cityName}>
        <GlassButton icon="add" label={st("discovery.create")} tone="accent" onPress={() => router.push("/new-match")} />
      </TabHeader>

      {/* The search, and the filters behind it. */}
      <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20 }}>
        <Glass radius={18} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 }}>
          <Icon name="search" size={19} color={colors.muted} />
          <TextInput
            value={filters.query ?? ""}
            onChangeText={(q) => update({ query: q })}
            placeholder={st("discovery.searchPlaceholder")}
            placeholderTextColor={colors.faint}
            accessibilityLabel={st("discovery.search")}
            returnKeyType="search"
            style={{ flex: 1, minHeight: 48, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
          />
        </Glass>
        <Tap onPress={() => setSheet(true)} depth={0.92} accessibilityRole="button" accessibilityLabel={`${st("discovery.filters")}${filterCount ? `، ${filterCount}` : ""}`}>
          <Glass radius={18} tint={filterCount ? colors.accent : undefined} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}>
            <Icon name="sliders" size={22} color={filterCount ? colors.accentInk : colors.ink} weight={filterCount ? "bold" : "regular"} />
          </Glass>
          {filterCount ? (
            <View style={{ position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
              <T weight="bold" style={{ color: colors.bg, fontSize: 11, lineHeight: 15 }}>{filterCount}</T>
            </View>
          ) : null}
        </Tap>
      </View>

      {/* Quick chips. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        <View style={{ minWidth: 120 }}>
          <Select
            title={st("discovery.city")}
            options={[{ value: "", label: "كل المدن" }, ...cityList.map((c) => ({ value: c.id, label: c.name_ar }))]}
            value={filters.city ?? ""}
            onChange={(v) => update({ city: (v as string) || null, area: undefined })}
          />
        </View>
        <Chip icon="locate" label={locating ? "جارٍ تحديد موقعك…" : st("discovery.nearMe")} on={Boolean(filters.near)} onPress={() => void nearMe()} />
        {DAYS.map((d) => (
          <Chip key={d.id} icon="calendar" label={d.label} on={day === d.id} onPress={() => pickDay(d.id)} />
        ))}
        <Chip icon="players" label="فيها أماكن" on={filters.includeFull === false} onPress={() => update({ includeFull: filters.includeFull === false ? undefined : false })} />
        {FORMATS.map((x) => (
          <Chip key={x} label={formatLabel(x)} on={filters.format === x} onPress={() => update({ format: filters.format === x ? undefined : x })} />
        ))}
      </ScrollView>
      {error ? (
        <View style={{ paddingHorizontal: 20 }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList contentInsetAdjustmentBehavior="never"
        data={items ?? []}
        keyExtractor={(m) => m.id}
        ListHeaderComponent={header}
        contentContainerStyle={{ paddingBottom: tabSpace, gap: 12, flexGrow: 1 }}
        renderItem={({ item, index }) => (
          <Rise index={index % 20} style={{ paddingHorizontal: 20 }}>
            <MatchCard match={item} faces={faces.get(item.id)} />
          </Rise>
        )}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (more) void load(page + 1, filters);
        }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(0, filters); setRefreshing(false); }} />}
        ListEmptyComponent={
          items === null ? (
            <SkeletonList count={4} height={130} />
          ) : (
            <Rise style={{ alignItems: "center", padding: 32, gap: 10 }}>
              <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
                <Icon name="match" size={46} color={colors.accentText} weight="duotone" />
              </View>
              <T weight="bold" style={{ fontSize: 19, textAlign: "center" }}>{st("discovery.emptyTitle")}</T>
              <T muted style={{ textAlign: "center" }}>{st("discovery.emptyBody")}</T>
              <Tap onPress={() => router.push("/new-match")} feedback="press" accessibilityRole="button" style={{ backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 11, marginTop: 6 }}>
                <T weight="bold" style={{ color: colors.accentInk }}>{st("discovery.create")}</T>
              </Tap>
            </Rise>
          )
        }
      />
      {sheet ? <MatchFiltersSheet value={filters} cityId={filters.city ?? null} onApply={(f) => { setFilters(f); haptic.tap(); }} onClose={() => setSheet(false)} /> : null}
    </View>
  );
}

function Chip({ label, on, onPress, icon }: { label: string; on: boolean; onPress: () => void; icon?: IconName }) {
  const colors = useColors();
  return (
    <Tap
      onPress={onPress}
      depth={0.94}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 52, borderRadius: 16, paddingHorizontal: 14, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}
    >
      {icon ? <Icon name={icon} size={17} color={on ? colors.accent : colors.muted} weight={on ? "fill" : "regular"} /> : null}
      <T weight="bold" style={{ color: on ? colors.bg : colors.ink, fontSize: 14 }}>{label}</T>
    </Tap>
  );
}
