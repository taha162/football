import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import {
  CONTENT_KINDS,
  deletionPreview,
  loadAudit,
  loadBookings,
  loadContent,
  loadPromotions,
  loadReports,
  loadSettings,
  loadStats,
  loadUsers,
  loadVenues,
  promotions,
  REPORT_STATUSES,
  STAT_KEYS,
  VERIFICATION,
  type AdminUser,
  type AuditRow,
  type ContentRow,
  type DeletionPreview,
  type Report,
} from "../lib/admin";
import { errorText, fieldText } from "../lib/errors";
import { formatDateTime, formatPrice } from "../lib/format";
import { pickPicture } from "../lib/media";
import { st } from "../lib/texts";
import { Chips, Code, Line, useAdminAct, useConfirm, type Say } from "./admin-kit";
import { EmptyState, Panel, SmallButton, Stat, Tag, WideButton } from "./bits";
import { FormRow, Input } from "./form";
import { Button, Notice, T } from "./kit";
import { Video, Voice } from "./media-player";
import { Menu, type MenuItem } from "./menu";
import { Rise } from "./motion";
import { BottomSheet, Select } from "./select";
import { SkeletonList } from "./skeleton";
import { useColors } from "./theme";

const a = (key: string, args?: Record<string, string | number>) => st(`admin.${key}`, args);
// Grouped Arabic-Indic digits, without Intl.NumberFormat (Hermes on Android has no Intl).
const n = (x: number) =>
  String(Math.round(x))
    .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
    .replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

function Loading() {
  return <SkeletonList count={3} height={120} />;
}

