import { useCallback, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { listTournaments, myTournaments, type TournamentRow } from "../src/lib/tournaments";
import { st } from "../src/lib/texts";
import { EmptyState, WideButton } from "../src/ui/bits";
import { T } from "../src/ui/kit";
import { Rise, Tap } from "../src/ui/motion";
import { SkeletonList } from "../src/ui/skeleton";
import { TournamentCard } from "../src/ui/tournament-card";
import { useColors } from "../src/ui/theme";

/** Tournaments (the site's /tournaments): current or past, and the member's own to run. */
export default function Tournaments() {
  const colors = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const params = useLocalSearchParams<{ scope?: string }>();
  const [scope, setScope] = useState<"current" | "past" | "mine">(params.scope === "mine" ? "mine" : "current");
  const [rows, setRows] = useState<TournamentRow[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    setRows(scope === "mine" ? await myTournaments(session?.user.id ?? "") : await listTournaments(scope === "past"));
  }, [scope, session]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const tabs = [
    { id: "current" as const, label: st("tournament.showCurrent") },
    { id: "past" as const, label: st("tournament.showPast") },
    { id: "mine" as const, label: st("tournament.mine") },
  ];
  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={rows ?? []}
      keyExtractor={(t) => t.id}
      contentContainerStyle={{ padding: 20, gap: 12, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View style={{ gap: 12, paddingBottom: 6 }}>
          <T muted>{st("tournament.directoryDescription")}</T>
          <WideButton icon="trophy" label={st("tournament.create")} primary onPress={() => router.push("/tournament-new")} />
          <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: colors.surface2, borderRadius: 18, padding: 5 }}>
            {tabs.map((t) => (
              <Tap key={t.id} onPress={() => { setRows(null); setScope(t.id); }} accessibilityRole="tab" accessibilityState={{ selected: scope === t.id }} style={{ flex: 1, minHeight: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: scope === t.id ? colors.surface : "transparent" }}>
                <T weight={scope === t.id ? "bold" : "semibold"} style={{ color: scope === t.id ? colors.ink : colors.muted, fontSize: 13 }}>{t.label}</T>
              </Tap>
            ))}
          </View>
        </View>
      }
      ListEmptyComponent={rows === null ? <SkeletonList count={3} height={150} /> : <EmptyState icon="trophy" title={scope === "mine" ? st("tournament.noneMine") : st("tournament.empty")} body={scope === "mine" ? undefined : st("tournament.emptyBody")} />}
      renderItem={({ item, index }) => (
        <Rise index={index % 15}>
          <TournamentCard t={item} href={scope === "mine" ? `/tournament-manage/${item.id}` : undefined} />
        </Rise>
      )}
    />
  );
}
