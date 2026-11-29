import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { FadeInDown, FadeOutUp, ReduceMotion, useAnimatedStyle } from "react-native-reanimated";
import { formatDay, formatTime } from "../lib/format";
import { formatLabel, openSpots, type Face, type MatchCard } from "../lib/matches";
import { publicUrl } from "../lib/supabase";
import { Icon } from "./icons";
import { Avatar, T } from "./kit";
import { Tap, useBreathing, useSweep } from "./motion";
import { fonts, useColors } from "./theme";

const NIGHT = ["#06120b", "#0b2415", "#0f3a1f"] as const;

/** Time left until `iso`, as the scoreboard shows it. */
function useCountdown(iso: string) {
  const [now, setNow] = useState(Date.now());
  const left = Math.max(0, Date.parse(iso) - now);
  // Seconds tick only in the last day; before that, once a minute is enough.
  const step = left < 86_400_000 ? 1000 : 30_000;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), step);
    return () => clearInterval(t);
  }, [step]);
  const s = Math.floor(left / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const units =
    days > 0
      ? [
          { v: days, l: days === 1 ? "يوم" : days === 2 ? "يومان" : days <= 10 ? "أيام" : "يوماً" },
          { v: hours, l: "ساعة" },
          { v: minutes, l: "دقيقة" },
        ]
      : [
          { v: hours, l: "ساعة" },
          { v: minutes, l: "دقيقة" },
          { v: seconds, l: "ثانية" },
        ];
  return { units, started: left === 0 };
}

/** One digit that rolls in from below when it changes, as on a stadium board. */
function Digit({ d }: { d: string }) {
  return (
    <View style={{ width: 28, height: 56, overflow: "hidden", alignItems: "center" }}>
      <Animated.Text
        key={d}
        entering={FadeInDown.duration(320).reduceMotion(ReduceMotion.System)}
        exiting={FadeOutUp.duration(220).reduceMotion(ReduceMotion.System)}
        style={{ position: "absolute", fontFamily: fonts.score, fontSize: 52, lineHeight: 58, color: "#ffffff", includeFontPadding: false }}
      >
        {d}
      </Animated.Text>
    </View>
  );
}

function Unit({ value, label, lime }: { value: number; label: string; lime?: boolean }) {
  const text = String(value).padStart(2, "0");
  return (
    <View style={{ alignItems: "center", gap: 2 }}>
      <View style={{ flexDirection: "row", direction: "ltr", backgroundColor: lime ? "rgba(184,242,63,0.16)" : "rgba(255,255,255,0.07)", borderRadius: 14, paddingHorizontal: 6, borderWidth: 1, borderColor: lime ? "rgba(184,242,63,0.35)" : "rgba(255,255,255,0.08)" }}>
        {text.split("").map((d, i) => (
          <Digit key={i} d={d} />
        ))}
      </View>
      <T weight="semibold" style={{ color: "rgba(255,255,255,0.6)", fontSize: 11 }}>{label}</T>
    </View>
  );
}

/** Two floodlight beams that breathe, and a band of light crossing the pitch. */
function Floodlights() {
  const glow = useBreathing(0.45, 0.95, 2600);
  const sweep = useSweep(5600, 2200);
  const beam = useAnimatedStyle(() => ({ opacity: glow.value }));
  const band = useAnimatedStyle(() => ({ transform: [{ translateX: -260 + sweep.value * 760 }, { rotate: "18deg" }], opacity: 0.5 * (1 - Math.abs(sweep.value - 0.5) * 2) }));
  return (
    <>
      {/* A lamp in each top corner, its cone reaching down toward the centre. */}
      <Animated.View style={[{ position: "absolute", top: -30, left: 6, width: 70, height: 300, transform: [{ rotate: "-32deg" }], transformOrigin: "top" }, beam]} pointerEvents="none">
        <LinearGradient colors={["rgba(235,255,200,0.42)", "rgba(235,255,200,0.08)", "rgba(235,255,200,0)"]} locations={[0, 0.5, 1]} style={{ flex: 1, borderTopLeftRadius: 35, borderTopRightRadius: 35 }} />
      </Animated.View>
      <Animated.View style={[{ position: "absolute", top: -30, right: 6, width: 70, height: 300, transform: [{ rotate: "32deg" }], transformOrigin: "top" }, beam]} pointerEvents="none">
        <LinearGradient colors={["rgba(235,255,200,0.36)", "rgba(235,255,200,0.06)", "rgba(235,255,200,0)"]} locations={[0, 0.5, 1]} style={{ flex: 1, borderTopLeftRadius: 35, borderTopRightRadius: 35 }} />
      </Animated.View>
      <View style={{ position: "absolute", top: 10, left: 22, width: 10, height: 10, borderRadius: 5, backgroundColor: "#f4ffd9", shadowColor: "#f4ffd9", shadowOpacity: 0.9, shadowRadius: 10 }} pointerEvents="none" />
      <View style={{ position: "absolute", top: 10, right: 22, width: 10, height: 10, borderRadius: 5, backgroundColor: "#f4ffd9", shadowColor: "#f4ffd9", shadowOpacity: 0.9, shadowRadius: 10 }} pointerEvents="none" />
      <Animated.View style={[{ position: "absolute", top: -40, bottom: -40, width: 70 }, band]} pointerEvents="none">
        <LinearGradient colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.14)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
      </Animated.View>
    </>
  );
}

