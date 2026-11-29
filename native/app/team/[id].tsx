import { useCallback, useState } from "react";
import { Alert, RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDay } from "../../src/lib/format";
import { formatLabel } from "../../src/lib/matches";
import { publicUrl } from "../../src/lib/supabase";
import { loadTeamPage, teamActions, teamRecord, type Recruitment } from "../../src/lib/teams";
import { st } from "../../src/lib/texts";
import { Panel, Section, SmallButton, Stat, Tag, WideButton } from "../../src/ui/bits";
import { Input } from "../../src/ui/form";
import { Icon } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { ReportLink } from "../../src/ui/report";
import { BottomSheet, Select } from "../../src/ui/select";
import { Skeleton } from "../../src/ui/skeleton";
import { TeamLogo } from "../../src/ui/team-card";
import { fonts, useColors } from "../../src/ui/theme";

const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;
type Page = Awaited<ReturnType<typeof loadTeamPage>>;

/**
 * A team (the site's /teams/[id]): its crest on the pitch, record, adverts
 * looking for players (apply from here), matches, members; asking to join,
 * the team chat, challenging it, leaving it, and its management for managers.
 */
export default function TeamScreen() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, profile } = useAuth();
  const me = session?.user.id ?? "";
  const [page, setPage] = useState<Page | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [applying, setApplying] = useState<{ recruitment?: Recruitment } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!me) return;
    const p = await loadTeamPage(id, me);
    setPage(p);
    if (p.team) navigation.setOptions({ title: p.team.name });
  }, [id, me, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act = async (run: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, success: string) => {
    setNotice(null);
    const { error } = await run();
    if (error) return setNotice({ tone: "danger", text: errorText(dbCode(error)) });
    haptic.success();
    setNotice({ tone: "success", text: st(`success.${success}`) });
    await load();
  };

  if (!page) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={220} radius={30} />
        <Skeleton height={100} radius={22} />
      </View>
    );
  }
  const { team, members, matches, recruitment, myRequestId, conversationId } = page;
  if (!team) return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg }}><T weight="bold">{st("errors.team_not_found")}</T></View>;
  const mine = members.find((m) => m.user_id === me);
  const isManager = mine?.role === "captain" || mine?.role === "manager";
  const record = teamRecord(team.id, matches);
  const canRequest = !mine && !myRequestId && team.visibility === "public" && team.join_policy === "request" && !team.is_archived;
  const place = [team.area?.name_ar, team.city?.name_ar].filter(Boolean).join("، ");

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 48 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <LinearGradient colors={["#06120b", "#0f3a1f"]} style={{ padding: 22, paddingTop: 26, alignItems: "center", gap: 8, borderBottomLeftRadius: 34, borderBottomRightRadius: 34 }}>
        <View style={{ position: "absolute", top: 20, width: 220, height: 220, borderRadius: 110, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.06)" }} />
        <Rise>
          <TeamLogo path={team.logo_path} name={team.name} size={104} />
        </Rise>
        <T weight="bold" style={{ color: "#fff", fontSize: 28, lineHeight: 42, textAlign: "center" }}>{team.name}</T>
        {place ? <T style={{ color: "rgba(255,255,255,0.7)" }}>{place}</T> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
          {team.preferred_format ? <Pill text={formatLabel(team.preferred_format)} /> : null}
          {team.preferred_formation ? <Pill text={team.preferred_formation} /> : null}
          {team.skill_level ? <Pill text={st(`enums.skill.${team.skill_level}`)} /> : null}
          <Pill text={st(`teamPage.visibility.${team.visibility}`)} />
          {team.home_venue ? <Pill text={st("teamPage.homeVenue", { name: team.home_venue.name })} lime onPress={() => router.push(`/venue/${team.home_venue!.id}`)} /> : null}
        </View>
      </LinearGradient>

      <View style={{ padding: 20, gap: 22 }}>
        {team.is_archived ? <Notice tone="warning">{st("teamPage.archived")}</Notice> : null}
        {team.is_hidden ? <Notice tone="warning">{`${st("teamPage.hidden")}: ${team.hidden_reason ?? ""}`}</Notice> : null}
        {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

        <Rise style={{ gap: 10 }}>
          {isManager ? <WideButton icon="settings" label={st("teamPage.manage")} primary onPress={() => router.push(`/team-manage/${team.id}`)} /> : null}
          <View style={{ flexDirection: "row", gap: 10 }}>
            {conversationId ? <View style={{ flex: 1 }}><WideButton icon="messages" label={st("teamPage.chat")} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: conversationId, title: team.name } })} /></View> : null}
            {!mine && !team.is_archived ? <View style={{ flex: 1 }}><WideButton icon="challenge" label={st("teamPage.challenge")} onPress={() => router.push({ pathname: "/opponents", params: { target: team.id } })} /></View> : null}
          </View>
          {canRequest ? <WideButton icon="userAdd" label={st("teamPage.requestToJoin")} primary onPress={() => setApplying({})} /> : null}
          {myRequestId ? (
            <Panel style={{ flexDirection: "row", alignItems: "center" }}>
              <T style={{ flex: 1 }}>{st("teamPage.requestPending")}</T>
              <SmallButton icon="close" label={st("teamPage.withdraw")} onPress={() => void act(() => teamActions.withdraw(myRequestId), "request_withdrawn")} />
            </Panel>
          ) : null}
        </Rise>

        {team.description ? <T muted style={{ fontSize: 15 }}>{team.description}</T> : null}

        <Section title={st("teamPage.record")} index={1}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Stat value={record.played} label={st("teamPage.played")} />
            <Stat value={record.won} label={st("teamPage.won")} />
            <Stat value={record.drawn} label={st("teamPage.drawn")} />
            <Stat value={record.lost} label={st("teamPage.lost")} />
          </View>
          <T muted style={{ fontSize: 12 }}>{st("teamPage.recordNote")}</T>
        </Section>

        {recruitment.length ? (
          <Section title={st("teamPage.recruiting")} index={2}>
            {recruitment.map((r) => (
              <Panel key={r.id}>
                <T weight="bold" style={{ fontSize: 16 }}>{r.title}</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {r.positions.length === 0 ? <Tag text={st("teamPage.anyPosition")} tone={colors.accentText} /> : r.positions.map((p) => <Tag key={p} text={st(`enums.position.${p}`)} tone={colors.accentText} />)}
                  <Tag text={st("teamPage.needed", { count: r.players_needed })} />
                </View>
                {r.description ? <T muted>{r.description}</T> : null}
                <T style={{ fontSize: 12, color: colors.faint }}>{st("teamPage.expires", { date: formatDay(r.expires_at) })}</T>
                {!mine && !myRequestId ? <SmallButton icon="userAdd" label={st("teamPage.apply")} tone="accent" onPress={() => setApplying({ recruitment: r })} /> : null}
              </Panel>
            ))}
          </Section>
        ) : null}

        <Section title={st("teamPage.members", { count: members.length })} index={3}>
          <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
            {members.map((m, i) => (
              <Tap key={m.user_id} onPress={() => router.push(`/player/${m.user_id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                <Avatar uri={publicUrl("avatars", m.profile?.avatar_path)} name={m.profile?.display_name ?? "?"} size={40} />
                <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{m.profile?.display_name}</T>
                {m.role !== "player" ? <Tag text={st(`teamPage.role.${m.role}`)} tone={colors.accentText} /> : null}
                {m.position ? <Tag text={st(`enums.position.${m.position}`)} /> : null}
              </Tap>
            ))}
          </View>
          {mine ? (
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Select
                title={st("teamPage.yourPosition")}
                placeholder={st("teamPage.yourPosition")}
                options={POSITIONS.map((p) => ({ value: p, label: st(`enums.position.${p}`) }))}
                value={mine.position}
                onChange={(p) => void act(() => teamActions.setMyPosition(team.id, p as string), "saved")}
              />
            </View>
          ) : null}
        </Section>

        <Section title={st("teamPage.matches")} index={4}>
          {matches.length === 0 ? (
            <T muted>{st("teamPage.noMatches")}</T>
          ) : (
            <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
              {matches.map((m, i) => {
                const r = Array.isArray(m.result) ? m.result[0] : m.result;
                return (
                  <Tap key={m.id} onPress={() => router.push(`/match/${m.id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                    <Icon name="match" size={18} color={colors.muted} />
                    <T style={{ flex: 1 }} numberOfLines={1}>{m.title}</T>
                    {r ? <T style={{ fontFamily: fonts.score, fontSize: 18 }}>{r.home_score}–{r.away_score}</T> : null}
                    <T muted style={{ fontSize: 12 }}>{formatDay(m.starts_at)}</T>
                  </Tap>
                );
              })}
            </View>
          )}
        </Section>

        {mine ? (
          <WideButton
            icon="signOut"
            label={st("teamPage.leave")}
            danger
            onPress={() =>
              Alert.alert(st("teamPage.leaveTitle"), mine.role === "captain" ? st("teamPage.leaveCaptain") : st("teamPage.leaveDescription"), [
                { text: st("messages.cancel"), style: "cancel" },
                { text: st("teamPage.leave"), style: "destructive", onPress: () => void act(() => teamActions.leave(team.id), "left_team") },
              ])
            }
          />
        ) : (
          <ReportLink target="team" id={team.id} />
        )}
      </View>

      {applying ? (
        <ApplySheet
          defaultPosition={applying.recruitment?.positions[0] ?? profile?.positions?.[0] ?? null}
          title={applying.recruitment ? applying.recruitment.title : st("teamPage.requestToJoin")}
          onClose={() => setApplying(null)}
          onSend={(position, message) => void act(() => teamActions.requestJoin(team.id, position, message, applying.recruitment?.id), "request_sent")}
        />
      ) : null}
    </ScrollView>
  );
}

