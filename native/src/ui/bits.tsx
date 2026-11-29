import type { ReactNode } from "react";
import { View } from "react-native";
import { Icon, type IconName } from "./icons";
import { T } from "./kit";
import { Rise, Tap } from "./motion";
import { fonts, useColors } from "./theme";

/** A titled part of a page that rises into place. */
export function Section({ title, index = 0, action, children }: { title: string; index?: number; action?: { label: string; onPress: () => void }; children: ReactNode }) {
  const colors = useColors();
  return (
    <Rise index={index} style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <T weight="bold" style={{ fontSize: 19, flex: 1 }} accessibilityRole="header">{title}</T>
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

/** A small rounded button with an icon. */
export function SmallButton({ icon, label, onPress, tone, disabled }: { icon: IconName; label: string; onPress: () => void; tone?: "accent" | "danger"; disabled?: boolean }) {
  const colors = useColors();
  const bg = tone === "accent" ? colors.accent : tone === "danger" ? `${colors.danger}16` : colors.surface2;
  const ink = tone === "accent" ? colors.accentInk : tone === "danger" ? colors.danger : colors.ink;
  return (
    <Tap onPress={onPress} disabled={disabled} depth={0.95} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: bg, borderRadius: 999, paddingHorizontal: 14, minHeight: 40 }}>
      <Icon name={icon} size={16} color={ink} weight="bold" />
      <T weight="bold" style={{ color: ink, fontSize: 13 }}>{label}</T>
    </Tap>
  );
}

/** A full-width button with an icon. */
export function WideButton({ icon, label, onPress, primary, danger, busy }: { icon: IconName; label: string; onPress: () => void; primary?: boolean; danger?: boolean; busy?: boolean }) {
  const colors = useColors();
  const ink = primary ? colors.accentInk : danger ? colors.danger : colors.ink;
  return (
    <Tap
      onPress={onPress}
      disabled={busy}
      feedback={primary ? "press" : "tap"}
      accessibilityRole="button"
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 52, borderRadius: 999, backgroundColor: primary ? colors.accent : danger ? `${colors.danger}12` : colors.surface, borderWidth: primary ? 0 : 1, borderColor: danger ? `${colors.danger}55` : colors.line }}
    >
      <Icon name={icon} size={20} color={primary || danger ? ink : colors.accentText} weight={primary ? "bold" : "duotone"} />
      <T weight="bold" style={{ color: ink }}>{busy ? "…" : label}</T>
    </Tap>
  );
}

/** A small coloured label. */
export function Tag({ text, tone }: { text: string; tone?: string }) {
  const colors = useColors();
  return (
    <View style={{ backgroundColor: tone ? `${tone}22` : colors.surface3, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 2, alignSelf: "flex-start" }}>
      <T weight="bold" style={{ color: tone ?? colors.muted, fontSize: 12 }}>{text}</T>
    </View>
  );
}

/** A number, large, with what it counts. */
export function Stat({ value, label, icon }: { value: number | string; label: string; icon?: IconName }) {
  const colors = useColors();
  return (
    <View style={{ flexBasis: "22%", flexGrow: 1, backgroundColor: colors.surface, borderRadius: 20, padding: 12, gap: 2, borderWidth: 1, borderColor: colors.line, alignItems: "center" }}>
      {icon ? <Icon name={icon} size={18} color={colors.accentText} weight="duotone" /> : null}
      <T style={{ fontFamily: fonts.score, fontSize: 32, lineHeight: 38 }}>{value}</T>
      <T muted style={{ fontSize: 12 }}>{label}</T>
    </View>
  );
}

/** A white card. */
export function Panel({ children, style }: { children: ReactNode; style?: object }) {
  const colors = useColors();
  return <View style={[{ backgroundColor: colors.surface, borderRadius: 22, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.line }, style]}>{children}</View>;
}

/** Nothing here yet: an icon and a sentence. */
export function EmptyState({ icon, title, body, children }: { icon: IconName; title: string; body?: string; children?: ReactNode }) {
  const colors = useColors();
  return (
    <Rise style={{ alignItems: "center", padding: 32, gap: 10 }}>
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: `${colors.accent}26`, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={44} color={colors.accentText} weight="duotone" />
      </View>
      <T weight="bold" style={{ fontSize: 18, textAlign: "center" }}>{title}</T>
      {body ? <T muted style={{ textAlign: "center" }}>{body}</T> : null}
      {children}
    </Rise>
  );
}
