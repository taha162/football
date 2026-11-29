import { useCallback, useState } from "react";
import { Alert, Linking, Platform, RefreshControl, TextInput, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDateTime, formatPrice, formatTime } from "../../src/lib/format";
import { isJoinableStatus, isLateWithdrawal, loadMatchPage, matchActions, openSlots, resultOf, searchInvitees, type MatchPage, type RosterRow } from "../../src/lib/match-detail";
import { formatLabel } from "../../src/lib/matches";
import { publicUrl } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Celebrate } from "../../src/ui/celebrate";
import { Glass } from "../../src/ui/glass";
import { Icon, type IconName } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { PromptSheet } from "../../src/ui/menu";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { ReportLink } from "../../src/ui/report";
import { BottomSheet, Select } from "../../src/ui/select";
import { Skeleton } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";

const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;
type Op = "publish_match" | "confirm_match" | "start_match" | "complete_match" | "cancel_match";

/**
 * A match, everything the site's page has: the board at the top (it slides
 * away as the page scrolls), the facts, the member's place in it (join, a
 * request, the waiting list, an invitation, leaving), the cost, the rules,
 * the result and the scorers, the players, and the organizer's tools. The
 * main action stays at the bottom of the screen.
 */
export default function MatchScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, profile } = useAuth();
  const me = session?.user.id ?? "";
  const [page, setPage] = useState<MatchPage | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger" | "info"; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [positionFor, setPositionFor] = useState<"join" | "accept" | "change" | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [player, setPlayer] = useState<RosterRow | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [removing, setRemoving] = useState<RosterRow | null>(null);
  const [scoreSheet, setScoreSheet] = useState(false);
  const [eventsSheet, setEventsSheet] = useState(false);
  const [disputing, setDisputing] = useState(false);
  const scrollY = useSharedValue(0);

  const load = useCallback(async () => {
    if (!me) return;
    setPage(await loadMatchPage(id, me));
  }, [id, me]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  /** Runs an action, shows the site's message for it, and reloads the page. */
  const act = async (key: string, run: () => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>, success?: string) => {
    setBusy(key);
    setNotice(null);
    const { data, error } = await run();
    setBusy(null);
    if (error) {
      haptic.warning();
      setNotice({ tone: "danger", text: errorText(dbCode(error)) });
      return null;
    }
    const result = (data as { result?: string } | null)?.result;
    const text = result ? st(`success.match_${result}`) : success ? st(`success.${success}`) : null;
    if (result === "joined" || result === "confirmed") setCelebrate(true);
    else if (text) {
      haptic.success();
      setNotice({ tone: "success", text });
    }
    await load();
    return data;
  };

  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const heroStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(scrollY.value, [-200, 0, 300], [-60, 0, 120]) }, { scale: interpolate(scrollY.value, [-200, 0], [1.25, 1], "clamp") }],
    opacity: interpolate(scrollY.value, [0, 260], [1, 0.3], "clamp"),
  }));

  if (page === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, paddingTop: insets.top + 60, gap: 16 }}>
        <Skeleton height={260} radius={30} />
        <Skeleton height={150} radius={22} />
        <Skeleton height={200} radius={22} />
      </View>
    );
  }
  if (page === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: 32, gap: 10 }}>
        <Icon name="match" size={48} color={colors.faint} weight="duotone" />
        <T weight="bold" style={{ fontSize: 18 }}>{st("errors.match_not_found")}</T>
      </View>
    );
  }

  const { match: m, isOrganizer, mine, roster, waitlist, invitations, events, mySide } = page;
  const started = Date.parse(m.starts_at) <= Date.now();
  const active = m.status !== "completed" && m.status !== "cancelled";
  const joinable = isJoinableStatus(m.status) && !started;
  const slots = openSlots(m);
  const confirmed = roster.filter((r) => r.status === "confirmed");
  const pending = roster.filter((r) => r.status === "pending");
  const isIn = mine.participant?.status === "confirmed";
  const result = resultOf(m);
  const place = [m.area?.name_ar, m.city?.name_ar].filter(Boolean).join("، ");
  const minutes = Math.round((Date.parse(m.ends_at) - Date.parse(m.starts_at)) / 60000);
  const homeLabel = m.home_team?.name ?? st("result.home");
  const awayLabel = m.away_team?.name ?? st("result.away");
  const canReview = m.status === "completed" && (isIn || me === m.organizer_id) && !page.reviewed;
  const point = m.venue?.latitude != null && m.venue?.longitude != null ? { lat: Number(m.venue.latitude), lng: Number(m.venue.longitude) } : null;

  const confirmLeave = () => {
    const late = isLateWithdrawal(m.starts_at, m.leave_deadline_hours);
    Alert.alert(st("matchDetail.leaveTitle"), late ? st("matchDetail.leaveLateWarning") : st("matchDetail.leaveDescription"), [
      { text: st("messages.cancel"), style: "cancel" },
      { text: st("matchDetail.leaveConfirm"), style: "destructive", onPress: () => void act("leave", () => matchActions.leave(m.id), "match_left") },
    ]);
  };
  const lifecycle = (op: Op, reason?: string) => act(op, () => matchActions.lifecycle(m.id, op, reason));

  // The one action at the bottom of the screen.
  let cta: { label: string; onPress: () => void; tone?: "ghost" } | null = null;
  let ctaNote: string | null = null;
  if (isIn) cta = page.conversationId ? { label: st("matchDetail.chat"), onPress: () => router.push({ pathname: "/chat/[id]", params: { id: page.conversationId!, title: m.title } }) } : null;
  else if (mine.participant?.status === "pending") cta = { label: st("matchDetail.withdrawRequest"), tone: "ghost", onPress: () => void act("leave", () => matchActions.leave(m.id), "request_withdrawn") };
  else if (mine.waitlistPosition != null) cta = { label: st("matchDetail.leaveWaitlist"), tone: "ghost", onPress: () => void act("leave", () => matchActions.leave(m.id), "match_left_waitlist") };
  else if (mine.invitationId && joinable) cta = { label: st("matchDetail.acceptInvitation"), onPress: () => setPositionFor("accept") };
  else if (!joinable) ctaNote = active || m.status === "completed" ? st("matchDetail.notJoinable", { status: st(`matchDetail.statusLabel.${m.status}`) }) : null;
  else if (!profile?.onboarded_at) cta = { label: st("matchDetail.completeProfile"), onPress: () => router.push("/onboarding") };
  else if (m.join_policy === "invite_only" && m.match_type !== "team_vs_team") ctaNote = st("matchDetail.inviteOnly");
  else if (!isOrganizer || !roster.some((r) => r.user_id === me)) cta = { label: slots > 0 ? (m.join_policy === "approval" ? st("matchDetail.requestToJoin") : st("matchDetail.join")) : st("matchDetail.joinWaitlist"), onPress: () => setPositionFor("join") };

  const myState: { icon: IconName; title: string; body: string; tone: string } | null = isIn
    ? { icon: "check", title: st("matchDetail.youreIn"), body: mine.participant?.position ? st(`enums.position.${mine.participant.position}`) : st("matchDetail.anyPosition"), tone: colors.success }
    : mine.participant?.status === "pending"
      ? { icon: "timer", title: st("matchDetail.pendingTitle"), body: st("matchDetail.pendingBody"), tone: colors.info }
      : mine.waitlistPosition != null
        ? { icon: "players", title: st("matchDetail.waitlistTitle", { position: mine.waitlistPosition }), body: st("matchDetail.waitlistBody"), tone: colors.warning }
        : mine.invitationId && joinable
          ? { icon: "ticket", title: st("matchDetail.invitedTitle"), body: st("matchDetail.invitedBody"), tone: colors.accentText }
          : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: insets.bottom + 140 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        {/* The board: on the pitch at night. */}
        <Animated.View style={heroStyle}>
          <LinearGradient colors={["#06120b", "#0b2415", "#0f3a1f"]} style={{ paddingTop: insets.top + 64, paddingBottom: 34, paddingHorizontal: 20, gap: 14, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
            <View style={{ position: "absolute", left: "50%", top: insets.top + 40, width: 220, height: 220, marginLeft: -110, borderRadius: 110, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.06)" }} />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Chip text={st(`matchStatus.${m.status}`)} tone={m.status === "cancelled" ? colors.danger : colors.accent} />
              <Chip text={formatLabel(m.format)} />
              <Chip text={st(`match.type.${m.match_type}`)} />
              <Chip text={m.skill_level ? st(`enums.skill.${m.skill_level}`) : st("matchDetail.allLevels")} />
              {m.join_policy !== "open" ? <Chip text={st(`matchDetail.policy.${m.join_policy}`)} tone={colors.warning} /> : null}
            </View>
            <T weight="bold" style={{ color: "#fff", fontSize: 30, lineHeight: 46 }}>{m.title}</T>
            {m.home_team && m.away_team ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Tap onPress={() => router.push(`/team/${m.home_team!.id}`)}><T weight="bold" style={{ color: "#fff", fontSize: 17 }}>{m.home_team.name}</T></Tap>
                <T style={{ color: colors.accent, fontFamily: fonts.score, fontSize: 20 }}>VS</T>
                <Tap onPress={() => router.push(`/team/${m.away_team!.id}`)}><T weight="bold" style={{ color: "#fff", fontSize: 17 }}>{m.away_team.name}</T></Tap>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 14 }}>
              <T style={{ fontFamily: fonts.score, color: colors.accent, fontSize: 56, lineHeight: 60 }}>{formatTime(m.starts_at).split(" ")[0]}</T>
              <View style={{ paddingBottom: 8 }}>
                <T weight="bold" style={{ color: "#fff" }}>{formatTime(m.starts_at).split(" ")[1] === "م" ? "مساءً" : "صباحاً"}</T>
                <T style={{ color: "rgba(255,255,255,0.75)" }}>{formatDateTime(m.starts_at).split("،")[0]}</T>
              </View>
            </View>
            {m.organizer ? (
              <Tap onPress={() => router.push(`/player/${m.organizer_id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Avatar uri={publicUrl("avatars", m.organizer.avatar_path)} name={m.organizer.display_name} size={28} />
                <T style={{ color: "rgba(255,255,255,0.75)" }}>{st("matchDetail.organizedBy")} <T weight="bold" style={{ color: "#fff" }}>{m.organizer.display_name}</T>{m.team ? ` · ${m.team.name}` : ""}</T>
              </Tap>
            ) : null}
          </LinearGradient>
        </Animated.View>

        <View style={{ padding: 20, gap: 22, marginTop: -14 }}>
          {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
          {m.status === "cancelled" ? <Notice tone="danger">{`${st("matchDetail.cancelledTitle")}: ${m.cancelled_reason ?? st("matchDetail.cancelledNoReason")}`}</Notice> : null}
          {m.is_hidden ? <Notice tone="warning">{`${st("matchDetail.hiddenTitle")}: ${m.hidden_reason ?? ""}`}</Notice> : null}
          {m.status === "draft" ? <Notice tone="info">{`${st("matchDetail.draftTitle")}: ${st("matchDetail.draftBody")}`}</Notice> : null}

          {/* Where the member stands. */}
          {myState ? (
            <Rise>
              <View style={{ flexDirection: "row", gap: 14, alignItems: "center", backgroundColor: colors.surface, borderRadius: 22, padding: 16, borderWidth: 1.5, borderColor: `${myState.tone}66` }}>
                <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: `${myState.tone}22`, alignItems: "center", justifyContent: "center" }}>
                  <Icon name={myState.icon} size={24} color={myState.tone} weight="bold" />
                </View>
                <View style={{ flex: 1 }}>
                  <T weight="bold" style={{ fontSize: 16 }}>{myState.title}</T>
                  <T muted>{myState.body}</T>
                </View>
              </View>
              {isIn && joinable ? (
                <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                  <SmallButton icon="run" label={st("matchDetail.yourPosition")} onPress={() => setPositionFor("change")} />
                  <SmallButton icon="signOut" label={st("matchDetail.leave")} tone="danger" onPress={confirmLeave} />
                </View>
              ) : null}
              {isIn && joinable ? <T muted style={{ fontSize: 12, marginTop: 8 }}>{st("matchDetail.leaveDeadlineInfo", { time: formatDateTime(new Date(Date.parse(m.starts_at) - m.leave_deadline_hours * 3_600_000).toISOString()) })}</T> : null}
              {mine.invitationId && joinable && !isIn ? (
                <View style={{ marginTop: 10 }}>
                  <SmallButton icon="close" label={st("matchDetail.declineInvitation")} onPress={() => void act("decline", () => matchActions.answerInvite(mine.invitationId!, false, null), "saved")} />
                </View>
              ) : null}
            </Rise>
          ) : null}
          {isOrganizer ? <T weight="semibold" style={{ color: colors.accentText }}>{st("matchDetail.youOrganize")}</T> : null}

          {/* The facts. */}
          <Rise index={1} style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Fact icon="calendar" label={st("matchDetail.when")} value={formatDateTime(m.starts_at)} sub={st("matchDetail.until", { time: formatTime(m.ends_at) })} />
            <Fact icon="timer" label={st("matchDetail.duration")} value={st("matchDetail.minutes", { count: minutes })} />
            <Fact
              icon="venue"
              label={st("matchDetail.where")}
              value={m.venue?.name ?? place ?? "—"}
              sub={[m.field?.name, m.venue ? place : null, m.location_note].filter(Boolean).join(" · ") || undefined}
              onPress={m.venue ? () => router.push(`/venue/${m.venue!.id}`) : undefined}
              wide
            />
            <Fact icon="calendarDone" label={st("matchDetail.bookingStatus")} value={st(`match.booking.${m.booking_status}`)} sub={st(`matchDetail.bookingExplain.${m.booking_status}`)} tone={m.booking_status === "confirmed" ? colors.success : undefined} wide />
          </Rise>
          {point && (isIn || isOrganizer) ? (
            <SmallButton
              icon="locate"
              label={st("matchDetail.directions")}
              onPress={() => {
                const url = Platform.select({ ios: `maps:0,0?daddr=${point.lat},${point.lng}`, android: `google.navigation:q=${point.lat},${point.lng}`, default: `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}` });
                void Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`));
              }}
            />
          ) : null}

          {/* The cost. */}
          <Section title={st("matchDetail.costTitle")} index={2}>
            <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.line }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Icon name="money" size={24} color={colors.accentText} weight="duotone" />
                <T style={{ fontFamily: fonts.score, fontSize: 32, lineHeight: 38 }}>{m.price_per_player > 0 ? formatPrice(m.price_per_player, m.currency) : st("match.free")}</T>
                {m.price_per_player > 0 ? <T muted>{st("match.perPlayer")}</T> : null}
                <View style={{ flex: 1 }} />
                {m.price_per_player > 0 ? <Chip text={m.cost_is_estimate ? st("matchDetail.estimate") : st("matchDetail.confirmedAmount")} tone={m.cost_is_estimate ? colors.warning : colors.success} dark /> : null}
              </View>
              {m.total_cost != null ? <Line text={st("matchDetail.totalCost", { amount: formatPrice(m.total_cost, m.currency), players: m.paying_players ?? m.total_players })} /> : null}
              <Line text={st(`matchDetail.collector.${m.payment_collector}`)} />
              {m.payment_notes ? <Line text={m.payment_notes} /> : null}
              <Line text={st("matchDetail.leavePolicy", { hours: m.leave_deadline_hours })} />
              <Line text={st("matchDetail.noOnlinePayment")} />
            </View>
          </Section>

          {m.description || m.rules ? (
            <Section title={st("matchDetail.about")} index={3}>
              <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.line }}>
                {m.description ? <T selectable>{m.description}</T> : null}
                {m.rules ? (
                  <>
                    <T weight="bold">{st("matchDetail.rules")}</T>
                    <T muted selectable>{m.rules}</T>
                  </>
                ) : null}
              </View>
            </Section>
          ) : null}

          {Object.keys(m.positions_needed ?? {}).length ? (
            <Section title={st("matchDetail.positionsNeeded")} index={4}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {Object.entries(m.positions_needed).map(([p, n]) => (
                  <View key={p} style={{ backgroundColor: `${colors.info}1c`, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>
                    <T weight="bold" style={{ color: colors.info }}>{st(`enums.position.${p}`)} × {n}</T>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          {/* The result. */}
          {started || result ? (
            <Section title={st("result.title")} index={5}>
              <View style={{ borderRadius: 24, overflow: "hidden" }}>
                <LinearGradient colors={["#0f3a1f", "#06120b"]} style={{ padding: 18, gap: 12 }}>
                  {result ? (
                    <>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 }}>
                        <T weight="bold" style={{ color: "rgba(255,255,255,0.8)", flex: 1, textAlign: "center" }} numberOfLines={2}>{homeLabel}</T>
                        <T style={{ fontFamily: fonts.score, color: "#fff", fontSize: 58, lineHeight: 64, direction: "ltr" }}>{result.home_score} – {result.away_score}</T>
                        <T weight="bold" style={{ color: "rgba(255,255,255,0.8)", flex: 1, textAlign: "center" }} numberOfLines={2}>{awayLabel}</T>
                      </View>
                      <View style={{ alignSelf: "center" }}>
                        <Chip text={st(`result.status.${result.status}`)} tone={result.status === "confirmed" ? colors.accent : result.status === "disputed" ? colors.danger : colors.warning} />
                      </View>
                      {result.status === "reported" ? <T style={{ color: "rgba(255,255,255,0.65)", textAlign: "center", fontSize: 13 }}>{m.match_type === "team_vs_team" ? st("result.awaitingOpponent") : st("result.organizerReported")}</T> : null}
                      {result.status === "disputed" && result.dispute_reason ? <T style={{ color: colors.danger, textAlign: "center" }}>{result.dispute_reason}</T> : null}
                    </>
                  ) : (
                    <T style={{ color: "rgba(255,255,255,0.75)", textAlign: "center" }}>{st("result.none")}</T>
                  )}
                  {events.length ? (
                    <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)", paddingTop: 10 }}>
                      {Object.entries(
                        events.filter((e) => e.event_type === "goal").reduce<Record<string, { name: string; n: number }>>((acc, e) => {
                          acc[e.user_id] = { name: e.profile?.display_name ?? "?", n: (acc[e.user_id]?.n ?? 0) + 1 };
                          return acc;
                        }, {}),
                      ).map(([uid, g]) => (
                        <View key={uid} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Icon name="match" size={14} color={colors.accent} weight="fill" />
                          <T style={{ color: "#fff" }}>{g.name}{g.n > 1 ? ` × ${g.n}` : ""}</T>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </LinearGradient>
              </View>
              {m.match_type === "team_vs_team" && result?.status === "reported" && mySide && mySide !== result.reported_side ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <SmallButton icon="check" label={st("result.confirm")} tone="accent" onPress={() => void act("confirm-result", () => matchActions.respondResult(m.id, true), "saved")} />
                  <SmallButton icon="warning" label={st("result.dispute")} tone="danger" onPress={() => setDisputing(true)} />
                </View>
              ) : null}
              {isOrganizer && started && m.status !== "cancelled" ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <SmallButton icon="ranking" label={result ? st("result.correct") : st("result.report")} tone="accent" onPress={() => setScoreSheet(true)} />
                  {me === m.organizer_id && m.status === "completed" && confirmed.length ? <SmallButton icon="medal" label={st("result.saveEvents")} onPress={() => setEventsSheet(true)} /> : null}
                </View>
              ) : null}
            </Section>
          ) : null}

          {/* The players. */}
          <Section title={st("matchDetail.roster", { count: m.confirmed_count + m.reserved_spots, total: m.total_players })} index={6}>
            {m.reserved_spots > 0 ? <T muted style={{ fontSize: 13 }}>{st("matchDetail.reservedNote", { count: m.reserved_spots })}</T> : null}
            {isOrganizer && pending.length ? (
              <View style={{ gap: 8 }}>
                <T weight="bold">{st("roster.pending", { count: pending.length })}</T>
                {pending.map((r) => (
                  <View key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 18, padding: 10 }}>
                    <PlayerRow row={r} onPress={() => router.push(`/player/${r.user_id}`)} />
                    <SmallButton icon="check" label={st("roster.approve")} tone="accent" onPress={() => void act(`ok-${r.id}`, () => matchActions.decide(r.id, true), "match_confirmed")} />
                    <SmallButton icon="close" label={st("roster.reject")} onPress={() => void act(`no-${r.id}`, () => matchActions.decide(r.id, false), "match_rejected")} />
                  </View>
                ))}
              </View>
            ) : null}
            <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
              {confirmed.length === 0 ? <T muted style={{ padding: 16 }}>{st("roster.empty")}</T> : null}
              {confirmed.map((r, i) => (
                <Tap
                  key={r.id}
                  onPress={() => (isOrganizer ? setPlayer(r) : router.push(`/player/${r.user_id}`))}
                  depth={0.99}
                  accessibilityRole="button"
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}
                >
                  <Avatar uri={publicUrl("avatars", r.profile?.avatar_path)} name={r.profile?.display_name ?? "?"} size={42} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <T weight="semibold">{r.profile?.display_name ?? st("messages.deletedUser")}</T>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                      {r.user_id === m.organizer_id ? <Badge text={st("roster.organizer")} tone={colors.accentText} /> : null}
                      {r.position ? <Badge text={st(`enums.position.${r.position}`)} /> : null}
                      {r.team_side ? <Badge text={st(`roster.side.${r.team_side}`)} tone={colors.info} /> : null}
                      {r.promoted_from_waitlist ? <Badge text={st("roster.fromWaitlist")} tone={colors.warning} /> : null}
                      {isOrganizer && r.payment_status !== "unpaid" ? <Badge text={st(`roster.payment.${r.payment_status}`)} tone={colors.success} /> : null}
                      {r.attendance ? <Badge text={st(`roster.attendance.${r.attendance}`)} tone={r.attendance === "no_show" ? colors.danger : undefined} /> : null}
                    </View>
                  </View>
                  <Icon name={isOrganizer ? "sliders" : "forward"} size={18} color={colors.faint} />
                </Tap>
              ))}
            </View>
            {isOrganizer && waitlist.length ? (
              <View style={{ gap: 6 }}>
                <T weight="bold">{st("roster.waitlist", { count: waitlist.length })}</T>
                {waitlist.map((w, i) => (
                  <Tap key={w.id} onPress={() => router.push(`/player/${w.user_id}`)} style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 }}>
                    <T style={{ fontFamily: fonts.score, fontSize: 18, color: colors.muted, width: 20 }}>{i + 1}</T>
                    <Avatar uri={publicUrl("avatars", w.profile?.avatar_path)} name={w.profile?.display_name ?? "?"} size={30} />
                    <T>{w.profile?.display_name}</T>
                  </Tap>
                ))}
                <T muted style={{ fontSize: 12 }}>{st("roster.waitlistPolicy")}</T>
              </View>
            ) : null}
          </Section>

          {/* More. */}
          <Rise index={7} style={{ gap: 10 }}>
            {page.conversationId && !isIn ? <WideButton icon="messages" label={st("matchDetail.chat")} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: page.conversationId!, title: m.title } })} /> : null}
            {canReview ? <WideButton icon="star" label={st("matchDetail.review")} onPress={() => router.push(`/match-review/${m.id}`)} /> : null}
          </Rise>

          {isOrganizer ? (
            <Section title={st("organizer.title")} index={8}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {active && !started ? <SmallButton icon="doc" label={st("organizer.edit")} onPress={() => router.push(`/match-edit/${m.id}`)} /> : null}
                {m.status === "draft" ? <SmallButton icon="recruit" label={st("organizer.publish")} tone="accent" onPress={() => void lifecycle("publish_match")} /> : null}
                {(m.status === "open" || m.status === "full") && !started ? <SmallButton icon="verified" label={st("organizer.confirm")} onPress={() => void lifecycle("confirm_match")} /> : null}
                {["open", "full", "confirmed"].includes(m.status) && Date.parse(m.starts_at) - Date.now() < 30 * 60_000 ? <SmallButton icon="play" label={st("organizer.start")} onPress={() => void lifecycle("start_match")} /> : null}
                {active && started && m.status !== "draft" ? <SmallButton icon="flag" label={st("organizer.complete")} onPress={() => void lifecycle("complete_match")} /> : null}
                {active && !started && m.venue_id && m.booking_status !== "confirmed" && m.booking_status !== "requested" ? <SmallButton icon="calendarAdd" label={st("organizer.bookVenue")} onPress={() => router.push({ pathname: "/book/[venue]", params: { venue: m.venue_id!, match: m.id } })} /> : null}
                {active ? <SmallButton icon="block" label={st("organizer.cancel")} tone="danger" onPress={() => setCancelling(true)} /> : null}
              </View>
              {active && !started ? <InviteBox matchId={m.id} exclude={new Set([...roster.map((r) => r.user_id), m.organizer_id, ...invitations.map((i) => i.invitee?.id ?? "")])} onInvite={(uid) => void act("invite", () => matchActions.invite(m.id, uid), "invitation_sent")} /> : null}
              {active && invitations.length ? (
                <View style={{ gap: 6 }}>
                  <T muted>{st("organizer.pendingInvitations")}</T>
                  {invitations.map((i) => (
                    <View key={i.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <Avatar uri={publicUrl("avatars", i.invitee?.avatar_path)} name={i.invitee?.display_name ?? "?"} size={30} />
                      <T style={{ flex: 1 }}>{i.invitee?.display_name}</T>
                      <SmallButton icon="close" label={st("organizer.revoke")} onPress={() => void act(`rv-${i.id}`, () => matchActions.revoke(i.id), "invitation_revoked")} />
                    </View>
                  ))}
                </View>
              ) : null}
            </Section>
          ) : (
            <ReportLink target="match" id={m.id} />
          )}
        </View>
      </Animated.ScrollView>

      {/* The main action, always at hand. */}
      {cta || ctaNote ? (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: insets.bottom + 10 }}>
          <Glass radius={28} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 10, paddingStart: 18 }}>
            <View style={{ flex: 1 }}>
              <T style={{ fontFamily: fonts.score, fontSize: 24, lineHeight: 28 }}>{m.price_per_player > 0 ? formatPrice(m.price_per_player, m.currency) : st("match.free")}</T>
              <T muted style={{ fontSize: 12 }}>{slots > 0 ? st("matchDetail.spotsOpen", { count: slots }) : st("matchDetail.noSpots")}</T>
            </View>
            {cta ? (
              <Tap
                onPress={cta.onPress}
                disabled={busy !== null}
                feedback="press"
                accessibilityRole="button"
                style={{ minHeight: 52, paddingHorizontal: 22, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: cta.tone === "ghost" ? colors.surface2 : colors.accent }}
              >
                <T weight="bold" style={{ color: cta.tone === "ghost" ? colors.ink : colors.accentInk, fontSize: 16 }}>{busy ? "…" : cta.label}</T>
              </Tap>
            ) : (
              <T muted style={{ flex: 1.4, fontSize: 13 }}>{ctaNote}</T>
            )}
          </Glass>
        </View>
      ) : null}

      {positionFor ? (
        <BottomSheet title={st("matchDetail.yourPosition")} onClose={() => setPositionFor(null)}>
          {(close) => (
            <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}>
              {positionFor !== "change" && m.price_per_player > 0 ? <T muted style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{st("matchDetail.costReminder")}</T> : null}
              {positionFor === "join" && slots === 0 ? <T muted style={{ paddingHorizontal: 12, paddingBottom: 8 }}>{st("matchDetail.waitlistExplain")}</T> : null}
              {[...(positionFor === "change" ? [] : [null]), ...POSITIONS].map((p) => (
                <Tap
                  key={p ?? "any"}
                  onPress={() => {
                    close();
                    const run =
                      positionFor === "join"
                        ? () => matchActions.join(m.id, p, slots === 0)
                        : positionFor === "accept"
                          ? () => matchActions.answerInvite(mine.invitationId!, true, p)
                          : () => matchActions.position(m.id, p!);
                    void act("join", run, positionFor === "change" ? "saved" : undefined);
                  }}
                  accessibilityRole="button"
                  style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 12, borderRadius: 16, backgroundColor: (mine.participant?.position ?? profile?.positions?.[0] ?? null) === p ? `${colors.accent}26` : "transparent" }}
                >
                  <Icon name={p === "goalkeeper" ? "shield" : p === "defender" ? "tactics" : p === "forward" ? "lightning" : p ? "run" : "players"} size={22} color={colors.accentText} weight="duotone" />
                  <T weight="semibold" style={{ fontSize: 16, flex: 1 }}>{p ? st(`enums.position.${p}`) : st("matchDetail.anyPosition")}</T>
                  <Icon name="forward" size={16} color={colors.faint} />
                </Tap>
              ))}
            </View>
          )}
        </BottomSheet>
      ) : null}

      {player ? <PlayerSheet row={player} started={started} teamMatch={m.match_type === "team_vs_team"} organizerId={m.organizer_id} onClose={() => setPlayer(null)} onSave={(d) => void act("details", () => matchActions.details(player.id, d), "saved")} onRemove={() => setRemoving(player)} onOpen={() => router.push(`/player/${player.user_id}`)} /> : null}
      {removing ? (
        <PromptSheet
          title={st("roster.removeTitle", { name: removing.profile?.display_name ?? "" })}
          label={st("roster.reason")}
          hint={st("roster.removeDescription")}
          maxLength={300}
          saveLabel={st("roster.remove")}
          onSave={(reason) => void act("remove", () => matchActions.remove(removing.id, reason), "participant_removed")}
          onClose={() => setRemoving(null)}
        />
      ) : null}
      {cancelling ? (
        <PromptSheet
          title={st("organizer.cancelTitle")}
          label={st("organizer.cancelReason")}
          hint={m.booking_status === "confirmed" ? st("organizer.cancelWithBooking") : st("organizer.cancelDescription")}
          maxLength={300}
          saveLabel={st("organizer.cancelConfirm")}
          onSave={(reason) => void lifecycle("cancel_match", reason)}
          onClose={() => setCancelling(false)}
        />
      ) : null}
      {disputing ? (
        <PromptSheet title={st("result.dispute")} label={st("result.disputeReason")} maxLength={300} saveLabel={st("result.dispute")} onSave={(reason) => reason && void act("dispute", () => matchActions.respondResult(m.id, false, reason), "saved")} onClose={() => setDisputing(false)} />
      ) : null}
      {scoreSheet ? <ScoreSheet home={homeLabel} away={awayLabel} initial={result} onClose={() => setScoreSheet(false)} onSave={(h, a) => void act("score", () => matchActions.reportResult(m.id, h, a), "result_reported")} /> : null}
      {eventsSheet ? (
        <EventsSheet
          players={confirmed.map((r) => ({ user_id: r.user_id, name: r.profile?.display_name ?? "?" }))}
          events={events}
          onClose={() => setEventsSheet(false)}
          onSave={(list) => void act("events", () => matchActions.setEvents(m.id, list), "events_saved")}
        />
      ) : null}
      {celebrate ? <Celebrate title={st("matchDetail.youreIn")} body={st("success.match_joined")} onDone={() => setCelebrate(false)} /> : null}
    </View>
  );
}

