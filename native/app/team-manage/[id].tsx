import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, TextInput, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDay } from "../../src/lib/format";
import { searchInvitees } from "../../src/lib/match-detail";
import { pickPicture, siteUpload } from "../../src/lib/media";
import { publicUrl } from "../../src/lib/supabase";
import { getTeam, loadTeamManage, teamActions, teamMembers, type Member, type TeamDetail } from "../../src/lib/teams";
import { st } from "../../src/lib/texts";
import { Panel, Section, SmallButton, Tag, WideButton } from "../../src/ui/bits";
import { Choice } from "../../src/ui/choice";
import { FormRow, Input } from "../../src/ui/form";
import { Icon } from "../../src/ui/icons";
import { Avatar, Button, Notice, T } from "../../src/ui/kit";
import { Menu } from "../../src/ui/menu";
import { haptic, Tap } from "../../src/ui/motion";
import { Select } from "../../src/ui/select";
import { Skeleton } from "../../src/ui/skeleton";
import { TeamLogo } from "../../src/ui/team-card";
import { TeamForm } from "../../src/ui/team-form";
import { fonts, useColors } from "../../src/ui/theme";

const POSITIONS = ["goalkeeper", "defender", "midfielder", "forward"] as const;
const SKILLS = ["beginner", "intermediate", "advanced"] as const;

/**
 * Running a team (the site's /teams/[id]/manage), for its captain and
 * managers: join requests, the squad and roles, inviting players, adverts
 * for missing positions, the crest and details, and archiving. Every action
 * is checked again by the database.
 */
