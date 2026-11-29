import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { clock, comingDays, formatPrice } from "../lib/format";
import { areas as loadAreas, cities as loadCities, type Area, type City } from "../lib/reference";
import { supabase } from "../lib/supabase";
import { st } from "../lib/texts";
import { Panel } from "./bits";
import { Choice } from "./choice";
import { FormRow, Input, Toggle } from "./form";
import { Icon } from "./icons";
import { Button, Notice, T } from "./kit";
import { Tap } from "./motion";
import { Select } from "./select";
import { fonts, useColors } from "./theme";

const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;
const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;
const COLLECTORS = ["organizer", "venue", "each_player", "none"] as const;
const DURATIONS = [45, 60, 75, 90, 120, 150, 180];
const DEADLINES = [0, 1, 2, 3, 6, 12, 24, 48, 72];
const TIMES = Array.from({ length: 36 }, (_, i) => {
  const minutes = 6 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});
const playersOf = (format: string) => Number(format.split("v")[0]) * 2;

export interface MatchValues {
  title: string;
  description: string;
  matchType: "open" | "team_needs_players" | "private";
  teamId: string;
  cityId: string;
  areaId: string;
  venueId: string;
  fieldId: string;
  locationNote: string;
  externalBooking: boolean;
  day: string;
  time: string;
  duration: number;
  format: string;
  totalPlayers: string;
  reservedSpots: string;
  positionsNeeded: Record<string, number>;
  skill: string;
  organizerPlays: boolean;
  organizerPosition: string;
  totalCost: string;
  payingPlayers: string;
  pricePerPlayer: string;
  costIsEstimate: boolean;
  collector: string;
  paymentNotes: string;
  visibility: "public" | "private";
  joinPolicy: "open" | "approval" | "invite_only";
  leaveDeadline: number;
  rules: string;
  repeatWeeks: number;
}

export const emptyMatch = (cityId: string): MatchValues => ({
  title: "",
  description: "",
  matchType: "open",
  teamId: "",
  cityId,
  areaId: "",
  venueId: "",
  fieldId: "",
  locationNote: "",
  externalBooking: false,
  day: comingDays(2)[1].date,
  time: "20:00",
  duration: 60,
  format: "5v5",
  totalPlayers: "10",
  reservedSpots: "0",
  positionsNeeded: {},
  skill: "",
  organizerPlays: true,
  organizerPosition: "",
  totalCost: "",
  payingPlayers: "",
  pricePerPlayer: "",
  costIsEstimate: true,
  collector: "organizer",
  paymentNotes: "",
  visibility: "public",
  joinPolicy: "open",
  leaveDeadline: 6,
  rules: "",
  repeatWeeks: 0,
});

const money = (s: string) => (s.trim() ? Number(s.replace(/[^\d]/g, "")) || undefined : undefined);

/** The form's values as create_match / update_match take them (checked again by the database). */
export function matchArgs(v: MatchValues) {
  const positions = Object.fromEntries(Object.entries(v.positionsNeeded).filter(([, n]) => n > 0));
  return {
    p_title: v.title.trim(),
    p_description: v.description.trim() || undefined,
    p_area_id: v.areaId || undefined,
    p_venue_id: v.venueId || undefined,
    p_field_id: v.venueId && v.fieldId ? v.fieldId : undefined,
    p_location_note: v.locationNote.trim() || undefined,
    p_start_local: `${v.day} ${v.time}`,
    p_duration_minutes: v.duration,
    p_total_players: Number(v.totalPlayers) || 0,
    p_reserved_spots: Number(v.reservedSpots) || 0,
    p_positions_needed: positions,
    p_skill_level: v.skill || undefined,
    p_total_cost: money(v.totalCost),
    p_paying_players: v.payingPlayers ? Number(v.payingPlayers) || undefined : undefined,
    p_price_per_player: money(v.pricePerPlayer),
    p_cost_is_estimate: v.costIsEstimate,
    p_payment_collector: v.collector,
    p_payment_notes: v.paymentNotes.trim() || undefined,
    p_rules: v.rules.trim() || undefined,
    p_visibility: v.matchType === "private" ? "private" : v.visibility,
    p_join_policy: v.joinPolicy,
    p_leave_deadline_hours: v.leaveDeadline,
    p_external_booking: v.externalBooking && !v.venueId,
  };
}

