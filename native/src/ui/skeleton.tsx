import { View, type StyleProp, type ViewStyle } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSweep } from "./motion";
import { useColors } from "./theme";

/** A placeholder in the shape of what is loading, with light passing over it. */
export function Skeleton({ height, radius = 16, style }: { height: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const sweep = useSweep(1300, 200);
  const shine = useAnimatedStyle(() => ({ transform: [{ translateX: -300 + sweep.value * 700 }] }));
  return (
    <View style={[{ height, borderRadius: radius, backgroundColor: colors.surface3, overflow: "hidden" }, style]} accessibilityLabel="يجري التحميل" accessibilityRole="progressbar">
      <Animated.View style={[{ position: "absolute", top: 0, bottom: 0, width: 160 }, shine]}>
        <LinearGradient colors={["transparent", colors.scheme === "dark" ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.7)", "transparent"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
      </Animated.View>
    </View>
  );
}

/** A list's worth of placeholders. */
export function SkeletonList({ count = 4, height = 120, gap = 12 }: { count?: number; height?: number; gap?: number }) {
  return (
    <View style={{ gap, padding: 16 }}>
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} height={height} radius={22} />
      ))}
    </View>
  );
}
