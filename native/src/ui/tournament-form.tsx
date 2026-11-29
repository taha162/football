import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { clock, comingDays } from "../lib/format";
import { cities as loadCities, type City } from "../lib/reference";
import { supabase } from "../lib/supabase";
import type { TournamentInput } from "../lib/tournaments";
import { st } from "../lib/texts";
import { Choice } from "./choice";
import { FormRow, Input } from "./form";
import { Button, Notice, T } from "./kit";
import { Select } from "./select";

const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const TIMES = Array.from({ length: 36 }, (_, i) => {
  const m = 6 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});
const num = (s: string) => s.replace(/[^\d]/g, "");

/**
 * A tournament's settings (the site's TournamentForm): name, city, venue,
 * match format, structure, capacity, groups, team size, dates, fee, points
 * and texts. Once registration has opened, the structure and points stay
 * as they are (`locked`), as on the site.
 */
export function TournamentForm({ initial, editing, locked, busy, error, onSubmit }: { initial: TournamentInput; editing?: boolean; locked?: boolean; busy: boolean; error: string | null; onSubmit: (v: TournamentInput) => void }) {
  const [v, setV] = useState(initial);
  const [deadline, setDeadline] = useState(() => {
    const [day, time] = initial.deadline.split(" ");
    return { day, time: time ?? "23:00" };
  });
  const [cityList, setCityList] = useState<City[]>([]);
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const days = useMemo(() => comingDays(120), []);
  const set = (patch: Partial<TournamentInput>) => setV((p) => ({ ...p, ...patch }));
  useEffect(() => {
    void loadCities().then(setCityList);
  }, []);
  useEffect(() => {
    if (!v.city_id) return;
    void supabase()
      .from("venues")
      .select("id, name")
      .eq("city_id", v.city_id)
      .eq("is_hidden", false)
      .order("name")
      .limit(200)
      .then(({ data }) => setVenues((data ?? []) as { id: string; name: string }[]));
  }, [v.city_id]);
  const dayOptions = days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }));
  const valid = v.name.trim().length >= 3 && v.city_id && v.ends_on >= v.starts_on;

  return (
    <View style={{ gap: 16 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <FormRow label={st("tournamentForm.name")}>
        <Input value={v.name} onChangeText={(name) => set({ name })} maxLength={100} accessibilityLabel={st("tournamentForm.name")} />
      </FormRow>
      <FormRow label={st("tournamentForm.city")}>
        <Select title={st("tournamentForm.city")} options={cityList.map((c) => ({ value: c.id, label: c.name_ar }))} value={v.city_id || null} onChange={(c) => set({ city_id: c as string, venue_id: undefined })} />
      </FormRow>
      <FormRow label={st("tournamentForm.venue")}>
        <Select title={st("tournamentForm.venue")} options={[{ value: "", label: st("tournamentForm.noVenue") }, ...venues.map((x) => ({ value: x.id, label: x.name }))]} value={v.venue_id ?? ""} onChange={(x) => set({ venue_id: (x as string) || undefined })} />
      </FormRow>
      <FormRow label={st("tournamentForm.matchFormat")}>
        <Choice options={FORMATS.map((f) => ({ value: f, label: f.replace("v", " × ") }))} value={v.format} onChange={(f) => set({ format: f as string })} />
      </FormRow>
      <FormRow label={st("tournamentForm.structure")}>
        {locked ? (
          <T weight="semibold">{st(`tournament.structureShort.${v.tournament_format}`)}</T>
        ) : (
          <Choice
            options={[
              { value: "round_robin", label: st("tournamentForm.roundRobin") },
              { value: "single_elimination", label: st("tournamentForm.knockout") },
              { value: "groups_knockout", label: st("tournamentForm.groupsKnockout") },
            ]}
            value={v.tournament_format}
            onChange={(f) => set({ tournament_format: f as TournamentInput["tournament_format"] })}
          />
        )}
      </FormRow>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <FormRow label={st("tournamentForm.capacity")}>
            <Input value={String(v.team_capacity)} onChangeText={(t) => set({ team_capacity: Number(num(t)) || 0 })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("tournamentForm.capacity")} />
          </FormRow>
        </View>
        <View style={{ flex: 1 }}>
          <FormRow label={st("tournamentForm.minTeamSize")}>
            <Input value={String(v.min_team_size)} onChangeText={(t) => set({ min_team_size: Number(num(t)) || 0 })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("tournamentForm.minTeamSize")} />
          </FormRow>
        </View>
      </View>
      <T muted style={{ fontSize: 12, marginTop: -8 }}>{st("tournamentForm.minTeamSizeHint")}</T>
      {v.tournament_format === "groups_knockout" ? (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormRow label={st("tournamentForm.groups")}>
              <Input editable={!locked} value={String(v.group_count)} onChangeText={(t) => set({ group_count: Number(num(t)) || 0 })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("tournamentForm.groups")} />
            </FormRow>
          </View>
          <View style={{ flex: 1 }}>
            <FormRow label={st("tournamentForm.advance")}>
              <Input editable={!locked} value={String(v.advance_per_group)} onChangeText={(t) => set({ advance_per_group: Number(num(t)) || 0 })} keyboardType="number-pad" maxLength={1} accessibilityLabel={st("tournamentForm.advance")} />
            </FormRow>
          </View>
        </View>
      ) : null}
      <FormRow label={st("tournamentForm.deadline")}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1.3 }}>
            <Select title={st("tournamentForm.deadline")} options={dayOptions} value={deadline.day} onChange={(d) => setDeadline({ ...deadline, day: d as string })} />
          </View>
          <View style={{ flex: 1 }}>
            <Select title="الساعة" options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={deadline.time} onChange={(t) => setDeadline({ ...deadline, time: t as string })} />
          </View>
        </View>
      </FormRow>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <FormRow label={st("tournamentForm.startsOn")}>
            <Select title={st("tournamentForm.startsOn")} options={dayOptions} value={v.starts_on} onChange={(d) => set({ starts_on: d as string })} />
          </FormRow>
        </View>
        <View style={{ flex: 1 }}>
          <FormRow label={st("tournamentForm.endsOn")}>
            <Select title={st("tournamentForm.endsOn")} options={dayOptions} value={v.ends_on} onChange={(d) => set({ ends_on: d as string })} />
          </FormRow>
        </View>
      </View>
      <FormRow label={st("tournamentForm.entryFee")} hint={st("tournamentForm.entryFeeHint")}>
        <Input value={v.entry_fee ? String(v.entry_fee) : ""} onChangeText={(t) => set({ entry_fee: Number(num(t)) || undefined })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("tournamentForm.entryFee")} />
      </FormRow>
      <FormRow label={st("tournamentForm.points")} hint={st("tournamentForm.tiebreakers")}>
        <View style={{ flexDirection: "row", gap: 10 }}>
          {(["win", "draw", "loss"] as const).map((k) => (
            <View key={k} style={{ flex: 1, gap: 4 }}>
              <T muted style={{ fontSize: 12 }}>{st(`tournamentForm.${k}`)}</T>
              <Input editable={!locked} value={String(v[`points_${k}`])} onChangeText={(t) => set({ [`points_${k}`]: Number(num(t)) || 0 } as Partial<TournamentInput>)} keyboardType="number-pad" maxLength={2} accessibilityLabel={st(`tournamentForm.${k}`)} />
            </View>
          ))}
        </View>
      </FormRow>
      {(["description", "eligibility", "rules", "prizes"] as const).map((k) => (
        <FormRow key={k} label={st(`tournamentForm.${k}`)}>
          <Input value={v[k] ?? ""} onChangeText={(t) => set({ [k]: t } as Partial<TournamentInput>)} multiline maxLength={k === "eligibility" || k === "prizes" ? 1000 : 3000} accessibilityLabel={st(`tournamentForm.${k}`)} />
        </FormRow>
      ))}
      <Button
        label={editing ? st("tournamentForm.save") : st("tournamentForm.create")}
        busy={busy}
        disabled={!valid}
        onPress={() =>
          onSubmit({
            ...v,
            name: v.name.trim(),
            deadline: `${deadline.day} ${deadline.time}`,
            description: v.description?.trim() || undefined,
            eligibility: v.eligibility?.trim() || undefined,
            rules: v.rules?.trim() || undefined,
            prizes: v.prizes?.trim() || undefined,
          })
        }
      />
    </View>
  );
}
