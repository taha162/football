import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Image } from "expo-image";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { pickPicture, siteUpload } from "../../src/lib/media";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { Panel, Section, SmallButton, Tag, WideButton } from "../../src/ui/bits";
import { FormRow, Input } from "../../src/ui/form";
import { FriendPicker, type Friend } from "../../src/ui/friend-picker";
import { Icon } from "../../src/ui/icons";
import { Avatar, Button, Notice, T } from "../../src/ui/kit";
import { Menu } from "../../src/ui/menu";
import { haptic, Tap } from "../../src/ui/motion";
import { Skeleton } from "../../src/ui/skeleton";
import { useColors } from "../../src/ui/theme";

interface Member {
  user_id: string;
  role: string;
  profile: { display_name: string; avatar_path: string | null } | null;
}

/**
 * A group chat's information (the site's /messages/[id]/group): its photo
 * and name, members and admins; admins add friends, remove members, make
 * admins, rename it and change its photo; anyone can leave.
 */
export default function GroupInfo() {
  const colors = useColors();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const me = session?.user.id ?? "";
  const [conv, setConv] = useState<{ title: string | null; photo_path?: string | null; created_by?: string | null } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [addable, setAddable] = useState<Friend[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [menuFor, setMenuFor] = useState<Member | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const load = useCallback(async () => {
    const db = supabase();
    const [{ data: c }, { data: rows }] = await Promise.all([
      db.from("conversations").select("*").eq("id", id).maybeSingle(),
      db.from("conversation_members").select("user_id, role, created_at, profile:profiles(display_name, avatar_path)").eq("conversation_id", id).order("created_at").order("user_id"),
    ]);
    const list = (rows ?? []) as unknown as Member[];
    setConv(c as typeof conv);
    setName((c as { title?: string | null } | null)?.title ?? "");
    setMembers([...list].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin")));
    if (c) navigation.setOptions({ title: (c as { title?: string | null }).title ?? st("messages.kind.group") });
    if (list.find((m) => m.user_id === me)?.role === "admin") {
      const inGroup = new Set(list.map((m) => m.user_id));
      const { data } = await db.rpc("my_friends");
      setAddable(((data ?? []) as (Friend & { relation: string })[]).filter((f) => f.relation === "friend" && !inGroup.has(f.user_id)));
    }
  }, [id, me, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const act = async (run: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, done?: () => void) => {
    setNotice(null);
    const { error } = await run();
    if (error) return setNotice({ tone: "danger", text: errorText(dbCode(error)) });
    haptic.success();
    setNotice({ tone: "success", text: st("success.saved") });
    done?.();
    await load();
  };

  if (!conv) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 20, gap: 14 }}>
        <Skeleton height={160} radius={22} />
        <Skeleton height={240} radius={22} />
      </View>
    );
  }
  const mine = members.find((m) => m.user_id === me);
  const isAdmin = mine?.role === "admin";
  const title = conv.title ?? st("messages.kind.group");
  const photo = publicUrl("group-photos", conv.photo_path ?? null);

  const changePhoto = async (source: "library" | "camera") => {
    const picked = await pickPicture(source, { max: 800, square: true });
    if (!picked) return;
    setUploading(true);
    const res = await siteUpload("/api/app/group-photo", { conversation_id: id }, { photo: picked.uri });
    setUploading(false);
    if (res.error) return setNotice({ tone: "danger", text: errorText(res.error) });
    haptic.success();
    await load();
  };

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20, gap: 22, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={{ alignItems: "center", gap: 10 }}>
        <View style={{ width: 110, height: 110, borderRadius: 55, backgroundColor: colors.surface3, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
          {photo ? <Image source={photo} style={{ width: 110, height: 110 }} contentFit="cover" /> : <Icon name="players" size={52} color={colors.muted} weight="duotone" />}
        </View>
        <T weight="bold" style={{ fontSize: 24 }}>{title}</T>
        <T muted>{st("messages.membersCount", { count: members.length })}</T>
        {isAdmin ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            {uploading ? <ActivityIndicator color={colors.accentText} /> : null}
            <SmallButton icon="picture" label={photo ? st("groups.changePhoto") : st("groups.addPhoto")} onPress={() => void changePhoto("library")} disabled={uploading} />
            <SmallButton icon="camera" label="الكاميرا" onPress={() => void changePhoto("camera")} disabled={uploading} />
            {photo ? <SmallButton icon="trash" label={st("groups.removePhoto")} tone="danger" onPress={async () => {
                  const res = await siteUpload("/api/app/group-photo", { conversation_id: id, remove: "1" }, {});
                  if (res.error) return setNotice({ tone: "danger", text: errorText(res.error) });
                  await load();
                }} /> : null}
          </View>
        ) : null}
      </View>
      {notice ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      <WideButton icon="messages" label={st("groups.backToChat")} onPress={() => router.back()} />

      <Section title={st("groups.membersTitle", { count: members.length })}>
        <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
          {members.map((m, i) => (
            <Tap key={m.user_id} onPress={() => (isAdmin && m.user_id !== me ? setMenuFor(m) : router.push(`/player/${m.user_id}`))} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}>
              <Avatar uri={publicUrl("avatars", m.profile?.avatar_path)} name={m.profile?.display_name ?? "?"} size={40} />
              <T weight="semibold" style={{ flex: 1 }} numberOfLines={1}>{m.profile?.display_name ?? st("messages.deletedUser")}{m.user_id === me ? ` (${st("groups.you")})` : ""}</T>
              {m.role === "admin" ? <Tag text={st("groups.admin")} tone={colors.accentText} /> : null}
              {conv.created_by === m.user_id ? <Tag text={st("groups.creator")} /> : null}
              {isAdmin && m.user_id !== me ? <Icon name="sliders" size={18} color={colors.faint} /> : null}
            </Tap>
          ))}
        </View>
        {!isAdmin ? <T muted style={{ fontSize: 12 }}>{st("groups.adminsOnly")}</T> : null}
      </Section>

      {isAdmin ? (
        <>
          <Section title={st("groups.addTitle")}>
            {addable.length === 0 ? (
              <T muted>{st("groups.allIn")}</T>
            ) : (
              <>
                <FriendPicker friends={addable} picked={picked} onChange={setPicked} />
                <Button label={st("groups.add")} disabled={!picked.length} onPress={() => void act(() => supabase().rpc("add_group_members", { p_conversation_id: id, p_member_ids: picked }), () => setPicked([]))} />
              </>
            )}
          </Section>
          <Section title={st("groups.renameTitle")}>
            <Panel style={{ gap: 12 }}>
              <FormRow label={st("groups.nameLabel")}>
                <Input value={name} onChangeText={setName} maxLength={60} accessibilityLabel={st("groups.nameLabel")} />
              </FormRow>
              <Button label={st("groups.rename")} variant="secondary" disabled={!name.trim() || name.trim() === conv.title} onPress={() => void act(() => supabase().rpc("rename_group", { p_conversation_id: id, p_title: name.trim() }))} />
            </Panel>
          </Section>
        </>
      ) : null}

      <WideButton
        icon="signOut"
        label={st("groups.leave")}
        danger
        onPress={() =>
          Alert.alert(st("groups.leaveTitle", { name: title }), st("groups.leaveBody"), [
            { text: st("messages.cancel"), style: "cancel" },
            { text: st("groups.leave"), style: "destructive", onPress: () => void act(() => supabase().rpc("leave_group", { p_conversation_id: id }), () => router.replace("/messages")) },
          ])
        }
      />

      {menuFor ? (
        <Menu
          title={menuFor.profile?.display_name ?? ""}
          items={[
            { icon: "account", label: "صفحة اللاعب", onPress: () => router.push(`/player/${menuFor.user_id}`) },
            menuFor.role === "admin"
              ? { icon: "shield", label: st("groups.removeAdmin"), onPress: () => void act(() => supabase().rpc("set_group_admin", { p_conversation_id: id, p_user_id: menuFor.user_id, p_admin: false })) }
              : { icon: "crown", label: st("groups.makeAdmin"), onPress: () => void act(() => supabase().rpc("set_group_admin", { p_conversation_id: id, p_user_id: menuFor.user_id, p_admin: true })) },
            {
              icon: "userRemove",
              label: st("groups.remove"),
              tone: "danger",
              onPress: () =>
                Alert.alert(st("groups.removeTitle", { name: menuFor.profile?.display_name ?? "" }), st("groups.removeBody"), [
                  { text: st("messages.cancel"), style: "cancel" },
                  { text: st("groups.remove"), style: "destructive", onPress: () => void act(() => supabase().rpc("remove_group_member", { p_conversation_id: id, p_user_id: menuFor.user_id })) },
                ]),
            },
          ]}
          onClose={() => setMenuFor(null)}
        />
      ) : null}
    </ScrollView>
  );
}
