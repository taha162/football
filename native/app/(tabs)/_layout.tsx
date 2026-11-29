import { Platform, Pressable, View } from "react-native";
import { Redirect, Tabs, useRouter } from "expo-router";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "../../src/ui/glass";
import { Icon, type IconName } from "../../src/ui/icons";
import { T } from "../../src/ui/kit";
import { useAuth } from "../../src/lib/auth";
import { useUnread } from "../../src/lib/unread";
import { fonts, useColors } from "../../src/ui/theme";

/**
 * The bottom bar is the phone's own: on iPhone the Liquid Glass bar of iOS 26
 * (it floats over the page and shrinks while scrolling), with SF Symbols that
 * fill when chosen; on Android the Material bar with its icons. Signed-in
 * members only.
 */
export default function TabsLayout() {
  const colors = useColors();
  const { ready, session, needsSecondStep } = useAuth();
  const unread = useUnread();
  // Opened straight on a tab (a notification, a link): wait for the saved session before deciding.
  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  if (!session) return <Redirect href="/sign-in" />;
  if (needsSecondStep) return <Redirect href="/second-step" />;
  // iPhone gets the real Liquid Glass native bar. Android's native bar (expo-router's
  // unstable-native-tabs) closed the app on entering it, so Android — and the browser
  // preview — use the app's own floating glass bar (GlassTabs) instead.
  if (Platform.OS !== "ios") return <GlassTabs messages={unread.messages} />;
  return (
    <NativeTabs
      tintColor={colors.scheme === "dark" ? colors.accent : colors.pitchDeep}
      iconColor={{ default: colors.muted, selected: colors.scheme === "dark" ? colors.accent : colors.pitchDeep }}
      labelStyle={{ default: { fontFamily: fonts.semibold, fontSize: 11, color: colors.muted }, selected: { fontFamily: fonts.bold, fontSize: 11, color: colors.ink } }}
      indicatorColor={`${colors.accent}66`}
      backgroundColor={colors.scheme === "dark" ? colors.surface : "#ffffff"}
      badgeBackgroundColor={colors.danger}
      minimizeBehavior="onScrollDown"
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: "house", selected: "house.fill" }} md="home" />
        <NativeTabs.Trigger.Label>الرئيسية</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="matches">
        <NativeTabs.Trigger.Icon sf={{ default: "soccerball", selected: "soccerball.inverse" }} md="sports_soccer" />
        <NativeTabs.Trigger.Label>المباريات</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="venues">
        <NativeTabs.Trigger.Icon sf={{ default: "mappin.and.ellipse", selected: "mappin.circle.fill" }} md="stadium" />
        <NativeTabs.Trigger.Label>الملاعب</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="messages">
        <NativeTabs.Trigger.Icon sf={{ default: "bubble.left.and.bubble.right", selected: "bubble.left.and.bubble.right.fill" }} md="forum" />
        <NativeTabs.Trigger.Label>الرسائل</NativeTabs.Trigger.Label>
        {unread.messages > 0 ? <NativeTabs.Trigger.Badge>{unread.messages > 99 ? "99+" : String(unread.messages)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="profile">
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
        <NativeTabs.Trigger.Label>حسابي</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

const WEB_TABS: { name: string; title: string; icon: IconName }[] = [
  { name: "index", title: "الرئيسية", icon: "home" },
  { name: "matches", title: "المباريات", icon: "match" },
  { name: "venues", title: "الملاعب", icon: "venue" },
  { name: "messages", title: "الرسائل", icon: "messages" },
  { name: "profile", title: "حسابي", icon: "account" },
];

/**
 * The app's own floating glass bottom bar (Android and the browser preview;
 * iPhone uses its Liquid Glass native bar above). Pure JS — no native tab
 * component — so it is stable on every Android phone.
 */
function GlassTabs({ messages }: { messages: number }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
      tabBar={({ state }) => (
        <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 12 }}>
          <Glass radius={30} style={{ flexDirection: "row", padding: 6, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 20 }}>
            {WEB_TABS.map((t, i) => {
              const on = state.index === i;
              return (
                <View key={t.name} style={{ flex: 1 }}>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={t.title}
                    onPress={() => router.navigate(t.name === "index" ? "/" : (`/${t.name}` as never))}
                    style={{ alignItems: "center", paddingVertical: 6, borderRadius: 24, backgroundColor: on ? `${colors.accent}55` : "transparent" }}
                  >
                    <Icon name={t.icon} size={23} color={on ? colors.ink : colors.muted} weight={on ? "fill" : "regular"} />
                    <T weight={on ? "bold" : "semibold"} style={{ fontSize: 11, color: on ? colors.ink : colors.muted }}>{t.title}</T>
                    {t.name === "messages" && messages > 0 ? (
                      <View style={{ position: "absolute", top: 2, right: "28%", minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
                        <T weight="bold" style={{ color: "#fff", fontSize: 10, lineHeight: 14 }}>{messages}</T>
                      </View>
                    ) : null}
                  </Pressable>
                </View>
              );
            })}
          </Glass>
        </View>
      )}
    >
      {WEB_TABS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} options={{ title: t.title }} />
      ))}
    </Tabs>
  );
}
