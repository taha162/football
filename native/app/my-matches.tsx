import { useCallback, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { matchFaces, myMatches, type Face, type MatchCard as Match, type MyRole } from "../src/lib/matches";
import { st } from "../src/lib/texts";
import { Icon } from "../src/ui/icons";
import { T } from "../src/ui/kit";
import { MatchCard } from "../src/ui/match-card";
import { Rise, Tap } from "../src/ui/motion";
import { SkeletonList } from "../src/ui/skeleton";
import { useColors } from "../src/ui/theme";

type Scope = "upcoming" | "past";

/** The member's matches (the site's /my/matches): coming, or the record of past ones. */
export default function MyMatches() {
  const colors = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [rows, setRows] = useState<(Match & { role: MyRole })[] | null>(null);
  const [faces, setFaces] = useState<Map<string, Face[]>>(new Map());
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (s: Scope) => {
      if (!session) return;
      const list = await myMatches(session.user.id, s);
      setFaces(await matchFaces(list.slice(0, 24).map((m) => m.id)));
      setRows(list);
    },
    [session],
  );

  useFocusEffect(
    useCallback(() => {
      void load(scope);
    }, [load, scope]),
  );

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={rows ?? []}
      keyExtractor={(m) => m.id}
      contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(scope); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View accessibilityRole="tablist" accessibilityLabel={st("myMatches.tabs")} style={{ flexDirection: "row", backgroundColor: colors.surface2, borderRadius: 18, padding: 5, marginBottom: 4 }}>
          {(["upcoming", "past"] as const).map((s) => (
            <Tap
              key={s}
              onPress={() => {
                setRows(null);
                setScope(s);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: scope === s }}
              style={{ flex: 1, minHeight: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: scope === s ? colors.surface : "transparent" }}
            >
              <T weight={scope === s ? "bold" : "semibold"} style={{ color: scope === s ? colors.ink : colors.muted }}>{st(`myMatches.${s}`)}</T>
            </Tap>
          ))}
        </View>
      }
      ListEmptyComponent={
        rows === null ? (
          <SkeletonList count={3} height={130} />
        ) : (
          <Rise style={{ alignItems: "center", padding: 32, gap: 12 }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
              <Icon name="calendar" size={44} color={colors.accentText} weight="duotone" />
            </View>
            <T weight="bold" style={{ fontSize: 17 }}>{scope === "upcoming" ? st("myMatches.emptyUpcoming") : st("myMatches.emptyPast")}</T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Tap onPress={() => router.push("/matches")} accessibilityRole="button" style={{ backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 }}>
                <T weight="bold" style={{ color: colors.accentInk }}>{st("myMatches.find")}</T>
              </Tap>
              <Tap onPress={() => router.push("/new-match")} accessibilityRole="button" style={{ backgroundColor: colors.surface2, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 10 }}>
                <T weight="bold">{st("myMatches.create")}</T>
              </Tap>
            </View>
          </Rise>
        )
      }
      renderItem={({ item, index }) => (
        <Rise index={index % 15}>
          <MatchCard match={item} faces={faces.get(item.id)} role={item.role} />
        </Rise>
      )}
    />
  );
}