/** The overview: the platform's numbers (worked out every 5 minutes) and what waits. */
export function Overview({ go, noSecondFactor }: { go: (s: string) => void; noSecondFactor: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<Awaited<ReturnType<typeof loadStats>> | null>(null);
  useEffect(() => {
    void loadStats().then(setData);
  }, []);
  if (!data) return <Loading />;
  const s = data.stats;
  return (
    <View style={{ gap: 14 }}>
      {noSecondFactor ? (
        <Notice tone="warning">
          {a("secondFactorAdvice")} <T weight="bold" onPress={() => router.push("/security")} style={{ textDecorationLine: "underline" }}>{a("secondFactorAdviceAction")}</T>
        </Notice>
      ) : null}
      {data.error ? <Notice tone="danger">{a("loadError")}</Notice> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {STAT_KEYS.map((k, i) => (
          <Rise key={k} index={i} style={{ width: "48%" }}>
            <Stat value={n(s[k] ?? 0)} label={a(`stats.${k}`)} />
          </Rise>
        ))}
      </View>
      {s.computed_at ? <T muted style={{ fontSize: 12 }}>{a("statsAsOf", { time: formatDateTime(s.computed_at) })}</T> : null}
      {(s.reports_open ?? 0) > 0 ? <WideButton icon="flag" label={a("reviewReports")} primary onPress={() => go("reports")} /> : null}
      {(s.venues_pending_verification ?? 0) > 0 ? <WideButton icon="verified" label={a("reviewVenues")} onPress={() => go("venues")} /> : null}
    </View>
  );
}

function targetHref(type: string, id: string, snapshot: Record<string, unknown>): Href | null {
  switch (type) {
    case "user": return `/player/${id}`;
    case "match": return `/match/${id}`;
    case "team": return `/team/${id}`;
    case "venue": return `/venue/${id}`;
    case "tournament": return `/tournament/${id}`;
    case "message": return snapshot.sender_id ? `/player/${String(snapshot.sender_id)}` : null;
    default: return null;
  }
}

/** Reports by status: what was reported and by whom, its media, and what a moderator can do. */
export function Reports({ say }: { say: Say }) {
  const router = useRouter();
  const [status, setStatus] = useState<(typeof REPORT_STATUSES)[number]>("open");
  const [data, setData] = useState<Awaited<ReturnType<typeof loadReports>> | null>(null);
  const load = useCallback(async () => setData(await loadReports(status)), [status]);
  useEffect(() => {
    setData(null);
    void load();
  }, [load]);
  const { run, busy } = useAdminAct(say, load);
  const { ask, sheet } = useConfirm();
  return (
    <View style={{ gap: 14 }}>
      <T muted>{a("reportsDescription")}</T>
      <Chips options={REPORT_STATUSES.map((s) => ({ value: s, label: a(`reportStatuses.${s}`) }))} value={status} onChange={setStatus} />
      {!data ? <Loading /> : data.rows.length === 0 ? <EmptyState icon="flag" title={a("noReports")} /> : null}
      {data?.rows.map((rep, i) => (
        <Rise key={rep.id} index={i}>
          <ReportCard
            rep={rep}
            media={data.media[rep.target_id]}
            busy={busy}
            onView={(href) => router.push(href)}
            ask={ask}
            run={run}
          />
        </Rise>
      ))}
      {sheet}
    </View>
  );
}

function ReportCard({ rep, media, busy, onView, ask, run }: { rep: Report; media?: { image?: string; voice?: string; video?: string }; busy: boolean; onView: (h: Href) => void; ask: ReturnType<typeof useConfirm>["ask"]; run: (op: string, input: Record<string, unknown>) => Promise<boolean> }) {
  const colors = useColors();
  const snapshot = rep.snapshot ?? {};
  const href = targetHref(rep.target_type, rep.target_id, snapshot);
  const hideable = ["match", "team", "venue", "tournament", "review"].includes(rep.target_type);
  const userTarget = rep.target_type === "user" ? rep.target_id : rep.target_type === "message" && snapshot.sender_id ? String(snapshot.sender_id) : null;
  const [next, setNext] = useState(rep.status === "open" ? "in_review" : rep.status);
  const [note, setNote] = useState(rep.resolution_note ?? "");
  return (
    <Panel style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <Tag text={st(`report.categories.${rep.category}`)} tone={colors.danger} />
        <Tag text={a(`targets.${rep.target_type}`)} />
        <T muted style={{ fontSize: 12 }}>{formatDateTime(rep.created_at)} · {a("reportedBy", { name: rep.reporter?.display_name ?? "—" })}</T>
      </View>
      {rep.details ? <T>{rep.details}</T> : null}
      <Code value={snapshot} />
      {media?.image ? <Image source={media.image} accessibilityLabel={a("reportedPicture")} style={{ width: "100%", height: 220, borderRadius: 12 }} contentFit="contain" /> : null}
      {media?.voice ? <Voice uri={media.voice} /> : null}
      {media?.video ? <Video uri={media.video} /> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {href ? <SmallButton icon="eye" label={a("viewTarget")} onPress={() => onView(href)} /> : null}
        {hideable ? <SmallButton icon="eyeOff" label={a("hideContent")} tone="danger" onPress={() => ask({ title: a("hideContent"), confirm: a("hideContent"), reason: "required", run: (reason) => void run("set_hidden", { entity_type: rep.target_type, entity_id: rep.target_id, hidden: true, reason }) })} /> : null}
        {rep.target_type === "message" && /^\d+$/.test(rep.target_id) ? (
          <SmallButton icon="trash" label={a("removeMessage")} tone="danger" onPress={() => ask({ title: a("removeMessage"), body: a("removeMessageDescription"), confirm: a("removeMessage"), reason: "required", run: (reason) => void run("remove_message", { message_id: rep.target_id, reason }) })} />
        ) : null}
        {userTarget ? <SmallButton icon="block" label={a("suspendUser")} tone="danger" onPress={() => ask({ title: a("suspendUser"), body: a("suspendDescription"), confirm: a("suspend"), reason: "required", run: (reason) => void run("set_user_status", { user_id: userTarget, status: "suspended", reason }) })} /> : null}
      </View>
      <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 }}>
        <Select title={a("reportStatus")} options={REPORT_STATUSES.map((s) => ({ value: s, label: a(`reportStatuses.${s}`) }))} value={next} onChange={(v) => setNext(v as string)} />
        <Input value={note} onChangeText={setNote} placeholder={a("resolutionNote")} accessibilityLabel={a("resolutionNote")} maxLength={1000} multiline />
        <Button label={a("update")} busy={busy} onPress={() => void run("update_report", { report_id: rep.id, status: next, note })} />
      </View>
    </Panel>
  );
}

/** Members (admins only): search, suspend or restore, roles, two-step reset, and deleting a member. */
export function Users({ say, me }: { say: Say; me: string }) {
  const router = useRouter();
  const colors = useColors();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Awaited<ReturnType<typeof loadUsers>> | null>(null);
  const load = useCallback(async () => setData(await loadUsers(search, page)), [search, page]);
  useEffect(() => {
    void load();
  }, [load]);
  const { run } = useAdminAct(say, load);
  const { ask, sheet } = useConfirm();
  const [menu, setMenu] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);

  const items = (u: AdminUser): MenuItem[] => [
    { icon: "account", label: "الملف الشخصي", onPress: () => router.push(`/player/${u.id}`) },
    u.status === "active"
      ? { icon: "block", label: a("suspend"), tone: "danger", onPress: () => ask({ title: a("suspendUser"), body: a("suspendDescription"), confirm: a("suspend"), reason: "required", run: (reason) => void run("set_user_status", { user_id: u.id, status: "suspended", reason }) }) }
      : { icon: "check", label: a("restore"), onPress: () => void run("set_user_status", { user_id: u.id, status: "active" }) },
    ...(["moderator", "admin"] as const).map((role): MenuItem =>
      u.roles.includes(role)
        ? { icon: "userRemove", label: a(`revoke.${role}`), onPress: () => ask({ title: a(`revoke.${role}`), confirm: a(`revoke.${role}`), run: () => void run("set_role", { user_id: u.id, role, grant: false }) }) }
        : { icon: "crown", label: a(`grant.${role}`), hint: a(`grantDescription.${role}`), onPress: () => ask({ title: a(`grant.${role}`), body: a(`grantDescription.${role}`), confirm: a(`grant.${role}`), destructive: false, run: () => void run("set_role", { user_id: u.id, role, grant: true }) }) },
    ),
    ...(data?.secondFactor.has(u.id) ? [{ icon: "shield" as const, label: a("resetSecondFactor"), hint: a("resetSecondFactorDescription"), onPress: () => ask({ title: a("resetSecondFactor"), confirm: a("resetSecondFactor"), reason: "optional", run: (reason) => void run("reset_second_factor", { user_id: u.id, reason }) }) }] : []),
    // An admin must lose the role before they can be deleted.
    ...(u.roles.includes("admin") ? [] : [{ icon: "trash" as const, label: a("deleteMember"), tone: "danger" as const, onPress: () => setDeleting(u) }]),
  ];

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input value={q} onChangeText={setQ} placeholder={a("searchUsers")} accessibilityLabel={a("searchUsers")} returnKeyType="search" onSubmitEditing={() => { setPage(0); setSearch(q.trim().slice(0, 80)); }} />
        </View>
        <SmallButton icon="search" label={a("search")} onPress={() => { setPage(0); setSearch(q.trim().slice(0, 80)); }} />
      </View>
      {!data ? <Loading /> : data.rows.length === 0 ? <EmptyState icon="players" title={"لا نتائج"} /> : null}
      {data?.rows.map((u, i) => {
        const phoneOnly = (u.email ?? "").endsWith("@phone.malaab.invalid");
        return (
          <Rise key={u.id} index={i}>
            <Panel style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <T weight="bold" style={{ fontSize: 16 }}>{u.display_name}</T>
                {u.status === "suspended" ? <Tag text={a("suspended")} tone={colors.danger} /> : null}
                {data.secondFactor.has(u.id) ? <Tag text={a("secondFactor")} tone={colors.success} /> : null}
                {u.roles.map((r) => <Tag key={r} text={a(`role.${r}`)} tone={colors.accentText} />)}
              </View>
              <T muted style={{ fontSize: 13, textAlign: "left", writingDirection: "ltr" }}>
                {[u.phone ? `+${u.phone}` : null, phoneOnly ? null : u.email].filter(Boolean).join(" · ")}
              </T>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <T muted style={{ fontSize: 12, flex: 1 }}>{a("joined")}: {formatDateTime(u.created_at)}</T>
                {u.id !== me ? <SmallButton icon="sliders" label={a("actions")} onPress={() => setMenu(u)} /> : <T muted style={{ fontSize: 12 }}>{a("you")}</T>}
              </View>
            </Panel>
          </Rise>
        );
      })}
      {data && (page > 0 || data.more) ? (
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "center" }}>
          {page > 0 ? <SmallButton icon="back" label={st("common.previous")} onPress={() => setPage(page - 1)} /> : null}
          {data.more ? <SmallButton icon="forward" label={st("common.next")} onPress={() => setPage(page + 1)} /> : null}
        </View>
      ) : null}
      {menu ? <Menu title={menu.display_name} items={items(menu)} onClose={() => setMenu(null)} /> : null}
      {deleting ? <DeleteMember user={deleting} onClose={() => setDeleting(null)} run={run} /> : null}
      {sheet}
    </View>
  );
}

