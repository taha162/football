import { useEffect, useState } from "react";
import { ScrollView, Switch, TextInput, View } from "react-native";
import { comingDays } from "../lib/format";
import { formatLabel, type MatchFilters } from "../lib/matches";
import { areas as loadAreas, type Area } from "../lib/reference";
import { st } from "../lib/texts";
import { Choice } from "./choice";
import { Icon } from "./icons";
import { T } from "./kit";
import { Tap } from "./motion";
import { BottomSheet, Select } from "./select";
import { fonts, useColors } from "./theme";

export const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;
const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;
export const TIME_RANGES = [
  { id: "morning", label: "صباحاً", from: "05:00", to: "12:00" },
  { id: "afternoon", label: "عصراً", from: "12:00", to: "17:00" },
  { id: "evening", label: "مساءً", from: "17:00", to: "21:00" },
  { id: "night", label: "ليلاً", from: "21:00", to: "23:59" },
] as const;

/** The days a quick chip means, in Baghdad: today, tomorrow, this week, the weekend (Friday and Saturday). */
export function dayRange(id: "today" | "tomorrow" | "week" | "weekend"): { dateFrom: string; dateTo: string } {
  const days = comingDays(8);
  if (id === "today") return { dateFrom: days[0].date, dateTo: days[0].date };
  if (id === "tomorrow") return { dateFrom: days[1].date, dateTo: days[1].date };
  if (id === "week") return { dateFrom: days[0].date, dateTo: days[6].date };
  const fri = days.findIndex((d) => new Date(`${d.date}T12:00:00Z`).getUTCDay() === 5);
  const start = fri === -1 ? 0 : fri;
  return { dateFrom: days[start].date, dateTo: days[Math.min(start + 1, days.length - 1)].date };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T weight="bold" style={{ fontSize: 15 }}>{label}</T>
      {children}
    </View>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 }}>
      <T weight="semibold" style={{ flex: 1 }}>{label}</T>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: colors.accent, false: colors.line }} thumbColor="#fff" />
    </View>
  );
}

/**
 * Every filter the site's match search has, in a sheet: area, days, hours,
 * format, level, position, places left, price, how to join, confirmed
 * booking, full matches, and the order. «تطبيق» searches; «إعادة ضبط» clears.
 */
