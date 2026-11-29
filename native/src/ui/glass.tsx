import type { ReactNode } from "react";
import { Platform, View, type StyleProp, type ViewStyle } from "react-native";
import { BlurView } from "expo-blur";
import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { useColors } from "./theme";

const liquid = Platform.OS === "ios" && isLiquidGlassAvailable();

/**
 * A pane of glass over the page: Apple's Liquid Glass on iPhones that have it
 * (iOS 26), a frosted blur on older iPhones, and a see-through surface on
 * Android and in the browser.
 */
export function Glass({ children, style, interactive, tint, radius = 22 }: { children?: ReactNode; style?: StyleProp<ViewStyle>; interactive?: boolean; tint?: string; radius?: number }) {
  const colors = useColors();
  const shape: ViewStyle = { borderRadius: radius, overflow: "hidden" };
  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" isInteractive={interactive} tintColor={tint} style={[shape, style]}>
        {children}
      </GlassView>
    );
  }
  if (Platform.OS === "ios") {
    return (
      <BlurView intensity={60} tint={colors.scheme === "dark" ? "systemChromeMaterialDark" : "systemChromeMaterialLight"} style={[shape, style]}>
        {children}
      </BlurView>
    );
  }
  return (
    <View style={[shape, { backgroundColor: colors.scheme === "dark" ? "rgba(23,32,25,0.86)" : "rgba(255,255,255,0.86)", borderWidth: 1, borderColor: colors.scheme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(15,26,18,0.06)" }, tint ? { backgroundColor: tint } : null, style]}>
      {children}
    </View>
  );
}

export const hasLiquidGlass = liquid;
