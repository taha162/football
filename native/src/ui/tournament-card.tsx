import { View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { formatDay } from "../lib/format";
import { formatLabel } from "../lib/matches";
import type { TournamentRow } from "../lib/tournaments";
import { st } from "../lib/texts";
import { Icon } from "./icons";
import { T } from "./kit";
import { useColors } from "./theme";
import { ZoomLink } from "./zoom-link";

/** A tournament in a list: a trophy plate with its name, structure, dates and how full it is. */
export function TournamentCard({ t, href }: { t: TournamentRow; href?: string }) {
  const colors = useColors();
  const approved = t.teams.filter((x) => x.status === "approved").length;
  const pending = t.teams.filter((x) => x.status === "pending").length;
  const open = t.status === "registration_open";
  return (
    <ZoomLink href={(href ?? `/tournament/${t.id}`) as never} label={t.name}>
      <View style={{ borderRadius: 24, overflow: "hidden", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
        <LinearGradient colors={["#2b1d05", "#5c3d07"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 16, flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: "rgba(255,206,84,0.18)", alignItems: "center", justifyContent: "center" }}>
            <Icon name="trophy" size={28} color="#ffce54" weight="fill" />
          </View>
          <View style={{ flex: 1 }}>
            <T weight="bold" style={{ color: "#fff", fontSize: 17 }} numberOfLines={1}>{t.name}</T>
            <T style={{ color: "#ffffffbb", fontSize: 13 }}>{st(`tournament.structureShort.${t.tournament_format}`)} · {formatLabel(t.format)}</T>
          </View>
          <View style={{ backgroundColor: open ? "#b8f23f" : "rgba(255,255,255,0.14)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}>
            <T weight="bold" style={{ color: open ? "#0a0e0b" : "#fff", fontSize: 11 }}>{st(`tournament.status.${t.status}`)}</T>
          </View>
        </LinearGradient>
        <View style={{ padding: 14, gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="calendar" size={15} color={colors.muted} />
            <T muted style={{ flex: 1, fontSize: 13 }}>{formatDay(t.starts_on)} – {formatDay(t.ends_on)}{t.city ? ` · ${t.city.name_ar}` : ""}</T>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface3, overflow: "hidden" }}>
            <View style={{ width: `${Math.min(100, Math.round((approved / Math.max(1, t.team_capacity)) * 100))}%`, height: 6, backgroundColor: "#d99a0b" }} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <T weight="semibold" style={{ flex: 1, fontSize: 13 }}>{st("tournament.teamsCount", { count: approved, capacity: t.team_capacity })}{pending ? ` · ${st("tournament.pendingCount", { count: pending })}` : ""}</T>
            {open ? <T weight="bold" style={{ color: colors.accentText, fontSize: 12 }}>{st("tournament.registerBy", { date: formatDay(t.registration_deadline) })}</T> : null}
          </View>
        </View>
      </View>
    </ZoomLink>
  );
}
