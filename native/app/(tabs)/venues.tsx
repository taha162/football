import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { cities as loadCities, type City } from "../../src/lib/reference";
import { supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Glass } from "../../src/ui/glass";
import { GlassButton, TabHeader, useTabBarSpace } from "../../src/ui/header";
import { Icon } from "../../src/ui/icons";
import { T } from "../../src/ui/kit";
import { Rise, Tap } from "../../src/ui/motion";
import { Select } from "../../src/ui/select";
import { SkeletonList } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";
import { VenueCard, type VenueCardData as Venue } from "../../src/ui/venue-card";

const PAGE = 20;
const COLUMNS = "id, name, cover_image_path, booking_mode, verification_status, city:cities(name_ar), area:areas(name_ar), fields:venue_fields(price_per_hour, is_active)";

/**
 * The venues (the site's «الملاعب»): by name, by city, or only those that
 * take bookings in the app; verified venues first. Two to a row, as photos.
 */
export default function Venues() {
  const colors = useColors();
  const router = useRouter();
  const { profile } = useAuth();
  const [items, setItems] = useState<Venue[] | null>(null);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [city, setCity] = useState<string>(profile?.city_id ?? "");
  const [bookable, setBookable] = useState(false);
  const [cityList, setCityList] = useState<City[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const loading = useRef(false);
  const tabSpace = useTabBarSpace();

  useEffect(() => {
    void loadCities().then(setCityList);
  }, []);

  const load = useCallback(
    async (next: number) => {
      if (loading.current && next > 0) return;
      loading.current = true;
      let request = supabase()
        .from("venues")
        .select(COLUMNS)
        .eq("is_hidden", false)
        .order("verification_status", { ascending: false })
        .order("name")
        .order("id")
        .range(next * PAGE, next * PAGE + PAGE);
      if (query.trim()) request = request.ilike("name", `%${query.trim().replace(/[%_\\]/g, "")}%`);
      if (city) request = request.eq("city_id", city);
      if (bookable) request = request.eq("booking_mode", "platform").eq("verification_status", "verified");
      const { data } = await request;
      const rows = (data ?? []) as unknown as Venue[];
      setItems((prev) => (next === 0 ? rows.slice(0, PAGE) : [...(prev ?? []), ...rows.slice(0, PAGE)]));
      setMore(rows.length > PAGE);
      setPage(next);
      loading.current = false;
    },
    [query, city, bookable],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(0), query ? 350 : 0);
    return () => clearTimeout(t);
  }, [query, load]);

  const header = (
    <View style={{ gap: 12, paddingBottom: 8 }}>
      <TabHeader title={st("venues.title")} subtitle={st("venues.bookDescription")}>
        <GlassButton icon="add" label={st("venues.listVenue")} onPress={() => router.push("/manage/venue-new")} />
      </TabHeader>
      <View style={{ paddingHorizontal: 20 }}>
        <Glass radius={18} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 }}>
          <Icon name="search" size={19} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={st("venues.searchPlaceholder")}
            placeholderTextColor={colors.faint}
            accessibilityLabel={st("venues.search")}
            returnKeyType="search"
            style={{ flex: 1, minHeight: 48, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
          />
        </Glass>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
        <View style={{ minWidth: 130 }}>
          <Select title={st("discovery.city")} options={[{ value: "", label: "كل المدن" }, ...cityList.map((c) => ({ value: c.id, label: c.name_ar }))]} value={city} onChange={(v) => setCity(v as string)} />
        </View>
        <Tap
          onPress={() => setBookable(!bookable)}
          depth={0.94}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: bookable }}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, height: 52, borderRadius: 16, paddingHorizontal: 14, backgroundColor: bookable ? colors.ink : colors.surface, borderWidth: 1, borderColor: bookable ? colors.ink : colors.line }}
        >
          <Icon name="calendarDone" size={17} color={bookable ? colors.accent : colors.muted} weight={bookable ? "fill" : "regular"} />
          <T weight="bold" style={{ color: bookable ? colors.bg : colors.ink }}>{st("venues.bookable")}</T>
        </Tap>
      </ScrollView>
    </View>
  );

  return (
    <FlatList contentInsetAdjustmentBehavior="never"
      style={{ backgroundColor: colors.bg }}
      data={items ?? []}
      keyExtractor={(v) => v.id}
      numColumns={2}
      ListHeaderComponent={header}
      columnWrapperStyle={{ gap: 12, paddingHorizontal: 20 }}
      contentContainerStyle={{ paddingBottom: tabSpace, gap: 12, flexGrow: 1 }}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (more) void load(page + 1);
      }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(0); setRefreshing(false); }} />}
      ListEmptyComponent={
        items === null ? (
          <SkeletonList count={3} height={220} />
        ) : (
          <Rise style={{ alignItems: "center", padding: 32, gap: 10 }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
              <Icon name="map" size={44} color={colors.accentText} weight="duotone" />
            </View>
            <T weight="bold" style={{ fontSize: 19, textAlign: "center" }}>{query ? st("venues.emptySearch", { q: query }) : st("venues.empty")}</T>
            <T muted style={{ textAlign: "center" }}>{query ? st("venues.emptySearchBody") : st("venues.emptyBody")}</T>
          </Rise>
        )
      }
      renderItem={({ item, index }) => (
        <Rise index={index % 20} style={{ flex: 1 / 2 }}>
          <VenueCard venue={item} />
        </Rise>
      )}
    />
  );
}