export default function ManageTeam() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [extra, setExtra] = useState<Awaited<ReturnType<typeof loadTeamManage>> | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [memberMenu, setMemberMenu] = useState<Member | null>(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; display_name: string; avatar_path: string | null }[] | null>(null);
  const [ad, setAd] = useState({ title: "", positions: [] as string[], players: "1", skill: "", days: "14", description: "" });

  const load = useCallback(async () => {
    const [t, m, x] = await Promise.all([getTeam(id), teamMembers(id), loadTeamManage(id)]);
    setTeam(t);
    setMembers(m);
    setExtra(x);
    if (t) navigation.setOptions({ title: st("teamManage.title", { name: t.name }) });
  }, [id, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const act = async (run: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, success: string, after?: () => void) => {
    setNotice(null);
    setBusy(true);
    const { error } = await run();
    setBusy(false);
    if (error) return setNotice({ tone: "danger", text: errorText(dbCode(error)) });
    haptic.success();
    setNotice({ tone: "success", text: st(`success.${success}`) });
    after?.();
    await load();
  };

  if (!team || !extra) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={120} radius={22} />
        <Skeleton height={220} radius={22} />
      </View>
    );
  }
  const mine = members.find((m) => m.user_id === me);
  // A screen guard only; the database decides who may do what.
  if (!mine || mine.role === "player") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 24 }}>
        <Notice tone="warning">{st("errors.forbidden")}</Notice>
      </View>
    );
  }
  const isCaptain = mine.role === "captain";

  const uploadLogo = async (source: "library" | "camera") => {
    const picked = await pickPicture(source, { max: 800, square: true });
    if (!picked) return;
    setUploading(true);
    const res = await siteUpload("/api/app/team-logo", { team_id: team.id }, { logo: picked.uri });
    setUploading(false);
    if (res.error) return setNotice({ tone: "danger", text: errorText(res.error) });
    haptic.success();
    setNotice({ tone: "success", text: st("success.logo_updated") });
    await load();
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 24, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <SmallButton icon="team" label={st("teamManage.viewPublic")} onPress={() => router.push(`/team/${team.id}`)} />
        <SmallButton icon="players" label={st("teamManage.needPlayers")} onPress={() => router.push({ pathname: "/new-match", params: { team: team.id } })} />
        <SmallButton icon="challenge" label={st("teamManage.findOpponent")} tone="accent" onPress={() => router.push({ pathname: "/opponents", params: { team: team.id } })} />
      </View>

      {extra.requests.length ? (
        <Section title={st("teamManage.requests", { count: extra.requests.length })}>
          {extra.requests.map((r) => (
            <Panel key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Tap onPress={() => router.push(`/player/${r.user_id}`)} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Avatar uri={publicUrl("avatars", r.profile?.avatar_path)} name={r.profile?.display_name ?? "?"} size={38} />
                <View style={{ flex: 1 }}>
                  <T weight="semibold">{r.profile?.display_name}</T>
                  <T muted style={{ fontSize: 12 }} numberOfLines={2}>{[r.position ? st(`enums.position.${r.position}`) : null, r.message].filter(Boolean).join(" — ")}</T>
                </View>
              </Tap>
              <SmallButton icon="check" label={st("teamManage.approve")} tone="accent" onPress={() => void act(() => teamActions.decide(r.id, true), "saved")} />
              <SmallButton icon="close" label={st("teamManage.reject")} onPress={() => void act(() => teamActions.decide(r.id, false), "saved")} />
            </Panel>
          ))}
        </Section>
      ) : null}

      <Section title={st("teamManage.roster")}>
        <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
          {members.map((m, i) => {
            const canEdit = m.user_id !== me && (isCaptain || m.role === "player");
            return (
              <Tap key={m.user_id} onPress={() => (canEdit ? setMemberMenu(m) : router.push(`/player/${m.user_id}`))} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
                <Avatar uri={publicUrl("avatars", m.profile?.avatar_path)} name={m.profile?.display_name ?? "?"} size={38} />
                <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{m.profile?.display_name}</T>
                <Tag text={st(`teamManage.role.${m.role}`)} tone={m.role === "player" ? undefined : colors.accentText} />
                {canEdit ? <Icon name="sliders" size={18} color={colors.faint} /> : null}
              </Tap>
            );
          })}
        </View>
        <T muted style={{ fontSize: 12 }}>{st("teamManage.captainNote")}</T>
      </Section>

      <Section title={st("teamManage.invite")}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surface, borderRadius: 16, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.line }}>
            <Icon name="search" size={18} color={colors.muted} />
            <TextInput value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={async () => q.trim().length >= 2 && setFound(await searchInvitees(q.trim(), new Set([...members.map((m) => m.user_id), ...extra.invitations.map((i) => i.invitee?.id ?? "")])))} placeholder={st("teamManage.searchPlayers")} placeholderTextColor={colors.faint} accessibilityLabel={st("teamManage.searchPlayers")} style={{ flex: 1, minHeight: 48, color: colors.ink, fontFamily: fonts.regular, fontSize: 15, textAlign: "left" }} />
          </View>
          <Tap onPress={async () => q.trim().length >= 2 && setFound(await searchInvitees(q.trim(), new Set([...members.map((m) => m.user_id), ...extra.invitations.map((i) => i.invitee?.id ?? "")])))} accessibilityRole="button" style={{ backgroundColor: colors.ink, borderRadius: 16, paddingHorizontal: 16, justifyContent: "center" }}>
            <T weight="bold" style={{ color: colors.bg }}>{st("teamManage.search")}</T>
          </Tap>
        </View>
        {found && found.length === 0 ? <T muted>{st("teamManage.noPlayersFound")}</T> : null}
        {(found ?? []).map((p) => (
          <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Avatar uri={publicUrl("avatars", p.avatar_path)} name={p.display_name} size={34} />
            <T style={{ flex: 1 }}>{p.display_name}</T>
            <SmallButton icon="userAdd" label={st("teamManage.sendInvite")} tone="accent" onPress={() => void act(() => teamActions.invite(team.id, p.id), "invitation_sent", () => setFound((f) => f?.filter((x) => x.id !== p.id) ?? null))} />
          </View>
        ))}
        {extra.invitations.map((i) => (
          <View key={i.id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <T muted style={{ flex: 1 }}>{st("teamManage.invited", { name: i.invitee?.display_name ?? "" })}</T>
            <SmallButton icon="close" label={st("teamManage.revoke")} onPress={() => void act(() => teamActions.revoke(i.id), "invitation_revoked")} />
          </View>
        ))}
      </Section>

      <Section title={st("teamManage.recruitment")}>
        <Panel style={{ gap: 14 }}>
          <FormRow label={st("teamManage.recruitTitle")}>
            <Input value={ad.title} onChangeText={(title) => setAd({ ...ad, title })} maxLength={100} placeholder={st("teamManage.recruitTitlePlaceholder")} accessibilityLabel={st("teamManage.recruitTitle")} />
          </FormRow>
          <FormRow label={st("teamManage.recruitPositions")}>
            <Choice multiple options={POSITIONS.map((p) => ({ value: p, label: st(`enums.position.${p}`) }))} value={ad.positions} onChange={(v) => setAd({ ...ad, positions: v as string[] })} />
          </FormRow>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <FormRow label={st("teamManage.playersNeeded")}>
                <Input value={ad.players} onChangeText={(players) => setAd({ ...ad, players: players.replace(/[^\d]/g, "") })} keyboardType="number-pad" maxLength={2} accessibilityLabel={st("teamManage.playersNeeded")} />
              </FormRow>
            </View>
            <View style={{ flex: 1 }}>
              <FormRow label={st("teamManage.expiresIn")}>
                <Select title={st("teamManage.expiresIn")} options={["3", "7", "14", "30", "60"].map((d) => ({ value: d, label: st("teamManage.days", { count: Number(d) }) }))} value={ad.days} onChange={(days) => setAd({ ...ad, days: days as string })} />
              </FormRow>
            </View>
          </View>
          <FormRow label={st("teamManage.skill")}>
            <Choice options={[{ value: "", label: st("teamManage.anyLevel") }, ...SKILLS.map((s) => ({ value: s, label: st(`enums.skill.${s}`) }))]} value={ad.skill} onChange={(skill) => setAd({ ...ad, skill: skill as string })} />
          </FormRow>
          <FormRow label={st("teamManage.recruitDescription")}>
            <Input value={ad.description} onChangeText={(description) => setAd({ ...ad, description })} multiline maxLength={1000} accessibilityLabel={st("teamManage.recruitDescription")} />
          </FormRow>
          <Button
            label={st("teamManage.publishRecruitment")}
            busy={busy}
            disabled={ad.title.trim().length < 3}
            onPress={() =>
              void act(
                () => teamActions.recruit(team.id, { title: ad.title.trim(), description: ad.description.trim() || undefined, positions: ad.positions, players_needed: Math.max(1, Math.min(30, Number(ad.players) || 1)), skill_level: ad.skill || undefined, expires_in_days: Number(ad.days) }),
                "recruitment_published",
                () => setAd({ title: "", positions: [], players: "1", skill: "", days: "14", description: "" }),
              )
            }
          />
        </Panel>
        {extra.recruitment.map((r) => {
          const open = r.status === "open" && Date.parse(r.expires_at) > Date.now();
          return (
            <Panel key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="semibold">{r.title}</T>
                <T muted style={{ fontSize: 12 }}>{formatDay(r.expires_at)}</T>
              </View>
              <Tag text={open ? st("teamManage.open") : st("teamManage.closed")} tone={open ? colors.success : undefined} />
              {open ? <SmallButton icon="close" label={st("teamManage.close")} onPress={() => void act(() => teamActions.closeRecruitment(r.id), "recruitment_closed")} /> : null}
            </Panel>
          );
        })}
      </Section>

      <Section title={st("teamManage.details")}>
        <Panel style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <TeamLogo path={team.logo_path} name={team.name} size={72} />
          <View style={{ flex: 1, gap: 6 }}>
            <T weight="bold">{st("teamManage.logo")}</T>
            <T muted style={{ fontSize: 12 }}>{st("teamManage.logoHint")}</T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {uploading ? <ActivityIndicator color={colors.accentText} /> : null}
              <SmallButton icon="picture" label="المعرض" onPress={() => void uploadLogo("library")} disabled={uploading} />
              <SmallButton icon="camera" label="الكاميرا" onPress={() => void uploadLogo("camera")} disabled={uploading} />
            </View>
          </View>
        </Panel>
        <TeamForm
          editing
          busy={busy}
          error={null}
          initial={{
            name: team.name,
            description: team.description ?? undefined,
            city_id: team.city_id,
            area_id: team.area_id ?? undefined,
            visibility: team.visibility,
            join_policy: team.join_policy,
            skill_level: team.skill_level ?? undefined,
            preferred_format: team.preferred_format ?? undefined,
            preferred_formation: team.preferred_formation ?? undefined,
            home_venue_id: team.home_venue_id ?? undefined,
          }}
          onSubmit={(v) => void act(() => teamActions.update(team.id, v), "team_saved")}
        />
      </Section>

      {isCaptain ? (
        <Section title={st("teamManage.dangerZone")}>
          <WideButton
            icon="trash"
            label={st("teamManage.archive")}
            danger
            onPress={() =>
              Alert.alert(st("teamManage.archiveTitle"), st("teamManage.archiveDescription"), [
                { text: st("messages.cancel"), style: "cancel" },
                { text: st("teamManage.archive"), style: "destructive", onPress: () => void act(() => teamActions.archive(team.id), "team_archived", () => router.replace("/teams")) },
              ])
            }
          />
        </Section>
      ) : null}

      {memberMenu ? (
        <Menu
          title={memberMenu.profile?.display_name ?? ""}
          items={[
            { icon: "account", label: "صفحة اللاعب", onPress: () => router.push(`/player/${memberMenu.user_id}`) },
            ...(isCaptain
              ? (["player", "manager", "captain"] as const)
                  .filter((r) => r !== memberMenu.role)
                  .map((role) => ({ icon: (role === "captain" ? "crown" : role === "manager" ? "shield" : "run") as "crown", label: `${st("teamManage.setRole")}: ${st(`teamManage.role.${role}`)}`, hint: role === "captain" ? st("teamManage.captainNote") : undefined, onPress: () => void act(() => teamActions.setRole(team.id, memberMenu.user_id, role), "role_updated") }))
              : []),
            {
              icon: "userRemove",
              label: st("teamManage.remove"),
              tone: "danger" as const,
              onPress: () =>
                Alert.alert(st("teamManage.removeTitle", { name: memberMenu.profile?.display_name ?? "" }), "", [
                  { text: st("messages.cancel"), style: "cancel" },
                  { text: st("teamManage.remove"), style: "destructive", onPress: () => void act(() => teamActions.remove(team.id, memberMenu.user_id), "member_removed") },
                ]),
            },
          ]}
          onClose={() => setMemberMenu(null)}
        />
      ) : null}
    </ScrollView>
  );
}
