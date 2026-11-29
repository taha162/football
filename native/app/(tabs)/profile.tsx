import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, View } from "react-native";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Constants from "expo-constants";
import { useAuth } from "../../src/lib/auth";
import { errorText } from "../../src/lib/errors";
import { pickPicture, siteUpload } from "../../src/lib/media";
import { cities as loadCities } from "../../src/lib/reference";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { refreshUnread, useUnread } from "../../src/lib/unread";
import { useTabBarSpace } from "../../src/ui/header";
import { Icon, type IconName } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { Menu } from "../../src/ui/menu";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { fonts, useColors, useTheme, type ThemeMode } from "../../src/ui/theme";

interface Item {
  icon: IconName;
  label: string;
  href: Href;
  count?: number;
}

/**
 * The member's own page: a player card on the pitch (picture, name, city,
 * positions, level, numbers), then everything that is theirs, grouped as on
 * the site's menu, the look of the app, and leaving.
 */
export default function Profile() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, signOut, refreshProfile, session } = useAuth();
  const unread = useUnread();
  const tabSpace = useTabBarSpace();
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pictureMenu, setPictureMenu] = useState(false);
  const [city, setCity] = useState<string | null>(null);
  const [numbers, setNumbers] = useState<{ played: number; organised: number; friends: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      void refreshUnread();
      void (async () => {
        const db = supabase();
        const uid = session.user.id;
        const [list, played, organised, friends] = await Promise.all([
          loadCities(),
          db.from("match_participants").select("id, match:matches!inner(status)", { count: "exact", head: true }).eq("user_id", uid).eq("status", "confirmed").eq("match.status", "completed"),
          db.from("matches").select("id", { count: "exact", head: true }).eq("organizer_id", uid),
          db.from("friendships").select("user_a", { count: "exact", head: true }).eq("status", "accepted").or(`user_a.eq.${uid},user_b.eq.${uid}`),
        ]);
        setCity(list.find((c) => c.id === profile?.city_id)?.name_ar ?? null);
        setNumbers({ played: played.count ?? 0, organised: organised.count ?? 0, friends: friends.count ?? 0 });
      })();
    }, [session, profile?.city_id]),
  );

  // The same checks as the site's (/api/app/avatar): a square picture, made small on the phone first.
  const changePicture = async (source: "library" | "camera") => {
    setError(null);
    const picked = await pickPicture(source, { max: 800, square: true });
    if (!picked) return;
    setUploading(true);
    const res = await siteUpload("/api/app/avatar", {}, { avatar: picked.uri });
    setUploading(false);
    if (res.error) return setError(errorText(res.error));
    haptic.success();
    await refreshProfile();
  };

  const name = profile?.display_name ?? "";
  const roles = profile?.roles ?? [];
  const groups: { title: string; items: Item[] }[] = [
    {
      title: "نشاطي",
      items: [
        { icon: "match", label: st("myMatches.title"), href: "/my-matches" },
        { icon: "team", label: "فرقي", href: "/teams" },
        { icon: "calendarDone", label: st("bookings.title"), href: "/bookings" },
        { icon: "trophy", label: "البطولات", href: "/tournaments" },
        { icon: "challenge", label: "التحديات بين الفرق", href: "/opponents" },
        { icon: "recruit", label: "فرق تبحث عن لاعبين", href: "/recruitment" },
      ],
    },
    {
      title: "حسابي",
      items: [
        { icon: "bell", label: "الإشعارات", href: "/notifications", count: unread.notifications },
        { icon: "account", label: "تعديل ملفي", href: "/onboarding" },
        { icon: "players", label: "الأصدقاء", href: "/friends" },
        { icon: "settings", label: "الإعدادات", href: "/settings" },
        { icon: "shield", label: "الأمان والتحقق بخطوتين", href: "/security" },
      ],
    },
    profile?.venueStaff
      ? {
          title: "ملاعبي",
          items: [
            { icon: "venue", label: "إدارة ملاعبي والحجوزات", href: "/manage" },
            { icon: "trophy", label: "البطولات التي أنظّمها", href: "/manage/tournaments" },
          ],
        }
      : { title: "لأصحاب الملاعب", items: [{ icon: "add", label: st("venues.listVenue"), href: "/manage/venue-new" }] },
    ...(roles.includes("admin") || roles.includes("moderator") ? [{ title: "الإدارة", items: [{ icon: "crown" as IconName, label: "لوحة الإدارة", href: "/admin" as Href }] }] : []),
    {
      title: "عن «الملعب»",
      items: [
        { icon: "shield", label: "سياسة الخصوصية", href: "/legal/privacy" },
        { icon: "doc", label: "الشروط", href: "/legal/terms" },
      ],
    },
  ];

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentInsetAdjustmentBehavior="never" style={{ backgroundColor: colors.bg }} contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: tabSpace, paddingHorizontal: 20, gap: 22 }}>
      {/* The player card. */}
      <Rise>
        <View style={{ borderRadius: 30, overflow: "hidden" }}>
          <LinearGradient colors={["#0f3a1f", "#06120b"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 20, gap: 16 }}>
            {/* The centre circle and halfway line, faint, behind the picture. */}
            <View style={{ position: "absolute", top: -70, left: -70, width: 240, height: 240, borderRadius: 120, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.07)" }} />
            <View style={{ position: "absolute", top: 0, bottom: 0, left: 100, width: 1.5, backgroundColor: "rgba(255,255,255,0.05)" }} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
              <Tap onPress={() => setPictureMenu(true)} disabled={uploading} depth={0.92} accessibilityRole="button" accessibilityLabel="تغيير صورتك الشخصية">
                <View style={{ padding: 3, borderRadius: 50, backgroundColor: colors.accent }}>
                  <Avatar uri={publicUrl("avatars", profile?.avatar_path)} name={name || "?"} size={84} />
                </View>
                <View style={{ position: "absolute", bottom: 0, left: 0, width: 30, height: 30, borderRadius: 15, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" }}>
                  {uploading ? <ActivityIndicator size="small" color="#0f3a1f" /> : <Icon name="camera" size={16} color="#0f3a1f" weight="fill" />}
                </View>
              </Tap>
              <View style={{ flex: 1, gap: 2 }}>
                <T weight="bold" style={{ fontSize: 24, lineHeight: 36, color: "#fff" }} numberOfLines={1}>{name}</T>
                {profile?.username ? <T weight="semibold" style={{ color: colors.accent }}>@{profile.username}</T> : null}
                {city ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Icon name="venue" size={13} color="rgba(255,255,255,0.6)" weight="fill" />
                    <T style={{ color: "rgba(255,255,255,0.7)", fontSize: 13 }}>{city}</T>
                  </View>
                ) : null}
              </View>
            </View>
            {profile?.positions?.length || profile?.skill_level ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(profile?.positions ?? []).map((p) => (
                  <View key={p} style={{ backgroundColor: "rgba(184,242,63,0.16)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
                    <T weight="bold" style={{ color: colors.accent, fontSize: 12 }}>{st(`enums.position.${p}`)}</T>
                  </View>
                ))}
                {profile?.skill_level ? (
                  <View style={{ backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
                    <T weight="bold" style={{ color: "#fff", fontSize: 12 }}>{st(`enums.skill.${profile.skill_level}`)}</T>
                  </View>
                ) : null}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", backgroundColor: "rgba(255,255,255,0.06)", borderRadius: 20, paddingVertical: 12 }}>
              {[
                { v: numbers?.played, l: "مباراة لعبتها" },
                { v: numbers?.organised, l: "نظّمتها" },
                { v: numbers?.friends, l: "صديق" },
              ].map((n, i) => (
                <Tap key={n.l} onPress={() => router.push(n.l === "صديق" ? "/friends" : "/my-matches")} accessibilityRole="button" accessibilityLabel={`${n.v ?? 0} ${n.l}`} style={{ flex: 1, alignItems: "center", borderLeftWidth: i ? 1 : 0, borderLeftColor: "rgba(255,255,255,0.08)" }}>
                  <T style={{ fontFamily: fonts.score, fontSize: 30, lineHeight: 36, color: "#fff" }}>{n.v ?? "–"}</T>
                  <T weight="semibold" style={{ color: "rgba(255,255,255,0.6)", fontSize: 12 }}>{n.l}</T>
                </Tap>
              ))}
            </View>
            {profile?.id ? (
              <Tap onPress={() => router.push(`/player/${profile.id}`)} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
                <T weight="semibold" style={{ color: "rgba(255,255,255,0.75)", fontSize: 13 }}>صفحتي كما يراها الآخرون</T>
                <Icon name="forward" size={14} color="rgba(255,255,255,0.75)" />
              </Tap>
            ) : null}
          </LinearGradient>
        </View>
      </Rise>
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {groups.map((g, gi) => (
        <Rise key={g.title} index={gi + 1} style={{ gap: 8 }}>
          <T weight="bold" muted style={{ fontSize: 13, paddingHorizontal: 6 }}>{g.title}</T>
          <View style={{ backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
            {g.items.map((item, i) => (
              <Tap
                key={item.label}
                onPress={() => router.push(item.href)}
                depth={0.99}
                accessibilityRole="link"
                accessibilityLabel={item.count ? `${item.label}، ${item.count}` : item.label}
                style={{ flexDirection: "row", alignItems: "center", gap: 14, minHeight: 56, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line }}
              >
                <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: `${colors.accent}2e`, alignItems: "center", justifyContent: "center" }}>
                  <Icon name={item.icon} size={19} color={colors.accentText} weight="duotone" />
                </View>
                <T weight="semibold" style={{ flex: 1, fontSize: 16 }}>{item.label}</T>
                {item.count ? (
                  <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 }}>
                    <T weight="bold" style={{ color: "#fff", fontSize: 12, lineHeight: 16 }}>{item.count > 99 ? "99+" : item.count}</T>
                  </View>
                ) : null}
                <Icon name="forward" size={16} color={colors.faint} />
              </Tap>
            ))}
          </View>
        </Rise>
      ))}

      <Rise index={groups.length + 1} style={{ gap: 8 }}>
        <T weight="bold" muted style={{ fontSize: 13, paddingHorizontal: 6 }}>المظهر</T>
        <ThemePicker />
      </Rise>

      <Rise index={groups.length + 2} style={{ gap: 10 }}>
        <Tap
          onPress={() =>
            Alert.alert("تسجيل الخروج؟", "تتوقف إشعارات هذا الهاتف حتى تدخل من جديد.", [
              { text: "إلغاء", style: "cancel" },
              {
                text: "خروج",
                style: "destructive",
                onPress: async () => {
                  await signOut();
                  router.replace("/sign-in");
                },
              },
            ])
          }
          accessibilityRole="button"
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line }}
        >
          <Icon name="signOut" size={20} color={colors.ink} />
          <T weight="bold">تسجيل الخروج</T>
        </Tap>
        <Tap onPress={() => router.push("/delete-account")} accessibilityRole="button" style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}>
          <T weight="semibold" style={{ color: colors.danger }}>حذف الحساب</T>
        </Tap>
        <T style={{ textAlign: "center", fontSize: 12, color: colors.faint }}>«الملعب» · الإصدار {Constants.expoConfig?.version ?? ""}</T>
      </Rise>

      {pictureMenu ? (
        <Menu
          title="صورتك الشخصية"
          items={[
            { icon: "picture", label: "اختر من المعرض", onPress: () => void changePicture("library") },
            { icon: "camera", label: "التقط صورة", onPress: () => void changePicture("camera") },
          ]}
          onClose={() => setPictureMenu(false)}
        />
      ) : null}
    </ScrollView>
  );
}

const MODES: { mode: ThemeMode; label: string; icon: IconName }[] = [
  { mode: "system", label: "تلقائي", icon: "phone" },
  { mode: "light", label: "فاتح", icon: "sun" },
  { mode: "dark", label: "داكن", icon: "moon" },
];

/** Light, dark, or as the phone is set (تلقائي, the default). Kept on this phone. */
function ThemePicker() {
  const { mode, setMode } = useTheme();
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 6, backgroundColor: colors.surface2, borderRadius: 18, padding: 5, borderWidth: 1, borderColor: colors.line }}>
      {MODES.map((m) => {
        const on = mode === m.mode;
        return (
          <Tap
            key={m.mode}
            onPress={() => setMode(m.mode)}
            depth={0.95}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            style={{ flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", minHeight: 46, borderRadius: 14, backgroundColor: on ? colors.surface : "transparent", borderWidth: on ? 1 : 0, borderColor: colors.line }}
          >
            <Icon name={m.icon} size={18} color={on ? colors.accentText : colors.muted} weight={on ? "fill" : "regular"} />
            <T weight={on ? "bold" : "semibold"} style={{ color: on ? colors.ink : colors.muted }}>{m.label}</T>
          </Tap>
        );
      })}
    </View>
  );
}
