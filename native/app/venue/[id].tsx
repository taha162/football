import { useCallback, useState } from "react";
import { Dimensions, FlatList, Linking, Platform, ScrollView, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/lib/auth";
import { formatDay, formatPrice } from "../../src/lib/format";
import { MATCH_CARD, matchFaces, type Face, type MatchCard as Match } from "../../src/lib/matches";
import { publicUrl, supabase } from "../../src/lib/supabase";
import { st } from "../../src/lib/texts";
import { EmptyState, Panel, Section, Tag, WideButton } from "../../src/ui/bits";
import { Glass } from "../../src/ui/glass";
import { Icon } from "../../src/ui/icons";
import { Notice, T } from "../../src/ui/kit";
import { MatchCard } from "../../src/ui/match-card";
import { Rise, Tap } from "../../src/ui/motion";
import { PitchArt } from "../../src/ui/pitch-art";
import { ReportLink } from "../../src/ui/report";
import { Skeleton } from "../../src/ui/skeleton";
import { fonts, useColors } from "../../src/ui/theme";

interface Rule {
  id: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  price_per_hour: number;
}
interface Venue {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  cover_image_path: string | null;
  booking_mode: string;
  verification_status: string;
  deposit_instructions: string | null;
  auto_confirm_bookings: boolean;
  cancellation_deadline_hours: number;
  cancellation_policy: string | null;
  facilities: string[];
  is_hidden: boolean;
  hidden_reason: string | null;
  city: { name_ar: string; currency: string } | null;
  area: { name_ar: string } | null;
  fields: { id: string; name: string; price_per_hour: number; is_active: boolean; formats: string[]; surface: string; is_covered: boolean; has_lights: boolean; rules: Rule[] }[];
  hours: { weekday: number; opens: string; closes: string }[];
  images: { id: string; path: string }[];
}

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const SHORT = ["أحد", "اثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];
const hhmm = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`;
};
const { width } = Dimensions.get("window");

/**
 * A venue (the site's /venues/[id]): its photos large at the top (they fold
 * away as the page scrolls), courts and prices by the hour, matches coming
 * there, reviews, hours, facilities, the booking rules, and booking it.
 */
export default function VenueScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const router = useRouter();
  const { session, profile } = useAuth();
  const [venue, setVenue] = useState<Venue | null | undefined>(undefined);
  const [matches, setMatches] = useState<Match[]>([]);
  const [faces, setFaces] = useState<Map<string, Face[]>>(new Map());
  const [reviews, setReviews] = useState<{ id: string; venue_rating: number | null; comment: string | null; created_at: string }[]>([]);
  const [rating, setRating] = useState<{ count: number; average: number | null }>({ count: 0, average: null });
  const [staff, setStaff] = useState(false);
  const [deposit, setDeposit] = useState({ on: false, amount: 0, holdMinutes: 60 });
  const scrollY = useSharedValue(0);

  const load = useCallback(async () => {
    const db = supabase();
    const [{ data: v }, { data: m }, { data: r }, { data: avg }, me, { data: settings }] = await Promise.all([
      db.from("venues").select("*, city:cities(name_ar, currency), area:areas(name_ar), fields:venue_fields(*, rules:venue_pricing_rules(*)), hours:venue_opening_hours(*), images:venue_images(*)").eq("id", id).maybeSingle(),
      db.from("matches").select(MATCH_CARD).eq("venue_id", id).in("status", ["open", "full", "confirmed"]).gt("starts_at", new Date().toISOString()).order("starts_at").limit(6),
      db.from("reviews").select("id, venue_rating, comment, created_at").eq("venue_id", id).eq("status", "published").order("created_at", { ascending: false }).limit(10),
      db.rpc("venue_rating", { p_venue_id: id }),
      session ? db.from("venue_staff").select("role").eq("venue_id", id).eq("user_id", session.user.id).maybeSingle() : Promise.resolve({ data: null }),
      db.from("platform_settings").select("key, value").eq("is_public", true).in("key", ["booking.deposit_amount", "booking.deposit_hold_minutes"]),
    ]);
    const value = (key: string, fallback: number) => {
      const n = Number(((settings ?? []) as { key: string; value: unknown }[]).find((s) => s.key === key)?.value);
      return Number.isFinite(n) ? n : fallback;
    };
    const amount = value("booking.deposit_amount", 5000);
    setDeposit({ on: amount > 0, amount, holdMinutes: value("booking.deposit_hold_minutes", 60) });
    const venueRow = (v as unknown as Venue | null) ?? null;
    setVenue(venueRow);
    const list = (m ?? []) as unknown as Match[];
    setMatches(list);
    setFaces(await matchFaces(list.map((x) => x.id)));
    setReviews((r ?? []) as typeof reviews);
    setRating((avg as { count: number; average: number | null } | null) ?? { count: 0, average: null });
    setStaff(Boolean(me.data));
    if (venueRow) navigation.setOptions({ title: "" });
  }, [id, session, navigation]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const heroStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(scrollY.value, [-200, 0, 300], [-80, 0, 140]) }, { scale: interpolate(scrollY.value, [-200, 0], [1.35, 1], "clamp") }],
  }));

  if (venue === undefined) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, gap: 14 }}>
        <Skeleton height={320} radius={0} />
        <View style={{ padding: 20, gap: 14 }}>
          <Skeleton height={80} radius={22} />
          <Skeleton height={160} radius={22} />
        </View>
      </View>
    );
  }
  if (venue === null) return <EmptyState icon="venue" title="لم نجد هذا الملعب" />;

  const fields = venue.fields.filter((f) => f.is_active);
  const prices = fields.map((f) => f.price_per_hour);
  const currency = venue.city?.currency ?? "IQD";
  const bookable = venue.booking_mode === "platform" && venue.verification_status === "verified" && (!deposit.on || Boolean(venue.deposit_instructions?.trim()));
  const point = venue.latitude != null && venue.longitude != null ? { lat: Number(venue.latitude), lng: Number(venue.longitude) } : null;
  const photos = [venue.cover_image_path, ...venue.images.map((i) => i.path)].filter(Boolean) as string[];
  const isModerator = (profile?.roles ?? []).some((r) => r === "admin" || r === "moderator");
  const openMaps = () => {
    if (!point) return;
    const url = Platform.select({ ios: `maps:0,0?daddr=${point.lat},${point.lng}`, android: `google.navigation:q=${point.lat},${point.lng}`, default: `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}` });
    void Linking.openURL(url).catch(() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`));
  };
  const today = new Date(Date.now() + 3 * 3_600_000).getUTCDay();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: insets.bottom + (bookable ? 120 : 40) }}>
        {/* The photos, swiped one by one; a drawn pitch when there are none. */}
        <Animated.View style={[{ height: 330, overflow: "hidden" }, heroStyle]}>
          {photos.length ? (
            <FlatList
              horizontal
              pagingEnabled
              data={photos}
              keyExtractor={(p) => p}
              showsHorizontalScrollIndicator={false}
              renderItem={({ item }) => <Image source={publicUrl("venue-images", item)} style={{ width, height: 330 }} contentFit="cover" transition={200} accessibilityLabel={venue.name} />}
            />
          ) : (
            <PitchArt />
          )}
          <LinearGradient colors={["rgba(0,0,0,0.45)", "transparent", "rgba(0,0,0,0.7)"]} locations={[0, 0.4, 1]} style={{ position: "absolute", inset: 0 }} pointerEvents="none" />
          <View style={{ position: "absolute", bottom: 40, left: 20, right: 20, gap: 4 }} pointerEvents="none">
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <T weight="bold" style={{ color: "#fff", fontSize: 28, lineHeight: 42, flexShrink: 1 }}>{venue.name}</T>
              {venue.verification_status === "verified" ? <Icon name="verified" size={24} color={colors.accent} weight="fill" /> : null}
            </View>
            <T style={{ color: "rgba(255,255,255,0.85)" }} numberOfLines={2}>{[venue.address, venue.area?.name_ar, venue.city?.name_ar].filter(Boolean).join("، ")}</T>
          </View>
          {photos.length > 1 ? (
            <View style={{ position: "absolute", top: insets.top + 60, left: 20, backgroundColor: "rgba(0,0,0,0.45)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, flexDirection: "row", gap: 4, alignItems: "center" }}>
              <Icon name="picture" size={14} color="#fff" />
              <T weight="bold" style={{ color: "#fff", fontSize: 12 }}>{photos.length}</T>
            </View>
          ) : null}
        </Animated.View>

        <View style={{ padding: 20, gap: 22, marginTop: -24, backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
          {venue.is_hidden ? <Notice tone="warning">{`${st("venuePage.hidden")}: ${venue.hidden_reason ?? ""}`}</Notice> : null}
          <Rise style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {bookable ? <Tag text={st("venues.bookable")} tone={colors.accentText} /> : <Tag text={st("venues.notBookableYet")} />}
            {venue.verification_status !== "verified" ? <Tag text={st(`venuePage.verification.${venue.verification_status}`)} tone={colors.warning} /> : null}
            {rating.average != null ? <Tag text={`★ ${rating.average} (${rating.count})`} tone={colors.success} /> : null}
            {prices.length ? <Tag text={`${st("venues.fromPrice", { price: formatPrice(Math.min(...prices), currency) })}`} /> : null}
          </Rise>
          <View style={{ flexDirection: "row", gap: 10 }}>
            {point ? <View style={{ flex: 1 }}><WideButton icon="locate" label={st("venuePage.directions")} onPress={openMaps} /></View> : null}
            {staff ? <View style={{ flex: 1 }}><WideButton icon="settings" label={st("venuePage.manage")} onPress={() => router.push(`/manage/venue/${venue.id}`)} /></View> : isModerator ? <View style={{ flex: 1 }}><WideButton icon="calendarDone" label={st("venuePage.manageBookings")} onPress={() => router.push(`/manage/venue/${venue.id}`)} /></View> : null}
          </View>
          {!bookable ? <Notice tone="info">{`${st("venuePage.notBookableTitle")}: ${st("venuePage.notBookableBody")}`}</Notice> : null}
          {venue.description ? <T muted style={{ fontSize: 15 }}>{venue.description}</T> : null}

          <Section title={fields.length > 1 ? st("venuePage.fields") : st("venuePage.court")} index={1}>
            {fields.length === 0 ? <T muted>{st("venuePage.noFields")}</T> : null}
            {fields.map((f) => (
              <Panel key={f.id}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {fields.length > 1 ? <T weight="bold" style={{ flex: 1, fontSize: 16 }}>{f.name}</T> : <View style={{ flex: 1 }} />}
                  <T style={{ fontFamily: fonts.score, fontSize: 24 }}>{st("venuePage.perHour", { price: formatPrice(f.price_per_hour, currency) })}</T>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <Tag text={st(`venuePage.surface.${f.surface}`)} />
                  {f.formats.map((x) => <Tag key={x} text={x.replace("v", " × ")} />)}
                  {f.is_covered ? <Tag text={st("venuePage.covered")} tone={colors.info} /> : null}
                  {f.has_lights ? <Tag text={st("venuePage.lights")} tone={colors.info} /> : null}
                </View>
                {(f.rules ?? []).map((rule) => (
                  <T key={rule.id} muted style={{ fontSize: 13 }}>
                    {rule.weekdays.map((d) => SHORT[d]).join("، ")} {hhmm(rule.start_time)}–{hhmm(rule.end_time)}: {formatPrice(rule.price_per_hour, currency)}
                  </T>
                ))}
              </Panel>
            ))}
          </Section>

          <Section title={st("venuePage.upcomingMatches")} index={2}>
            {matches.length === 0 ? <T muted>{st("venuePage.noMatches")}</T> : matches.map((m) => <MatchCard key={m.id} match={m} faces={faces.get(m.id)} />)}
          </Section>

          <Section title={st("venuePage.hours")} index={3}>
            <Panel style={{ gap: 0, padding: 0 }}>
              {venue.hours.length === 0 ? <T muted style={{ padding: 16 }}>{st("venues.hoursUnknown")}</T> : null}
              {[...venue.hours]
                .sort((a, b) => a.weekday - b.weekday)
                .map((h, i) => {
                  const isToday = h.weekday === today;
                  return (
                    <View key={`${h.weekday}-${h.opens}`} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 11, borderTopWidth: i ? 1 : 0, borderTopColor: colors.line, backgroundColor: isToday ? `${colors.accent}1a` : "transparent" }}>
                      <T weight={isToday ? "bold" : "semibold"} style={{ flex: 1 }}>{DAYS[h.weekday]}{isToday ? ` · ${st("venues.today")}` : ""}</T>
                      <T muted style={{ direction: "ltr" }}>{hhmm(h.opens)} – {hhmm(h.closes)}</T>
                    </View>
                  );
                })}
            </Panel>
          </Section>

          {venue.facilities?.length ? (
            <Section title={st("venuePage.facilities")} index={4}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {venue.facilities.map((f) => (
                  <View key={f} style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: colors.line }}>
                    <Icon name="check" size={14} color={colors.accentText} weight="bold" />
                    <T weight="semibold" style={{ fontSize: 13 }}>{st(`venuePage.facility.${f}`)}</T>
                  </View>
                ))}
              </View>
            </Section>
          ) : null}

          {bookable ? (
            <Section title={st("venuePage.policies")} index={5}>
              <Panel>
                {deposit.on ? <T muted>{st("venuePage.depositPolicy", { amount: formatPrice(deposit.amount, currency), minutes: deposit.holdMinutes })}</T> : null}
                <T muted>{st(deposit.on ? "venuePage.cancellationDeadlineDeposit" : "venuePage.cancellationDeadline", { hours: venue.cancellation_deadline_hours })}</T>
                {venue.cancellation_policy ? <T muted>{venue.cancellation_policy}</T> : null}
                {deposit.on ? null : <T muted>{venue.auto_confirm_bookings ? st("venuePage.autoConfirm") : st("venuePage.manualConfirm")}</T>}
              </Panel>
            </Section>
          ) : null}

          <Section title={st("venuePage.reviews", { count: rating.count })} index={6}>
            {reviews.length === 0 ? <T muted>{st("venuePage.noReviews")}</T> : null}
            {reviews.map((r) => (
              <Panel key={r.id} style={{ gap: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <T style={{ color: "#f5b301", flex: 1 }} accessibilityLabel={st("venuePage.stars", { count: r.venue_rating ?? 0 })}>{"★".repeat(r.venue_rating ?? 0)}</T>
                  <T style={{ fontSize: 12, color: colors.faint }}>{formatDay(r.created_at)}</T>
                </View>
                {r.comment ? <T>{r.comment}</T> : null}
              </Panel>
            ))}
          </Section>
          {session && !staff ? <ReportLink target="venue" id={venue.id} /> : null}
        </View>
      </Animated.ScrollView>

      {bookable ? (
        <View style={{ position: "absolute", left: 12, right: 12, bottom: insets.bottom + 10 }}>
          <Glass radius={28} style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 10, paddingStart: 18 }}>
            <View style={{ flex: 1 }}>
              {prices.length ? <T style={{ fontFamily: fonts.score, fontSize: 22, lineHeight: 26 }}>{st("venues.fromPrice", { price: formatPrice(Math.min(...prices), currency) })}</T> : null}
              <T muted style={{ fontSize: 12 }}>{venue.auto_confirm_bookings && !deposit.on ? st("venuePage.autoConfirm") : st("venues.bookable")}</T>
            </View>
            <Tap onPress={() => router.push(`/book/${venue.id}`)} feedback="press" accessibilityRole="button" style={{ minHeight: 52, paddingHorizontal: 22, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent }}>
              <T weight="bold" style={{ color: colors.accentInk, fontSize: 16 }}>{st("venuePage.book")}</T>
            </Tap>
          </Glass>
        </View>
      ) : null}
    </View>
  );
}

