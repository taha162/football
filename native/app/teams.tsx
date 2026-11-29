import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { cities as loadCities, type City } from "../src/lib/reference";
import { listTeams, myTeams, type TeamCard, type TeamFilters } from "../src/lib/teams";
import { st } from "../src/lib/texts";
import { Glass } from "../src/ui/glass";
import { Icon } from "../src/ui/icons";
import { T } from "../src/ui/kit";
import { Rise, Tap } from "../src/ui/motion";
import { Select } from "../src/ui/select";
import { SkeletonList } from "../src/ui/skeleton";
import { TeamCardView } from "../src/ui/team-card";
import { fonts, useColors } from "../src/ui/theme";

const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;

/**
 * Teams (the site's /teams and /my/teams): the member's own first, then
 * public teams to join, searched by name, city, format and level.
 */
export default function Teams() {
  const colors = useColors();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [mine, setMine] = useState<{ role: string; team: TeamCard }[] | null>(null);
  const [items, setItems] = useState<TeamCard[] | null>(null);
  const [filters, setFilters] = useState<TeamFilters>({ city: profile?.city_id ?? undefined });
  const [cityList, setCityList] = useState<City[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const loading = useRef(false);

  useEffect(() => {
    void loadCities().then(setCityList);
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (session) void myTeams(session.user.id).then(setMine);
    }, [session]),
  );
  const load = useCallback(async (next: number, f: TeamFilters) => {
    if (loading.current && next > 0) return;
    loading.current = true;
    const res = await listTeams(next, f);
    setItems((prev) => (next === 0 ? res.items : [...(prev ?? []), ...res.items]));
    setMore(res.more);
    setPage(next);
    loading.current = false;
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(0, filters), filters.q ? 350 : 0);
    return () => clearTimeout(t);
  }, [filters, load]);
  const update = (patch: Partial<TeamFilters>) => setFilters((f) => ({ ...f, ...patch }));

  const header = (
    <View style={{ gap: 14, paddingBottom: 6 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Tap onPress={() => router.push("/team-new")} feedback="press" accessibilityRole="button" style={{ flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 50, borderRadius: 999, backgroundColor: colors.accent }}>
          <Icon name="add" size={20} color={colors.accentInk} weight="bold" />
          <T weight="bold" style={{ color: colors.accentInk }}>{st("teams.create")}</T>
        </Tap>
        <Tap onPress={() => router.push("/recruitment")} accessibilityRole="button" style={{ flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 50, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
          <Icon name="recruit" size={20} color={colors.accentText} weight="duotone" />
          <T weight="bold">{st("teams.recruiting")}</T>
        </Tap>
      </View>
      <T weight="bold" style={{ fontSize: 20 }}>{st("teams.mine")}</T>
      {mine === null ? (
        <SkeletonList count={1} height={86} />
      ) : mine.length === 0 ? (
        <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 4, borderWidth: 1, borderColor: colors.line }}>
          <T weight="bold">{st("teams.noneMine")}</T>
          <T muted>{st("teams.noneMineBody")}</T>
        </View>
      ) : (
        mine.map((m, i) => (
          <Rise key={m.team.id} index={i}>
            <TeamCardView team={m.team} role={m.role} />
          </Rise>
        ))
      )}
      <T weight="bold" style={{ fontSize: 20, marginTop: 10 }}>{st("teams.browse")}</T>
      <Glass radius={18} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 }}>
        <Icon name="search" size={19} color={colors.muted} />
        <TextInput value={filters.q ?? ""} onChangeText={(q) => update({ q })} placeholder={st("teams.searchPlaceholder")} placeholderTextColor={colors.faint} accessibilityLabel={st("teams.search")} style={{ flex: 1, minHeight: 48, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }} />
      </Glass>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <View style={{ minWidth: 130 }}>
          <Select title={st("teams.city")} options={[{ value: "", label: "كل المدن" }, ...cityList.map((c) => ({ value: c.id, label: c.name_ar }))]} value={filters.city ?? ""} onChange={(v) => update({ city: (v as string) || undefined })} />
        </View>
        {FORMATS.map((f) => (
          <Chip key={f} label={f.replace("v", " × ")} on={filters.format === f} onPress={() => update({ format: filters.format === f ? undefined : f })} />
        ))}
        {SKILLS.map((s) => (
          <Chip key={s} label={st(`enums.skill.${s}`)} on={filters.skill === s} onPress={() => update({ skill: filters.skill === s ? undefined : s })} />
        ))}
      </ScrollView>
    </View>
  );

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={items ?? []}
      keyExtractor={(t) => t.id}
      ListHeaderComponent={header}
      contentContainerStyle={{ padding: 20, gap: 12, flexGrow: 1 }}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (more) void load(page + 1, filters);
      }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(0, filters); if (session) setMine(await myTeams(session.user.id)); setRefreshing(false); }} />}
      ListEmptyComponent={items === null ? <SkeletonList count={3} height={86} /> : <T muted style={{ textAlign: "center", padding: 24 }}>{st("teams.empty")}</T>}
      renderItem={({ item, index }) => (
        <Rise index={index % 18}>
          <TeamCardView team={item} />
        </Rise>
      )}
    />
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Tap onPress={onPress} depth={0.94} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ height: 52, borderRadius: 16, paddingHorizontal: 14, justifyContent: "center", backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
      <T weight="bold" style={{ color: on ? colors.bg : colors.ink }}>{label}</T>
    </Tap>
  );
}
