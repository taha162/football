import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, FlatList, RefreshControl, ScrollView, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatListTime } from "../../src/lib/format";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { refreshUnread } from "../../src/lib/unread";
import { Glass } from "../../src/ui/glass";
import { GlassButton, TabHeader, useTabBarSpace } from "../../src/ui/header";
import { Icon, type IconName } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { Menu, PromptSheet, type MenuItem } from "../../src/ui/menu";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { SkeletonList } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";

interface Row {
  conversation_id: string;
  kind: string;
  title: string | null;
  last_message_at: string | null;
  last_message: string | null;
  last_kind: string | null;
  unread_count: number;
  pinned: boolean;
  muted: boolean;
  favorite: boolean;
  nickname: string | null;
  is_locked: boolean;
}

type Filter = "all" | "unread" | "favorites" | "groups";
const KIND_ICON: Record<string, IconName> = { match: "match", team: "team", booking: "calendarDone", tournament: "trophy", challenge: "challenge", group: "players", direct: "message" };

/** What the last message carried, as in the site's list. */
function preview(r: Row): string {
  if (r.last_kind === "location") return `📍 ${st("messages.location")}`;
  if (r.last_kind === "voice") return `🎤 ${st("messages.voice")}`;
  if (r.last_kind === "video") return `🎥 ${r.last_message || st("messages.video")}`;
  if (r.last_kind === "call") return `📞 ${st("messages.call")}`;
  if (r.last_message === "[deleted]" || r.last_message === "[removed]") return st("messages.deleted");
  if (r.last_message === "") return `📷 ${st("messages.photo")}`;
  return r.last_message ?? st("messages.noMessages");
}

/**
 * The member's conversations: pinned first, then the newest; live, so a new
 * message moves its conversation up. A search, the site's filters, and a long
 * press for the conversation's options (pin, mute, favourite, nickname,
 * delete for me).
 */
