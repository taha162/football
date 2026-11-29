import { useCallback, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDay } from "../../src/lib/format";
import { directConversation, friendAction, type Relation } from "../../src/lib/people";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { useCall } from "../../src/lib/calls";
import { st } from "../../src/lib/texts";
import { Icon, type IconName } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { ReportLink } from "../../src/ui/report";
import { Skeleton } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";

interface Player {
  id: string;
  display_name: string;
  username: string | null;
  avatar_path: string | null;
  bio: string | null;
  positions: string[];
  skill_level: string | null;
  preferred_formats: string[];
  status: string;
  city: { name_ar: string } | null;
  area: { name_ar: string } | null;
}
type Stats = { matches_played: number; goals: number; assists: number; clean_sheets: number; verified_results: number; attendance_marked: number; no_shows: number; late_withdrawals: number };
type Reputation = { count: number; visible: boolean; reliability?: number; punctuality?: number; sportsmanship?: number; organization?: number | null };

/**
 * A player's page (the site's /players/[id]): who they are and how they play,
 * when they were last active, their numbers, how reliable others found them,
 * their teams and last matches; adding, messaging, blocking or reporting them.
 */
export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [player, setPlayer] = useState<Player | null | undefined>(undefined);
  const [relation, setRelation] = useState<Relation>("none");
  const [seen, setSeen] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [rep, setRep] = useState<Reputation | null>(null);
  const [teams, setTeams] = useState<{ role: string; team: { id: string; name: string; is_archived: boolean } | null }[]>([]);
  const [history, setHistory] = useState<{ match: { id: string; title: string; starts_at: string } | null }[]>([]);
  const [busy, setBusy] = useState(false);
  const call = useCall();
  const [message, setMessage] = useState<{ tone: "danger" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const db = supabase();
    const [{ data }, s, r, t, h, last] = await Promise.all([
      db.from("profiles").select("id, display_name, username, avatar_path, bio, positions, skill_level, preferred_formats, status, city:cities(name_ar), area:areas(name_ar)").eq("id", id).maybeSingle(),
      db.rpc("player_stats", { p_user_id: id }),
      db.rpc("player_reputation", { p_user_id: id }),
      db.from("team_members").select("role, team:teams(id, name, is_archived)").eq("user_id", id),
      db.from("match_participants").select("match:matches(id, title, starts_at)").eq("user_id", id).eq("status", "confirmed").order("joined_at", { ascending: false }).limit(15),
      db.rpc("last_seen", { p_user_ids: [id] }),
    ]);
    const p = (data as unknown as Player | null) ?? null;
    setPlayer(p);
    setStats((s.data as Stats | null) ?? null);
    setRep((r.data as Reputation | null) ?? null);
    setTeams(((t.data ?? []) as unknown as typeof teams).filter((x) => x.team && !x.team.is_archived));
    setHistory((h.data ?? []) as unknown as typeof history);
    setSeen(((last.data ?? []) as { last_seen_at: string }[])[0]?.last_seen_at ?? null);
    if (p?.username && p.id !== session?.user.id) {
      const { data: rel } = await db.rpc("find_member", { p_username: p.username });
      setRelation((((rel ?? []) as { relation: Relation }[])[0]?.relation ?? "none") as Relation);
    }
  }, [id, session?.user.id]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (player === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={260} radius={30} />
        <Skeleton height={120} radius={22} />
      </View>
    );
  }
  if (player === null) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}>
        <T weight="bold">لم نجد هذا اللاعب</T>
      </View>
    );
  }
  const self = player.id === session?.user.id;
  const activeNow = seen ? Date.now() - Date.parse(seen) < 150_000 : false;
  const place = [player.area?.name_ar, player.city?.name_ar].filter(Boolean).join("، ");

  const run = async (fn: () => Promise<string | null>, done: string) => {
    setBusy(true);
    setMessage(null);
    const error = await fn();
    setBusy(false);
    if (error) return setMessage({ tone: "danger", text: errorText(error) });
    haptic.success();
    setMessage({ tone: "success", text: done });
    await load();
  };
  const openChat = async () => {
    setBusy(true);
    const res = await directConversation(player.id);
    setBusy(false);
    if ("error" in res) return setMessage({ tone: "danger", text: errorText(res.error) });
    router.push({ pathname: "/chat/[id]", params: { id: res.id, title: player.display_name } });
  };
  const toggleBlock = () =>
    Alert.alert(relation === "blocked" ? "إلغاء حظر هذا اللاعب؟" : "حظر هذا اللاعب؟", relation === "blocked" ? "" : "لن يراسلك ولن يرى متى كنت نشطاً.", [
      { text: "تراجع", style: "cancel" },
      {
        text: relation === "blocked" ? st("player.unblock") : st("player.block"),
        style: "destructive",
        onPress: () =>
          void run(async () => {
            const { error } = await supabase().rpc(relation === "blocked" ? "unblock_user" : "block_user", { p_user_id: player.id });
            if (!error) setRelation(relation === "blocked" ? "none" : "blocked");
            return error ? dbCode(error) : null;
          }, relation === "blocked" ? st("success.user_unblocked") : st("success.user_blocked")),
      },
    ]);

  // The friend button changes with where the two stand.
  const friend: { label: string; icon: IconName; onPress?: () => void; on?: boolean } | null =
    self || relation === "blocked" || !player.username
      ? null
      : relation === "none"
        ? { label: "إضافة صديق", icon: "userAdd", onPress: () => void run(() => friendAction("add", { id: player.id, username: player.username }), "تم إرسال الطلب.") }
        : relation === "incoming"
          ? { label: "قبول الصداقة", icon: "check", onPress: () => void run(() => friendAction("accept", { id: player.id }), "أصبحتما صديقين.") }
          : relation === "requested"
            ? { label: "تم إرسال الطلب", icon: "timer", onPress: () => void run(() => friendAction("cancel", { id: player.id }), "سُحب الطلب.") }
            : { label: "صديقك", icon: "check", on: true, onPress: () => Alert.alert("إزالة الصديق؟", "", [{ text: "تراجع", style: "cancel" }, { text: "إزالة", style: "destructive", onPress: () => void run(() => friendAction("remove", { id: player.id }), "أُزيل من أصدقائك.") }]) };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
      {/* The player card. */}
      <LinearGradient colors={["#06120b", "#0f3a1f"]} style={{ paddingTop: 20, paddingBottom: 26, paddingHorizontal: 20, alignItems: "center", gap: 6, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
        <View style={{ position: "absolute", top: 30, width: 240, height: 240, borderRadius: 120, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.06)" }} />
        <Rise>
          <View style={{ padding: 4, borderRadius: 60, backgroundColor: activeNow ? colors.accent : "rgba(255,255,255,0.15)" }}>
            <Avatar uri={publicUrl("avatars", player.avatar_path)} name={player.display_name} size={104} />
          </View>
        </Rise>
        <T weight="bold" style={{ fontSize: 26, lineHeight: 40, color: "#fff", textAlign: "center" }}>{player.display_name}</T>
        {player.username ? <T weight="semibold" style={{ color: colors.accent }}>@{player.username}</T> : null}
        {seen ? <T style={{ color: "rgba(255,255,255,0.7)", fontSize: 13 }}>{activeNow ? "● نشط الآن" : `نشط ${formatDay(seen)}`}</T> : null}
        {place ? <T style={{ color: "rgba(255,255,255,0.7)" }}>{place}</T> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 6 }}>
          {player.positions.map((p) => <Pill key={p} text={st(`enums.position.${p}`)} lime />)}
          {player.skill_level ? <Pill text={st("player.selfReported", { level: st(`enums.skill.${player.skill_level}`) })} /> : null}
          {player.preferred_formats.map((f) => <Pill key={f} text={f.replace("v", " × ")} />)}
          {player.status === "suspended" ? <Pill text={st("player.suspended")} danger /> : null}
        </View>
      </LinearGradient>

      <View style={{ padding: 20, gap: 22 }}>
        {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
        {self ? (
          <Action icon="account" label={st("player.editProfile")} onPress={() => router.push("/onboarding")} />
        ) : relation !== "blocked" ? (
          <View style={{ flexDirection: "row", gap: 10 }}>
            {friend ? <Action icon={friend.icon} label={friend.label} primary={!friend.on && relation !== "requested"} onPress={friend.onPress} busy={busy} /> : null}
            <Action icon="message" label={st("player.message")} onPress={() => void openChat()} busy={busy} />
            <Action icon="call" label={st("calls.call")} onPress={() => void call.engine.start(null, { id: player.id, name: player.display_name, avatarUrl: publicUrl("avatars", player.avatar_path) })} />
          </View>
        ) : null}
        {player.bio ? <T muted style={{ fontSize: 15 }}>{player.bio}</T> : null}

        <Rise index={1} style={{ gap: 10 }}>
          <T weight="bold" style={{ fontSize: 19 }}>{st("player.stats")}</T>
          {stats ? (
            <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                <Stat value={stats.matches_played} label={st("player.matchesPlayed")} icon="match" />
                <Stat value={stats.goals} label={st("player.goals")} icon="lightning" />
                <Stat value={stats.assists} label={st("player.assists")} icon="handshake" />
                <Stat value={stats.clean_sheets} label={st("player.cleanSheets")} icon="shield" />
              </View>
              <T muted style={{ fontSize: 12 }}>{st("player.statsNote", { verified: stats.verified_results })}</T>
            </>
          ) : (
            <T muted>{st("player.statsHidden")}</T>
          )}
        </Rise>

        <Rise index={2} style={{ gap: 10 }}>
          <T weight="bold" style={{ fontSize: 19 }}>{st("player.reliability")}</T>
          {rep?.visible ? (
            <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.line }}>
              {[
                ["reliability", rep.reliability],
                ["punctuality", rep.punctuality],
                ["sportsmanship", rep.sportsmanship],
                ...(rep.organization != null ? [["organization", rep.organization] as const] : []),
              ].map(([k, v]) => (
                <Meter key={k as string} label={st(`player.rating.${k}`)} value={typeof v === "number" ? v : null} />
              ))}
            </View>
          ) : (
            <T muted>{st("player.notEnoughReviews", { count: rep?.count ?? 0 })}</T>
          )}
          {stats && stats.attendance_marked > 0 ? <T muted style={{ fontSize: 12 }}>{st("player.attendance", { noShows: stats.no_shows, marked: stats.attendance_marked, late: stats.late_withdrawals })}</T> : null}
          <T muted style={{ fontSize: 12 }}>{st("player.reliabilityNote")}</T>
        </Rise>

        {teams.length ? (
          <Rise index={3} style={{ gap: 10 }}>
            <T weight="bold" style={{ fontSize: 19 }}>{st("player.teams")}</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {teams.map((x) => (
                <Tap key={x.team!.id} onPress={() => router.push(`/team/${x.team!.id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: colors.line }}>
                  <Icon name="team" size={18} color={colors.accentText} weight="duotone" />
                  <T weight="semibold">{x.team!.name}</T>
                  {x.role !== "player" ? <T style={{ color: colors.accentText, fontSize: 12 }}>· {st(`player.role.${x.role}`)}</T> : null}
                </Tap>
              ))}
            </View>
          </Rise>
        ) : null}

        <Rise index={4} style={{ gap: 10 }}>
          <T weight="bold" style={{ fontSize: 19 }}>{st("player.history")}</T>
          {history.filter((h) => h.match).length === 0 ? (
            <T muted>{st("player.noHistory")}</T>
          ) : (
            <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
              {history.filter((h) => h.match).map((h, i) => (
                <Tap key={h.match!.id} onPress={() => router.push(`/match/${h.match!.id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                  <Icon name="match" size={18} color={colors.muted} />
                  <T style={{ flex: 1 }} numberOfLines={1}>{h.match!.title}</T>
                  <T muted style={{ fontSize: 12 }}>{formatDay(h.match!.starts_at)}</T>
                </Tap>
              ))}
            </View>
          )}
        </Rise>

        {!self ? (
          <View style={{ flexDirection: "row", justifyContent: "center", gap: 18 }}>
            <Tap onPress={toggleBlock} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, padding: 10 }}>
              <Icon name="block" size={16} color={colors.danger} />
              <T style={{ color: colors.danger }}>{relation === "blocked" ? st("player.unblock") : st("player.block")}</T>
            </Tap>
            <ReportLink target="user" id={player.id} />
          </View>
        ) : null}
      </View>
    </ScrollView>
  );
}

