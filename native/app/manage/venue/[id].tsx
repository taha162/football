import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, TextInput, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Image } from "expo-image";
import { useAuth } from "../../../src/lib/auth";
import { dbCode, errorText } from "../../../src/lib/errors";
import { clock, comingDays, formatDateTime, formatPrice, formatTime } from "../../../src/lib/format";
import { pickPicture, siteUpload } from "../../../src/lib/media";
import { publicUrl, supabase } from "../../../src/lib/supabase";
import { st } from "../../../src/lib/texts";
import { FORMATS, loadManagedVenue, loadVenueBookings, SURFACES, venueActions, venueReport, type Field, type ManagedVenue, type StaffBooking } from "../../../src/lib/venue-manage";
import { Panel, Section, SmallButton, Stat, Tag, WideButton } from "../../../src/ui/bits";
import { Choice } from "../../../src/ui/choice";
import { FormRow, Input, Toggle } from "../../../src/ui/form";
import { Icon } from "../../../src/ui/icons";
import { Avatar, Button, Notice, T } from "../../../src/ui/kit";
import { PromptSheet } from "../../../src/ui/menu";
import { haptic, Rise, Tap } from "../../../src/ui/motion";
import { Select } from "../../../src/ui/select";
import { Skeleton } from "../../../src/ui/skeleton";
import { fonts, useColors } from "../../../src/ui/theme";
import { VenueForm } from "../../../src/ui/venue-form";

const TABS = ["bookings", "fields", "hours", "profile", "staff", "reports"] as const;
type Tab = (typeof TABS)[number];
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
type Result = PromiseLike<{ error: { message?: string; code?: string } | null }>;

/**
 * A venue's dashboard (the site's /manage/venues/[id]): bookings to answer
 * and the day's calendar, courts and prices, opening hours, the deposit, the
 * photos and the details, the staff, and the last 30 days. Staff see the
 * bookings only; every action is checked again by the database.
 */
export default function ManageVenue() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ id: string; tab?: string }>();
  const id = params.id;
  const { session, profile } = useAuth();
  const me = session?.user.id ?? "";
  const [data, setData] = useState<Awaited<ReturnType<typeof loadManagedVenue>> | null>(null);
  const [tab, setTab] = useState<Tab>(TABS.find((x) => x === params.tab) ?? "bookings");
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!me) return;
    const d = await loadManagedVenue(id, me);
    setData(d);
    if (d.venue) navigation.setOptions({ title: d.venue.name });
  }, [id, me, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const act = async (run: () => Result, success: string) => {
    setNotice(null);
    const { error } = await run();
    if (error) {
      haptic.warning();
      setNotice({ tone: "danger", text: errorText(dbCode(error)) });
      return false;
    }
    haptic.success();
    setNotice({ tone: "success", text: st(`success.${success}`) });
    await load();
    return true;
  };

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={120} radius={22} />
        <Skeleton height={260} radius={22} />
      </View>
    );
  }
  const v = data.venue;
  if (!v) return <View style={{ flex: 1, padding: 24, backgroundColor: colors.bg }}><Notice tone="warning">لم نجد هذا الملعب</Notice></View>;
  const moderating = !data.role && (profile?.roles ?? []).some((r) => r === "admin" || r === "moderator");
  // A screen guard only; the database decides who may do what.
  if (!data.role && !moderating) return <View style={{ flex: 1, padding: 24, backgroundColor: colors.bg }}><Notice tone="warning">{st("errors.forbidden")}</Notice></View>;
  const canManage = data.role === "owner" || data.role === "manager";
  const currency = v.city?.currency ?? "IQD";
  const tabs = TABS.filter((x) => canManage || x === "bookings");
  const depositMissing = v.booking_mode === "platform" && data.deposit > 0 && !v.deposit_instructions?.trim();

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Tag text={data.role ? st(`venueDashboard.role.${data.role}`) : st("venueDashboard.role.platform")} tone={colors.accentText} />
        <View style={{ flex: 1 }} />
        <SmallButton icon="venue" label={st("venueDashboard.viewPublic")} onPress={() => router.push(`/venue/${v.id}`)} />
      </View>
      {moderating ? <Notice tone="info">{st("venueDashboard.platformNote")}</Notice> : null}
      {v.verification_status !== "verified" ? (
        <Panel style={{ borderColor: v.verification_status === "rejected" ? colors.danger : colors.info }}>
          <T weight="bold">{st(`venuePage.verification.${v.verification_status}`)}</T>
          <T muted>{v.verification_note ?? st("venueDashboard.verificationExplain")}</T>
          {canManage && ["unverified", "rejected"].includes(v.verification_status) ? <SmallButton icon="verified" label={st("venueDashboard.requestVerification")} tone="accent" onPress={() => void act(() => venueActions.requestVerification(v.id), "verification_requested")} /> : null}
        </Panel>
      ) : null}
      {v.hours.length === 0 ? (
        <Panel style={{ borderColor: colors.warning }}>
          <T weight="bold">{st("venueDashboard.hoursMissingTitle")}</T>
          <T muted>{st("venueDashboard.hoursMissingBody")}</T>
          {canManage ? <SmallButton icon="countdown" label={st("venueDashboard.hoursMissingAction")} tone="accent" onPress={() => setTab("hours")} /> : null}
        </Panel>
      ) : null}
      {depositMissing ? (
        <Panel style={{ borderColor: colors.warning }}>
          <T weight="bold">{st("venueDashboard.depositMissingTitle")}</T>
          <T muted>{st("venueDashboard.depositMissingBody", { amount: formatPrice(data.deposit, currency) })}</T>
          {canManage ? <SmallButton icon="money" label={st("venueDashboard.depositMissingAction")} tone="accent" onPress={() => setTab("profile")} /> : null}
        </Panel>
      ) : null}
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityRole="tablist" accessibilityLabel={st("venueDashboard.sections")}>
        {tabs.map((x) => {
          const on = tab === x;
          return (
            <Tap key={x} onPress={() => setTab(x)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
              <T weight="bold" style={{ color: on ? colors.bg : colors.ink }}>{x === "fields" && v.fields.length <= 1 ? st("venueDashboard.tabs.court") : st(`venueDashboard.tabs.${x}`)}</T>
            </Tap>
          );
        })}
      </ScrollView>

      {tab === "bookings" ? <BookingsTab venue={v} act={act} /> : null}
      {tab === "fields" && canManage ? <FieldsTab venue={v} act={act} /> : null}
      {tab === "hours" && canManage ? <HoursTab venue={v} act={act} /> : null}
      {tab === "profile" && canManage ? <ProfileTab venue={v} deposit={data.deposit} act={act} onChanged={load} setNotice={setNotice} /> : null}
      {tab === "staff" && canManage ? <StaffTab venueId={v.id} isOwner={data.role === "owner"} act={act} /> : null}
      {tab === "reports" && canManage ? <ReportsTab venueId={v.id} currency={currency} /> : null}
    </ScrollView>
  );
}