function Pill({ text, lime, onPress }: { text: string; lime?: boolean; onPress?: () => void }) {
  const body = (
    <View style={{ backgroundColor: lime ? "rgba(184,242,63,0.18)" : "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
      <T weight="bold" style={{ color: lime ? "#b8f23f" : "#fff", fontSize: 12 }}>{text}</T>
    </View>
  );
  return onPress ? <Tap onPress={onPress} accessibilityRole="link">{body}</Tap> : body;
}

/** Asking to join: a position and a few words. */
function ApplySheet({ title, defaultPosition, onClose, onSend }: { title: string; defaultPosition: string | null; onClose: () => void; onSend: (position: string | null, message: string) => void }) {
  const colors = useColors();
  const [position, setPosition] = useState<string>(defaultPosition ?? "");
  const [message, setMessage] = useState("");
  return (
    <BottomSheet title={title} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8 }}>
          <T weight="bold">{st("teamPage.yourPosition")}</T>
          <Select title={st("teamPage.yourPosition")} options={[{ value: "", label: st("teamPage.anyPosition") }, ...POSITIONS.map((p) => ({ value: p, label: st(`enums.position.${p}`) }))]} value={position} onChange={(p) => setPosition(p as string)} />
          <T weight="bold">{st("teamPage.message")}</T>
          <Input value={message} onChangeText={setMessage} multiline maxLength={300} placeholder={st("teamPage.messagePlaceholder")} accessibilityLabel={st("teamPage.message")} />
          <Tap onPress={() => { onSend(position || null, message.trim()); close(); }} feedback="press" accessibilityRole="button" style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
            <T weight="bold" style={{ color: colors.accentInk }}>{st("teamPage.sendRequest")}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}