function Chip({ text, tone, dark }: { text: string; tone?: string; dark?: boolean }) {
  return (
    <View style={{ backgroundColor: tone ? `${tone}26` : dark ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
      <T weight="bold" style={{ color: tone ?? (dark ? undefined : "#fff"), fontSize: 12 }}>{text}</T>
    </View>
  );
}

function Badge({ text, tone }: { text: string; tone?: string }) {
  const colors = useColors();
  return (
    <View style={{ backgroundColor: tone ? `${tone}1f` : colors.surface3, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
      <T weight="semibold" style={{ color: tone ?? colors.muted, fontSize: 11 }}>{text}</T>
    </View>
  );
}

function Line({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.faint, marginTop: 10 }} />
      <T muted style={{ flex: 1, fontSize: 14 }}>{text}</T>
    </View>
  );
}

function Fact({ icon, label, value, sub, onPress, wide, tone }: { icon: IconName; label: string; value: string; sub?: string; onPress?: () => void; wide?: boolean; tone?: string }) {
  const colors = useColors();
  const body = (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={icon} size={18} color={colors.accentText} weight="duotone" />
        <T muted style={{ fontSize: 12 }}>{label}</T>
      </View>
      <T weight="bold" style={{ color: tone ?? colors.ink }}>{value}</T>
      {sub ? <T muted style={{ fontSize: 12 }}>{sub}</T> : null}
    </View>
  );
  const style = { flexBasis: wide ? "100%" : "47%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: 20, padding: 14, borderWidth: 1, borderColor: colors.line } as const;
  return onPress ? (
    <Tap onPress={onPress} accessibilityRole="link" style={style}>
      {body}
    </Tap>
  ) : (
    <View style={style}>{body}</View>
  );
}

function Section({ title, index, children }: { title: string; index: number; children: React.ReactNode }) {
  return (
    <Rise index={index} style={{ gap: 10 }}>
      <T weight="bold" style={{ fontSize: 19 }} accessibilityRole="header">{title}</T>
      {children}
    </Rise>
  );
}

function SmallButton({ icon, label, onPress, tone }: { icon: IconName; label: string; onPress: () => void; tone?: "accent" | "danger" }) {
  const colors = useColors();
  const bg = tone === "accent" ? colors.accent : tone === "danger" ? `${colors.danger}16` : colors.surface2;
  const ink = tone === "accent" ? colors.accentInk : tone === "danger" ? colors.danger : colors.ink;
  return (
    <Tap onPress={onPress} depth={0.95} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: bg, borderRadius: 999, paddingHorizontal: 14, minHeight: 40 }}>
      <Icon name={icon} size={16} color={ink} weight="bold" />
      <T weight="bold" style={{ color: ink, fontSize: 13 }}>{label}</T>
    </Tap>
  );
}

function WideButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}>
      <Icon name={icon} size={20} color={colors.accentText} weight="duotone" />
      <T weight="bold">{label}</T>
    </Tap>
  );
}

