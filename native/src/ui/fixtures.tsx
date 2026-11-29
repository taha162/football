import { useState } from "react";
import { View } from "react-native";
import { clock, comingDays, formatDateTime } from "../lib/format";
import { roundName } from "../lib/shared/tournament";
import { computeStandings, type Fixture } from "../lib/tournaments";
import { st } from "../lib/texts";
import { SmallButton, Tag } from "./bits";
import { FormRow, Input } from "./form";
import { T } from "./kit";
import { PromptSheet } from "./menu";
import { Tap } from "./motion";
import { BottomSheet, Select } from "./select";
import { fonts, useColors } from "./theme";

/** A group's table: played, won, drawn, lost, goal difference, points; the qualifying places lit. */
export function StandingsTable({ teamIds, fixtures, names, rules, order, highlight = 0 }: { teamIds: string[]; fixtures: Fixture[]; names: Record<string, string>; rules: { win: number; draw: number; loss: number }; order: string[]; highlight?: number }) {
  const colors = useColors();
  const rows = computeStandings(teamIds, fixtures, rules, order);
  const cell = { width: 34, textAlign: "center" as const, fontFamily: fonts.scoreSemi, fontSize: 16 };
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surface2 }}>
        <T muted style={{ width: 22, fontSize: 12 }}>#</T>
        <T muted style={{ flex: 1, fontSize: 12 }}>{st("tournament.team")}</T>
        {["played", "won", "drawn", "lost", "gd", "points"].map((k) => (
          <T key={k} muted style={{ width: 34, textAlign: "center", fontSize: 11 }}>{st(`tournament.${k}`)}</T>
        ))}
      </View>
      {rows.map((r, i) => (
        <View key={r.teamId} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: i < highlight ? `${colors.accent}1c` : "transparent" }}>
          <T style={{ width: 22, fontFamily: fonts.score, fontSize: 16, color: i < highlight ? colors.accentText : colors.muted }}>{i + 1}</T>
          <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{names[r.teamId] ?? "—"}</T>
          <T style={cell}>{r.played}</T>
          <T style={cell}>{r.won}</T>
          <T style={cell}>{r.drawn}</T>
          <T style={cell}>{r.lost}</T>
          <T style={cell}>{r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference}</T>
          <T style={{ ...cell, fontFamily: fonts.score, fontSize: 18 }}>{r.points}</T>
        </View>
      ))}
    </View>
  );
}

type Actions = {
  result: (f: Fixture, home: number, away: number, hp?: number, ap?: number) => void;
  confirm: (f: Fixture) => void;
  dispute: (f: Fixture, reason: string) => void;
  schedule: (f: Fixture, when: string | null, note: string) => void;
};

/**
 * The fixtures by round (groups, then the knockout rounds by name), each with
 * its score; the organizer records results and schedules, a team's manager
 * sends their result or disputes one.
 */