/** Deleting a member for good: what goes and what stays, or why they can't be; the admin types the word. */
function DeleteMember({ user, onClose, run }: { user: AdminUser; onClose: () => void; run: (op: string, input: Record<string, unknown>) => Promise<boolean> }) {
  const colors = useColors();
  const [p, setP] = useState<DeletionPreview | null | undefined>(undefined);
  const [word, setWord] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void deletionPreview(user.id).then(setP);
  }, [user.id]);
  const blocked = p
    ? p.blockers.self
      ? a("deleteBlockedSelf")
      : p.blockers.admin
        ? a("deleteBlockedAdmin")
        : p.blockers.owns_venues.length
          ? a("deleteBlockedVenue", { venues: p.blockers.owns_venues.map((v) => `«${v}»`).join("، ") })
          : null
    : null;
  return (
    <BottomSheet title={a("deleteMemberTitle")} onClose={onClose}>
      {() => (
      <View style={{ paddingHorizontal: 20, gap: 12, paddingBottom: 12 }}>
        {p === undefined ? <ActivityIndicator /> : p === null ? <Notice tone="warning">{a("deleteUnavailable")}</Notice> : (
          <>
            <T>{a("deleteMemberIntro", { name: p.display_name })}</T>
            <T weight="bold" style={{ color: colors.danger }}>{a("deleteGoes")}</T>
            {[a("deleteGoesAccount"), a("deleteGoesMatches", { count: n(p.matches), tournaments: n(p.tournaments) }), a("deleteGoesMessages", { count: n(p.messages) }), a("deleteGoesTeams", { count: n(p.teams) }), a("deleteGoesReviews", { count: n(p.reviews) })].map((x) => <T key={x} muted>• {x}</T>)}
            <T weight="bold">{a("deleteStays")}</T>
            {[a("deleteStaysBookings", { count: n(p.bookings), upcoming: n(p.upcoming_bookings) }), a("deleteStaysRecords")].map((x) => <T key={x} muted>• {x}</T>)}
            {blocked ? <Notice tone="warning">{blocked}</Notice> : (
              <>
                <FormRow label={a("deleteReason")}>
                  <Input value={reason} onChangeText={setReason} maxLength={500} accessibilityLabel={a("deleteReason")} />
                </FormRow>
                <FormRow label={a("deleteConfirm", { word: "حذف" })}>
                  <Input value={word} onChangeText={setWord} accessibilityLabel={a("deleteConfirm", { word: "حذف" })} autoCorrect={false} />
                </FormRow>
                <Button
                  label={a("deleteSubmit")}
                  variant="danger"
                  busy={busy}
                  disabled={word.trim() !== "حذف"}
                  onPress={async () => {
                    setBusy(true);
                    const ok = await run("delete_member", { user_id: user.id, confirm: word.trim(), reason });
                    setBusy(false);
                    if (ok) onClose();
                  }}
                />
              </>
            )}
          </>
        )}
      </View>
      )}
    </BottomSheet>
  );
}

