import { useCallback, useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { generateFixtures, loadTournament, tournamentActions, type Fixture } from "../../src/lib/tournaments";
import { st } from "../../src/lib/texts";
import { Panel, Section, SmallButton, Tag } from "../../src/ui/bits";
import { FixtureList } from "../../src/ui/fixtures";
import { FormRow, Input } from "../../src/ui/form";
import { Button, Notice, T } from "../../src/ui/kit";
import { haptic } from "../../src/ui/motion";
import { Skeleton } from "../../src/ui/skeleton";
import { TournamentForm } from "../../src/ui/tournament-form";
import { useColors } from "../../src/ui/theme";

type Page = Awaited<ReturnType<typeof loadTournament>>;

/** "YYYY-MM-DD HH:MM" in Baghdad for a moment. */
const localTime = (iso: string) => new Date(Date.parse(iso) + 3 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

/**
 * Running a tournament (the site's /tournaments/[id]/manage), its organizer
 * only: the stage it is at and the next step, registrations, fixtures and
 * results, announcements, and its settings while they can still change.
 */
export default function ManageTournament() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [page, setPage] = useState<Page | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [post, setPost] = useState({ title: "", body: "" });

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
  const act = async (run: () => PromiseLike<{ error: { message?: string; code?: string } | string | null } | { ok: true }>, success: string, after?: () => void) => {
    setNotice(null);
    setBusy(true);
    const res = await run();
    setBusy(false);
    const error = "error" in res ? res.error : null;
    if (error) return setNotice({ tone: "danger", text: errorText(typeof error === "string" ? error : dbCode(error)) });
    haptic.success();
    setNotice({ tone: "success", text: st(`success.${success}`) });
    after?.();
    await load();
  };

  if (!page?.tournament) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={140} radius={22} />
        <Skeleton height={240} radius={22} />
      </View>
    );
  }
  const t = page.tournament;
  // A screen guard only; every step is checked again by the database.
  if (t.organizer_id !== me) return <View style={{ flex: 1, padding: 24, backgroundColor: colors.bg }}><Notice tone="warning">{st("errors.forbidden")}</Notice></View>;
  const s = t.status;
  const names = Object.fromEntries(page.teams.map((x) => [x.team_id, x.team?.name ?? "—"]));
  const approved = page.teams.filter((x) => x.status === "approved").length;
  const groupDone = page.fixtures.some((f) => f.stage === "group") && page.fixtures.filter((f) => f.stage === "group").every((f) => f.status !== "scheduled");
  const canGenerate = (s === "registration_closed" && page.fixtures.length === 0) || (s === "in_progress" && t.tournament_format === "groups_knockout" && groupDone && !page.fixtures.some((f) => f.stage === "knockout"));
  const setStatus = (status: "registration_open" | "registration_closed" | "completed" | "cancelled") => void act(() => tournamentActions.status(t.id, status), "tournament_status_updated");
  const fixtureActions = {
    result: (f: Fixture, h: number, a: number, hp?: number, ap?: number) => void act(() => tournamentActions.result(f.id, h, a, hp, ap), "result_saved"),
    confirm: (f: Fixture) => void act(() => tournamentActions.confirm(f.id), "result_confirmed"),
    dispute: (f: Fixture, reason: string) => void act(() => tournamentActions.dispute(f.id, reason), "result_disputed"),
    schedule: (f: Fixture, when: string | null, note: string) => void act(() => tournamentActions.schedule(f.id, when, note), "saved"),
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 24, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <SmallButton icon="trophy" label={st("tournamentManage.viewPublic")} onPress={() => router.push(`/tournament/${t.id}`)} />

      <Section title={st("tournamentManage.lifecycle")}>
        <Panel>
          <Tag text={st(`tournament.status.${s}`)} tone={colors.accentText} />
          <T muted>{st(`tournamentManage.statusHelp.${s}`)}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {s === "draft" || s === "registration_closed" ? <SmallButton icon="flag" label={st("tournamentManage.openRegistration")} tone="accent" onPress={() => setStatus("registration_open")} /> : null}
            {s === "registration_open" ? <SmallButton icon="lock" label={st("tournamentManage.closeRegistration")} onPress={() => setStatus("registration_closed")} /> : null}
            {canGenerate ? <SmallButton icon="tactics" label={page.fixtures.length === 0 ? st("tournamentManage.generateFixtures", { count: approved }) : st("tournamentManage.generateKnockout")} tone="accent" onPress={() => void act(() => generateFixtures(t, page.teams, page.fixtures), "fixtures_generated")} /> : null}
            {s === "in_progress" ? <SmallButton icon="medal" label={st("tournamentManage.complete")} onPress={() => setStatus("completed")} /> : null}
            {!["completed", "cancelled"].includes(s) ? (
              <SmallButton
                icon="block"
                label={st("tournamentManage.cancel")}
                tone="danger"
                onPress={() =>
                  Alert.alert(st("tournamentManage.cancelTitle"), st("tournamentManage.cancelDescription"), [
                    { text: st("messages.cancel"), style: "cancel" },
                    { text: st("tournamentManage.cancel"), style: "destructive", onPress: () => setStatus("cancelled") },
                  ])
                }
              />
            ) : null}
          </View>
          {canGenerate ? <Notice tone="info">{st("tournamentManage.generateNote")}</Notice> : null}
        </Panel>
      </Section>

      <Section title={st("tournamentManage.registrations", { approved, capacity: t.team_capacity })}>
        {page.teams.length === 0 ? <T muted>{st("tournamentManage.noRegistrations")}</T> : null}
        {page.teams.map((r) => (
          <Panel key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <T weight="semibold" style={{ flex: 1, minWidth: 140 }} onPress={() => router.push(`/team/${r.team_id}`)}>{r.team?.name}</T>
            <Tag text={st(`tournament.registration.${r.status}`)} tone={r.status === "approved" ? colors.success : r.status === "pending" ? colors.warning : undefined} />
            {["pending", "waitlisted"].includes(r.status) && ["registration_open", "registration_closed"].includes(s) ? (
              <>
                <SmallButton icon="check" label={st("tournamentManage.approve")} tone="accent" onPress={() => void act(() => tournamentActions.decide(r.id, true), "saved")} />
                <SmallButton icon="close" label={st("tournamentManage.reject")} onPress={() => void act(() => tournamentActions.decide(r.id, false), "saved")} />
              </>
            ) : null}
          </Panel>
        ))}
      </Section>

      {page.fixtures.length ? (
        <Section title={st("tournamentManage.fixtures")}>
          <FixtureList fixtures={page.fixtures} names={names} isOrganizer managedTeamIds={[]} inProgress={s === "in_progress"} actions={fixtureActions} />
        </Section>
      ) : null}

      <Section title={st("tournamentManage.announce")}>
        <Panel style={{ gap: 12 }}>
          <FormRow label={st("tournamentManage.announcementTitle")}>
            <Input value={post.title} onChangeText={(title) => setPost({ ...post, title })} maxLength={120} accessibilityLabel={st("tournamentManage.announcementTitle")} />
          </FormRow>
          <FormRow label={st("tournamentManage.announcementBody")}>
            <Input value={post.body} onChangeText={(body) => setPost({ ...post, body })} multiline maxLength={3000} accessibilityLabel={st("tournamentManage.announcementBody")} />
          </FormRow>
          <Button label={st("tournamentManage.post")} busy={busy} disabled={post.title.trim().length < 3 || !post.body.trim()} onPress={() => void act(() => tournamentActions.announce(t.id, post.title.trim(), post.body.trim()), "announcement_posted", () => setPost({ title: "", body: "" }))} />
        </Panel>
      </Section>

      {["draft", "registration_open", "registration_closed"].includes(s) ? (
        <Section title={st("tournamentManage.settings")}>
          <TournamentForm
            editing
            locked={s !== "draft"}
            busy={busy}
            error={null}
            initial={{
              name: t.name,
              city_id: t.city_id,
              venue_id: t.venue_id ?? undefined,
              format: t.format,
              tournament_format: t.tournament_format,
              team_capacity: t.team_capacity,
              group_count: t.group_count,
              advance_per_group: t.advance_per_group,
              min_team_size: t.min_team_size,
              deadline: localTime(t.registration_deadline),
              starts_on: t.starts_on,
              ends_on: t.ends_on,
              entry_fee: t.entry_fee ?? undefined,
              description: t.description ?? undefined,
              eligibility: t.eligibility ?? undefined,
              rules: t.rules ?? undefined,
              prizes: t.prizes ?? undefined,
              points_win: t.points_win,
              points_draw: t.points_draw,
              points_loss: t.points_loss,
            }}
            onSubmit={(v) => void act(() => tournamentActions.upsert(t.id, v), "tournament_saved")}
          />
        </Section>
      ) : null}
    </ScrollView>
  );
}
