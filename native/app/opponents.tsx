import { useCallback, useMemo, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { dbCode, errorText } from "../src/lib/errors";
import { clock, comingDays, formatDateTime, formatPrice } from "../src/lib/format";
import { formatLabel } from "../src/lib/matches";
import { areas as loadAreas, type Area } from "../src/lib/reference";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { EmptyState, Panel, SmallButton, Tag, WideButton } from "../src/ui/bits";
import { Choice } from "../src/ui/choice";
import { FormRow, Input } from "../src/ui/form";
import { Icon } from "../src/ui/icons";
import { Notice, T } from "../src/ui/kit";
import { haptic, Rise, Tap } from "../src/ui/motion";
import { BottomSheet, Select } from "../src/ui/select";
import { SkeletonList } from "../src/ui/skeleton";
import { useColors } from "../src/ui/theme";

const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;
const TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

interface Team {
  id: string;
  name: string;
  city_id: string;
}
interface OpenRequest {
  id: string;
  team_id: string;
  format: string;
  earliest_start: string;
  latest_start: string;
  area_ids: string[];
  skill_level: string | null;
  venue_note: string | null;
  cost_per_team: number | null;
  currency: string;
  rules: string | null;
  notes: string | null;
  status: string;
  match_id: string | null;
  team: { id: string; name: string; skill_level?: string | null } | null;
  venue: { id: string; name: string } | null;
}
interface Challenge {
  id: string;
  status: string;
  proposed_starts_at: string;
  duration_minutes: number;
  format: string;
  message: string | null;
  match_id: string | null;
  challenger: { id: string; name: string } | null;
  target: { id: string; name: string } | null;
}
type Tab = "open" | "incoming" | "outgoing" | "mine";

/**
 * Team against team (the site's /opponents): teams looking for a match,
 * challenges received and sent (accepting one schedules the match), the
 * member's teams' own requests, and challenging a team directly. Only
 * captains and managers act; the database checks each step.
 */
export default function Opponents() {
  const colors = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ team?: string; target?: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [open, setOpen] = useState<OpenRequest[]>([]);
  const [mine, setMine] = useState<OpenRequest[]>([]);
  const [incoming, setIncoming] = useState<Challenge[]>([]);
  const [outgoing, setOutgoing] = useState<Challenge[]>([]);
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [convs, setConvs] = useState<Map<string, string>>(new Map());
  const [areaList, setAreaList] = useState<Area[]>([]);
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const [tab, setTab] = useState<Tab>("open");
  const [challenge, setChallenge] = useState<{ request?: OpenRequest; target?: { id: string; name: string } } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!me) return;
    const db = supabase();
    const { data: managed } = await db.from("team_members").select("team:teams(id, name, city_id, is_archived)").eq("user_id", me).in("role", ["captain", "manager"]);
    const list = ((managed ?? []) as unknown as { team: (Team & { is_archived: boolean }) | null }[]).flatMap((r) => (r.team && !r.team.is_archived ? [r.team] : []));
    const ids = list.map((t) => t.id);
    const CH = "*, challenger:teams!opponent_challenges_challenger_team_id_fkey(id, name), target:teams!opponent_challenges_target_team_id_fkey(id, name)";
    const [o, m, i, out, t, a, v] = await Promise.all([
      db.from("opponent_requests").select("*, team:teams(id, name, skill_level), venue:venues(id, name)").eq("status", "open").gt("latest_start", new Date().toISOString()).order("earliest_start").limit(40),
      ids.length ? db.from("opponent_requests").select("*, team:teams(id, name)").in("team_id", ids).order("created_at", { ascending: false }).limit(20) : Promise.resolve({ data: [] }),
      ids.length ? db.from("opponent_challenges").select(CH).in("target_team_id", ids).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
      ids.length ? db.from("opponent_challenges").select(CH).in("challenger_team_id", ids).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
      params.target && /^[0-9a-f-]{36}$/.test(params.target) ? db.from("teams").select("id, name").eq("id", params.target).maybeSingle() : Promise.resolve({ data: null }),
      loadAreas(),
      list[0] ? db.from("venues").select("id, name").eq("city_id", list[0].city_id).eq("is_hidden", false).order("name").limit(200) : Promise.resolve({ data: [] }),
    ]);
    const all = [...((i.data ?? []) as Challenge[]), ...((out.data ?? []) as Challenge[])].map((c) => c.id);
    if (all.length) {
      const { data: c } = await db.from("conversations").select("id, challenge_id").in("challenge_id", all);
      setConvs(new Map(((c ?? []) as { id: string; challenge_id: string }[]).map((x) => [x.challenge_id, x.id])));
    }
    setTeams(list);
    setOpen(((o.data ?? []) as OpenRequest[]).filter((r) => !ids.includes(r.team_id)));
    setMine((m.data ?? []) as OpenRequest[]);
    setIncoming((i.data ?? []) as Challenge[]);
    setOutgoing((out.data ?? []) as Challenge[]);
    setTarget((t.data as { id: string; name: string } | null) ?? null);
    setAreaList(a);
    setVenues((v.data ?? []) as { id: string; name: string }[]);
  }, [me, params.target]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act = async (run: () => PromiseLike<{ data?: unknown; error: { message?: string; code?: string } | null }>, success: string, then?: (data: unknown) => void) => {
    setNotice(null);
    const { data, error } = await run();
    if (error) return setNotice({ tone: "danger", text: errorText(dbCode(error)) });
    haptic.success();
    setNotice({ tone: "success", text: st(`success.${success}`) });
    then?.(data);
    await load();
  };

  if (teams === null) return <SkeletonList count={4} height={120} />;
  const counts = { open: open.length, incoming: incoming.filter((c) => c.status === "pending").length, outgoing: outgoing.length, mine: mine.length };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 16, paddingBottom: 60 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <T muted>{st("opponents.description")}</T>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {teams.length === 0 ? (
        <Panel>
          <T weight="bold">{st("opponents.needTeamTitle")}</T>
          <T muted>{st("opponents.needTeamBody")}</T>
          <SmallButton icon="add" label={st("opponents.createTeam")} tone="accent" onPress={() => router.push("/team-new")} />
        </Panel>
      ) : null}
      {target && teams.length ? (
        <Rise>
          <WideButton icon="challenge" label={st("opponents.directChallenge", { name: target.name })} primary onPress={() => setChallenge({ target })} />
        </Rise>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist">
        {(["open", "incoming", "outgoing", "mine"] as const)
          .filter((x) => x === "open" || teams.length)
          .map((x) => {
            const on = tab === x;
            const label = x === "open" ? st("opponents.openRequests") : x === "incoming" ? st("opponents.incoming") : x === "outgoing" ? st("opponents.outgoing") : st("opponents.myRequests");
            return (
              <Tap key={x} onPress={() => setTab(x)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
                <T weight="bold" style={{ color: on ? colors.bg : colors.ink }}>{label}</T>
                {counts[x] ? (
                  <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: on ? colors.accent : colors.surface3, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 }}>
                    <T weight="bold" style={{ fontSize: 11, lineHeight: 15, color: on ? colors.accentInk : colors.muted }}>{counts[x]}</T>
                  </View>
                ) : null}
              </Tap>
            );
          })}
      </ScrollView>

      {tab === "open" ? (
        open.length === 0 ? (
          <EmptyState icon="challenge" title={st("opponents.noOpenRequests")} body={st("opponents.noOpenRequestsBody")} />
        ) : (
          open.map((r, i) => (
            <Rise key={r.id} index={i}>
              <Panel>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Tap onPress={() => r.team && router.push(`/team/${r.team.id}`)} style={{ flex: 1 }}>
                    <T weight="bold" style={{ fontSize: 17 }}>{r.team?.name}</T>
                  </Tap>
                  <Tag text={formatLabel(r.format)} />
                  {r.team?.skill_level ? <Tag text={st(`enums.skill.${r.team.skill_level}`)} tone={colors.info} /> : null}
                </View>
                <Line icon="calendar" text={st("opponents.window", { from: formatDateTime(r.earliest_start), to: formatDateTime(r.latest_start) })} />
                {r.area_ids?.length ? <Line icon="venue" text={`${st("opponents.areas")}: ${r.area_ids.map((a) => areaList.find((x) => x.id === a)?.name_ar).filter(Boolean).join("، ")}`} /> : null}
                {r.venue ? <Line icon="map" text={`${st("opponents.venue")}: ${r.venue.name}`} /> : r.venue_note ? <Line icon="map" text={r.venue_note} /> : null}
                {r.cost_per_team != null ? <Line icon="money" text={st("opponents.costPerTeam", { amount: formatPrice(r.cost_per_team, r.currency) })} /> : null}
                {r.rules ? <T muted style={{ fontSize: 13 }}>{r.rules}</T> : null}
                {teams.length ? <SmallButton icon="challenge" label={st("opponents.challenge")} tone="accent" onPress={() => setChallenge({ request: r })} /> : null}
              </Panel>
            </Rise>
          ))
        )
      ) : null}

      {tab === "incoming" ? (
        incoming.length === 0 ? (
          <EmptyState icon="challenge" title={st("opponents.noIncoming")} />
        ) : (
          incoming.map((c, i) => (
            <Rise key={c.id} index={i}>
              <ChallengeCard c={c} conv={convs.get(c.id)}>
                {c.status === "pending" ? (
                  <>
                    <SmallButton icon="check" label={st("opponents.accept")} tone="accent" onPress={() => void act(() => supabase().rpc("respond_challenge", { p_challenge_id: c.id, p_accept: true }), "saved", (match) => match && router.push(`/match/${match as string}`))} />
                    <SmallButton icon="close" label={st("opponents.decline")} onPress={() => void act(() => supabase().rpc("respond_challenge", { p_challenge_id: c.id, p_accept: false }), "challenge_declined")} />
                  </>
                ) : null}
              </ChallengeCard>
            </Rise>
          ))
        )
      ) : null}

      {tab === "outgoing" ? (
        outgoing.length === 0 ? (
          <EmptyState icon="challenge" title={st("opponents.noOutgoing")} />
        ) : (
          outgoing.map((c, i) => (
            <Rise key={c.id} index={i}>
              <ChallengeCard c={c} conv={convs.get(c.id)}>
                {c.status === "pending" ? <SmallButton icon="close" label={st("opponents.withdraw")} onPress={() => void act(() => supabase().rpc("withdraw_challenge", { p_challenge_id: c.id }), "challenge_withdrawn")} /> : null}
              </ChallengeCard>
            </Rise>
          ))
        )
      ) : null}

      {tab === "mine" ? (
        <>
          <WideButton icon="recruit" label={st("opponents.publishRequest")} primary onPress={() => setPublishing(true)} />
          {mine.map((r, i) => (
            <Rise key={r.id} index={i}>
              <Panel style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <T weight="bold">{r.team?.name} · {formatLabel(r.format)}</T>
                  <T muted style={{ fontSize: 12 }}>{formatDateTime(r.earliest_start)}</T>
                </View>
                <Tag text={st(`opponents.requestStatus.${r.status}`)} tone={r.status === "open" ? colors.success : undefined} />
                {r.status === "open" ? <SmallButton icon="close" label={st("opponents.close")} onPress={() => void act(() => supabase().rpc("close_opponent_request", { p_request_id: r.id }), "opponent_request_closed")} /> : null}
                {r.match_id ? <SmallButton icon="match" label={st("opponents.viewMatch")} onPress={() => router.push(`/match/${r.match_id}`)} /> : null}
              </Panel>
            </Rise>
          ))}
        </>
      ) : null}

      {challenge ? (
        <ChallengeSheet
          teams={teams}
          preferred={params.team}
          venues={venues}
          request={challenge.request}
          target={challenge.target}
          onClose={() => setChallenge(null)}
          onSend={(args) => void act(() => supabase().rpc("send_challenge", args), "challenge_sent", () => setTab("outgoing"))}
        />
      ) : null}
      {publishing ? (
        <RequestSheet
          teams={teams}
          preferred={params.team}
          venues={venues}
          areas={areaList}
          onClose={() => setPublishing(false)}
          onPublish={(args) => void act(() => supabase().rpc("create_opponent_request", args), "opponent_request_published")}
        />
      ) : null}
    </ScrollView>
  );
}