/** A part of the form that opens and closes (the advanced parts start closed). */
function Part({ title, icon, open, onToggle, children }: { title: string; icon: "calendar" | "players" | "money" | "doc" | "match"; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Panel style={{ padding: 0, gap: 0 }}>
      <Tap onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16 }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: `${colors.accent}2e`, alignItems: "center", justifyContent: "center" }}>
          <Icon name={icon} size={20} color={colors.accentText} weight="duotone" />
        </View>
        <T weight="bold" style={{ flex: 1, fontSize: 16 }}>{title}</T>
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
          <Icon name="down" size={18} color={colors.muted} weight="bold" />
        </View>
      </Tap>
      {open ? <View style={{ paddingHorizontal: 16, paddingBottom: 18, gap: 16 }}>{children}</View> : null}
    </Panel>
  );
}

function Counter({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <T weight="semibold" style={{ flex: 1 }}>{label}</T>
      <Tap onPress={() => onChange(Math.max(0, value - 1))} accessibilityRole="button" accessibilityLabel={`${label} −`} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}>
        <T weight="bold" style={{ fontSize: 20 }}>−</T>
      </Tap>
      <T style={{ fontFamily: fonts.score, fontSize: 24, minWidth: 26, textAlign: "center" }}>{value}</T>
      <Tap onPress={() => onChange(Math.min(11, value + 1))} accessibilityRole="button" accessibilityLabel={`${label} +`} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}>
        <T weight="bold" style={{ fontSize: 20 }}>+</T>
      </Tap>
    </View>
  );
}

/**
 * Every field of the site's match form, grouped so the common case is short:
 * the basics and the time are open; players, cost and rules open on a tap.
 */