function Pill({ text, lime, danger }: { text: string; lime?: boolean; danger?: boolean }) {
  const colors = useColors();
  return (
    <View style={{ backgroundColor: danger ? `${colors.danger}33` : lime ? "rgba(184,242,63,0.18)" : "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
      <T weight="bold" style={{ color: danger ? colors.danger : lime ? colors.accent : "#fff", fontSize: 12 }}>{text}</T>
    </View>
  );
}

function Action({ icon, label, onPress, primary, busy }: { icon: IconName; label: string; onPress?: () => void; primary?: boolean; busy?: boolean }) {
  const colors = useColors();
  return (
    <Tap onPress={onPress} disabled={busy} feedback={primary ? "press" : "tap"} accessibilityRole="button" style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 50, borderRadius: 999, backgroundColor: primary ? colors.accent : colors.surface, borderWidth: primary ? 0 : 1, borderColor: colors.line }}>
      <Icon name={icon} size={19} color={primary ? colors.accentInk : colors.ink} weight="bold" />
      <T weight="bold" style={{ color: primary ? colors.accentInk : colors.ink }}>{label}</T>
    </Tap>
  );
}

function Stat({ value, label, icon }: { value: number; label: string; icon: IconName }) {
  const colors = useColors();
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: 20, padding: 14, gap: 2, borderWidth: 1, borderColor: colors.line }}>
      <Icon name={icon} size={20} color={colors.accentText} weight="duotone" />
      <T style={{ fontFamily: fonts.score, fontSize: 36, lineHeight: 42 }}>{value}</T>
      <T muted style={{ fontSize: 12 }}>{label}</T>
    </View>
  );
}

/** A rating out of five, as a bar. */
function Meter({ label, value }: { label: string; value: number | null }) {
  const colors = useColors();
  const share = value == null ? 0 : Math.max(0, Math.min(1, value / 5));
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <T weight="semibold">{label}</T>
        <T style={{ fontFamily: fonts.score, fontSize: 18 }}>{value == null ? "—" : value}</T>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surface3, overflow: "hidden" }}>
        <View style={{ width: `${share * 100}%`, height: 8, borderRadius: 4, backgroundColor: colors.accentText }} />
      </View>
    </View>
  );
}