function PlayerRow({ row, onPress }: { row: RosterRow; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityRole="link" style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Avatar uri={publicUrl("avatars", row.profile?.avatar_path)} name={row.profile?.display_name ?? "?"} size={36} />
      <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{row.profile?.display_name}</T>
    </Tap>
  );
}

/** The organizer's sheet for one player: side, payment, attendance, removing. */
function PlayerSheet({ row, started, teamMatch, organizerId, onClose, onSave, onRemove, onOpen }: { row: RosterRow; started: boolean; teamMatch: boolean; organizerId: string; onClose: () => void; onSave: (d: { team_side?: string; payment_status?: string; attendance?: string }) => void; onRemove: () => void; onOpen: () => void }) {
  const colors = useColors();
  const [side, setSide] = useState(row.team_side ?? "");
  const [payment, setPayment] = useState(row.payment_status);
  const [attendance, setAttendance] = useState(row.attendance ?? "");
  return (
    <BottomSheet title={row.profile?.display_name ?? ""} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 14, paddingBottom: 8 }}>
          <Tap onPress={() => { close(); setTimeout(onOpen, 260); }} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <T weight="semibold" style={{ color: colors.accentText }}>صفحة اللاعب</T>
            <Icon name="forward" size={14} color={colors.accentText} />
          </Tap>
          {!teamMatch ? (
            <>
              <T weight="bold">{st("roster.sideLabel")}</T>
              <Select title={st("roster.sideLabel")} options={[{ value: "", label: "—" }, { value: "home", label: st("roster.side.home") }, { value: "away", label: st("roster.side.away") }]} value={side} onChange={(v) => setSide(v as string)} />
            </>
          ) : null}
          <T weight="bold">{st("roster.paymentLabel")}</T>
          <Select title={st("roster.paymentLabel")} options={["unpaid", "paid", "waived"].map((p) => ({ value: p, label: st(`roster.payment.${p}`) }))} value={payment} onChange={(v) => setPayment(v as string)} />
          {started ? (
            <>
              <T weight="bold">{st("roster.attendanceLabel")}</T>
              <Select title={st("roster.attendanceLabel")} options={[{ value: "", label: "—" }, ...["attended", "no_show", "excused"].map((a) => ({ value: a, label: st(`roster.attendance.${a}`) }))]} value={attendance} onChange={(v) => setAttendance(v as string)} />
            </>
          ) : null}
          <Tap
            onPress={() => {
              onSave({ team_side: teamMatch ? undefined : side || undefined, payment_status: payment, attendance: started ? attendance || undefined : undefined });
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("roster.update")}</T>
          </Tap>
          {!started && row.user_id !== organizerId ? (
            <Tap onPress={() => { close(); setTimeout(onRemove, 260); }} accessibilityRole="button" style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}>
              <T weight="bold" style={{ color: colors.danger }}>{st("roster.remove")}</T>
            </Tap>
          ) : null}
        </View>
      )}
    </BottomSheet>
  );
}