function Line({ icon, text }: { icon: "calendar" | "venue" | "map" | "money"; text: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Icon name={icon} size={15} color={colors.muted} />
      <T muted style={{ fontSize: 13, flex: 1 }}>{text}</T>
    </View>
  );
}

function ChallengeCard({ c, conv, children }: { c: Challenge; conv?: string; children?: React.ReactNode }) {
  const colors = useColors();
  const router = useRouter();
  return (
    <Panel>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <T weight="bold" style={{ flex: 1 }}>{st("opponents.challengeFrom", { from: c.challenger?.name ?? "", to: c.target?.name ?? "" })}</T>
        <Tag text={st(`opponents.status.${c.status}`)} tone={c.status === "accepted" ? colors.success : c.status === "pending" ? colors.warning : undefined} />
      </View>
      <T muted style={{ fontSize: 13 }}>{formatDateTime(c.proposed_starts_at)} · {st("opponents.minutes", { count: c.duration_minutes })} · {formatLabel(c.format)}</T>
      {c.message ? <T style={{ fontSize: 14 }}>{c.message}</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {children}
        {c.match_id ? <SmallButton icon="match" label={st("opponents.viewMatch")} onPress={() => router.push(`/match/${c.match_id}`)} /> : null}
        {conv ? <SmallButton icon="messages" label={st("opponents.negotiate")} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: conv } })} /> : null}
      </View>
    </Panel>
  );
}