type Act = (run: () => Result, success: string) => Promise<boolean>;

/** Requests to answer, deposits to give back, a day's calendar by court, and recording a booking by hand. */
function BookingsTab({ venue, act }: { venue: ManagedVenue; act: Act }) {
  const colors = useColors();
  const days = useMemo(() => comingDays(30), []);
  const [date, setDate] = useState(days[0].date);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadVenueBookings>> | null>(null);
  const [manual, setManual] = useState({ field: venue.fields.find((f) => f.is_active)?.id ?? "", time: "20:00", duration: "60", kind: "manual" as "manual" | "block", name: "", price: "" });
  const load = useCallback(async () => setData(await loadVenueBookings(venue.id, date)), [venue.id, date]);
  useEffect(() => {
    void load();
  }, [load]);
  const run: Act = async (r, s) => {
    const ok = await act(r, s);
    await load();
    return ok;
  };
  const courts = venue.fields.filter((f) => f.is_active);
  if (!data) return <Skeleton height={200} radius={22} />;
  return (
    <View style={{ gap: 22 }}>
      {data.refunds.length ? (
        <Section title={st("venueDashboard.refundsDue", { count: data.refunds.length })}>
          {data.refunds.map((b) => <StaffRow key={b.id} b={b} conv={data.conversations.get(b.id)} act={run} />)}
        </Section>
      ) : null}
      <Section title={st("venueDashboard.pendingRequests", { count: data.pending.length })}>
        {data.pending.length === 0 ? <T muted>{st("venueDashboard.noPending")}</T> : null}
        {data.pending.map((b) => <StaffRow key={b.id} b={b} conv={data.conversations.get(b.id)} act={run} />)}
      </Section>
      <Section title={st("venueDashboard.calendar")}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {days.slice(0, 14).map((d) => {
            const on = d.date === date;
            return (
              <Tap key={d.date} onPress={() => setDate(d.date)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ width: 62, borderRadius: 18, paddingVertical: 8, alignItems: "center", backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
                <T style={{ fontSize: 11, color: on ? colors.bg : colors.muted }}>{d.weekday}</T>
                <T style={{ fontFamily: fonts.score, fontSize: 22, color: on ? colors.accent : colors.ink }}>{d.day}</T>
              </Tap>
            );
          })}
        </ScrollView>
        {courts.map((f) => {
          const list = data.day.filter((b) => b.field_id === f.id);
          return (
            <Panel key={f.id}>
              {courts.length > 1 ? <T weight="bold">{f.name}</T> : null}
              {list.length === 0 ? <T muted>{st("venueDashboard.free")}</T> : null}
              {list.map((b) => (
                <View key={b.id} style={{ flexDirection: "row", gap: 8, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: b.status === "requested" ? `${colors.warning}14` : colors.surface2, borderWidth: b.status === "requested" ? 1 : 0, borderStyle: "dashed", borderColor: colors.warning }}>
                  <T weight="bold" style={{ direction: "ltr" }}>{formatTime(b.starts_at)}–{formatTime(b.ends_at)}</T>
                  <T muted style={{ flex: 1 }} numberOfLines={1}>{b.kind === "block" ? st("venueDashboard.blocked") : b.requester?.display_name ?? b.customer_name ?? st("venueDashboard.walkIn")}{b.status === "requested" ? ` · ${st("venueDashboard.held")}` : ""}</T>
                </View>
              ))}
            </Panel>
          );
        })}
        {data.day.filter((b) => b.status !== "requested").map((b) => <StaffRow key={b.id} b={b} conv={data.conversations.get(b.id)} act={run} />)}
      </Section>
      {courts.length ? (
        <Section title={st("venueDashboard.manualBooking")}>
          <Panel style={{ gap: 12 }}>
            {courts.length > 1 ? (
              <FormRow label={st("venueDashboard.field")}>
                <Choice options={courts.map((f) => ({ value: f.id, label: f.name }))} value={manual.field} onChange={(field) => setManual({ ...manual, field: field as string })} />
              </FormRow>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FormRow label={st("venueDashboard.start")}>
                  <Select title={st("venueDashboard.start")} options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={manual.time} onChange={(time) => setManual({ ...manual, time: time as string })} />
                </FormRow>
              </View>
              <View style={{ flex: 1 }}>
                <FormRow label={st("venueDashboard.duration")}>
                  <Select title={st("venueDashboard.duration")} options={["30", "60", "90", "120", "180", "240"].map((d) => ({ value: d, label: st("venueDashboard.minutes", { count: Number(d) }) }))} value={manual.duration} onChange={(duration) => setManual({ ...manual, duration: duration as string })} />
                </FormRow>
              </View>
            </View>
            <FormRow label={st("venueDashboard.kindLabel")}>
              <Choice options={[{ value: "manual", label: st("venueDashboard.kindManual") }, { value: "block", label: st("venueDashboard.kindBlock") }]} value={manual.kind} onChange={(kind) => setManual({ ...manual, kind: kind as "manual" | "block" })} />
            </FormRow>
            {manual.kind === "manual" ? (
              <FormRow label={st("venueDashboard.customerName")}>
                <Input value={manual.name} onChangeText={(name) => setManual({ ...manual, name })} maxLength={100} accessibilityLabel={st("venueDashboard.customerName")} />
              </FormRow>
            ) : null}
            <FormRow label={st("venueDashboard.priceOverride")} hint={st("venueDashboard.priceOverrideHint")}>
              <Input value={manual.price} onChangeText={(price) => setManual({ ...manual, price: price.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("venueDashboard.priceOverride")} />
            </FormRow>
            <Button
              label={st("venueDashboard.record")}
              disabled={!manual.field}
              onPress={() =>
                void run(
                  () => venueActions.manual(manual.field, { start: `${date} ${manual.time}`, duration: Number(manual.duration), kind: manual.kind, customer_name: manual.name.trim() || undefined, price: manual.price ? Number(manual.price) : undefined }),
                  manual.kind === "block" ? "time_blocked" : "booking_recorded",
                )
              }
            />
          </Panel>
        </Section>
      ) : null}
    </View>
  );
}

/** One booking, for the venue's staff: answer it, the deposit, the outcome, cancelling, the customer's chat. */
function StaffRow({ b, conv, act }: { b: StaffBooking; conv?: string; act: Act }) {
  const colors = useColors();
  const router = useRouter();
  const [rejecting, setRejecting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const started = Date.parse(b.starts_at) <= Date.now();
  const ended = Date.parse(b.ends_at) <= Date.now();
  const deposit = b.deposit_amount != null ? formatPrice(b.deposit_amount, b.currency) : null;
  const depositSent = b.deposit_status === "reported" || b.deposit_status === "received";
  const showDeposit = b.deposit_status != null && (b.deposit_status !== "pending" || b.status === "requested");
  return (
    <Panel style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <T weight="bold" style={{ fontSize: 16 }}>{b.kind === "block" ? st("bookings.blocked") : b.requester?.display_name ?? b.customer_name ?? st("bookings.walkIn")}</T>
        <Tag text={st(`bookings.status.${b.status}`)} tone={b.status === "confirmed" ? colors.success : b.status === "requested" ? colors.warning : b.status === "rejected" || b.status === "no_show" ? colors.danger : undefined} />
        {showDeposit ? <Tag text={st(`bookings.depositStatus.${b.deposit_status}`)} tone={colors.info} /> : null}
        {b.kind !== "customer" ? <Tag text={st(`bookings.kind.${b.kind}`)} /> : null}
        {b.match_id ? <Tap onPress={() => router.push(`/match/${b.match_id}`)}><Tag text={st("bookings.linkedMatch")} tone={colors.info} /></Tap> : null}
      </View>
      <T muted>{b.field?.name} · {formatDateTime(b.starts_at)} – {formatTime(b.ends_at)}{b.kind !== "block" ? ` · ${formatPrice(b.price_total, b.currency)}` : ""}{deposit && showDeposit ? ` · ${st("bookings.depositAmount", { amount: deposit })}` : ""}</T>
      {b.status === "requested" && b.deposit_status === "pending" && b.expires_at ? <T>{st("bookings.staffPending", { amount: deposit ?? "", time: formatTime(b.expires_at) })}</T> : null}
      {b.status === "requested" && b.deposit_status === "reported" ? <T weight="semibold" style={{ color: colors.accentText }}>{st("bookings.staffReported", { reference: b.deposit_reference ?? "" })}</T> : null}
      {b.customer_note ? <T>{b.customer_note}</T> : null}
      {b.decision_note === "slot_taken" ? <T muted>{st("bookings.slotTaken")}</T> : b.decision_note === "deposit_not_received" ? <T muted>{st("bookings.depositNotReceivedNote")}</T> : b.decision_note ? <T muted>{b.decision_note}</T> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {b.status === "requested" && !started ? (
          <>
            <SmallButton icon="check" label={b.deposit_status ? st("bookings.depositReceived") : st("bookings.approve")} tone="accent" onPress={() => void act(() => venueActions.decide(b.id, true), b.deposit_status ? "deposit_recorded" : "booking_approved")} />
            <SmallButton icon="close" label={b.deposit_status ? st("bookings.depositMissing") : st("bookings.reject")} tone="danger" onPress={() => setRejecting(true)} />
          </>
        ) : null}
        {b.deposit_status === "refund_due" ? <SmallButton icon="money" label={st("bookings.markRefunded")} onPress={() => void act(() => venueActions.refunded(b.id), "deposit_refunded")} /> : null}
        {["confirmed", "completed", "no_show"].includes(b.status) && started && b.kind !== "block" ? (
          <>
            <SmallButton icon="check" label={st("bookings.markCompleted")} onPress={() => void act(() => venueActions.outcome(b.id, "completed"), "saved")} />
            <SmallButton icon="block" label={st("bookings.markNoShow")} onPress={() => void act(() => venueActions.outcome(b.id, "no_show"), "saved")} />
          </>
        ) : null}
        {["requested", "confirmed"].includes(b.status) && !ended ? <SmallButton icon="trash" label={st("bookings.cancel")} tone="danger" onPress={() => setCancelling(true)} /> : null}
        {conv ? <SmallButton icon="messages" label={st("bookings.message")} onPress={() => router.push({ pathname: "/chat/[id]", params: { id: conv } })} /> : null}
      </View>
      {rejecting ? (
        <PromptSheet
          title={b.deposit_status ? st("bookings.depositMissingTitle") : st("bookings.rejectTitle")}
          label={st("bookings.rejectReason")}
          hint={b.deposit_status ? st("bookings.depositMissingNote") : undefined}
          maxLength={300}
          saveLabel={b.deposit_status ? st("bookings.depositMissing") : st("bookings.reject")}
          onSave={(note) => void act(() => venueActions.decide(b.id, false, note), "booking_rejected")}
          onClose={() => setRejecting(false)}
        />
      ) : null}
      {cancelling ? (
        <PromptSheet
          title={st("bookings.cancelTitle")}
          label={st("bookings.reason")}
          hint={depositSent ? st("bookings.cancelStaffRefundNote", { amount: deposit ?? "" }) : st("bookings.cancelStaffNote")}
          maxLength={300}
          saveLabel={st("bookings.cancel")}
          onSave={(reason) => void act(() => venueActions.cancel(b.id, reason), "booking_cancelled")}
          onClose={() => setCancelling(false)}
        />
      ) : null}
    </Panel>
  );
}

/** Courts: each one's details and its prices by day and time. */
function FieldsTab({ venue, act }: { venue: ManagedVenue; act: Act }) {
  const single = venue.fields.length <= 1;
  const [more, setMore] = useState(false);
  return (
    <View style={{ gap: 16 }}>
      {venue.fields.length === 0 ? (
        <Panel>
          <T weight="bold" style={{ fontSize: 16 }}>{st("venueDashboard.addField")}</T>
          <T muted>{st("venueDashboard.firstCourtHint")}</T>
          <FieldForm venueId={venue.id} act={act} />
        </Panel>
      ) : (
        venue.fields.map((f) => (
          <Panel key={f.id} style={{ gap: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {!single ? <T weight="bold" style={{ fontSize: 16 }}>{f.name}</T> : null}
              {!f.is_active ? <Tag text={st("venueDashboard.inactive")} /> : null}
            </View>
            <FieldForm venueId={venue.id} field={f} single={single} act={act} />
            <PricingForm field={f} act={act} />
          </Panel>
        ))
      )}
      {venue.fields.length ? (
        single && !more ? (
          <WideButton icon="add" label={st("venueDashboard.moreCourts")} onPress={() => setMore(true)} />
        ) : (
          <Panel>
            <T weight="bold" style={{ fontSize: 16 }}>{st("venueDashboard.addField")}</T>
            {single ? <T muted>{st("venueDashboard.moreCourtsHint")}</T> : null}
            <FieldForm venueId={venue.id} act={act} />
          </Panel>
        )
      ) : null}
    </View>
  );
}

function FieldForm({ venueId, field, single, act }: { venueId: string; field?: Field; single?: boolean; act: Act }) {
  const [f, setF] = useState({ name: field?.name ?? "", surface: field?.surface ?? "artificial_turf", price: field ? String(field.price_per_hour) : "", formats: field?.formats ?? [], is_covered: field?.is_covered ?? false, has_lights: field?.has_lights ?? true, is_active: field?.is_active ?? true });
  return (
    <View style={{ gap: 12 }}>
      {!single ? (
        <FormRow label={st("venueDashboard.fieldName")}>
          <Input value={f.name} onChangeText={(name) => setF({ ...f, name })} maxLength={60} accessibilityLabel={st("venueDashboard.fieldName")} />
        </FormRow>
      ) : null}
      <FormRow label={st("venueDashboard.pricePerHour")} hint={st("venueDashboard.currencyHint")}>
        <Input value={f.price} onChangeText={(price) => setF({ ...f, price: price.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={9} accessibilityLabel={st("venueDashboard.pricePerHour")} />
      </FormRow>
      <FormRow label={st("venueDashboard.surface")}>
        <Choice options={SURFACES.map((s) => ({ value: s, label: st(`venuePage.surface.${s}`) }))} value={f.surface} onChange={(surface) => setF({ ...f, surface: surface as string })} />
      </FormRow>
      <FormRow label={st("venueDashboard.formats")}>
        <Choice multiple options={FORMATS.map((x) => ({ value: x, label: x.replace("v", " × ") }))} value={f.formats} onChange={(formats) => setF({ ...f, formats: formats as string[] })} />
      </FormRow>
      <Toggle label={st("venuePage.covered")} value={f.is_covered} onChange={(is_covered) => setF({ ...f, is_covered })} />
      <Toggle label={st("venuePage.lights")} value={f.has_lights} onChange={(has_lights) => setF({ ...f, has_lights })} />
      {field ? <Toggle label={st("venueDashboard.active")} value={f.is_active} onChange={(is_active) => setF({ ...f, is_active })} /> : null}
      <Button
        label={field ? st("venueDashboard.saveField") : st("venueDashboard.addField")}
        variant={field ? "secondary" : "primary"}
        disabled={!f.price || (!single && !f.name.trim())}
        onPress={() => void act(() => venueActions.upsertField(venueId, { id: field?.id, name: single && field ? field.name : f.name.trim(), surface: f.surface, formats: f.formats, is_covered: f.is_covered, has_lights: f.has_lights, price_per_hour: Number(f.price), is_active: f.is_active }), "field_saved")}
      />
    </View>
  );
}

/** Up to six price rules for a court (days, from, to, price); an empty price drops the rule. */
function PricingForm({ field, act }: { field: Field; act: Act }) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [rules, setRules] = useState(() => [...field.rules.map((r) => ({ days: r.weekdays, start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5), price: String(r.price_per_hour) })), ...Array.from({ length: Math.max(0, 3 - field.rules.length) }, () => ({ days: [] as number[], start: "18:00", end: "00:00", price: "" }))].slice(0, 6));
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 }}>
      <Tap onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name="money" size={18} color={colors.accentText} weight="duotone" />
        <T weight="bold" style={{ flex: 1 }}>{st("venueDashboard.pricingRules", { count: field.rules.length })}</T>
        <Icon name="down" size={16} color={colors.muted} />
      </Tap>
      {open ? (
        <>
          <T muted style={{ fontSize: 12 }}>{st("venueDashboard.pricingHint")}</T>
          {rules.map((r, i) => (
            <View key={i} style={{ gap: 8, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 10 }}>
              <T muted style={{ fontSize: 12 }}>{st("venueDashboard.rule", { n: i + 1 })}</T>
              <Choice multiple options={WEEK.map((d) => ({ value: String(d), label: DAYS[d] }))} value={r.days.map(String)} onChange={(d) => setRules(rules.map((x, j) => (j === i ? { ...x, days: (d as string[]).map(Number) } : x)))} />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Select title={st("venueDashboard.from")} options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={r.start} onChange={(start) => setRules(rules.map((x, j) => (j === i ? { ...x, start: start as string } : x)))} />
                </View>
                <View style={{ flex: 1 }}>
                  <Select title={st("venueDashboard.to")} options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={r.end} onChange={(end) => setRules(rules.map((x, j) => (j === i ? { ...x, end: end as string } : x)))} />
                </View>
              </View>
              <Input value={r.price} onChangeText={(p) => setRules(rules.map((x, j) => (j === i ? { ...x, price: p.replace(/[^\d]/g, "") } : x)))} keyboardType="number-pad" placeholder={st("venueDashboard.pricePerHour")} accessibilityLabel={st("venueDashboard.pricePerHour")} />
            </View>
          ))}
          <Button
            label={st("venueDashboard.savePricing")}
            variant="secondary"
            onPress={() =>
              void act(
                () => venueActions.pricing(field.id, rules.filter((r) => r.price && r.days.length && r.start !== r.end).map((r) => ({ weekdays: r.days, start_time: r.start, end_time: r.end, price_per_hour: Number(r.price) }))),
                "pricing_saved",
              )
            }
          />
        </>
      ) : null}
    </View>
  );
}

/** Each day open or closed, with its hours (closing earlier than opening means after midnight). */
function HoursTab({ venue, act }: { venue: ManagedVenue; act: Act }) {
  const colors = useColors();
  const [days, setDays] = useState(() =>
    Object.fromEntries(
      WEEK.map((d) => {
        const h = venue.hours.find((x) => x.weekday === d);
        return [d, { open: Boolean(h), opens: h?.opens.slice(0, 5) ?? "08:00", closes: h?.closes.slice(0, 5) ?? "00:00" }];
      }),
    ) as Record<number, { open: boolean; opens: string; closes: string }>,
  );
  return (
    <Panel style={{ gap: 12 }}>
      <T muted style={{ fontSize: 13 }}>{st("venueDashboard.hoursHint")}</T>
      {WEEK.map((d) => (
        <View key={d} style={{ gap: 6, borderTopWidth: d === WEEK[0] ? 0 : 1, borderTopColor: colors.line, paddingTop: d === WEEK[0] ? 0 : 10 }}>
          <Toggle label={DAYS[d]} value={days[d].open} onChange={(open) => setDays({ ...days, [d]: { ...days[d], open } })} />
          {days[d].open ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Select title={st("venueDashboard.opensOn", { day: DAYS[d] })} options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={days[d].opens} onChange={(opens) => setDays({ ...days, [d]: { ...days[d], opens: opens as string } })} />
              </View>
              <View style={{ flex: 1 }}>
                <Select title={st("venueDashboard.closesOn", { day: DAYS[d] })} options={TIMES.map((t) => ({ value: t, label: clock(t) }))} value={days[d].closes} onChange={(closes) => setDays({ ...days, [d]: { ...days[d], closes: closes as string } })} />
              </View>
            </View>
          ) : null}
        </View>
      ))}
      <SmallButton icon="copy" label={st("venueDashboard.sameHours", { day: DAYS[WEEK[0]] })} onPress={() => setDays(Object.fromEntries(WEEK.map((d) => [d, { ...days[WEEK[0]] }])) as typeof days)} />
      <Button label={st("venueDashboard.saveHours")} onPress={() => void act(() => venueActions.hours(venue.id, WEEK.filter((d) => days[d].open).map((d) => ({ weekday: d, opens: days[d].opens, closes: days[d].closes }))), "hours_saved")} />
    </Panel>
  );
}

/** The deposit, the photos, and the venue's details and booking settings. */
function ProfileTab({ venue, deposit, act, onChanged, setNotice }: { venue: ManagedVenue; deposit: number; act: Act; onChanged: () => Promise<void>; setNotice: (n: { tone: "success" | "danger"; text: string } | null) => void }) {
  const colors = useColors();
  const [instructions, setInstructions] = useState(venue.deposit_instructions ?? "");
  const [asCover, setAsCover] = useState(!venue.cover_image_path);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const upload = async (source: "library" | "camera") => {
    const picked = await pickPicture(source, { max: 1920 });
    if (!picked) return;
    setUploading(true);
    const res = await siteUpload("/api/app/venue-image", { venue_id: venue.id, as_cover: asCover ? "1" : "0" }, { image: picked.uri });
    setUploading(false);
    if (res.error) return setNotice({ tone: "danger", text: errorText(res.error) });
    haptic.success();
    setNotice({ tone: "success", text: st("success.image_uploaded") });
    await onChanged();
  };
  const remove = async (imageId: string) => {
    const res = await siteUpload("/api/app/venue-image", { image_id: imageId }, {});
    if (res.error) return setNotice({ tone: "danger", text: errorText(res.error) });
    setNotice({ tone: "success", text: st("success.image_removed") });
    await onChanged();
  };
  return (
    <View style={{ gap: 22 }}>
      <Section title={st("venueDashboard.depositTitle")}>
        <Panel style={{ gap: 10 }}>
          <T muted style={{ fontSize: 13 }}>{st("venueDashboard.depositHint", { amount: formatPrice(deposit, venue.city?.currency ?? "IQD") })}</T>
          <Input value={instructions} onChangeText={setInstructions} multiline maxLength={500} accessibilityLabel={st("venueDashboard.depositTitle")} />
          <Button label={st("venueDashboard.depositSave")} variant="secondary" onPress={() => void act(() => venueActions.deposit(venue.id, instructions.trim()), "deposit_instructions_saved")} />
        </Panel>
      </Section>
      <Section title={st("venueDashboard.photos")}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {venue.cover_image_path ? (
            <View style={{ width: "47%", aspectRatio: 4 / 3, borderRadius: 16, overflow: "hidden", borderWidth: 2, borderColor: colors.accent }}>
              <Image source={publicUrl("venue-images", venue.cover_image_path)} style={{ flex: 1 }} contentFit="cover" />
              <View style={{ position: "absolute", top: 6, left: 6 }}><Tag text={st("venueDashboard.cover")} tone={colors.accentText} /></View>
            </View>
          ) : null}
          {venue.images.map((img) => (
            <View key={img.id} style={{ width: "47%", gap: 4 }}>
              <View style={{ aspectRatio: 4 / 3, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: colors.line }}>
                <Image source={publicUrl("venue-images", img.path)} style={{ flex: 1 }} contentFit="cover" />
              </View>
              <SmallButton icon="trash" label={st("venueDashboard.removePhoto")} tone="danger" onPress={() => Alert.alert(st("venueDashboard.removePhoto"), "", [{ text: st("messages.cancel"), style: "cancel" }, { text: st("venueDashboard.removePhoto"), style: "destructive", onPress: () => void remove(img.id) }])} />
            </View>
          ))}
        </View>
        <Panel style={{ gap: 10 }}>
          <T weight="bold">{st("venueDashboard.uploadPhoto")}</T>
          <T muted style={{ fontSize: 12 }}>{st("venueDashboard.photoHint")}</T>
          <Toggle label={st("venueDashboard.useAsCover")} value={asCover} onChange={setAsCover} />
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            {uploading ? <ActivityIndicator color={colors.accentText} /> : null}
            <SmallButton icon="picture" label="المعرض" onPress={() => void upload("library")} disabled={uploading} />
            <SmallButton icon="camera" label="الكاميرا" onPress={() => void upload("camera")} disabled={uploading} />
          </View>
        </Panel>
      </Section>
      <Section title={st("venueDashboard.details")}>
        <VenueForm
          initial={{ name: venue.name, city_id: venue.city_id, area_id: venue.area_id ?? undefined, description: venue.description ?? undefined, address: venue.address ?? undefined, latitude: venue.latitude ?? undefined, longitude: venue.longitude ?? undefined, phone: venue.phone ?? undefined, whatsapp: venue.whatsapp ?? undefined, facilities: venue.facilities ?? [] }}
          settings={{ auto_confirm: venue.auto_confirm_bookings, buffer_minutes: venue.buffer_minutes, min_notice_minutes: venue.min_notice_minutes, max_advance_days: venue.max_advance_days, cancellation_deadline_hours: venue.cancellation_deadline_hours, cancellation_policy: venue.cancellation_policy ?? undefined }}
          busy={busy}
          error={null}
          onSubmit={async (v, { settings }) => {
            setBusy(true);
            await act(() => venueActions.update(venue.id, v, settings!), "venue_saved");
            setBusy(false);
          }}
        />
      </Section>
    </View>
  );
}

/** The staff: owner, managers (settings and bookings) and staff (bookings); the owner adds and removes. */
function StaffTab({ venueId, isOwner, act }: { venueId: string; isOwner: boolean; act: Act }) {
  const colors = useColors();
  const [staff, setStaff] = useState<{ user_id: string; role: string; profile: { display_name: string; avatar_path: string | null } | null }[]>([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; display_name: string }[] | null>(null);
  const [role, setRole] = useState<"staff" | "manager">("staff");
  const load = useCallback(async () => {
    const { data } = await supabase().from("venue_staff").select("user_id, role, profile:profiles!venue_staff_user_id_fkey(display_name, avatar_path)").eq("venue_id", venueId);
    setStaff((data ?? []) as unknown as typeof staff);
  }, [venueId]);
  useEffect(() => {
    void load();
  }, [load]);
  const search = async () => {
    if (q.trim().length < 2) return;
    const { data } = await supabase().from("profiles").select("id, display_name").ilike("display_name", `%${q.trim().replace(/[%_\\]/g, "")}%`).limit(8);
    const existing = new Set(staff.map((s) => s.user_id));
    setFound(((data ?? []) as { id: string; display_name: string }[]).filter((p) => !existing.has(p.id)));
  };
  return (
    <View style={{ gap: 14 }}>
      <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
        {staff.map((s, i) => (
          <View key={s.user_id} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
            <Avatar uri={publicUrl("avatars", s.profile?.avatar_path)} name={s.profile?.display_name ?? "?"} size={36} />
            <T style={{ flex: 1 }}>{s.profile?.display_name}</T>
            <Tag text={st(`venueDashboard.role.${s.role}`)} tone={s.role === "owner" ? colors.accentText : undefined} />
            {isOwner && s.role !== "owner" ? (
              <SmallButton
                icon="userRemove"
                label={st("venueDashboard.remove")}
                tone="danger"
                onPress={() => Alert.alert(st("venueDashboard.removeStaff"), "", [{ text: st("messages.cancel"), style: "cancel" }, { text: st("venueDashboard.remove"), style: "destructive", onPress: async () => { await act(() => venueActions.removeStaff(venueId, s.user_id), "staff_removed"); await load(); } }])}
              />
            ) : null}
          </View>
        ))}
      </View>
      <T muted style={{ fontSize: 12 }}>{st("venueDashboard.staffRoles")}</T>
      {isOwner ? (
        <Panel style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 12 }}>
              <Icon name="search" size={18} color={colors.muted} />
              <TextInput value={q} onChangeText={setQ} onSubmitEditing={() => void search()} returnKeyType="search" placeholder={st("venueDashboard.searchPeople")} placeholderTextColor={colors.faint} accessibilityLabel={st("venueDashboard.searchPeople")} style={{ flex: 1, minHeight: 44, color: colors.ink, fontFamily: fonts.regular, fontSize: 15, textAlign: "left" }} />
            </View>
            <Tap onPress={() => void search()} accessibilityRole="button" style={{ backgroundColor: colors.ink, borderRadius: 14, paddingHorizontal: 16, justifyContent: "center" }}>
              <T weight="bold" style={{ color: colors.bg }}>{st("venueDashboard.search")}</T>
            </Tap>
          </View>
          <Choice options={[{ value: "staff", label: st("venueDashboard.role.staff") }, { value: "manager", label: st("venueDashboard.role.manager") }]} value={role} onChange={(r) => setRole(r as "staff" | "manager")} />
          {(found ?? []).map((p) => (
            <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <T style={{ flex: 1 }}>{p.display_name}</T>
              <SmallButton icon="userAdd" label={st("venueDashboard.addStaff")} tone="accent" onPress={async () => { if (await act(() => venueActions.addStaff(venueId, p.id, role), "staff_saved")) { setFound((f) => f?.filter((x) => x.id !== p.id) ?? null); await load(); } }} />
            </View>
          ))}
        </Panel>
      ) : null}
    </View>
  );
}

/** The last 30 days in numbers. */
function ReportsTab({ venueId, currency }: { venueId: string; currency: string }) {
  const [r, setR] = useState<Awaited<ReturnType<typeof venueReport>> | null>(null);
  useEffect(() => {
    void venueReport(venueId).then(setR);
  }, [venueId]);
  if (!r) return <Skeleton height={200} radius={22} />;
  return (
    <Rise style={{ gap: 10 }}>
      <T muted>{st("venueDashboard.reportPeriod")}</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Stat value={r.requests} label={st("venueDashboard.stat.requests")} />
        <Stat value={r.confirmed} label={st("venueDashboard.stat.confirmed")} />
        <Stat value={r.rejected} label={st("venueDashboard.stat.rejected")} />
        <Stat value={r.cancelled} label={st("venueDashboard.stat.cancelled")} />
        <Stat value={r.hours} label={st("venueDashboard.stat.hours")} />
        <Stat value={`${r.noShowRate}%`} label={st("venueDashboard.stat.noShowRate")} />
      </View>
      <Panel>
        <T style={{ fontFamily: fonts.score, fontSize: 30 }}>{formatPrice(r.value, currency)}</T>
        <T weight="semibold">{st("venueDashboard.stat.value")}</T>
        <T muted style={{ fontSize: 12 }}>{st("venueDashboard.stat.valueHint")}</T>
      </Panel>
    </Rise>
  );
}