export function MatchFiltersSheet({ value, cityId, onApply, onClose }: { value: MatchFilters; cityId: string | null; onApply: (f: MatchFilters) => void; onClose: () => void }) {
  const colors = useColors();
  const [f, setF] = useState<MatchFilters>(value);
  const [areaList, setAreaList] = useState<Area[]>([]);
  const days = comingDays(14);
  useEffect(() => {
    void loadAreas().then(setAreaList);
  }, []);
  const set = (patch: Partial<MatchFilters>) => setF((prev) => ({ ...prev, ...patch }));
  const cityAreas = areaList.filter((a) => a.city_id === (f.city ?? cityId));
  const range = TIME_RANGES.find((r) => r.from === f.timeFrom && r.to === f.timeTo)?.id ?? null;

  return (
    <BottomSheet title={st("discovery.filters")} onClose={onClose}>
      {(close) => (
        <>
          <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 20 }} keyboardShouldPersistTaps="handled">
            {cityAreas.length ? (
              <Row label={st("discovery.area")}>
                <Select title={st("discovery.area")} placeholder={st("discovery.anyArea")} options={[{ value: "", label: st("discovery.anyArea") }, ...cityAreas.map((a) => ({ value: a.id, label: a.name_ar }))]} value={f.area ?? ""} onChange={(v) => set({ area: (v as string) || undefined })} />
              </Row>
            ) : null}
            <Row label="من يوم">
              <Select title="من يوم" placeholder={st("discovery.any")} options={[{ value: "", label: st("discovery.any") }, ...days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))]} value={f.dateFrom ?? ""} onChange={(v) => set({ dateFrom: (v as string) || undefined })} />
            </Row>
            <Row label="إلى يوم">
              <Select title="إلى يوم" placeholder={st("discovery.any")} options={[{ value: "", label: st("discovery.any") }, ...days.map((d) => ({ value: d.date, label: `${d.weekday} ${d.day} ${d.month}` }))]} value={f.dateTo ?? ""} onChange={(v) => set({ dateTo: (v as string) || undefined })} />
            </Row>
            <Row label="الوقت">
              <Choice options={TIME_RANGES.map((r) => ({ value: r.id, label: r.label }))} value={range} onChange={(v) => { const r = TIME_RANGES.find((x) => x.id === v)!; set(range === v ? { timeFrom: undefined, timeTo: undefined } : { timeFrom: r.from, timeTo: r.to }); }} />
            </Row>
            <Row label={st("discovery.format")}>
              <Choice options={FORMATS.map((x) => ({ value: x, label: formatLabel(x) }))} value={f.format ?? null} onChange={(v) => set({ format: f.format === v ? undefined : (v as string) })} />
            </Row>
            <Row label={st("discovery.skill")}>
              <Choice options={SKILLS.map((x) => ({ value: x, label: st(`enums.skill.${x}`) }))} value={f.skill ?? null} onChange={(v) => set({ skill: f.skill === v ? undefined : (v as string) })} />
            </Row>
            <Row label={st("discovery.position")}>
              <Choice options={POSITIONS.map((x) => ({ value: x, label: st(`enums.position.${x}`) }))} value={f.position ?? null} onChange={(v) => set({ position: f.position === v ? undefined : (v as string) })} />
            </Row>
            <Row label={st("discovery.minSlots")}>
              <Choice options={["1", "2", "3", "5"].map((n) => ({ value: n, label: `${n}+` }))} value={f.minSlots ? String(f.minSlots) : null} onChange={(v) => set({ minSlots: f.minSlots === Number(v) ? undefined : Number(v) })} />
            </Row>
            <Row label={st("discovery.maxPrice")}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: colors.lineStrong, borderRadius: 16, paddingHorizontal: 14, backgroundColor: colors.surface }}>
                <Icon name="money" size={18} color={colors.muted} />
                <TextInput
                  value={f.maxPrice ? String(f.maxPrice) : ""}
                  onChangeText={(t) => set({ maxPrice: Number(t.replace(/[^\d]/g, "")) || undefined })}
                  keyboardType="number-pad"
                  placeholder={st("discovery.any")}
                  placeholderTextColor={colors.faint}
                  accessibilityLabel={st("discovery.maxPrice")}
                  style={{ flex: 1, minHeight: 50, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }}
                />
              </View>
            </Row>
            <Row label={st("discovery.joinPolicy")}>
              <Choice options={[{ value: "open", label: st("discovery.policyOpen") }, { value: "approval", label: st("discovery.policyApproval") }]} value={f.joinPolicy ?? null} onChange={(v) => set({ joinPolicy: f.joinPolicy === v ? undefined : (v as string) })} />
            </Row>
            <View>
              <Toggle label={st("discovery.onlyWithSlots")} value={f.includeFull === false} onChange={(v) => set({ includeFull: v ? false : undefined })} />
              <Toggle label={st("discovery.onlyBooked")} value={Boolean(f.bookingConfirmed)} onChange={(v) => set({ bookingConfirmed: v || undefined })} />
            </View>
            <Row label={st("discovery.sort")}>
              <Choice
                options={[
                  { value: "time", label: st("discovery.sortTime") },
                  { value: "relevance", label: st("discovery.sortRelevance") },
                  ...(f.near ? [{ value: "distance", label: st("discovery.sortDistance") }] : []),
                ]}
                value={f.sort ?? (f.near ? "distance" : "time")}
                onChange={(v) => set({ sort: v as MatchFilters["sort"] })}
              />
            </Row>
          </ScrollView>
          <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }}>
            <Tap onPress={() => setF({ query: f.query, city: f.city, near: f.near })} accessibilityRole="button" style={{ flex: 1, minHeight: 50, borderRadius: 999, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}>
              <T weight="bold">{st("discovery.reset")}</T>
            </Tap>
            <Tap
              onPress={() => {
                onApply(f);
                close();
              }}
              feedback="press"
              accessibilityRole="button"
              style={{ flex: 2, minHeight: 50, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}
            >
              <T weight="bold" style={{ color: colors.accentInk }}>{st("discovery.apply")}</T>
            </Tap>
          </View>
        </>
      )}
    </BottomSheet>
  );
}
