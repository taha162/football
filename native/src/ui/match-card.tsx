import { View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { dateParts, formatPrice } from "../lib/format";
import { formatLabel, openSpots, STATUS, type Face, type MatchCard as Match } from "../lib/matches";
import { publicUrl } from "../lib/supabase";
import { st } from "../lib/texts";
import { Icon } from "./icons";
import { Avatar, T } from "./kit";
import { fonts, useColors } from "./theme";
import { ZoomLink } from "./zoom-link";

/** Where it is, how full, and what that means. */
function facts(match: Match, colors: ReturnType<typeof useColors>) {
  const seats = Math.max(0, match.total_players - match.reserved_spots);
  const taken = Math.min(seats, match.confirmed_count);
  const left = openSpots(match);
  const open = match.status === "open" && left > 0;
  const state = open ? (left <= 2 ? `آخر ${left === 1 ? "مكان" : "مكانين"}!` : `${left} أماكن متاحة`) : STATUS[match.status] ?? match.status;
  const stateColor = open ? (left <= 2 ? colors.warning : colors.accentText) : colors.muted;
  const place = [match.venue?.name, match.area?.name_ar ?? match.city?.name_ar].filter(Boolean).join("، ");
  return { seats, taken, left, state, stateColor, place };
}

/** The first players' faces, overlapping. */
export function Faces({ faces, size = 26, ring }: { faces: Face[]; size?: number; ring: string }) {
  if (!faces.length) return null;
  return (
    <View style={{ flexDirection: "row" }}>
      {faces.slice(0, 5).map((f, i) => (
        <View key={f.id} style={{ marginLeft: i ? -size / 3 : 0, borderRadius: size, borderWidth: 2, borderColor: ring }}>
          <Avatar uri={publicUrl("avatars", f.avatar_path)} name={f.display_name} size={size} />
        </View>
      ))}
    </View>
  );
}

/** How full, as a bar that fills toward the last places. */
function Fill({ taken, seats, color }: { taken: number; seats: number; color: string }) {
  const colors = useColors();
  const share = seats ? taken / seats : 0;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: "hidden" }}>
      <View style={{ width: `${Math.round(share * 100)}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
    </View>
  );
}

/**
 * A match as a ticket: the date stub on the side (the day large, the time
 * under it), a perforated tear line, then the match: where, who is coming,
 * how full, and the price. Opens the match (growing out of the card on iPhone).
 */
export function MatchCard({ match, faces = [], role }: { match: Match; faces?: Face[]; role?: string }) {
  const colors = useColors();
  const date = dateParts(match.starts_at);
  const f = facts(match, colors);
  return (
    <ZoomLink href={`/match/${match.id}`} label={`${match.title}، ${date.weekday} ${date.time}، ${f.state}`} depth={0.975}>
      <View style={{ flexDirection: "row", backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.line, overflow: "hidden", shadowColor: colors.shadow, shadowOpacity: colors.scheme === "light" ? 0.07 : 0, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: colors.scheme === "light" ? 2 : 0 }}>
        {/* The stub. */}
        <LinearGradient colors={["#0f3a1f", "#06120b"]} style={{ width: 88, alignItems: "center", justifyContent: "center", paddingVertical: 14 }}>
          <T weight="semibold" style={{ color: "rgba(255,255,255,0.7)", fontSize: 12 }}>{date.weekday}</T>
          <T style={{ fontFamily: fonts.score, color: colors.accent, fontSize: 44, lineHeight: 50 }}>{date.day}</T>
          <T weight="semibold" style={{ color: "#fff", fontSize: 12 }}>{date.month}</T>
          <View style={{ marginTop: 6, backgroundColor: "rgba(184,242,63,0.16)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
            <T weight="bold" style={{ color: colors.accent, fontSize: 12 }}>{date.time}</T>
          </View>
        </LinearGradient>
        {/* The tear line: a dotted edge with a notch at each end. */}
        <View style={{ width: 0, alignItems: "center" }}>
          <View style={{ position: "absolute", top: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.bg }} />
          <View style={{ flex: 1, width: 0, borderStyle: "dashed", borderLeftWidth: 1.5, borderColor: colors.lineStrong, marginVertical: 14 }} />
          <View style={{ position: "absolute", bottom: -9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.bg }} />
        </View>
        <View style={{ flex: 1, padding: 14, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <T weight="bold" style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>{match.title}</T>
            {role ? (
              <View style={{ backgroundColor: role === "organizer" ? `${colors.accent}40` : role === "participant" ? `${colors.success}22` : `${colors.warning}22`, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
                <T weight="bold" style={{ fontSize: 11, color: role === "organizer" ? colors.accentText : role === "participant" ? colors.success : colors.warning }}>{st(`match.role.${role}`)}</T>
              </View>
            ) : null}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: colors.surface2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
              <Icon name="match" size={12} color={colors.muted} weight="fill" />
              <T weight="semibold" style={{ fontSize: 12, color: colors.muted }}>{formatLabel(match.format)}</T>
            </View>
          </View>
          {f.place ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Icon name="venue" size={14} color={colors.faint} weight="fill" />
              <T muted numberOfLines={1} style={{ flex: 1, fontSize: 13 }}>{f.place}</T>
            </View>
          ) : null}
          <Fill taken={f.taken} seats={f.seats} color={f.stateColor} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Faces faces={faces} size={24} ring={colors.surface} />
            <T weight="bold" style={{ color: f.stateColor, fontSize: 13, flex: 1 }} numberOfLines={1}>{f.state}</T>
            <T weight="bold" style={{ fontSize: 13 }}>{match.price_per_player > 0 ? formatPrice(match.price_per_player, match.currency) : "مجانية"}</T>
          </View>
        </View>
      </View>
    </ZoomLink>
  );
}

/** A smaller, upright ticket for a row that scrolls sideways (the member's own matches). */
export function MatchTicket({ match, faces = [] }: { match: Match; faces?: Face[] }) {
  const colors = useColors();
  const date = dateParts(match.starts_at);
  const f = facts(match, colors);
  return (
    <ZoomLink href={`/match/${match.id}`} label={`${match.title}، ${date.weekday} ${date.time}`}>
      <View style={{ backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.line, overflow: "hidden" }}>
        <LinearGradient colors={["#0f3a1f", "#06120b"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 14, flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
          <T style={{ fontFamily: fonts.score, color: colors.accent, fontSize: 40, lineHeight: 44 }}>{date.day}</T>
          <View style={{ flex: 1, paddingBottom: 4 }}>
            <T weight="semibold" style={{ color: "#fff", fontSize: 13 }}>{date.weekday} · {date.month}</T>
            <T weight="bold" style={{ color: colors.accent, fontSize: 13 }}>{date.time}</T>
          </View>
          <View style={{ backgroundColor: "rgba(255,255,255,0.1)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, marginBottom: 6 }}>
            <T weight="bold" style={{ color: "#fff", fontSize: 12 }}>{formatLabel(match.format)}</T>
          </View>
        </LinearGradient>
        <View style={{ padding: 14, gap: 8 }}>
          <T weight="bold" style={{ fontSize: 16 }} numberOfLines={1}>{match.title}</T>
          {f.place ? <T muted numberOfLines={1} style={{ fontSize: 13 }}>{f.place}</T> : null}
          <Fill taken={f.taken} seats={f.seats} color={f.stateColor} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Faces faces={faces} size={22} ring={colors.surface} />
            <T weight="semibold" style={{ color: colors.muted, fontSize: 12 }}>{f.taken} من {f.seats}</T>
          </View>
        </View>
      </View>
    </ZoomLink>
  );
}
