import { View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { formatLabel } from "../lib/matches";
import { publicUrl } from "../lib/supabase";
import type { TeamCard as Team } from "../lib/teams";
import { st } from "../lib/texts";
import { Icon } from "./icons";
import { T } from "./kit";
import { useColors } from "./theme";
import { ZoomLink } from "./zoom-link";

/** A team's logo, or a crest with its initials when it has none. */
export function TeamLogo({ path, name, size = 56 }: { path: string | null; name: string; size?: number }) {
  const uri = publicUrl("team-logos", path);
  const letters = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("");
  if (uri) return <Image source={uri} style={{ width: size, height: size, borderRadius: size * 0.3 }} contentFit="cover" transition={150} accessibilityLabel={name} />;
  return (
    <LinearGradient colors={["#0f3a1f", "#06120b"]} style={{ width: size, height: size, borderRadius: size * 0.3, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: "#b8f23f55" }}>
      <T weight="bold" style={{ color: "#b8f23f", fontSize: size * 0.34, lineHeight: size * 0.5 }}>{letters}</T>
    </LinearGradient>
  );
}

/** A team in a list: its crest, name, place, size and how it plays. */
export function TeamCardView({ team, role }: { team: Team; role?: string }) {
  const colors = useColors();
  const members = team.members?.[0]?.count ?? 0;
  const place = [team.area?.name_ar, team.city?.name_ar].filter(Boolean).join("، ");
  return (
    <ZoomLink href={`/team/${team.id}`} label={team.name}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: colors.surface, borderRadius: 22, padding: 14, borderWidth: 1, borderColor: colors.line }}>
        <TeamLogo path={team.logo_path} name={team.name} size={58} />
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <T weight="bold" style={{ fontSize: 16, flex: 1 }} numberOfLines={1}>{team.name}</T>
            {role ? <T weight="bold" style={{ color: colors.accentText, fontSize: 12 }}>{st(`teams.role.${role}`)}</T> : null}
          </View>
          {place ? <T muted style={{ fontSize: 13 }} numberOfLines={1}>{place}</T> : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <Icon name="players" size={13} color={colors.muted} />
              <T muted style={{ fontSize: 12 }}>{st("teams.memberCount", { count: members })}</T>
            </View>
            {team.preferred_format ? <T muted style={{ fontSize: 12 }}>· {formatLabel(team.preferred_format)}</T> : null}
            {team.skill_level ? <T muted style={{ fontSize: 12 }}>· {st(`enums.skill.${team.skill_level}`)}</T> : null}
            {team.visibility === "private" ? <T style={{ fontSize: 12, color: colors.warning }}>· {st("teams.private")}</T> : null}
          </View>
        </View>
        <Icon name="forward" size={16} color={colors.faint} />
      </View>
    </ZoomLink>
  );
}
