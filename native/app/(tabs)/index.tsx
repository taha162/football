import { useCallback, useState } from "react";
import { FlatList, RefreshControl, ScrollView, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/lib/auth";
import { dbCode, errorText } from "../../src/lib/errors";
import { formatDay, formatTime } from "../../src/lib/format";
import { answerInvitation, loadHome, type HomeData, type Invitation } from "../../src/lib/home";
import { publicUrl } from "../../src/lib/supabase";
import { refreshUnread, useUnread } from "../../src/lib/unread";
import { GlassButton, useTabBarSpace } from "../../src/ui/header";
import { Icon, type IconName } from "../../src/ui/icons";
import { Avatar, Notice, T } from "../../src/ui/kit";
import { MatchCard, MatchTicket } from "../../src/ui/match-card";
import { haptic, Rise, Tap } from "../../src/ui/motion";
import { Scoreboard } from "../../src/ui/scoreboard";
import { Skeleton } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";
import { VenueCard } from "../../src/ui/venue-card";

/** Good morning or evening, by Baghdad's clock. */
function greeting(): string {
  const hour = (new Date().getUTCHours() + 3) % 24;
  return hour >= 4 && hour < 12 ? "صباح الخير" : "مساء الخير";
}

const QUICK: { icon: IconName; label: string; hint: string; href: string }[] = [
  { icon: "calendarAdd", label: "أنشئ مباراة", hint: "ادعُ لاعبين", href: "/new-match" },
  { icon: "run", label: "العب الآن", hint: "مباريات قريبة", href: "/matches" },
  { icon: "challenge", label: "تحدَّ فريقاً", hint: "ابحث عن خصم", href: "/opponents" },
  { icon: "venue", label: "احجز ملعباً", hint: "مواعيد متاحة", href: "/venues" },
];

/**
 * Home: a matchday board. The next match on a floodlit pitch counting down
 * to kick-off; shortcuts; what waits for an answer; the member's coming
 * matches; matches that suit them; venues in their city; their numbers.
 */
export default function Home() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { profile, session } = useAuth();
  const router = useRouter();
  const unread = useUnread();
  const tabSpace = useTabBarSpace();
  const [data, setData] = useState<HomeData | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [answering, setAnswering] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session) return;
    setData(await loadHome(session.user.id, profile?.city_id ?? null));
  }, [session, profile?.city_id]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void refreshUnread();
    }, [load]),
  );

  const answer = async (inv: Invitation, accept: boolean) => {
    setAnswering(inv.id);
    setError(null);
    const { error: e } = await answerInvitation(inv, accept);
    setAnswering(null);
    if (e) return setError(errorText(dbCode(e)));
    if (accept) haptic.success();
    await load();
  };

  const next = data?.upcoming[0];
  const hero = next ?? data?.suggested[0];
  const firstName = (profile?.display_name ?? "").split(/\s+/)[0];

  return (
    <ScrollView automaticallyAdjustKeyboardInsets keyboardDismissMode="interactive" contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ paddingTop: insets.top + 6, paddingBottom: tabSpace, gap: 26 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accentText} onRefresh={async () => { setRefreshing(true); await load(); await refreshUnread(); setRefreshing(false); }} />}
    >
      {/* Who, and the bell. */}
      <Rise from="fade" style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20 }}>
        <Tap onPress={() => router.push("/profile")} depth={0.92} accessibilityRole="button" accessibilityLabel="حسابي">
          <View style={{ padding: 2, borderRadius: 26, borderWidth: 2, borderColor: colors.accent }}>
            <Avatar uri={publicUrl("avatars", profile?.avatar_path)} name={profile?.display_name || "?"} size={44} />
          </View>
        </Tap>
        <View style={{ flex: 1 }}>
          <T muted weight="semibold" style={{ fontSize: 13 }}>{greeting()}</T>
          <T weight="bold" style={{ fontSize: 22, lineHeight: 34 }} numberOfLines={1}>{firstName}</T>
        </View>
        <GlassButton icon="search" label="ابحث عن لاعب" onPress={() => router.push("/friends")} />
        <GlassButton icon="bell" label="الإشعارات" count={unread.notifications} onPress={() => router.push("/notifications")} />
      </Rise>

      {!data ? (
        <View style={{ paddingHorizontal: 20, gap: 16 }}>
          <Skeleton height={330} radius={30} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} height={96} radius={22} style={{ flex: 1 }} />
            ))}
          </View>
          <Skeleton height={150} radius={22} />
        </View>
      ) : (
        <>
          {/* The board. */}
          <Rise index={1} style={{ paddingHorizontal: 20 }}>
            {hero ? (
              <Scoreboard match={hero} faces={data.faces.get(hero.id) ?? []} kicker={next ? "مباراتك القادمة" : "مباراة تناسبك"} onPress={() => router.push(`/match/${hero.id}`)} />
            ) : (
              <EmptyBoard onCreate={() => router.push("/new-match")} />
            )}
          </Rise>

          {/* Shortcuts. */}
          <Rise index={2} style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20 }}>
            {QUICK.map((q) => (
              <Tap
                key={q.href}
                onPress={() => router.push(q.href as never)}
                depth={0.94}
                accessibilityRole="button"
                accessibilityLabel={q.label}
                style={{ flex: 1, backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 14, paddingHorizontal: 6, alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.line }}
              >
                <View style={{ width: 44, height: 44, borderRadius: 15, backgroundColor: `${colors.accent}33`, alignItems: "center", justifyContent: "center" }}>
                  <Icon name={q.icon} size={24} color={colors.accentText} weight="duotone" />
                </View>
                <T weight="bold" style={{ fontSize: 12, textAlign: "center" }} numberOfLines={1}>{q.label}</T>
              </Tap>
            ))}
          </Rise>

          {/* Waiting for an answer. */}
          {data.invitations.length || data.pendingBookings ? (
            <Section index={3} title="ينتظر ردّك" count={data.invitations.length + (data.pendingBookings ? 1 : 0)}>
              <View style={{ paddingHorizontal: 20, gap: 10 }}>
                {error ? <Notice tone="danger">{error}</Notice> : null}
                {data.invitations.map((inv, i) => (
                  <Rise key={inv.id} index={i}>
                    <InvitationCard inv={inv} busy={answering === inv.id} onOpen={() => router.push(inv.kind === "match" ? `/match/${inv.target.id}` : `/team/${inv.target.id}`)} onAnswer={(a) => void answer(inv, a)} />
                  </Rise>
                ))}
                {data.pendingBookings ? (
                  <Tap onPress={() => router.push("/manage")} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderRadius: 22, padding: 16, borderWidth: 1, borderColor: `${colors.warning}55` }}>
                    <Icon name="calendarDone" size={26} color={colors.warning} weight="duotone" />
                    <T weight="semibold" style={{ flex: 1 }}>{data.pendingBookings === 1 ? "حجز واحد ينتظر موافقتك" : `${data.pendingBookings} حجوزات تنتظر موافقتك`}</T>
                    <Icon name="forward" size={18} color={colors.faint} />
                  </Tap>
                ) : null}
              </View>
            </Section>
          ) : null}

          {/* The member's coming matches, after the one on the board. */}
          {data.upcoming.length > 1 ? (
            <Section index={4} title="مبارياتك القادمة" count={data.upcoming.length} action={{ label: "الكل", onPress: () => router.push("/my-matches") }}>
              <FlatList
                horizontal
                data={data.upcoming.slice(1)}
                keyExtractor={(m) => m.id}
                showsHorizontalScrollIndicator={false}
                snapToInterval={292}
                decelerationRate="fast"
                contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
                renderItem={({ item, index }) => (
                  <Rise index={index} style={{ width: 280 }}>
                    <MatchTicket match={item} faces={data.faces.get(item.id) ?? []} />
                  </Rise>
                )}
              />
            </Section>
          ) : null}

          {/* Matches that suit them. */}
          <Section index={5} title={next ? "مباريات تناسبك" : "مباريات قريبة منك"} action={{ label: "تصفّح", onPress: () => router.push("/matches") }}>
            <View style={{ paddingHorizontal: 20, gap: 12 }}>
              {data.suggested.filter((m) => m.id !== hero?.id).slice(0, 4).map((m, i) => (
                <Rise key={m.id} index={i}>
                  <MatchCard match={m} faces={data.faces.get(m.id)} />
                </Rise>
              ))}
              {data.suggested.filter((m) => m.id !== hero?.id).length === 0 ? (
                <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 18, gap: 4, borderWidth: 1, borderColor: colors.line }}>
                  <T weight="bold">لا مباريات مفتوحة الآن في مدينتك</T>
                  <T muted>كن أول من يبدأ: أنشئ مباراة وادعُ أصدقاءك.</T>
                </View>
              ) : null}
            </View>
          </Section>

          {/* Venues. */}
          {data.venues.length ? (
            <Section index={6} title="ملاعب في مدينتك" action={{ label: "الكل", onPress: () => router.push("/venues") }}>
              <FlatList
                horizontal
                data={data.venues}
                keyExtractor={(v) => v.id}
                showsHorizontalScrollIndicator={false}
                snapToInterval={182}
                decelerationRate="fast"
                contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}
                renderItem={({ item, index }) => (
                  <Rise index={index} style={{ width: 170 }}>
                    <VenueCard venue={item} />
                  </Rise>
                )}
              />
            </Section>
          ) : null}

          {/* Their numbers. */}
          <Rise index={7} style={{ paddingHorizontal: 20 }}>
            <View style={{ flexDirection: "row", backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.line, paddingVertical: 16 }}>
              <Stat value={data.stats.played} label="مباراة لعبتها" onPress={() => router.push("/my-matches")} />
              <View style={{ width: 1, backgroundColor: colors.line }} />
              <Stat value={data.stats.friends} label="صديق" onPress={() => router.push("/friends")} />
              <View style={{ width: 1, backgroundColor: colors.line }} />
              <Stat value={data.stats.teams} label="فريق" onPress={() => router.push("/teams")} />
            </View>
          </Rise>
        </>
      )}
    </ScrollView>
  );
}

