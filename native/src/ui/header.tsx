import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Glass } from "./glass";
import { Icon, type IconName } from "./icons";
import { T } from "./kit";
import { Rise, Tap } from "./motion";
import { useColors } from "./theme";

/**
 * A tab's title, large, as on iPhone: the page's name, a line under it, and
 * round glass buttons at the other end (search, add, the bell).
 */
export function TabHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Rise from="fade" style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 8, flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
      <View style={{ flex: 1 }}>
        <T weight="bold" style={{ fontSize: 32, lineHeight: 50 }} accessibilityRole="header">{title}</T>
        {subtitle ? <T muted style={{ marginTop: -6 }}>{subtitle}</T> : null}
      </View>
      {children ? <View style={{ flexDirection: "row", gap: 8, paddingBottom: 6 }}>{children}</View> : null}
    </Rise>
  );
}

/** A round glass button with an icon (and a count when something waits). */
export function GlassButton({ icon, label, onPress, count, tone }: { icon: IconName; label: string; onPress: () => void; count?: number; tone?: "accent" }) {
  const colors = useColors();
  const accent = tone === "accent";
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={count ? `${label}، ${count}` : label} depth={0.9} hitSlop={6}>
      <Glass radius={22} interactive tint={accent ? colors.accent : undefined} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={22} color={accent ? colors.accentInk : colors.ink} weight={accent ? "bold" : "regular"} />
      </Glass>
      {count ? (
        <View style={{ position: "absolute", top: -3, right: -3, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.bg }}>
          <T weight="bold" style={{ color: "#fff", fontSize: 10, lineHeight: 14 }}>{count > 99 ? "99+" : count}</T>
        </View>
      ) : null}
    </Tap>
  );
}

/**
 * Room to leave at the end of a tab's page: the bar floats over the page on
 * every platform now (iPhone's Liquid Glass, the app's glass bar on Android
 * and the preview), so each page leaves room for it below its content.
 */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return insets.bottom + 96;
}
