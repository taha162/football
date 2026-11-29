import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { formatDay } from "../src/lib/format";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { EmptyState, Panel, SmallButton, Tag } from "../src/ui/bits";
import { T } from "../src/ui/kit";
import { Rise, Tap } from "../src/ui/motion";
import { SkeletonList } from "../src/ui/skeleton";
import { TeamLogo } from "../src/ui/team-card";
import { useColors } from "../src/ui/theme";

const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;

interface Ad {
  id: string;
  title: string;
  description: string | null;
  positions: string[];
  players_needed: number;
  skill_level: string | null;
  expires_at: string;
  team: { id: string; name: string; logo_path: string | null; city: { name_ar: string } | null; area: { name_ar: string } | null } | null;
}

/** Teams looking for players (the site's /recruitment), by position; applying opens the team. */
export default function Recruitment() {
  const colors = useColors();
  const router = useRouter();
  const [position, setPosition] = useState<string | null>(null);
  const [rows, setRows] = useState<Ad[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    let q = supabase()
      .from("team_recruitment")
      .select("*, team:teams(id, name, logo_path, city:cities(name_ar), area:areas(name_ar))")
      .eq("status", "open")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(50);
    if (position) q = q.or(`positions.cs.{${position}},positions.eq.{}`);
    const { data } = await q;
    setRows(((data ?? []) as unknown as Ad[]).filter((r) => r.team));
  }, [position]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={rows ?? []}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: 20, gap: 12, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      ListHeaderComponent={
        <View style={{ gap: 12, paddingBottom: 6 }}>
          <T muted>{st("recruitment.description")}</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[null, ...POSITIONS].map((p) => {
              const on = position === p;
              return (
                <Tap key={p ?? "any"} onPress={() => setPosition(p)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
                  <T weight="bold" style={{ color: on ? colors.bg : colors.ink }}>{p ? st(`enums.position.${p}`) : st("recruitment.any")}</T>
                </Tap>
              );
            })}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={rows === null ? <SkeletonList count={3} height={150} /> : <EmptyState icon="recruit" title={st("recruitment.empty")} />}
      renderItem={({ item: r, index }) => (
        <Rise index={index % 15}>
          <Panel>
            <Tap onPress={() => router.push(`/team/${r.team!.id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <TeamLogo path={r.team!.logo_path} name={r.team!.name} size={44} />
              <View style={{ flex: 1 }}>
                <T weight="bold">{r.team!.name}</T>
                <T muted style={{ fontSize: 12 }}>{[r.team!.area?.name_ar, r.team!.city?.name_ar].filter(Boolean).join("، ")}</T>
              </View>
            </Tap>
            <T weight="bold" style={{ fontSize: 17 }}>{r.title}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {r.positions.length === 0 ? <Tag text={st("recruitment.anyPosition")} tone={colors.accentText} /> : r.positions.map((p) => <Tag key={p} text={st(`enums.position.${p}`)} tone={colors.accentText} />)}
              {r.skill_level ? <Tag text={st(`enums.skill.${r.skill_level}`)} tone={colors.info} /> : null}
              <Tag text={st("recruitment.needed", { count: r.players_needed })} />
            </View>
            {r.description ? <T muted>{r.description}</T> : null}
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <T style={{ flex: 1, fontSize: 12, color: colors.faint }}>{st("recruitment.expires", { date: formatDay(r.expires_at) })}</T>
              <SmallButton icon="userAdd" label={st("recruitment.apply")} tone="accent" onPress={() => router.push(`/team/${r.team!.id}`)} />
            </View>
          </Panel>
        </Rise>
      )}
    />
  );
}