function Stepper({ value, onChange, label, max = 99, light }: { value: number; onChange: (v: number) => void; label: string; max?: number; light?: boolean }) {
  const colors = useColors();
  const btn = { width: 40, height: 40, borderRadius: 20, backgroundColor: light ? colors.surface2 : "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" } as const;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }} accessibilityLabel={`${label}: ${value}`}>
      <Tap onPress={() => onChange(Math.max(0, value - 1))} accessibilityRole="button" accessibilityLabel={`${label} −`} style={btn}>
        <T weight="bold" style={{ fontSize: 22, lineHeight: 26, color: light ? colors.ink : "#fff" }}>−</T>
      </Tap>
      <T style={{ fontFamily: fonts.score, fontSize: light ? 26 : 48, lineHeight: light ? 30 : 54, minWidth: light ? 28 : 56, textAlign: "center", color: light ? colors.ink : "#fff" }}>{value}</T>
      <Tap onPress={() => onChange(Math.min(max, value + 1))} accessibilityRole="button" accessibilityLabel={`${label} +`} style={btn}>
        <T weight="bold" style={{ fontSize: 22, lineHeight: 26, color: light ? colors.ink : "#fff" }}>+</T>
      </Tap>
    </View>
  );
}

/** Recording or correcting the score. */
function ScoreSheet({ home, away, initial, onClose, onSave }: { home: string; away: string; initial: { home_score: number; away_score: number } | null; onClose: () => void; onSave: (h: number, a: number) => void }) {
  const colors = useColors();
  const [h, setH] = useState(initial?.home_score ?? 0);
  const [a, setA] = useState(initial?.away_score ?? 0);
  return (
    <BottomSheet title={initial ? st("result.correct") : st("result.report")} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 16, paddingBottom: 8 }}>
          <View style={{ borderRadius: 24, overflow: "hidden" }}>
            <LinearGradient colors={["#0f3a1f", "#06120b"]} style={{ padding: 18, gap: 18 }}>
              {[
                { label: home, v: h, set: setH },
                { label: away, v: a, set: setA },
              ].map((s) => (
                <View key={s.label} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <T weight="bold" style={{ color: "#fff", flex: 1 }} numberOfLines={1}>{s.label}</T>
                  <Stepper value={s.v} onChange={s.set} label={s.label} />
                </View>
              ))}
            </LinearGradient>
          </View>
          <Tap onPress={() => { onSave(h, a); close(); }} feedback="press" accessibilityRole="button" style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
            <T weight="bold" style={{ color: colors.accentInk }}>{st("result.save")}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}