/** "YYYY-MM-DD" and "HH:MM" in Baghdad for a moment. */
const local = (iso: string) => {
  const d = new Date(Date.parse(iso) + 3 * 3_600_000).toISOString();
  return { day: d.slice(0, 10), time: d.slice(11, 16) };
};

function ChallengeSheet({ teams, preferred, venues, request, target, onClose, onSend }: { teams: Team[]; preferred?: string; venues: { id: string; name: string }[]; request?: OpenRequest; target?: { id: string; name: string }; onClose: () => void; onSend: (args: Record<string, unknown>) => void }) {
  const colors = useColors();
  const days = useMemo(() => comingDays(30), []);
  const start = request ? local(request.earliest_start) : { day: days[1].date, time: "20:00" };
  const [team, setTeam] = useState(teams.find((t) => t.id === preferred)?.id ?? teams[0]?.id ?? "");
  const [day, setDay] = useState(start.day);
  const [time, setTime] = useState(start.time);
  const [duration, setDuration] = useState("60");
  const [format, setFormat] = useState(request?.format ?? "5v5");
  const [venue, setVenue] = useState("");
  const [cost, setCost] = useState("");
  const [message, setMessage] = useState("");
  return (
    <BottomSheet title={target ? st("opponents.directChallenge", { name: target.name }) : `${st("opponents.challenge")} · ${request?.team?.name ?? ""}`} onClose={onClose}>
      {(close) => (
        <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentContainerStyle={{ paddingHorizontal: 20, gap: 14, paddingBottom: 10 }} keyboardShouldPersistTaps="handled">
          <FormRow label={st("opponents.yourTeam")}>
            <Choice options={teams.map((t) => ({ value: t.id, label: t.name }))} value={team} onChange={(v) => setTeam(v as string)} />
          </FormRow>
          {request ? <T muted style={{ fontSize: 13 }}>{st("opponents.window", { from: formatDateTime(request.earliest_start), to: formatDateTime(request.latest_start) })}</T> : null}
          <FormRow label={st("opponents.proposedStart")}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1.3 }}>
                <Select title="اليوم" options={days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))} value={day} onChange={(d) => setDay(d as string)} />
              </View>
              <View style={{ flex: 1 }}>
                <Select title="الساعة" options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={time} onChange={(t) => setTime(t as string)} />
              </View>
            </View>
          </FormRow>
          <FormRow label={st("opponents.duration")}>
            <Choice options={["60", "90", "120"].map((d) => ({ value: d, label: st("opponents.minutes", { count: Number(d) }) }))} value={duration} onChange={(d) => setDuration(d as string)} />
          </FormRow>
          {!request ? (
            <FormRow label={st("opponents.format")}>
              <Choice options={FORMATS.map((f) => ({ value: f, label: formatLabel(f) }))} value={format} onChange={(f) => setFormat(f as string)} />
            </FormRow>
          ) : null}
          <FormRow label={st("opponents.venue")}>
            <Select title={st("opponents.venue")} options={[{ value: "", label: st("opponents.noVenue") }, ...venues.map((v) => ({ value: v.id, label: v.name }))]} value={venue} onChange={(v) => setVenue(v as string)} />
          </FormRow>
          <FormRow label={st("opponents.costPerTeamLabel")} hint={st("opponents.currencyHint")}>
            <Input value={cost} onChangeText={(c) => setCost(c.replace(/[^\d]/g, ""))} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("opponents.costPerTeamLabel")} />
          </FormRow>
          <FormRow label={st("opponents.message")}>
            <Input value={message} onChangeText={setMessage} multiline maxLength={1000} accessibilityLabel={st("opponents.message")} />
          </FormRow>
          <Tap
            disabled={!team}
            onPress={() => {
              onSend({
                p_challenger_team_id: team,
                p_request_id: request?.id,
                p_target_team_id: target?.id,
                p_start_local: `${day} ${time}`,
                p_duration_minutes: Number(duration),
                p_format: request ? undefined : format,
                p_venue_id: venue || undefined,
                p_cost_per_team: cost ? Number(cost) : undefined,
                p_message: message.trim() || undefined,
              });
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("opponents.sendChallenge")}</T>
          </Tap>
        </ScrollView>
      )}
    </BottomSheet>
  );
}