function Section({ title, count, action, index, children }: { title: string; count?: number; action?: { label: string; onPress: () => void }; index: number; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Rise index={index} style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20 }}>
        <T weight="bold" style={{ fontSize: 20 }} accessibilityRole="header">{title}</T>
        {count ? (
          <View style={{ backgroundColor: colors.surface3, borderRadius: 999, paddingHorizontal: 8, minWidth: 24, alignItems: "center" }}>
            <T weight="bold" style={{ fontSize: 12, color: colors.muted }}>{count}</T>
          </View>
        ) : null}
        <View style={{ flex: 1 }} />
        {action ? (
          <Tap onPress={action.onPress} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            <T weight="semibold" style={{ color: colors.accentText }}>{action.label}</T>
            <Icon name="forward" size={14} color={colors.accentText} weight="bold" />
          </Tap>
        ) : null}
      </View>
      {children}
    </Rise>
  );
}

function InvitationCard({ inv, busy, onOpen, onAnswer }: { inv: Invitation; busy: boolean; onOpen: () => void; onAnswer: (accept: boolean) => void }) {
  const colors = useColors();
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: 22, padding: 14, gap: 12, borderWidth: 1, borderColor: `${colors.accent}66` }}>
      <Tap onPress={onOpen} accessibilityRole="link" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 46, height: 46, borderRadius: 16, backgroundColor: `${colors.accent}33`, alignItems: "center", justifyContent: "center" }}>
          <Icon name={inv.kind === "match" ? "ticket" : "team"} size={24} color={colors.accentText} weight="duotone" />
        </View>
        <View style={{ flex: 1 }}>
          <T muted style={{ fontSize: 12 }}>{inv.kind === "match" ? "دعوة إلى مباراة" : "دعوة إلى فريق"}</T>
          <T weight="bold" numberOfLines={1}>{inv.target.title}</T>
          {inv.target.starts_at ? <T muted style={{ fontSize: 12 }}>{formatDay(inv.target.starts_at)}، {formatTime(inv.target.starts_at)}</T> : null}
        </View>
      </Tap>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Tap onPress={() => onAnswer(true)} disabled={busy} feedback="press" accessibilityRole="button" style={{ flex: 1, minHeight: 42, borderRadius: 999, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
          <T weight="bold" style={{ color: colors.accentInk }}>قبول</T>
        </Tap>
        <Tap onPress={() => onAnswer(false)} disabled={busy} accessibilityRole="button" style={{ flex: 1, minHeight: 42, borderRadius: 999, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" }}>
          <T weight="bold" style={{ color: colors.muted }}>اعتذار</T>
        </Tap>
      </View>
    </View>
  );
}

function Stat({ value, label, onPress }: { value: number; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={`${value} ${label}`} style={{ flex: 1, alignItems: "center" }}>
      <T style={{ fontFamily: fonts.score, fontSize: 34, lineHeight: 40, color: colors.ink }}>{value}</T>
      <T muted weight="semibold" style={{ fontSize: 12 }}>{label}</T>
    </Tap>
  );
}

/** No match yet: an empty pitch that asks for one. */
function EmptyBoard({ onCreate }: { onCreate: () => void }) {
  const colors = useColors();
  return (
    <View style={{ borderRadius: 30, overflow: "hidden", backgroundColor: "#06120b" }}>
      <LinearGradient colors={["#06120b", "#0f3a1f"]} style={{ padding: 24, gap: 12, minHeight: 220, justifyContent: "flex-end" }}>
        <Icon name="match" size={44} color={colors.accent} weight="duotone" />
        <T weight="bold" style={{ color: "#fff", fontSize: 24, lineHeight: 38 }}>الملعب ينتظرك</T>
        <T style={{ color: "rgba(255,255,255,0.75)" }}>لا مباريات قادمة لك بعد. ابدأ واحدة وادعُ أصدقاءك، أو انضم إلى مباراة قريبة.</T>
        <Tap onPress={onCreate} feedback="press" accessibilityRole="button" style={{ alignSelf: "flex-start", backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10, marginTop: 4 }}>
          <T weight="bold" style={{ color: colors.accentInk }}>أنشئ مباراة</T>
        </Tap>
      </LinearGradient>
    </View>
  );
}
