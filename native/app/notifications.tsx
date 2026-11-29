import { useCallback, useEffect, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useAuth } from "../src/lib/auth";
import { formatListTime } from "../src/lib/format";
import { notificationScreen, notificationText } from "../src/lib/notifications";
import { supabase } from "../src/lib/supabase";
import { st } from "../src/lib/texts";
import { refreshUnread } from "../src/lib/unread";
import { Icon, type IconName } from "../src/ui/icons";
import { T } from "../src/ui/kit";
import { Rise, Tap } from "../src/ui/motion";
import { SkeletonList } from "../src/ui/skeleton";
import { useColors } from "../src/ui/theme";

interface Row {
  id: string;
  type: string;
  payload: Record<string, unknown> | null;
  read_at: string | null;
  created_at: string;
}

const SIZE = 30;

/** The kind of news, by its icon. */
function iconOf(type: string): IconName {
  if (type.startsWith("friend")) return "userAdd";
  if (type.startsWith("booking")) return "calendarDone";
  if (type.startsWith("challenge")) return "challenge";
  if (type.startsWith("tournament")) return "trophy";
  if (type.startsWith("team") || type.startsWith("recruitment")) return "team";
  if (type.startsWith("review")) return "star";
  if (type.startsWith("venue")) return "venue";
  if (type.includes("security") || type.endsWith("_changed")) return "shield";
  if (type.startsWith("group")) return "players";
  return "match";
}

/**
 * The bell (the site's /notifications): newest first, unread ones lit, each
 * opening its screen. Opening the list marks them read, as on the site.
 */
export default function Notifications() {
  const colors = useColors();
  const router = useRouter();
  const { session } = useAuth();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(
    async (next: number) => {
      if (!session) return;
      const { data } = await supabase()
        .from("notifications")
        .select("id, type, payload, read_at, created_at")
        .eq("user_id", session.user.id)
        // Messages aren't listed here: the messages tab counts them.
        .neq("type", "new_message")
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(next * SIZE, next * SIZE + SIZE);
      const list = (data ?? []) as Row[];
      setRows((prev) => (next === 0 ? list.slice(0, SIZE) : [...(prev ?? []), ...list.slice(0, SIZE)]));
      setMore(list.length > SIZE);
      setPage(next);
    },
    [session],
  );

  useFocusEffect(
    useCallback(() => {
      void load(0);
    }, [load]),
  );

  // Everything unread is read by opening this screen (the site's markNotificationsSeen).
  useEffect(() => {
    const unread = (rows ?? []).filter((r) => !r.read_at).map((r) => r.id);
    if (!unread.length) return;
    const t = setTimeout(() => {
      void supabase()
        .rpc("mark_notifications_read", { p_ids: unread })
        .then(() => refreshUnread());
    }, 1500);
    return () => clearTimeout(t);
  }, [rows]);

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={rows ?? []}
      keyExtractor={(r) => r.id}
      contentContainerStyle={{ padding: 16, gap: 8, flexGrow: 1 }}
      onEndReachedThreshold={0.4}
      onEndReached={() => {
        if (more) void load(page + 1);
      }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(0); setRefreshing(false); }} />}
      ListHeaderComponent={
        <Tap onPress={() => router.push("/settings")} accessibilityRole="link" style={{ alignSelf: "flex-end", flexDirection: "row", alignItems: "center", gap: 4, paddingBottom: 6 }}>
          <Icon name="settings" size={16} color={colors.accentText} />
          <T weight="semibold" style={{ color: colors.accentText }}>{st("notificationsPage.preferences")}</T>
        </Tap>
      }
      ListEmptyComponent={
        rows === null ? (
          <SkeletonList count={6} height={70} gap={8} />
        ) : (
          <Rise style={{ alignItems: "center", padding: 40, gap: 12 }}>
            <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
              <Icon name="bell" size={44} color={colors.accentText} weight="duotone" />
            </View>
            <T weight="bold" style={{ fontSize: 17, textAlign: "center" }}>{st("notificationsPage.empty")}</T>
          </Rise>
        )
      }
      renderItem={({ item, index }) => {
        const unread = !item.read_at;
        return (
          <Rise index={index % 15}>
            <Tap
              onPress={() => router.push(notificationScreen(item.type, item.payload ?? {}) as never)}
              accessibilityRole="link"
              accessibilityLabel={`${unread ? `${st("notificationsPage.new")}: ` : ""}${notificationText(item.type, item.payload ?? {})}`}
              style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: unread ? `${colors.accent}1a` : colors.surface, borderRadius: 20, padding: 14, borderWidth: 1, borderColor: unread ? `${colors.accent}66` : colors.line }}
            >
              <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: unread ? colors.accent : colors.surface2, alignItems: "center", justifyContent: "center" }}>
                <Icon name={iconOf(item.type)} size={21} color={unread ? colors.accentInk : colors.muted} weight={unread ? "fill" : "duotone"} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <T weight={unread ? "semibold" : "regular"}>{notificationText(item.type, item.payload ?? {})}</T>
                <T style={{ fontSize: 12, color: colors.faint }}>{formatListTime(item.created_at)}</T>
              </View>
            </Tap>
          </Rise>
        );
      }}
    />
  );
}