/** The pitch's lines, faint, under everything. */
function Lines() {
  const line = "rgba(255,255,255,0.09)";
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={{ position: "absolute", top: 14, bottom: 14, left: 14, right: 14, borderWidth: 1.5, borderColor: line, borderRadius: 6 }} />
      <View style={{ position: "absolute", top: "50%", left: 14, right: 14, height: 1.5, backgroundColor: line }} />
      <View style={{ position: "absolute", top: "50%", left: "50%", width: 120, height: 120, marginTop: -60, marginLeft: -60, borderRadius: 60, borderWidth: 1.5, borderColor: line }} />
    </View>
  );
}

/**
 * The home screen's hero: the member's next match on a pitch at night, under
 * floodlights, with a scoreboard counting down to kick-off, who is coming,
 * and the places left. Tapping it opens the match.
 */
export function Scoreboard({ match, faces, kicker, onPress }: { match: MatchCard; faces: Face[]; kicker: string; onPress: () => void }) {
  const colors = useColors();
  const { units, started } = useCountdown(match.starts_at);
  const left = openSpots(match);
  const place = [match.venue?.name, match.area?.name_ar ?? match.city?.name_ar].filter(Boolean).join("، ");
  const seats = Math.max(0, match.total_players - match.reserved_spots);
  return (
    <Tap onPress={onPress} depth={0.98} feedback="press" accessibilityRole="button" accessibilityLabel={`${kicker}: ${match.title}، ${formatDay(match.starts_at)} ${formatTime(match.starts_at)}`}>
      <View style={{ borderRadius: 30, overflow: "hidden", backgroundColor: "#06120b", shadowColor: "#0b2415", shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 14 }, elevation: 10 }}>
        <LinearGradient colors={NIGHT} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={{ padding: 20, gap: 16 }}>
          <Lines />
          <Floodlights />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: started ? colors.danger : colors.accent }} />
            <T weight="bold" style={{ color: colors.accent, fontSize: 13, letterSpacing: 0.5, flex: 1 }}>{started ? "بدأت المباراة" : kicker}</T>
            <View style={{ backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 }}>
              <T weight="bold" style={{ color: "#fff", fontSize: 12 }}>{formatLabel(match.format)}</T>
            </View>
          </View>
          <View style={{ gap: 2 }}>
            <T weight="bold" style={{ color: "#fff", fontSize: 26, lineHeight: 40 }} numberOfLines={2}>{match.title}</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name="calendar" size={15} color="rgba(255,255,255,0.7)" />
              <T weight="semibold" style={{ color: "rgba(255,255,255,0.8)" }}>{formatDay(match.starts_at)}، {formatTime(match.starts_at)}</T>
            </View>
            {place ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon name="venue" size={15} color="rgba(255,255,255,0.7)" />
                <T style={{ color: "rgba(255,255,255,0.75)", flex: 1 }} numberOfLines={1}>{place}</T>
              </View>
            ) : null}
          </View>
          {!started ? (
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }} accessibilityLabel={`باقي ${units.map((u) => `${u.v} ${u.l}`).join(" و")}`}>
              {units.map((u, i) => (
                <Unit key={u.l} value={u.v} label={u.l} lime={i === units.length - 1} />
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flexDirection: "row" }}>
              {faces.slice(0, 5).map((f, i) => (
                <View key={f.id} style={{ marginLeft: i ? -10 : 0, borderRadius: 18, borderWidth: 2, borderColor: "#0b2415" }}>
                  <Avatar uri={publicUrl("avatars", f.avatar_path)} name={f.display_name} size={32} />
                </View>
              ))}
            </View>
            <T weight="semibold" style={{ color: "rgba(255,255,255,0.85)", flex: 1, fontSize: 13 }}>
              {match.confirmed_count} من {seats} لاعباً{left > 0 ? ` · ${left <= 2 ? `آخر ${left === 1 ? "مكان" : "مكانين"}` : `${left} أماكن متاحة`}` : " · مكتملة"}
            </T>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" }}>
              <Icon name="forward" size={18} color={colors.accentInk} weight="bold" />
            </View>
          </View>
        </LinearGradient>
      </View>
    </Tap>
  );
}