export function MatchForm({ userId, initial, editing, busy, error, onSubmit }: { userId: string; initial: MatchValues; editing?: boolean; busy: boolean; error: string | null; onSubmit: (v: MatchValues, publish: boolean) => void }) {
  const colors = useColors();
  const [v, setV] = useState<MatchValues>(initial);
  const [open, setOpen] = useState({ when: true, players: false, cost: false, rules: false });
  const [cityList, setCityList] = useState<City[]>([]);
  const [areaList, setAreaList] = useState<Area[]>([]);
  const [venues, setVenues] = useState<{ id: string; name: string; fields: { id: string; name: string; is_active: boolean }[] }[]>([]);
  const [teams, setTeams] = useState<{ id: string; name: string }[]>([]);
  const set = (patch: Partial<MatchValues>) => setV((prev) => ({ ...prev, ...patch }));
  const days = useMemo(() => comingDays(30), []);

  useEffect(() => {
    void loadCities().then(setCityList);
    void loadAreas().then(setAreaList);
    if (!editing) {
      void supabase()
        .from("team_members")
        .select("role, team:teams(id, name, is_archived)")
        .eq("user_id", userId)
        .in("role", ["captain", "manager"])
        .then(({ data }) => setTeams(((data ?? []) as unknown as { team: { id: string; name: string; is_archived: boolean } | null }[]).flatMap((r) => (r.team && !r.team.is_archived ? [r.team] : []))));
    }
  }, [editing, userId]);
  useEffect(() => {
    if (!v.cityId) return;
    void supabase()
      .from("venues")
      .select("id, name, fields:venue_fields(id, name, is_active)")
      .eq("city_id", v.cityId)
      .eq("is_hidden", false)
      .order("name")
      .limit(200)
      .then(({ data }) => setVenues((data ?? []) as typeof venues));
  }, [v.cityId]);

  const total = Number(v.totalPlayers) || 0;
  const paying = Number(v.payingPlayers) || total;
  const cost = money(v.totalCost);
  const manual = money(v.pricePerPlayer);
  const preview = manual ? st("matchForm.sharePreviewOverride", { amount: formatPrice(manual) }) : cost && paying ? st("matchForm.sharePreview", { players: paying, amount: formatPrice(Math.ceil(cost / paying)) }) : st("matchForm.sharePreviewNone");
  const cityAreas = areaList.filter((a) => a.city_id === v.cityId);
  const venue = venues.find((x) => x.id === v.venueId);
  const valid = v.title.trim().length >= 3 && v.cityId && total >= 2 && (v.matchType !== "team_needs_players" || v.teamId);

  return (
    <View style={{ gap: 14 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Panel style={{ gap: 16 }}>
        <FormRow label={st("matchForm.title")} hint={st("matchForm.titleHint")}>
          <Input value={v.title} onChangeText={(title) => set({ title })} maxLength={100} placeholder={st("matchForm.titlePlaceholder")} accessibilityLabel={st("matchForm.title")} />
        </FormRow>
        {!editing ? (
          <FormRow label={st("matchForm.matchType")} hint={v.matchType === "private" ? st("matchForm.privateHint") : undefined}>
            <Choice options={(["open", "team_needs_players", "private"] as const).map((t) => ({ value: t, label: st(`match.type.${t}`) }))} value={v.matchType} onChange={(t) => set({ matchType: t as MatchValues["matchType"] })} />
          </FormRow>
        ) : null}
        {!editing && v.matchType === "team_needs_players" ? (
          teams.length ? (
            <FormRow label={st("matchForm.team")}>
              <Select title={st("matchForm.team")} options={teams.map((t) => ({ value: t.id, label: t.name }))} value={v.teamId || null} onChange={(t) => set({ teamId: t as string })} />
            </FormRow>
          ) : (
            <Notice tone="warning">{st("matchForm.noManagedTeams")}</Notice>
          )
        ) : null}
        <FormRow label={st("matchForm.description")}>
          <Input value={v.description} onChangeText={(description) => set({ description })} multiline maxLength={2000} accessibilityLabel={st("matchForm.description")} />
        </FormRow>
      </Panel>

      <Part title={st("matchForm.whenWhere")} icon="calendar" open={open.when} onToggle={() => setOpen({ ...open, when: !open.when })}>
        <FormRow label="اليوم" hint={st("matchForm.startHint")}>
          <Select title="اليوم" options={days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))} value={v.day} onChange={(day) => set({ day: day as string })} />
        </FormRow>
        <FormRow label="الساعة">
          <Select title="الساعة" options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={v.time} onChange={(time) => set({ time: time as string })} />
        </FormRow>
        <FormRow label={st("matchForm.duration")}>
          <Select title={st("matchForm.duration")} options={DURATIONS.map((d) => ({ value: String(d), label: st("matchForm.minutes", { count: d }) }))} value={String(v.duration)} onChange={(d) => set({ duration: Number(d) })} />
        </FormRow>
        {!editing ? (
          <FormRow label={st("teams.city")}>
            <Select title={st("teams.city")} options={cityList.map((c) => ({ value: c.id, label: c.name_ar }))} value={v.cityId || null} onChange={(c) => set({ cityId: c as string, areaId: "", venueId: "", fieldId: "" })} />
          </FormRow>
        ) : null}
        {cityAreas.length ? (
          <FormRow label={st("matchForm.area")}>
            <Select title={st("matchForm.area")} options={[{ value: "", label: st("matchForm.noArea") }, ...cityAreas.map((a) => ({ value: a.id, label: a.name_ar }))]} value={v.areaId} onChange={(a) => set({ areaId: a as string })} />
          </FormRow>
        ) : null}
        <FormRow label={st("matchForm.venue")} hint={st("matchForm.venueHint")}>
          <Select title={st("matchForm.venue")} options={[{ value: "", label: st("matchForm.noVenue") }, ...venues.map((x) => ({ value: x.id, label: x.name }))]} value={v.venueId} onChange={(id) => set({ venueId: id as string, fieldId: "" })} />
        </FormRow>
        {venue && venue.fields.filter((f) => f.is_active).length > 1 ? (
          <FormRow label={st("matchForm.field")}>
            <Choice options={[{ value: "", label: st("matchForm.anyField") }, ...venue.fields.filter((f) => f.is_active).map((f) => ({ value: f.id, label: f.name }))]} value={v.fieldId} onChange={(f) => set({ fieldId: f as string })} />
          </FormRow>
        ) : null}
        <FormRow label={st("matchForm.locationNote")} hint={st("matchForm.locationNoteHint")}>
          <Input value={v.locationNote} onChangeText={(locationNote) => set({ locationNote })} maxLength={300} accessibilityLabel={st("matchForm.locationNote")} />
        </FormRow>
        {!v.venueId ? <Toggle label={st("matchForm.externalBooking")} value={v.externalBooking} onChange={(externalBooking) => set({ externalBooking })} /> : null}
      </Part>

      <Part title={st("matchForm.players")} icon="players" open={open.players} onToggle={() => setOpen({ ...open, players: !open.players })}>
        <FormRow label={st("matchForm.format")}>
          <Choice options={FORMATS.map((f) => ({ value: f, label: f.replace("v", " × ") }))} value={v.format} onChange={(f) => set({ format: f as string, totalPlayers: String(playersOf(f as string)) })} />
        </FormRow>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <FormRow label={st("matchForm.totalPlayers")}>
              <Input value={v.totalPlayers} onChangeText={(n) => set({ totalPlayers: n.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("matchForm.totalPlayers")} />
            </FormRow>
          </View>
          <View style={{ flex: 1 }}>
            <FormRow label={st("matchForm.reservedSpots")}>
              <Input value={v.reservedSpots} onChangeText={(n) => set({ reservedSpots: n.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("matchForm.reservedSpots")} />
            </FormRow>
          </View>
        </View>
        <T muted style={{ fontSize: 12, marginTop: -8 }}>{st("matchForm.totalPlayersHint")} {st("matchForm.reservedSpotsHint")}</T>
        <FormRow label={st("matchForm.positionsNeeded")} hint={st("matchForm.positionsNeededHint")}>
          {POSITIONS.map((p) => (
            <Counter key={p} label={st(`enums.position.${p}`)} value={v.positionsNeeded[p] ?? 0} onChange={(n) => set({ positionsNeeded: { ...v.positionsNeeded, [p]: n } })} />
          ))}
        </FormRow>
        <FormRow label={st("matchForm.skillLevel")}>
          <Choice options={[{ value: "", label: st("matchForm.allLevels") }, ...SKILLS.map((s) => ({ value: s, label: st(`enums.skill.${s}`) }))]} value={v.skill} onChange={(skill) => set({ skill: skill as string })} />
        </FormRow>
        {!editing ? (
          <>
            <Toggle label={st("matchForm.organizerPlays")} value={v.organizerPlays} onChange={(organizerPlays) => set({ organizerPlays })} />
            {v.organizerPlays ? (
              <FormRow label={st("matchForm.myPosition")}>
                <Choice options={[{ value: "", label: st("matchForm.anyPosition") }, ...POSITIONS.map((p) => ({ value: p, label: st(`enums.position.${p}`) }))]} value={v.organizerPosition} onChange={(p) => set({ organizerPosition: p as string })} />
              </FormRow>
            ) : null}
          </>
        ) : null}
      </Part>

      <Part title={st("matchForm.cost")} icon="money" open={open.cost} onToggle={() => setOpen({ ...open, cost: !open.cost })}>
        <T muted style={{ fontSize: 13 }}>{st("matchForm.costIntro")}</T>
        <FormRow label={st("matchForm.totalCost")} hint={st("matchForm.currencyHint")}>
          <Input value={v.totalCost} onChangeText={(totalCost) => set({ totalCost: totalCost.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("matchForm.totalCost")} />
        </FormRow>
        <FormRow label={st("matchForm.payingPlayers")} hint={st("matchForm.payingPlayersHint")}>
          <Input value={v.payingPlayers} onChangeText={(n) => set({ payingPlayers: n.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={2} placeholder={String(total || "")} accessibilityLabel={st("matchForm.payingPlayers")} />
        </FormRow>
        <FormRow label={st("matchForm.pricePerPlayer")} hint={st("matchForm.pricePerPlayerHint")}>
          <Input value={v.pricePerPlayer} onChangeText={(p) => set({ pricePerPlayer: p.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("matchForm.pricePerPlayer")} />
        </FormRow>
        <View style={{ backgroundColor: `${colors.accent}22`, borderRadius: 14, padding: 12 }}>
          <T weight="semibold" style={{ color: colors.accentText }}>{preview}</T>
        </View>
        <Toggle label={st("matchForm.costIsEstimate")} value={v.costIsEstimate} onChange={(costIsEstimate) => set({ costIsEstimate })} />
        <FormRow label={st("matchForm.paymentCollector")}>
          <Choice options={COLLECTORS.map((c) => ({ value: c, label: st(`matchForm.collector.${c}`) }))} value={v.collector} onChange={(collector) => set({ collector: collector as string })} />
        </FormRow>
        <FormRow label={st("matchForm.paymentNotes")}>
          <Input value={v.paymentNotes} onChangeText={(paymentNotes) => set({ paymentNotes })} maxLength={500} multiline accessibilityLabel={st("matchForm.paymentNotes")} />
        </FormRow>
      </Part>

      <Part title={st("matchForm.rules")} icon="doc" open={open.rules} onToggle={() => setOpen({ ...open, rules: !open.rules })}>
        {v.matchType !== "private" ? (
          <FormRow label={st("matchForm.visibility")}>
            <Choice options={[{ value: "public", label: st("matchForm.visibilityPublic") }, { value: "private", label: st("matchForm.visibilityPrivate") }]} value={v.visibility} onChange={(x) => set({ visibility: x as MatchValues["visibility"] })} />
          </FormRow>
        ) : null}
        <FormRow label={st("matchForm.joinPolicy")}>
          <Choice options={(["open", "approval", "invite_only"] as const).map((p) => ({ value: p, label: st(`matchForm.policy.${p}`) }))} value={v.joinPolicy} onChange={(p) => set({ joinPolicy: p as MatchValues["joinPolicy"] })} />
        </FormRow>
        <FormRow label={st("matchForm.leaveDeadline")} hint={st("matchForm.leaveDeadlineHint")}>
          <Select title={st("matchForm.leaveDeadline")} options={DEADLINES.map((h) => ({ value: String(h), label: String(h) }))} value={String(v.leaveDeadline)} onChange={(h) => set({ leaveDeadline: Number(h) })} />
        </FormRow>
        <FormRow label={st("matchForm.rulesText")}>
          <Input value={v.rules} onChangeText={(rules) => set({ rules })} maxLength={1000} multiline accessibilityLabel={st("matchForm.rulesText")} />
        </FormRow>
        {!editing ? (
          <FormRow label={st("matchForm.repeat")} hint={st("matchForm.repeatHint")}>
            <Select title={st("matchForm.repeat")} options={Array.from({ length: 12 }, (_, i) => ({ value: String(i), label: i === 0 ? st("matchForm.noRepeat") : st("matchForm.repeatWeeks", { count: i }) }))} value={String(v.repeatWeeks)} onChange={(w) => set({ repeatWeeks: Number(w) })} />
          </FormRow>
        ) : null}
      </Part>

      {editing ? (
        <Button label={st("matchForm.saveChanges")} onPress={() => onSubmit(v, true)} busy={busy} disabled={!valid} />
      ) : (
        <View style={{ gap: 10 }}>
          <Button label={st("matchForm.publish")} onPress={() => onSubmit(v, true)} busy={busy} disabled={!valid} />
          <Button label={st("matchForm.saveDraft")} variant="secondary" onPress={() => onSubmit(v, false)} disabled={busy || !valid} />
        </View>
      )}
    </View>
  );
}
