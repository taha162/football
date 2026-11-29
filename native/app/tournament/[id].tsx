import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDateTime, formatDay, formatPrice } from "../../src/lib/format";
import { formatLabel } from "../../src/lib/matches";
import { loadTournament, tournamentActions, type Fixture } from "../../src/lib/tournaments";
import { st } from "../../src/lib/texts";
import { EmptyState, Panel, Section, SmallButton, Tag, WideButton } from "../../src/ui/bits";
import { FixtureList, StandingsTable } from "../../src/ui/fixtures";
import { Icon } from "../../src/ui/icons";
import { Notice, T } from "../../src/ui/kit";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { ReportLink } from "../../src/ui/report";
import { Select } from "../../src/ui/select";
import { Skeleton } from "../../src/ui/skeleton";
import { TeamLogo } from "../../src/ui/team-card";
import { useColors } from "../../src/ui/theme";

type Page = Awaited<ReturnType<typeof loadTournament>>;

/**
 * A tournament (the site's /tournaments/[id]): its plate, announcements,
 * standings by group, fixtures and results by round, what it's about, the
 * facts, registering one of the member's teams, and the teams in it.
 */
export default function TournamentScreen() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [page, setPage] = useState<Page | null>(null);
  const [team, setTeam] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!me) return;
    const p = await loadTournament(id, me);
    setPage(p);
    if (p.tournament) navigation.setOptions({ title: p.tournament.name });
  }, [id, me, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const act = async (run: () => PromiseLike<{ data?: unknown; error: { message?: string; code?: string } | null }>, success: string) => {
    setNotice(null);
    const { data, error } = await run();
    if (error) return setNotice({ tone: "danger", text: errorText(dbCode(error)) });
    haptic.success();
    const key = typeof data === "string" && /^[a-z_]+$/.test(data) ? `registration_${data}` : success;
    setNotice({ tone: "success", text: st(`success.${key}`) });
    await load();
  };

  if (!page) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={200} radius={30} />
        <Skeleton height={240} radius={22} />
      </View>
    );
  }
  const t = page.tournament;
  if (!t) return <EmptyState icon="trophy" title={st("errors.tournament_not_found")} />;
  const isOrganizer = me === t.organizer_id;
  const names = Object.fromEntries(page.teams.map((x) => [x.team_id, x.team?.name ?? "—"]));
  const approved = page.teams.filter((x) => x.status === "approved");
  const order = approved.map((x) => x.team_id);
  const rules = { win: t.points_win, draw: t.points_draw, loss: t.points_loss };
  const myIds = page.managed.map((x) => x.id);
  const registrable = page.managed.filter((x) => !page.teams.some((r) => r.team_id === x.id && ["pending", "approved", "waitlisted"].includes(r.status)));
  const myRegs = page.teams.filter((r) => myIds.includes(r.team_id) && ["pending", "approved", "waitlisted"].includes(r.status));
  const groupFixtures = page.fixtures.filter((f) => f.stage === "group");
  const groupLabels = [...new Set(approved.map((x) => x.group_label).filter(Boolean))].sort() as string[];
  const regOpen = t.status === "registration_open" && Date.parse(t.registration_deadline) > Date.now();
  const fixtureActions = {
    result: (f: Fixture, h: number, a: number, hp?: number, ap?: number) => void act(() => tournamentActions.result(f.id, h, a, hp, ap), "result_saved"),
    confirm: (f: Fixture) => void act(() => tournamentActions.confirm(f.id), "result_confirmed"),
    dispute: (f: Fixture, reason: string) => void act(() => tournamentActions.dispute(f.id, reason), "result_disputed"),
    schedule: (f: Fixture, when: string | null, note: string) => void act(() => tournamentActions.schedule(f.id, when, note), "saved"),
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 48 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <LinearGradient colors={["#2b1d05", "#5c3d07"]} style={{ padding: 22, alignItems: "center", gap: 8, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
        <Rise>
          <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: "rgba(255,206,84,0.16)", alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "rgba(255,206,84,0.4)" }}>
            <Icon name="trophy" size={52} color="#ffce54" weight="fill" />
          </View>
        </Rise>
        <T weight="bold" style={{ color: "#fff", fontSize: 26, lineHeight: 40, textAlign: "center" }}>{t.name}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
          <Tag text={st(`tournament.status.${t.status}`)} tone={regOpen ? "#b8f23f" : "#ffffff"} />
          <Tag text={formatLabel(t.format)} tone="#ffffff" />
          <Tag text={st(`tournament.structureShort.${t.tournament_format}`)} tone="#ffce54" />
        </View>
        <Tap onPress={() => router.push(`/player/${t.organizer_id}`)} accessibilityRole="link">
          <T style={{ color: "#ffffffbb" }}>{st("tournament.organizedBy")} <T weight="bold" style={{ color: "#fff" }}>{t.organizer?.display_name}</T></T>
        </Tap>
      </LinearGradient>

      <View style={{ padding: 20, gap: 22 }}>
        {t.is_hidden ? <Notice tone="warning">{`${st("tournament.hidden")}: ${t.hidden_reason ?? ""}`}</Notice> : null}
        {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {isOrganizer ? <View style={{ flex: 1 }}><WideButton icon="settings" label={st("tournament.manage")} primary onPress={() => router.push(`/tournament-manage/${t.id}`)} /></View> : null}
          {page.conversationId ? <View style={{ flex: 1 }}><WideButton icon="messages" label={st("tournament.chat")} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: page.conversationId!, title: t.name } })} /></View> : null}
        </View>

        {regOpen && registrable.length ? (
          <Rise>
            <Panel style={{ borderColor: `${colors.accent}88`, borderWidth: 1.5 }}>
              <T weight="bold" style={{ fontSize: 17 }}>{st("tournament.register")}</T>
              <Select title={st("tournament.chooseTeam")} placeholder={st("tournament.chooseTeam")} options={registrable.map((x) => ({ value: x.id, label: x.name }))} value={team ?? registrable[0].id} onChange={(v) => setTeam(v as string)} />
              <T muted style={{ fontSize: 12 }}>{st("tournament.minTeamSize", { count: t.min_team_size })}</T>
              <WideButton icon="flag" label={st("tournament.submitRegistration")} primary onPress={() => void act(() => tournamentActions.register(t.id, team ?? registrable[0].id), "registration_sent")} />
            </Panel>
          </Rise>
        ) : null}
        {regOpen && page.managed.length === 0 ? (
          <Panel style={{ flexDirection: "row", alignItems: "center" }}>
            <T style={{ flex: 1 }}>{st("tournament.needTeam")}</T>
            <SmallButton icon="add" label={st("tournament.createTeam")} tone="accent" onPress={() => router.push("/team-new")} />
          </Panel>
        ) : null}
        {myRegs.map((r) => (
          <Panel key={r.id} style={{ flexDirection: "row", alignItems: "center" }}>
            <T style={{ flex: 1 }}><T weight="bold">{r.team?.name}</T> — {st(`tournament.registration.${r.status}`)}</T>
            {["draft", "registration_open", "registration_closed"].includes(t.status) ? <SmallButton icon="close" label={st("tournament.withdraw")} onPress={() => void act(() => tournamentActions.withdraw(t.id, r.team_id), "registration_withdrawn")} /> : null}
          </Panel>
        ))}

        {page.announcements.length ? (
          <Section title={st("tournament.announcements")} index={1}>
            {page.announcements.map((a) => (
              <View key={a.id} style={{ backgroundColor: `${colors.accent}14`, borderRadius: 18, padding: 14, gap: 4, borderWidth: 1, borderColor: `${colors.accent}40` }}>
                <T weight="bold">{a.title}</T>
                <T muted>{a.body}</T>
                <T style={{ fontSize: 12, color: colors.faint }}>{formatDateTime(a.created_at)}</T>
              </View>
            ))}
          </Section>
        ) : null}

        {groupFixtures.length ? (
          <Section title={st("tournament.standings")} index={2}>
            {groupLabels.length ? (
              groupLabels.map((g) => (
                <View key={g} style={{ gap: 6 }}>
                  <T weight="bold" muted style={{ fontSize: 13 }}>{st("tournament.group", { group: g })}</T>
                  <StandingsTable teamIds={approved.filter((x) => x.group_label === g).map((x) => x.team_id)} fixtures={groupFixtures.filter((f) => f.group_label === g)} names={names} rules={rules} order={order} highlight={t.tournament_format === "groups_knockout" ? t.advance_per_group : 0} />
                </View>
              ))
            ) : (
              <StandingsTable teamIds={order} fixtures={groupFixtures} names={names} rules={rules} order={order} />
            )}
            <T muted style={{ fontSize: 12 }}>{st("tournament.tiebreakNote")}</T>
          </Section>
        ) : null}

        <Section title={st("tournament.fixtures")} index={3}>
          {page.fixtures.length === 0 ? <T muted>{st("tournament.noFixtures")}</T> : <FixtureList fixtures={page.fixtures} names={names} isOrganizer={isOrganizer} managedTeamIds={myIds} inProgress={t.status === "in_progress"} actions={fixtureActions} />}
        </Section>

        {t.description || t.eligibility || t.rules || t.prizes ? (
          <Section title={st("tournament.about")} index={4}>
            <Panel>
              {t.description ? <T>{t.description}</T> : null}
              {t.eligibility ? <><T weight="bold">{st("tournament.eligibility")}</T><T muted>{t.eligibility}</T></> : null}
              {t.rules ? <><T weight="bold">{st("tournament.rules")}</T><T muted>{t.rules}</T></> : null}
              {t.prizes ? <><T weight="bold">{st("tournament.prizes")}</T><T muted>{t.prizes}</T></> : null}
            </Panel>
          </Section>
        ) : null}

        <Section title={st("tournament.dates")} index={5}>
          <Panel style={{ gap: 12 }}>
            {[
              [st("tournament.city"), t.city?.name_ar ?? "—"],
              [st("tournament.dates"), `${formatDay(t.starts_on)} – ${formatDay(t.ends_on)}`],
              [st("tournament.deadline"), formatDateTime(t.registration_deadline)],
              [st("tournament.venue"), t.venue?.name ?? "—"],
              [st("tournament.capacityLabel"), st("tournament.teamsCount", { count: approved.length, capacity: t.team_capacity })],
              [st("tournament.entryFee"), t.entry_fee ? formatPrice(t.entry_fee, t.currency) : st("tournament.free")],
              [st("tournament.pointsLabel"), st("tournament.pointsValue", rules)],
            ].map(([k, v]) => (
              <View key={k} style={{ flexDirection: "row", gap: 10 }}>
                <T muted style={{ width: 120 }}>{k}</T>
                <T weight="semibold" style={{ flex: 1 }}>{v}</T>
              </View>
            ))}
            {t.entry_fee ? <T muted style={{ fontSize: 12 }}>{st("tournament.feeNote")}</T> : null}
          </Panel>
        </Section>

        <Section title={st("tournament.teams")} index={6}>
          {approved.length === 0 ? <T muted>{st("tournament.noTeams")}</T> : null}
          {approved.map((r) => (
            <Tap key={r.id} onPress={() => router.push(`/team/${r.team_id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surface, borderRadius: 18, padding: 10, borderWidth: 1, borderColor: colors.line }}>
              <TeamLogo path={r.team?.logo_path ?? null} name={r.team?.name ?? ""} size={36} />
              <T weight="semibold" style={{ flex: 1 }}>{r.team?.name}</T>
              {r.group_label ? <Tag text={st("tournament.group", { group: r.group_label })} /> : null}
            </Tap>
          ))}
        </Section>
        {!isOrganizer ? <ReportLink target="tournament" id={t.id} /> : null}
      </View>
    </ScrollView>
  );
}
