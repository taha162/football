import { useEffect, useState } from "react";
import { View } from "react-native";
import { areas as loadAreas, cities as loadCities, type Area, type City } from "../lib/reference";
import { supabase } from "../lib/supabase";
import type { TeamInput } from "../lib/teams";
import { st } from "../lib/texts";
import { Choice } from "./choice";
import { FormRow, Input } from "./form";
import { Button, Notice } from "./kit";
import { Select } from "./select";

const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;

/**
 * A team's details (the site's TeamForm): name, city and area, description,
 * who sees it and how players join, level, format, formation, and (once it
 * exists) its home venue. Checked again by the database when saved.
 */
export function TeamForm({ initial, editing, busy, error, onSubmit }: { initial?: Partial<TeamInput>; editing?: boolean; busy: boolean; error: string | null; onSubmit: (v: TeamInput) => void }) {
  const [cityList, setCityList] = useState<City[]>([]);
  const [areaList, setAreaList] = useState<Area[]>([]);
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  const [v, setV] = useState<TeamInput>({ name: "", city_id: "", visibility: "public", join_policy: "request", ...initial } as TeamInput);
  const [formationError, setFormationError] = useState<string | null>(null);
  const set = (patch: Partial<TeamInput>) => setV((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    void loadCities().then(setCityList);
    void loadAreas().then(setAreaList);
  }, []);
  useEffect(() => {
    if (!editing || !v.city_id) return;
    void supabase()
      .from("venues")
      .select("id, name")
      .eq("city_id", v.city_id)
      .eq("is_hidden", false)
      .order("name")
      .limit(200)
      .then(({ data }) => setVenues((data ?? []) as { id: string; name: string }[]));
  }, [editing, v.city_id]);

  const submit = () => {
    if (v.preferred_formation && !/^[0-9]{1,2}(-[0-9]{1,2}){1,4}$/.test(v.preferred_formation)) return setFormationError(st("validation.invalid_formation"));
    setFormationError(null);
    onSubmit({ ...v, name: v.name.trim(), description: v.description?.trim() || undefined, preferred_formation: v.preferred_formation?.trim() || undefined });
  };
  const cityAreas = areaList.filter((a) => a.city_id === v.city_id);

  return (
    <View style={{ gap: 18 }}>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <FormRow label={st("teamForm.name")}>
        <Input value={v.name} onChangeText={(name) => set({ name })} maxLength={60} accessibilityLabel={st("teamForm.name")} />
      </FormRow>
      <FormRow label={st("teams.city")}>
        <Select title={st("teams.city")} options={cityList.map((c) => ({ value: c.id, label: c.name_ar }))} value={v.city_id || null} onChange={(c) => set({ city_id: c as string, area_id: undefined, home_venue_id: undefined })} />
      </FormRow>
      {cityAreas.length ? (
        <FormRow label={st("teams.area")}>
          <Select title={st("teams.area")} options={[{ value: "", label: st("teams.anyArea") }, ...cityAreas.map((a) => ({ value: a.id, label: a.name_ar }))]} value={v.area_id ?? ""} onChange={(a) => set({ area_id: (a as string) || undefined })} />
        </FormRow>
      ) : null}
      <FormRow label={st("teamForm.description")}>
        <Input value={v.description ?? ""} onChangeText={(description) => set({ description })} maxLength={1000} multiline accessibilityLabel={st("teamForm.description")} />
      </FormRow>
      <FormRow label={st("teamForm.visibility")} hint={st("teamForm.visibilityHint")}>
        <Choice options={[{ value: "public", label: st("teamForm.public") }, { value: "private", label: st("teamForm.private") }]} value={v.visibility} onChange={(x) => set({ visibility: x as TeamInput["visibility"] })} />
      </FormRow>
      <FormRow label={st("teamForm.joinPolicy")}>
        <Choice options={[{ value: "request", label: st("teamForm.policyRequest") }, { value: "invite_only", label: st("teamForm.policyInvite") }]} value={v.join_policy} onChange={(x) => set({ join_policy: x as TeamInput["join_policy"] })} />
      </FormRow>
      <FormRow label={st("teamForm.skill")}>
        <Choice options={[{ value: "", label: st("teamForm.anyLevel") }, ...SKILLS.map((s) => ({ value: s, label: st(`enums.skill.${s}`) }))]} value={v.skill_level ?? ""} onChange={(x) => set({ skill_level: (x as string) || undefined })} />
      </FormRow>
      <FormRow label={st("teamForm.format")}>
        <Choice options={FORMATS.map((f) => ({ value: f, label: f.replace("v", " × ") }))} value={v.preferred_format ?? null} onChange={(x) => set({ preferred_format: v.preferred_format === x ? undefined : (x as string) })} />
      </FormRow>
      <FormRow label={st("teamForm.formation")} hint={st("teamForm.formationHint")} error={formationError}>
        <Input value={v.preferred_formation ?? ""} onChangeText={(f) => set({ preferred_formation: f })} placeholder="2-2-1" maxLength={14} keyboardType="numbers-and-punctuation" accessibilityLabel={st("teamForm.formation")} style={{ direction: "ltr" }} />
      </FormRow>
      {editing && venues.length ? (
        <FormRow label={st("teamForm.homeVenue")}>
          <Select title={st("teamForm.homeVenue")} options={[{ value: "", label: "—" }, ...venues.map((x) => ({ value: x.id, label: x.name }))]} value={v.home_venue_id ?? ""} onChange={(x) => set({ home_venue_id: (x as string) || undefined })} />
        </FormRow>
      ) : null}
      <Button label={editing ? st("teamForm.save") : st("teamForm.create")} onPress={submit} busy={busy} disabled={v.name.trim().length < 2 || !v.city_id} />
    </View>
  );
}