/** Goals, assists and clean sheets for each player (the organizer, after the match). */
function EventsSheet({ players, events, onClose, onSave }: { players: { user_id: string; name: string }[]; events: { user_id: string; event_type: string }[]; onClose: () => void; onSave: (list: { user_id: string; event_type: string }[]) => void }) {
  const colors = useColors();
  const TYPES = [
    { type: "goal", label: st("result.goals") },
    { type: "assist", label: st("result.assists") },
    { type: "clean_sheet", label: st("result.cleanSheets") },
  ] as const;
  const [counts, setCounts] = useState<Record<string, number>>(() => {
    const c: Record<string, number> = {};
    for (const e of events) c[`${e.event_type}:${e.user_id}`] = (c[`${e.event_type}:${e.user_id}`] ?? 0) + 1;
    return c;
  });
  const [type, setType] = useState<string>("goal");
  return (
    <BottomSheet title={st("result.events")} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8, maxHeight: 560 }}>
          <View style={{ flexDirection: "row", gap: 6, backgroundColor: colors.surface2, borderRadius: 16, padding: 4 }}>
            {TYPES.map((t) => (
              <Tap key={t.type} onPress={() => setType(t.type)} accessibilityRole="radio" accessibilityState={{ checked: type === t.type }} style={{ flex: 1, minHeight: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: type === t.type ? colors.surface : "transparent" }}>
                <T weight="bold" style={{ fontSize: 13 }}>{t.label}</T>
              </Tap>
            ))}
          </View>
          <Animated.ScrollView style={{ maxHeight: 380 }}>
            {players.map((p) => (
              <View key={p.user_id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{p.name}</T>
                <Stepper light max={20} label={p.name} value={counts[`${type}:${p.user_id}`] ?? 0} onChange={(v) => setCounts((c) => ({ ...c, [`${type}:${p.user_id}`]: v }))} />
              </View>
            ))}
          </Animated.ScrollView>
          <Tap
            onPress={() => {
              const list: { user_id: string; event_type: string }[] = [];
              for (const [key, n] of Object.entries(counts)) {
                const [event_type, user_id] = key.split(":");
                for (let i = 0; i < n; i++) list.push({ user_id, event_type });
              }
              onSave(list);
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("result.saveEvents")}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}

/** Inviting members by name (the site's organizer search). */
function InviteBox({ matchId, exclude, onInvite }: { matchId: string; exclude: Set<string>; onInvite: (userId: string) => void }) {
  const colors = useColors();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; display_name: string; avatar_path: string | null }[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const search = async () => {
    if (q.trim().length < 2) return;
    setFound(await searchInvitees(q.trim(), exclude));
  };
  return (
    <View style={{ gap: 10, backgroundColor: colors.surface, borderRadius: 22, padding: 14, borderWidth: 1, borderColor: colors.line }} key={matchId}>
      <T weight="bold">{st("organizer.invite")}</T>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 12 }}>
          <Icon name="search" size={18} color={colors.muted} />
          <TextInput value={q} onChangeText={setQ} onSubmitEditing={() => void search()} returnKeyType="search" placeholder={st("organizer.searchPlayers")} placeholderTextColor={colors.faint} accessibilityLabel={st("organizer.searchPlayers")} style={{ flex: 1, minHeight: 44, color: colors.ink, fontFamily: fonts.regular, fontSize: 15, textAlign: "left" }} />
        </View>
        <Tap onPress={() => void search()} accessibilityRole="button" style={{ backgroundColor: colors.ink, borderRadius: 14, paddingHorizontal: 16, justifyContent: "center" }}>
          <T weight="bold" style={{ color: colors.bg }}>{st("organizer.search")}</T>
        </Tap>
      </View>
      {found && found.length === 0 ? <T muted>{st("organizer.noPlayersFound")}</T> : null}
      {(found ?? []).map((p) => (
        <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Avatar uri={publicUrl("avatars", p.avatar_path)} name={p.display_name} size={34} />
          <T style={{ flex: 1 }}>{p.display_name}</T>
          <Tap
            disabled={sent.has(p.id)}
            onPress={() => {
              setSent((s) => new Set(s).add(p.id));
              onInvite(p.id);
            }}
            accessibilityRole="button"
            style={{ backgroundColor: sent.has(p.id) ? colors.surface2 : colors.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 }}
          >
            <T weight="bold" style={{ color: sent.has(p.id) ? colors.muted : colors.accentInk, fontSize: 13 }}>{sent.has(p.id) ? "✓" : st("organizer.sendInvite")}</T>
          </Tap>
        </View>
      ))}
    </View>
  );
}