export function FixtureList({ fixtures, names, isOrganizer, managedTeamIds, inProgress, actions }: { fixtures: Fixture[]; names: Record<string, string>; isOrganizer: boolean; managedTeamIds: string[]; inProgress: boolean; actions: Actions }) {
  const colors = useColors();
  const [scoring, setScoring] = useState<Fixture | null>(null);
  const [scheduling, setScheduling] = useState<Fixture | null>(null);
  const [disputing, setDisputing] = useState<Fixture | null>(null);
  const knockoutRounds = Math.max(0, ...fixtures.filter((f) => f.stage === "knockout").map((f) => f.round));
  const multipleGroups = new Set(fixtures.filter((f) => f.stage === "group").map((f) => f.group_label)).size > 1;
  const groups = new Map<string, Fixture[]>();
  for (const f of fixtures) {
    const key = f.stage === "group" ? `g:${f.group_label ?? "-"}:${f.round}` : `k:${f.round}`;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const label = (key: string) => {
    const [stage, a, b] = key.split(":");
    if (stage === "k") {
      const n = roundName(Number(a), knockoutRounds);
      return n === "round_of" ? st("tournament.roundOf", { count: 2 ** (knockoutRounds - Number(a) + 1) }) : st(`tournament.${n}`);
    }
    return a !== "-" && multipleGroups ? st("tournament.groupRound", { group: a, round: Number(b) }) : st("tournament.round", { round: Number(b) });
  };
  const team = (id: string | null, bye: boolean) => (id ? names[id] ?? "—" : bye ? st("tournament.bye") : st("tournament.tbd"));

  return (
    <View style={{ gap: 18 }}>
      {[...groups.entries()].map(([key, list]) => (
        <View key={key} style={{ gap: 8 }}>
          <T weight="bold" muted style={{ fontSize: 13 }}>{label(key)}</T>
          {list.map((f) => {
            const mine = Boolean(f.home_team_id && f.away_team_id && (managedTeamIds.includes(f.home_team_id) || managedTeamIds.includes(f.away_team_id)));
            const canSubmit = !isOrganizer && inProgress && f.status === "scheduled" && !f.is_bye && mine && f.result_status !== "confirmed";
            const canDispute = !isOrganizer && f.result_status === "submitted" && mine;
            const canRecord = isOrganizer && inProgress && !f.is_bye && f.home_team_id && f.away_team_id;
            return (
              <View key={f.id} style={{ backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.line, padding: 12, gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <T weight={f.winner_team_id && f.winner_team_id === f.home_team_id ? "bold" : "semibold"} style={{ flex: 1, textAlign: "right" }} numberOfLines={2}>{team(f.home_team_id, f.is_bye)}</T>
                  <View style={{ minWidth: 76, borderRadius: 12, backgroundColor: f.status === "completed" ? "#0f3a1f" : colors.surface3, paddingHorizontal: 8, paddingVertical: 4, alignItems: "center" }}>
                    <T style={{ fontFamily: fonts.score, fontSize: 22, color: f.status === "completed" ? "#fff" : colors.muted, direction: "ltr" }}>{f.home_score != null && f.away_score != null ? `${f.home_score} – ${f.away_score}` : "VS"}</T>
                    {f.home_penalties != null ? <T style={{ fontSize: 10, color: f.status === "completed" ? "#ffffffaa" : colors.muted }}>({f.home_penalties}–{f.away_penalties} {st("tournament.pens")})</T> : null}
                  </View>
                  <T weight={f.winner_team_id && f.winner_team_id === f.away_team_id ? "bold" : "semibold"} style={{ flex: 1 }} numberOfLines={2}>{team(f.away_team_id, f.is_bye)}</T>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6 }}>
                  {f.scheduled_at ? <T muted style={{ fontSize: 12 }}>{formatDateTime(f.scheduled_at)}</T> : null}
                  {f.location_note ? <T muted style={{ fontSize: 12 }}>· {f.location_note}</T> : null}
                  {f.is_bye ? <Tag text={st("tournament.byeAdvance")} /> : null}
                  {f.result_status === "submitted" ? <Tag text={st("tournament.resultSubmitted")} tone={colors.warning} /> : null}
                  {f.result_status === "disputed" ? <Tag text={st("tournament.resultDisputed")} tone={colors.danger} /> : null}
                </View>
                {f.dispute_reason && (isOrganizer || canDispute) ? <T style={{ color: colors.danger, textAlign: "center", fontSize: 12 }}>{f.dispute_reason}</T> : null}
                {canRecord || canSubmit || canDispute ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
                    {canRecord || canSubmit ? <SmallButton icon="ranking" label={isOrganizer ? st("tournament.recordResult") : st("tournament.submitResult")} tone="accent" onPress={() => setScoring(f)} /> : null}
                    {isOrganizer && f.result_status === "submitted" ? <SmallButton icon="check" label={st("tournament.confirmSubmitted")} onPress={() => actions.confirm(f)} /> : null}
                    {isOrganizer && inProgress ? <SmallButton icon="calendar" label={st("tournament.saveSchedule")} onPress={() => setScheduling(f)} /> : null}
                    {canDispute ? <SmallButton icon="warning" label={st("tournament.dispute")} tone="danger" onPress={() => setDisputing(f)} /> : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      {scoring ? <ScoreSheet f={scoring} names={names} onClose={() => setScoring(null)} onSave={(h, a, hp, ap) => actions.result(scoring, h, a, hp, ap)} /> : null}
      {scheduling ? <ScheduleSheet f={scheduling} onClose={() => setScheduling(null)} onSave={(when, note) => actions.schedule(scheduling, when, note)} /> : null}
      {disputing ? <PromptSheet title={st("tournament.dispute")} label={st("tournament.disputeReason")} maxLength={300} saveLabel={st("tournament.dispute")} onSave={(r) => r && actions.dispute(disputing, r)} onClose={() => setDisputing(null)} /> : null}
    </View>
  );
}

function ScoreSheet({ f, names, onClose, onSave }: { f: Fixture; names: Record<string, string>; onClose: () => void; onSave: (h: number, a: number, hp?: number, ap?: number) => void }) {
  const colors = useColors();
  const [v, setV] = useState({ h: String(f.home_score ?? ""), a: String(f.away_score ?? ""), hp: f.home_penalties != null ? String(f.home_penalties) : "", ap: f.away_penalties != null ? String(f.away_penalties) : "" });
  const n = (s: string) => s.replace(/[^\d]/g, "").slice(0, 2);
  const home = names[f.home_team_id ?? ""] ?? "";
  const away = names[f.away_team_id ?? ""] ?? "";
  return (
    <BottomSheet title={st("tournament.recordResult")} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormRow label={st("tournament.scoreFor", { team: home })}>
                <Input value={v.h} onChangeText={(t) => setV({ ...v, h: n(t) })} keyboardType="number-pad" style={{ textAlign: "center", fontFamily: fonts.score, fontSize: 26 }} accessibilityLabel={st("tournament.scoreFor", { team: home })} />
              </FormRow>
            </View>
            <View style={{ flex: 1 }}>
              <FormRow label={st("tournament.scoreFor", { team: away })}>
                <Input value={v.a} onChangeText={(t) => setV({ ...v, a: n(t) })} keyboardType="number-pad" style={{ textAlign: "center", fontFamily: fonts.score, fontSize: 26 }} accessibilityLabel={st("tournament.scoreFor", { team: away })} />
              </FormRow>
            </View>
          </View>
          {f.stage === "knockout" ? (
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Input value={v.hp} onChangeText={(t) => setV({ ...v, hp: n(t) })} keyboardType="number-pad" placeholder={st("tournament.pens")} accessibilityLabel={st("tournament.pensFor", { team: home })} />
              </View>
              <View style={{ flex: 1 }}>
                <Input value={v.ap} onChangeText={(t) => setV({ ...v, ap: n(t) })} keyboardType="number-pad" placeholder={st("tournament.pens")} accessibilityLabel={st("tournament.pensFor", { team: away })} />
              </View>
            </View>
          ) : null}
          <Tap
            disabled={v.h === "" || v.a === ""}
            onPress={() => {
              onSave(Number(v.h), Number(v.a), v.hp ? Number(v.hp) : undefined, v.ap ? Number(v.ap) : undefined);
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("tournament.save")}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}

const TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

function ScheduleSheet({ f, onClose, onSave }: { f: Fixture; onClose: () => void; onSave: (when: string | null, note: string) => void }) {
  const colors = useColors();
  const days = comingDays(60);
  const start = f.scheduled_at ? new Date(Date.parse(f.scheduled_at) + 3 * 3_600_000).toISOString() : null;
  const [day, setDay] = useState(start ? start.slice(0, 10) : "");
  const [time, setTime] = useState(start ? start.slice(11, 16) : "20:00");
  const [note, setNote] = useState(f.location_note ?? "");
  return (
    <BottomSheet title={st("tournament.scheduledAt")} onClose={onClose}>
      {(close) => (
        <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 8 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1.3 }}>
              <Select title={st("tournament.scheduledAt")} placeholder="—" options={[{ value: "", label: "—" }, ...days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))]} value={day} onChange={(d) => setDay(d as string)} />
            </View>
            <View style={{ flex: 1 }}>
              <Select title="الساعة" options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={time} onChange={(t) => setTime(t as string)} />
            </View>
          </View>
          <Input value={note} onChangeText={setNote} maxLength={200} placeholder={st("tournament.location")} accessibilityLabel={st("tournament.location")} />
          <Tap
            onPress={() => {
              onSave(day ? `${day} ${time}` : null, note.trim());
              close();
            }}
            feedback="press"
            accessibilityRole="button"
            style={{ minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
          >
            <T weight="bold" style={{ color: colors.accentInk }}>{st("tournament.saveSchedule")}</T>
          </Tap>
        </View>
      )}
    </BottomSheet>
  );
}