function RequestSheet({ teams, preferred, venues, areas, onClose, onPublish }: { teams: Team[]; preferred?: string; venues: { id: string; name: string }[]; areas: Area[]; onClose: () => void; onPublish: (args: Record<string, unknown>) => void }) {
  const colors = useColors();
  const days = useMemo(() => comingDays(30), []);
  const [team, setTeam] = useState(teams.find((t) => t.id === preferred)?.id ?? teams[0]?.id ?? "");
  const [format, setFormat] = useState("5v5");
  const [from, setFrom] = useState({ day: days[1].date, time: "18:00" });
  const [to, setTo] = useState({ day: days[7].date, time: "23:00" });
  const [skill, setSkill] = useState("");
  const [cost, setCost] = useState("");
  const [venue, setVenue] = useState("");
  const [venueNote, setVenueNote] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [rules, setRules] = useState("");
  const city = teams.find((t) => t.id === team)?.city_id;
  return (
    <BottomSheet title={st("opponents.publishRequest")} onClose={onClose}>
      {(close) => (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 14, paddingBottom: 10 }} keyboardShouldPersistTaps="handled">
          <FormRow label={st("opponents.yourTeam")}>
            <Choice options={teams.map((t) => ({ value: t.id, label: t.name }))} value={team} onChange={(v) => setTeam(v as string)} />
          </FormRow>
          <FormRow label={st("opponents.format")}>
            <Choice options={FORMATS.map((f) => ({ value: f, label: formatLabel(f) }))} value={format} onChange={(f) => setFormat(f as string)} />
          </FormRow>
          {(
            [
              ["earliest", from, setFrom],
              ["latest", to, setTo],
            ] as const
          ).map(([key, val, setVal]) => (
            <FormRow key={key} label={st(`opponents.${key}`)}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1.3 }}>
                  <Select title={st(`opponents.${key}`)} options={days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))} value={val.day} onChange={(d) => setVal({ ...val, day: d as string })} />
                </View>
                <View style={{ flex: 1 }}>
                  <Select title="الساعة" options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={val.time} onChange={(t) => setVal({ ...val, time: t as string })} />
                </View>
              </View>
            </FormRow>
          ))}
          <FormRow label={st("opponents.skill")}>
            <Choice options={[{ value: "", label: st("opponents.anyLevel") }, ...SKILLS.map((s) => ({ value: s, label: st(`enums.skill.${s}`) }))]} value={skill} onChange={(s) => setSkill(s as string)} />
          </FormRow>
          <FormRow label={st("opponents.costPerTeamLabel")} hint={st("opponents.currencyHint")}>
            <Input value={cost} onChangeText={(c) => setCost(c.replace(/[^\d]/g, ""))} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("opponents.costPerTeamLabel")} />
          </FormRow>
          <FormRow label={st("opponents.venue")}>
            <Select title={st("opponents.venue")} options={[{ value: "", label: st("opponents.noVenue") }, ...venues.map((v) => ({ value: v.id, label: v.name }))]} value={venue} onChange={(v) => setVenue(v as string)} />
          </FormRow>
          <FormRow label={st("opponents.venueNote")}>
            <Input value={venueNote} onChangeText={setVenueNote} maxLength={300} accessibilityLabel={st("opponents.venueNote")} />
          </FormRow>
          <FormRow label={st("opponents.acceptableAreas")}>
            <Choice multiple title={st("opponents.acceptableAreas")} options={areas.filter((a) => a.city_id === city).map((a) => ({ value: a.id, label: a.name_ar }))} value={picked} onChange={(v) => setPicked(v as string[])} />
          </FormRow>
          <FormRow label={st("opponents.rules")}>
            <Input value={rules} onChangeText={setRules} multiline maxLength={1000} accessibilityLabel={st("opponents.rules")} />
          </FormRow>
          <Tap
            disabled={!team}
            onPress={() => {
              onPublish({
                p_team_id: team,
                p_earliest_local: `${from.day} ${from.time}`,
                p_latest_local: `${to.day} ${to.time}`,
                p_format: format,
                p_area_ids: picked,
                p_skill_level: skill || undefined,
                p_venue_id: venue || undefined,
                p_venue_note: venueNote.trim() || undefined,
                p_cost_per_team: cost ? Number(cost) : undefined,
                p_rules: rules.trim() || undefined,
              });
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("opponents.publish")}</T>
          </Tap>
        </ScrollView>
      )}
    </BottomSheet>
  );
}