/** Venues by verification status: verify or reject with a note, hide or show. */
export function Venues({ say }: { say: Say }) {
  const router = useRouter();
  const colors = useColors();
  const [status, setStatus] = useState<(typeof VERIFICATION)[number]>("pending");
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadVenues>> | null>(null);
  const load = useCallback(async () => setRows(await loadVenues(status)), [status]);
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);
  const { run, busy } = useAdminAct(say, load);
  const { ask, sheet } = useConfirm();
  const [edits, setEdits] = useState<Record<string, { status: string; note: string }>>({});
  return (
    <View style={{ gap: 14 }}>
      <T muted>{a("venuesDescription")}</T>
      <Chips options={VERIFICATION.map((f) => ({ value: f, label: st(`venuePage.verification.${f}`) }))} value={status} onChange={setStatus} />
      {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="venue" title={a("noVenues")} /> : null}
      {rows?.map((v, i) => {
        const owner = v.owner.find((s) => s.role === "owner")?.profile;
        const e = edits[v.id] ?? { status: v.verification_status === "pending" ? "verified" : v.verification_status, note: v.verification_note ?? "" };
        const set = (p: Partial<typeof e>) => setEdits((x) => ({ ...x, [v.id]: { ...e, ...p } }));
        return (
          <Rise key={v.id} index={i}>
            <Panel style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <T weight="bold" style={{ fontSize: 17 }} onPress={() => router.push(`/venue/${v.id}`)}>{v.name}</T>
                {v.city ? <Tag text={v.city.name_ar} /> : null}
                {v.is_hidden ? <Tag text={a("hidden")} tone={colors.danger} /> : null}
              </View>
              <T muted style={{ fontSize: 13 }}>
                {v.address ?? "—"} · {v.phone ?? "—"} · {a("owner")}: {owner?.display_name ?? "—"} · {formatDateTime(v.created_at)}
              </T>
              <Select title={a("verificationStatus")} options={VERIFICATION.map((f) => ({ value: f, label: st(`venuePage.verification.${f}`) }))} value={e.status} onChange={(s) => set({ status: s as string })} />
              <Input value={e.note} onChangeText={(note) => set({ note })} placeholder={a("verificationNote")} accessibilityLabel={a("verificationNote")} maxLength={300} />
              <Button label={a("update")} busy={busy} onPress={() => void run("set_verification", { venue_id: v.id, status: e.status, note: e.note })} />
              <T muted style={{ fontSize: 12 }}>{a("verificationChecklist")}</T>
              <SmallButton
                icon={v.is_hidden ? "eye" : "eyeOff"}
                label={v.is_hidden ? a("unhide") : a("hideContent")}
                tone={v.is_hidden ? "accent" : "danger"}
                onPress={() =>
                  v.is_hidden
                    ? ask({ title: a("unhide"), confirm: a("unhide"), destructive: false, run: () => void run("set_hidden", { entity_type: "venue", entity_id: v.id, hidden: false }) })
                    : ask({ title: a("hideContent"), confirm: a("hideContent"), reason: "required", run: (reason) => void run("set_hidden", { entity_type: "venue", entity_id: v.id, hidden: true, reason }) })
                }
              />
            </Panel>
          </Rise>
        );
      })}
      {sheet}
    </View>
  );
}