export default function Messages() {
  const colors = useColors();
  const { session } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [faces, setFaces] = useState<Map<string, { name: string; avatar: string | null }>>(new Map());
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [menuFor, setMenuFor] = useState<Row | null>(null);
  const [muteFor, setMuteFor] = useState<Row | null>(null);
  const [nickFor, setNickFor] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tabSpace = useTabBarSpace();

  const load = useCallback(async () => {
    if (!session) return;
    const db = supabase();
    const { data } = await db.rpc("my_conversations", { p_limit: 100 });
    const list = (data ?? []) as Row[];
    // One-to-one conversations show the other person: one request for the whole list.
    const direct = list.filter((r) => r.kind === "direct").map((r) => r.conversation_id);
    const { data: others } = direct.length
      ? await db.from("conversation_members").select("conversation_id, profile:profiles(display_name, avatar_path)").in("conversation_id", direct).neq("user_id", session.user.id)
      : { data: [] };
    setFaces(new Map(((others ?? []) as unknown as { conversation_id: string; profile: { display_name: string; avatar_path: string | null } | null }[]).map((o) => [o.conversation_id, { name: o.profile?.display_name ?? st("messages.deletedUser"), avatar: o.profile?.avatar_path ?? null }])));
    setRows(list);
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // New messages in any of the member's conversations (RLS lets only theirs through).
  useEffect(() => {
    const db = supabase();
    const channel = db
      .channel("my-messages")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => {
        void load();
        void refreshUnread();
      })
      .subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  }, [load]);

  const titleOf = useCallback((r: Row) => r.nickname || r.title || faces.get(r.conversation_id)?.name || st(`messages.kind.${r.kind}`) || st("messages.untitled"), [faces]);

  const shown = useMemo(() => {
    const q = query.trim();
    return (rows ?? [])
      .filter((r) => (filter === "unread" ? Number(r.unread_count) > 0 : filter === "favorites" ? r.favorite : filter === "groups" ? r.kind === "group" : true))
      .filter((r) => !q || titleOf(r).includes(q))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [rows, filter, query, titleOf]);

  // The member's own settings for a conversation (the site's updateConversationPref).
  const change = async (r: Row, run: () => PromiseLike<{ error: { message?: string; code?: string } | null }>) => {
    setError(null);
    const { error: e } = await run();
    if (e) return setError(errorText(dbCode(e)));
    haptic.success();
    await load();
    void refreshUnread();
  };
  const db = () => supabase();
  const menuItems = (r: Row): MenuItem[] => [
    { icon: "flag", label: r.pinned ? st("messages.unpin") : st("messages.pin"), onPress: () => void change(r, () => db().rpc("pin_conversation", { p_conversation_id: r.conversation_id, p_pinned: !r.pinned })) },
    r.muted
      ? { icon: "bellRinging", label: st("messages.unmute"), onPress: () => void change(r, () => db().rpc("mute_conversation", { p_conversation_id: r.conversation_id, p_hours: 0 })) }
      : { icon: "muted", label: st("messages.mute"), onPress: () => setMuteFor(r) },
    { icon: "star", label: r.favorite ? st("messages.unfavorite") : st("messages.favorite"), onPress: () => void change(r, () => db().rpc("favorite_conversation", { p_conversation_id: r.conversation_id, p_favorite: !r.favorite })) },
    { icon: "doc", label: r.nickname ? st("messages.editNickname") : st("messages.addNickname"), onPress: () => setNickFor(r) },
    ...(r.kind === "group" ? [{ icon: "info" as IconName, label: st("messages.groupInfo"), onPress: () => router.push(`/group/${r.conversation_id}`) }] : []),
    {
      icon: "trash",
      label: st("messages.deleteChat"),
      tone: "danger",
      onPress: () =>
        Alert.alert(st("messages.deleteChatTitle"), st("messages.deleteChatBody"), [
          { text: st("messages.cancel"), style: "cancel" },
          { text: st("messages.delete"), style: "destructive", onPress: () => void change(r, () => db().rpc("clear_conversation", { p_conversation_id: r.conversation_id })) },
        ]),
    },
  ];

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: st("messages.filter.all") },
    { id: "unread", label: st("messages.filter.unread") },
    { id: "favorites", label: st("messages.filter.favorites") },
    { id: "groups", label: st("messages.filter.groups") },
  ];
  const emptyText = filter === "unread" ? st("messages.emptyUnread") : filter === "favorites" ? st("messages.emptyFavorites") : filter === "groups" ? st("messages.emptyGroups") : st("messages.emptyBody");

  const header = (
    <View style={{ gap: 12, paddingBottom: 6 }}>
      <TabHeader title={st("messages.title")}>
        <GlassButton icon="players" label={st("messages.newGroup")} onPress={() => router.push("/group-new")} />
        <GlassButton icon="userAdd" label="الأصدقاء" onPress={() => router.push("/friends")} />
      </TabHeader>
      <View style={{ paddingHorizontal: 20 }}>
        <Glass radius={18} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 }}>
          <Icon name="search" size={19} color={colors.muted} />
          <TextInput value={query} onChangeText={setQuery} placeholder="ابحث في محادثاتك" placeholderTextColor={colors.faint} accessibilityLabel="ابحث في محادثاتك" style={{ flex: 1, minHeight: 46, color: colors.ink, fontFamily: fonts.regular, fontSize: 16, textAlign: "left" }} />
        </Glass>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }} accessibilityLabel={st("messages.filters")}>
        {filters.map((f) => {
          const on = filter === f.id;
          return (
            <Tap key={f.id} onPress={() => setFilter(f.id)} depth={0.94} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: on ? colors.ink : colors.surface, borderWidth: 1, borderColor: on ? colors.ink : colors.line }}>
              <T weight="bold" style={{ color: on ? colors.bg : colors.ink }}>{f.label}</T>
            </Tap>
          );
        })}
      </ScrollView>
      {error ? (
        <View style={{ paddingHorizontal: 20 }}>
          <Notice tone="danger">{error}</Notice>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList contentInsetAdjustmentBehavior="never"
        data={shown}
        keyExtractor={(r) => r.conversation_id}
        ListHeaderComponent={header}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: tabSpace }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={
          rows === null ? (
            <SkeletonList count={6} height={64} gap={8} />
          ) : (
            <Rise style={{ alignItems: "center", padding: 32, gap: 10 }}>
              <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
                <Icon name="messages" size={44} color={colors.accentText} weight="duotone" />
              </View>
              <T weight="bold" style={{ fontSize: 19 }}>{st("messages.empty")}</T>
              <T muted style={{ textAlign: "center" }}>{emptyText}</T>
            </Rise>
          )
        }
        renderItem={({ item, index }) => {
          const face = faces.get(item.conversation_id);
          const title = titleOf(item);
          const unread = Number(item.unread_count) > 0;
          return (
            <Rise index={index % 15}>
              <Tap
                onPress={() => router.push({ pathname: "/chat/[id]", params: { id: item.conversation_id, title } })}
                onLongPress={() => {
                  haptic.press();
                  setMenuFor(item);
                }}
                depth={0.985}
                feedback="none"
                accessibilityRole="button"
                accessibilityLabel={`${title}${unread ? `، ${st("messages.unread", { count: item.unread_count })}` : ""}`}
                accessibilityHint={st("messages.rowMenu", { name: title })}
                style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 11 }}
              >
                {item.kind === "direct" ? (
                  <Avatar uri={publicUrl("avatars", face?.avatar)} name={title} size={56} />
                ) : (
                  <View style={{ width: 56, height: 56, borderRadius: 20, backgroundColor: item.kind === "match" ? "#0f3a1f" : colors.surface3, alignItems: "center", justifyContent: "center" }}>
                    <Icon name={KIND_ICON[item.kind] ?? "messages"} size={26} color={item.kind === "match" ? colors.accent : colors.muted} weight="duotone" />
                  </View>
                )}
                <View style={{ flex: 1, gap: 3, borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 11, marginBottom: -11 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {item.pinned ? <Icon name="flag" size={13} color={colors.accentText} weight="fill" /> : null}
                    <T weight={unread ? "bold" : "semibold"} numberOfLines={1} style={{ flex: 1, fontSize: 16 }}>{title}</T>
                    {item.last_message_at ? <T weight={unread ? "bold" : "regular"} style={{ fontSize: 12, color: unread ? colors.accentText : colors.faint }}>{formatListTime(item.last_message_at)}</T> : null}
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {item.kind !== "direct" ? <T weight="semibold" style={{ fontSize: 12, color: colors.faint }}>{st(`messages.kind.${item.kind}`)} ·</T> : null}
                    <T muted numberOfLines={1} style={{ flex: 1, fontSize: 14 }}>{preview(item)}</T>
                    {item.favorite ? <Icon name="star" size={13} color={colors.warning} weight="fill" /> : null}
                    {item.muted ? <Icon name="muted" size={14} color={colors.faint} /> : null}
                    {unread ? (
                      <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: item.muted ? colors.faint : colors.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
                        <T weight="bold" style={{ color: colors.accentInk, fontSize: 12, lineHeight: 16 }}>{Number(item.unread_count) > 99 ? "99+" : item.unread_count}</T>
                      </View>
                    ) : null}
                  </View>
                </View>
              </Tap>
            </Rise>
          );
        }}
      />
      {menuFor ? <Menu title={titleOf(menuFor)} items={menuItems(menuFor)} onClose={() => setMenuFor(null)} /> : null}
      {muteFor ? (
        <Menu
          title={st("messages.muteTitle")}
          items={[
            { icon: "timer", label: st("messages.mute8h"), onPress: () => void change(muteFor, () => db().rpc("mute_conversation", { p_conversation_id: muteFor.conversation_id, p_hours: 8 })) },
            { icon: "calendar", label: st("messages.muteWeek"), onPress: () => void change(muteFor, () => db().rpc("mute_conversation", { p_conversation_id: muteFor.conversation_id, p_hours: 168 })) },
            { icon: "muted", label: st("messages.muteAlways"), hint: st("messages.muteBody"), onPress: () => void change(muteFor, () => db().rpc("mute_conversation", { p_conversation_id: muteFor.conversation_id, p_hours: -1 })) },
          ]}
          onClose={() => setMuteFor(null)}
        />
      ) : null}
      {nickFor ? (
        <PromptSheet
          title={st("messages.nicknameTitle")}
          label={st("messages.nicknameLabel")}
          hint={st("messages.nicknameHint")}
          initial={nickFor.nickname ?? ""}
          onSave={(v) => void change(nickFor, () => db().rpc("set_conversation_nickname", { p_conversation_id: nickFor.conversation_id, p_nickname: v }))}
          onClose={() => setNickFor(null)}
        />
      ) : null}
    </View>
  );
}