/** Matches, teams and tournaments: search, hide or show, and cancel a match. */
export function Content({ say }: { say: Say }) {
  const router = useRouter();
  const colors = useColors();
  const [kind, setKind] = useState<(typeof CONTENT_KINDS)[number]>("match");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<ContentRow[] | null>(null);
  const load = useCallback(async () => setRows(await loadContent(kind, search)), [kind, search]);
  useEffect(() => {
    setRows(null);
    void load();
  }, [load]);
  const { run } = useAdminAct(say, load);
  const { ask, sheet } = useConfirm();
  const href = (id: string): Href => (kind === "match" ? `/match/${id}` : kind === "team" ? `/team/${id}` : `/tournament/${id}`);
  return (
    <View style={{ gap: 14 }}>
      <T muted>{a("contentDescription")}</T>
      <Chips options={CONTENT_KINDS.map((k) => ({ value: k, label: a(`targets.${k}`) }))} value={kind} onChange={setKind} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input value={q} onChangeText={setQ} placeholder={a("search")} accessibilityLabel={a("search")} returnKeyType="search" onSubmitEditing={() => setSearch(q.trim())} />
        </View>
        <SmallButton icon="search" label={a("search")} onPress={() => setSearch(q.trim())} />
      </View>
      {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="search" title={"لا نتائج"} /> : null}
      {rows?.map((r, i) => (
        <Rise key={r.id} index={i}>
          <Panel style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <T weight="bold" style={{ flex: 1, fontSize: 15 }} onPress={() => router.push(href(r.id))}>{r.name}</T>
              {r.status ? <Tag text={r.status} /> : null}
              {r.is_hidden ? <Tag text={a("hidden")} tone={colors.danger} /> : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <T muted style={{ fontSize: 12, flex: 1 }}>{formatDateTime(r.created_at)}</T>
              <SmallButton
                icon={r.is_hidden ? "eye" : "eyeOff"}
                label={r.is_hidden ? a("unhide") : a("hideContent")}
                tone={r.is_hidden ? "accent" : "danger"}
                onPress={() =>
                  r.is_hidden
                    ? ask({ title: a("unhide"), confirm: a("unhide"), destructive: false, run: () => void run("set_hidden", { entity_type: kind, entity_id: r.id, hidden: false }) })
                    : ask({ title: a("hideContent"), confirm: a("hideContent"), reason: "required", run: (reason) => void run("set_hidden", { entity_type: kind, entity_id: r.id, hidden: true, reason }) })
                }
              />
              {kind === "match" && r.status && !["completed", "cancelled"].includes(r.status) ? (
                <SmallButton icon="block" label={a("cancelMatch")} tone="danger" onPress={() => ask({ title: a("cancelMatch"), confirm: a("cancelMatch"), reason: "required", run: (reason) => void run("cancel_match", { match_id: r.id, reason }) })} />
              ) : null}
            </View>
          </Panel>
        </Rise>
      ))}
      {sheet}
    </View>
  );
}

/** Every venue's last 100 bookings; handled from each venue's own dashboard. */
export function Bookings() {
  const router = useRouter();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof loadBookings>> | null>(null);
  useEffect(() => {
    void loadBookings().then(setRows);
  }, []);
  return (
    <View style={{ gap: 12 }}>
      <T muted>{a("bookingsDescription")}</T>
      {!rows ? <Loading /> : rows.length === 0 ? <EmptyState icon="calendar" title={"لا حجوزات"} /> : null}
      {rows?.map((r, i) => {
        const day = new Date(Date.parse(r.starts_at) + 3 * 3_600_000).toISOString().slice(0, 10);
        return (
          <Rise key={r.id} index={i}>
            <Panel style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <T weight="bold" style={{ flex: 1 }}>{r.venue?.name ?? "—"}</T>
                <Tag text={st(`bookings.status.${r.status}`)} />
              </View>
              <Line label={a("customer")}>{r.requester?.display_name ?? st(`bookings.kind.${r.kind}`)}</Line>
              <Line label={a("when")}>{formatDateTime(r.starts_at)}</Line>
              <Line label={a("value")}>{formatPrice(r.price_total, r.currency)}</Line>
              {r.venue ? <SmallButton icon="settings" label={a("handle")} onPress={() => router.push({ pathname: "/manage/venue/[id]", params: { id: r.venue!.id, tab: "bookings", date: day } })} /> : null}
            </Panel>
          </Rise>
        );
      })}
    </View>
  );
}

/** The audit log (admins only), newest first, 50 at a time. */
export function Audit() {
  const [stack, setStack] = useState<(number | null)[]>([null]);
  const [data, setData] = useState<{ rows: AuditRow[]; older: number | null } | null>(null);
  const before = stack[stack.length - 1];
  useEffect(() => {
    setData(null);
    void loadAudit(before).then(setData);
  }, [before]);
  return (
    <View style={{ gap: 12 }}>
      <T muted>{a("auditDescription")}</T>
      {!data ? <Loading /> : null}
      {data?.rows.map((r, i) => (
        <Rise key={r.id} index={i}>
          <Panel style={{ gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <T weight="bold" style={{ flex: 1 }}>{r.actor?.display_name ?? a("system")}</T>
              <T muted style={{ fontSize: 12 }}>{formatDateTime(r.created_at)}</T>
            </View>
            <T style={{ fontFamily: "monospace", fontSize: 13, textAlign: "left", writingDirection: "ltr" }}>{r.action} · {r.entity_type}:{r.entity_id?.slice(0, 8)}</T>
            {r.details && Object.keys(r.details as object).length ? <Code value={r.details} /> : null}
          </Panel>
        </Rise>
      ))}
      {data && (stack.length > 1 || data.older) ? (
        <View style={{ flexDirection: "row", gap: 8, justifyContent: "center" }}>
          {stack.length > 1 ? <SmallButton icon="refresh" label={a("auditNewest")} onPress={() => setStack([null])} /> : null}
          {data.older ? <SmallButton icon="forward" label={st("common.next")} onPress={() => setStack([...stack, data.older])} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** The platform's settings (admins only): policies, cities and areas. */
export function Settings({ say }: { say: Say }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadSettings>> | null>(null);
  const load = useCallback(async () => setData(await loadSettings()), []);
  useEffect(() => {
    void load();
  }, [load]);
  const { run, busy } = useAdminAct(say, load);
  const [values, setValues] = useState<Record<string, string>>({});
  const [cities, setCities] = useState<Record<string, Record<string, string>>>({});
  const blankCity = { slug: "", name_en: "", name_ar: "", timezone: "Asia/Baghdad", country_code: "IQ", currency: "IQD" };
  const [newCity, setNewCity] = useState(blankCity);
  const [newArea, setNewArea] = useState({ city_id: "", slug: "", name_en: "", name_ar: "" });
  if (!data) return <Loading />;
  const cityFields = [["slug", "slug"], ["name_en", a("nameEn")], ["name_ar", a("nameAr")], ["timezone", a("timezone")], ["country_code", a("country")], ["currency", a("currency")]] as const;
  return (
    <View style={{ gap: 16 }}>
      <Notice tone="info">حالة بوت واتساب والمكالمات الصوتية (التشخيص وربط الرقم) تظهر في صفحة إعدادات الإدارة في الموقع.</Notice>
      <T weight="bold" style={{ fontSize: 18 }}>{a("policies")}</T>
      {data.settings.map((s) => (
        <Panel key={s.key} style={{ gap: 6 }}>
          <T weight="semibold" style={{ fontFamily: "monospace", fontSize: 13, textAlign: "left", writingDirection: "ltr" }}>{s.key}</T>
          {s.description ? <T muted style={{ fontSize: 12 }}>{s.description}</T> : null}
          <Input value={values[s.key] ?? JSON.stringify(s.value)} onChangeText={(v) => setValues({ ...values, [s.key]: v })} autoCapitalize="none" autoCorrect={false} accessibilityLabel={s.key} style={{ textAlign: "left", writingDirection: "ltr" }} />
          <SmallButton icon="check" label={a("update")} onPress={() => void run("update_setting", { key: s.key, value: values[s.key] ?? JSON.stringify(s.value) })} />
        </Panel>
      ))}

      <T weight="bold" style={{ fontSize: 18 }}>{a("cities")}</T>
      {data.cities.map((c) => {
        const v: Record<string, string> = { ...Object.fromEntries(cityFields.map(([k]) => [k, String(c[k])])), is_active: c.is_active ? "1" : "0", ...(cities[c.id] ?? {}) };
        const set = (k: string, x: string) => setCities({ ...cities, [c.id]: { ...(cities[c.id] ?? {}), [k]: x } });
        return (
          <Panel key={c.id} style={{ gap: 8 }}>
            {cityFields.map(([k, label]) => (
              <FormRow key={k} label={label}>
                <Input value={v[k]} onChangeText={(x) => set(k, x)} autoCapitalize="none" accessibilityLabel={label} />
              </FormRow>
            ))}
            <Select title={a("active")} options={[{ value: "1", label: a("active") }, { value: "0", label: a("inactive") }]} value={v.is_active} onChange={(x) => set("is_active", x as string)} />
            <Button label={a("update")} busy={busy} onPress={() => void run("upsert_city", { id: c.id, ...v })} />
          </Panel>
        );
      })}
      <Panel style={{ gap: 8 }}>
        <T weight="bold">{a("addCity")}</T>
        {cityFields.map(([k, label]) => (
          <FormRow key={k} label={label}>
            <Input value={newCity[k]} onChangeText={(x) => setNewCity({ ...newCity, [k]: x })} autoCapitalize="none" accessibilityLabel={label} />
          </FormRow>
        ))}
        <Button label={a("add")} busy={busy} onPress={async () => { if (await run("upsert_city", newCity)) setNewCity(blankCity); }} />
      </Panel>

      <T weight="bold" style={{ fontSize: 18 }}>{a("areas")}</T>
      <Panel style={{ gap: 8 }}>
        <T weight="bold">{a("addArea")}</T>
        <Select title={a("city")} options={data.cities.map((c) => ({ value: c.id, label: c.name_ar }))} value={newArea.city_id || null} onChange={(x) => setNewArea({ ...newArea, city_id: x as string })} />
        {([["slug", "slug"], ["name_en", a("nameEn")], ["name_ar", a("nameAr")]] as const).map(([k, label]) => (
          <FormRow key={k} label={label}>
            <Input value={newArea[k]} onChangeText={(x) => setNewArea({ ...newArea, [k]: x })} autoCapitalize="none" accessibilityLabel={label} />
          </FormRow>
        ))}
        <Button label={a("add")} busy={busy} disabled={!newArea.city_id} onPress={async () => { if (await run("upsert_area", newArea)) setNewArea({ city_id: newArea.city_id, slug: "", name_en: "", name_ar: "" }); }} />
      </Panel>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {data.areas.map((x) => <Tag key={x.id} text={`${x.name_ar} · ${x.slug}`} />)}
      </View>
    </View>
  );
}

/** Promotional WhatsApp messages (admins only): who agreed, a new campaign, and the campaigns so far. */
export function Promotions({ say }: { say: Say }) {
  const colors = useColors();
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPromotions>> | null>(null);
  const load = useCallback(async () => setData(await loadPromotions()), []);
  useEffect(() => {
    void load();
  }, [load]);
  const [body, setBody] = useState("");
  const [city, setCity] = useState("");
  const [place, setPlace] = useState("");
  const [link, setLink] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Loading />;
  const cityName = new Map(data.cities.map((c) => [c.id, c.name_ar]));
  const audience = [
    { value: "", label: a("promoEveryone", { count: n(data.audience.total) }), count: data.audience.total },
    ...Object.entries(data.audience.by_city).filter(([id]) => cityName.has(id)).map(([id, c]) => ({ value: id, label: a("promoCity", { city: cityName.get(id)!, count: n(c) }), count: c })),
  ];
  const count = audience.find((o) => o.value === city)?.count ?? 0;
  const active = data.campaigns.some((c) => c.status === "sending");
  const send = async () => {
    setBusy(true);
    setError(null);
    const res = await promotions.start({ body: body.trim(), city_id: city || undefined, venue_id: place || undefined, link: link.trim() || undefined }, image ?? undefined);
    setBusy(false);
    if (res.ok) {
      say("success", st("success.campaign_started"));
      setBody("");
      setImage(null);
      setLink("");
      setPlace("");
      await load();
    } else setError(res.field ? fieldText(res.field.error) : errorText(res.error));
  };
  return (
    <View style={{ gap: 14 }}>
      <T muted>{a("promotionsDescription")}</T>
      {!data.canSend ? <Notice tone="warning">{a("waNotConfigured")}</Notice> : data.audienceError ? <Notice tone="warning">{a("waDatabaseMissing")}</Notice> : null}
      <Panel style={{ gap: 4 }}>
        <Line label={a("promoOptedIn")}>{n(data.summary?.opted_in ?? data.audience.total)}</Line>
        <Line label={a("promoLeftToday")}>{n(data.summary?.promo_left_today ?? 0)}</Line>
        <Line label={a("waBotAnswer")}>
          <T weight="semibold" style={{ color: data.bot === "ready" ? colors.success : colors.danger }}>{a(`promoBot.${data.canSend ? data.bot : "not_configured"}`)}</T>
        </Line>
        <T muted style={{ fontSize: 12, marginTop: 6 }}>{a("promoPacingHint")}</T>
      </Panel>

      <T weight="bold" style={{ fontSize: 18 }}>{a("promoNew")}</T>
      {active ? <Notice tone="info">{a("promoOneAtATime")}</Notice> : (
        <Panel style={{ gap: 12 }}>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <FormRow label={a("promoText")} hint={a("promoTextHint")}>
            <Input value={body} onChangeText={setBody} multiline maxLength={1000} accessibilityLabel={a("promoText")} />
          </FormRow>
          <FormRow label={a("promoAudience")}>
            <Select title={a("promoAudience")} options={audience.map(({ value, label }) => ({ value, label }))} value={city} onChange={(x) => setCity(x as string)} />
          </FormRow>
          {data.media ? (
            <>
              <FormRow label={a("promoImage")} hint={a("promoImageHint")}>
                {image ? <Image source={image} accessibilityLabel={a("promoImageAlt")} style={{ width: "100%", height: 180, borderRadius: 12 }} contentFit="cover" /> : null}
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <SmallButton icon="picture" label={a("promoImage")} onPress={async () => { const p = await pickPicture("library", { max: 1600 }); if (p) setImage(p.uri); }} />
                  {image ? <SmallButton icon="trash" label={a("promoImageRemove")} tone="danger" onPress={() => setImage(null)} /> : null}
                </View>
              </FormRow>
              <FormRow label={a("promoPlace")} hint={a("promoPlaceHint")}>
                <Select title={a("promoPlace")} options={[{ value: "", label: a("promoPlaceNone") }, ...data.venues.map((v) => ({ value: v.id, label: v.address ? `${v.name} — ${v.address}` : v.name }))]} value={place} onChange={(x) => setPlace(x as string)} />
              </FormRow>
              <FormRow label={a("promoLink")} hint={a("promoLinkHint")}>
                <Input value={link} onChangeText={setLink} autoCapitalize="none" keyboardType="url" placeholder="https://" accessibilityLabel={a("promoLink")} style={{ textAlign: "left", writingDirection: "ltr" }} />
              </FormRow>
            </>
          ) : <T muted style={{ fontSize: 12 }}>{a("promoMediaOld")}</T>}
          <Button
            label={a("promoSend")}
            busy={busy}
            disabled={!data.canSend || body.trim().length < 5 || count === 0}
            onPress={() =>
              Alert.alert(a("promoConfirmTitle"), `${a("promoConfirmCount", { count: n(count) })}\n\n${a("promoConfirmBody")}`, [
                { text: st("messages.cancel"), style: "cancel" },
                { text: a("promoConfirm"), onPress: () => void send() },
              ])
            }
          />
        </Panel>
      )}

      <T weight="bold" style={{ fontSize: 18 }}>{a("promoCampaigns")}</T>
      {data.campaigns.length === 0 ? <T muted>{a("promoNone")}</T> : null}
      {data.campaigns.map((c, i) => {
        const waiting = c.queued + c.sending;
        return (
          <Rise key={c.id} index={i}>
            <Panel style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Tag text={a(`promoStatus.${c.status}`)} tone={c.status === "sending" ? colors.accentText : undefined} />
                <Tag text={c.city_id ? (cityName.get(c.city_id) ?? "—") : a("promoAll")} />
                {c.image_path ? <Tag text={a("promoWithImage")} /> : null}
                {c.link_url ? <Tag text={a("promoWithLink")} /> : null}
                <T muted style={{ fontSize: 12 }}>{formatDateTime(c.created_at)}{c.created_by_name ? ` · ${c.created_by_name}` : ""}</T>
              </View>
              <T numberOfLines={4}>{c.body}</T>
              {c.place_name ? <T muted style={{ fontSize: 13 }}>📍 {c.place_name}</T> : null}
              <T muted style={{ fontSize: 13 }}>{a("promoRecipients", { count: n(c.recipients) })} · {a("promoReportValue", { sent: n(c.sent), failed: n(c.failed), skipped: n(c.skipped), waiting: n(waiting) })}</T>
              {c.status === "sending" ? (
                <SmallButton
                  icon="block"
                  label={a("promoStop")}
                  tone="danger"
                  onPress={() =>
                    Alert.alert(a("promoStopTitle"), a("promoStopBody", { waiting: n(waiting) }), [
                      { text: st("messages.cancel"), style: "cancel" },
                      {
                        text: a("promoStop"),
                        style: "destructive",
                        onPress: async () => {
                          const res = await promotions.stop(c.id);
                          say(res.ok ? "success" : "danger", res.ok ? st("success.campaign_stopped") : errorText(res.error));
                          await load();
                        },
                      },
                    ])
                  }
                />
              ) : null}
            </Panel>
          </Rise>
        );
      })}
    </View>
  );
}
